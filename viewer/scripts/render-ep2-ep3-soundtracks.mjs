#!/usr/bin/env node
/**
 * Project ERiDU — Deterministic Offline Dawn Dreamwave Soundtrack Renderer (Episodes 2 & 3)
 *
 * Pure Node.js DSP (zero external dependencies) outputting cinema-mastered
 * 44.1 kHz 16-bit stereo PCM RIFF `.wav` soundtracks synced 1:1 to:
 *
 *   - Episode 2 ("The City That Slept", `ep2.json`, 360s, 82 BPM):
 *       Ch 1 (0..55s):    Three voices on the coast — Dawn Rise swell + soft bass entry
 *       Ch 2 (55..110s):  Five civic works — warm sunlit coastal dreamwave
 *       Ch 3 (110..165s): The board goes silent — hushed sleep-streak pulse
 *       Ch 4 (165..230s): Four days nobody woke — Day 95 quiet factory clockwork
 *       Ch 5 (230..290s): Ninety-nine percent machine — mechanical momentum to Day 100
 *       Ch 6 (290..360s): One hundred eighty-nine times — 7-doubling Dawn sunrise climax
 *
 *   - Episode 3 ("When the Machine Stops", `ep3.json`, 360s, 86 BPM):
 *       Ch 1 (0..55s):    Two mirrors on the same shore — twin-civilization rhythmic duet
 *       Ch 2 (55..115s):  Seventy-three days ahead — primary Left voice leads the duet
 *       Ch 3 (115..170s): Fifteen wakes, zero errors — crisp analytical precision
 *       Ch 4 (170..235s): Inside the five rules — forensic calm + subtle harmonic tension
 *       Ch 5 (235..300s): Day 129 reversal — Day 117 overtake -> mechanical friction &
 *                         primary decrescendo while sibling Right harmony ascends
 *       Ch 6 (300..360s): What survives when you leave — primary quiet; sibling Dawn ascent
 *
 * Examples:
 *   node scripts/render-ep2-ep3-soundtracks.mjs --episode=2 --dry-run
 *   node scripts/render-ep2-ep3-soundtracks.mjs --episode=3 --dry-run
 *   node scripts/render-ep2-ep3-soundtracks.mjs --episode=2 --duration=5 --out renders/ep2-5s.wav
 *   node scripts/render-ep2-ep3-soundtracks.mjs --episode=3 --duration=5 --out renders/ep3-5s.wav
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

export const EP2_DEFAULT_BPM = 82;
export const EP3_DEFAULT_BPM = 86;
export const EP2_DEFAULT_SEED = 0x2095e2;
export const EP3_DEFAULT_SEED = 0x3129e3;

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

/** Episode 2 ("The City That Slept") warm A-minor-9 / Fmaj9 / Cmaj9 / G6-9 progression. */
const EP2_SLEEP_CHORDS = [
  { bassHz: 55.0, padHz: [110.0, 164.81, 196.0, 246.94, 261.63], arpHz: [329.63, 440.0, 493.88, 523.25] },
  { bassHz: 87.31, padHz: [174.61, 220.0, 261.63, 329.63, 392.0], arpHz: [440.0, 523.25, 659.25, 392.0] },
  { bassHz: 65.41, padHz: [130.81, 196.0, 246.94, 293.66, 329.63], arpHz: [392.0, 493.88, 587.33, 659.25] },
  { bassHz: 98.0, padHz: [196.0, 246.94, 293.66, 329.63, 440.0], arpHz: [440.0, 587.33, 659.25, 493.88] },
];

/** Episode 2 Act II 7-doubling ascending Dawn chord ladder (A-major / D-major sunlit rise). */
const EP2_DOUBLING_CHORDS = [
  { padHz: [110.0, 164.81, 246.94, 329.63], peakHz: 440.0 }, // 2x
  { padHz: [110.0, 164.81, 261.63, 329.63], peakHz: 493.88 }, // 4x
  { padHz: [130.81, 196.0, 293.66, 392.0], peakHz: 523.25 }, // 8x
  { padHz: [146.83, 220.0, 329.63, 440.0], peakHz: 587.33 }, // 16x
  { padHz: [174.61, 261.63, 392.0, 440.0], peakHz: 659.25 }, // 32x
  { padHz: [196.0, 293.66, 440.0, 493.88], peakHz: 739.99 }, // 64x
  { padHz: [146.83, 220.0, 293.66, 369.99, 440.0], peakHz: 880.0 }, // 128x -> Dawn sunrise!
];

/** Episode 3 ("When the Machine Stops") twin-voice progressions (primary Left vs sibling Right). */
const EP3_DUET_CHORDS = [
  { bassHz: 73.42, primaryHz: [146.83, 220.0, 261.63, 349.23], siblingHz: [146.83, 220.0, 329.63, 440.0] },
  { bassHz: 58.27, primaryHz: [116.54, 174.61, 220.0, 293.66], siblingHz: [174.61, 220.0, 293.66, 440.0] },
  { bassHz: 87.31, primaryHz: [174.61, 261.63, 329.63, 349.23], siblingHz: [174.61, 261.63, 392.0, 523.25] },
  { bassHz: 65.41, primaryHz: [130.81, 196.0, 261.63, 293.66], siblingHz: [196.0, 293.66, 392.0, 587.33] },
];

const EP3_SIBLING_DAWN_ASCENT = [
  [146.83, 220.0, 329.63, 440.0],
  [174.61, 261.63, 392.0, 523.25],
  [196.0, 293.66, 440.0, 587.33],
  [146.83, 220.0, 329.63, 369.99, 587.33], // Radiant Dawn Dmaj9
];

const FALLBACK_MANIFESTS = {
  2: {
    id: "ep2-the-city-that-slept",
    number: 2,
    title: "The City That Slept",
    durationSec: 360,
    chapters: [
      { index: 1, id: "ch1-three-voices-on-the-coast", title: "Three voices on the coast", act: 1, durationSec: 55 },
      { index: 2, id: "ch2-five-civic-works-three-builders", title: "Five civic works, three builders", act: 1, durationSec: 55 },
      { index: 3, id: "ch3-the-board-goes-silent", title: "The board goes silent", act: 1, durationSec: 55 },
      { index: 4, id: "ch4-four-days-nobody-woke", title: "Four days nobody woke", act: 1, durationSec: 65 },
      { index: 5, id: "ch5-ninety-nine-percent-machine", title: "Ninety-nine percent machine", act: 1, durationSec: 60 },
      { index: 6, id: "ch6-one-hundred-eighty-nine-times", title: "One hundred eighty-nine times", act: 2, durationSec: 70 },
    ],
  },
  3: {
    id: "ep3-when-the-machine-stops",
    number: 3,
    title: "When the Machine Stops",
    durationSec: 360,
    chapters: [
      { index: 1, id: "ch1-two-mirrors-on-the-same-shore", title: "Two mirrors on the same shore", act: 1, durationSec: 55 },
      { index: 2, id: "ch2-seventy-three-days-ahead", title: "Seventy-three days ahead", act: 1, durationSec: 60 },
      { index: 3, id: "ch3-fifteen-wakes-zero-errors", title: "Fifteen wakes, zero errors", act: 1, durationSec: 55 },
      { index: 4, id: "ch4-inside-the-five-rules", title: "Inside the five rules", act: 1, durationSec: 65 },
      { index: 5, id: "ch5-day-129-the-only-reversal", title: "Day 129: the only reversal", act: 2, durationSec: 65 },
      { index: 6, id: "ch6-what-survives-when-you-leave", title: "What survives when you leave", act: 2, durationSec: 60 },
    ],
  },
};

function printHelp() {
  console.log(`Project ERiDU — Deterministic Episode 2 & Episode 3 Dawn Dreamwave Soundtrack Renderer

Usage:
  node scripts/render-ep2-ep3-soundtracks.mjs --episode=<2|3> [options]

Options:
  --episode <2|3>        Episode number to synthesize (default: 2)
  --manifest <path>      Optional custom EpisodeManifestV1 JSON path
  --out <path>           Output 44.1 kHz 16-bit stereo WAV path
  --duration <sec>       Render length in seconds (default: manifest duration, 360s)
  --start <sec>          Start offset in seconds (default: 0)
  --sample-rate <hz>     Output sample rate in Hz (default: 44100)
  --seed <int>           Deterministic PRNG seed
  --dry-run              Print resolved chapter cue plan & WAV byte estimate, then exit 0
  --help, -h             Show this help message
`);
}

/** Parse CLI flags supporting both `--flag=value` and `--flag value`. */
export function parseCliArgs(argv) {
  const opts = {
    episodeNumber: 2,
    manifestPath: null,
    outPath: null,
    durationSec: null,
    startSec: 0,
    sampleRate: DEFAULT_SAMPLE_RATE,
    seed: null,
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
    } else if (key === "--episode" || key === "--ep") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      if (val === "3" || val === "ep3") opts.episodeNumber = 3;
      else if (val === "2" || val === "ep2") opts.episodeNumber = 2;
      else throw new Error(`Unsupported --episode value "${val}". Expected 2 or 3.`);
      if (consumedNext) i++;
    } else if (key === "--manifest" || key === "--input") {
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
    } else if (key === "--seed") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      const n = Number(val);
      if (Number.isFinite(n)) opts.seed = n >>> 0;
      if (consumedNext) i++;
    }
  }
  return opts;
}

/** Build a deterministic 360s chapter-synced soundtrack plan for Episode 2 or Episode 3. */
export function buildEpisode23Plan(episodeNumber, manifestInput, options = {}) {
  const epNum = episodeNumber === 3 ? 3 : 2;
  const manifest = manifestInput ?? FALLBACK_MANIFESTS[epNum];
  const rawChapters = Array.isArray(manifest?.chapters)
    ? manifest.chapters
    : FALLBACK_MANIFESTS[epNum].chapters;

  let cursor = 0;
  const chapters = rawChapters.map((ch, idx) => {
    const dur = Math.max(1, Number(ch.durationSec) || 60);
    const startSec = cursor;
    const endSec = cursor + dur;
    cursor = endSec;
    const index = Number(ch.index) || idx + 1;
    const act = ch.act === 2 ? 2 : 1;

    let musicalRole = "dawn_dreamwave";
    if (epNum === 2) {
      if (index === 1) musicalRole = "dawn_rise_three_voices";
      else if (index === 2) musicalRole = "sunlit_civic_pulse";
      else if (index === 3) musicalRole = "hushed_sleep_streak_pulse";
      else if (index === 4) musicalRole = "day95_quiet_factory_clockwork";
      else if (index === 5) musicalRole = "machine_momentum_to_day100";
      else musicalRole = "seven_doubling_dawn_sunrise_climax";
    } else {
      if (index === 1) musicalRole = "twin_civilization_rhythmic_duet";
      else if (index === 2) musicalRole = "primary_lead_duet";
      else if (index === 3) musicalRole = "zero_error_precision_duet";
      else if (index === 4) musicalRole = "five_rules_forensic_tension";
      else if (index === 5) musicalRole = "day117_overtake_and_day129_friction_decrescendo";
      else musicalRole = "sibling_dawn_ascent_resolution";
    }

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

  const manifestDurationSec = cursor || 360;
  const startSec = clamp(options.startSec ?? 0, 0, Math.max(0, manifestDurationSec - 0.5));
  const durationSec = clamp(
    options.durationSec ?? manifestDurationSec - startSec,
    0.5,
    manifestDurationSec - startSec,
  );
  const sampleRate = clamp(Math.round(options.sampleRate ?? DEFAULT_SAMPLE_RATE), 8000, 96000);
  const bpm = epNum === 2 ? EP2_DEFAULT_BPM : EP3_DEFAULT_BPM;
  const seed = ((options.seed ?? (epNum === 2 ? EP2_DEFAULT_SEED : EP3_DEFAULT_SEED)) >>> 0);
  const numSamples = Math.round(durationSec * sampleRate);
  const wavBytes = WAV_HEADER_BYTES + numSamples * 4;

  const cues =
    epNum === 2
      ? [
          { kind: "dawn_swell", atSec: 0, label: "Three-voice Dawn Rise analog swell" },
          { kind: "sleep_streak_hush", atSec: chapters[2]?.startSec ?? 110, label: "Hushed sleep-streak pulse" },
          { kind: "day95_factory_clockwork", atSec: chapters[3]?.startSec ?? 165, label: "Day 95 quiet factory clockwork (746 buildings, 0 wakes)" },
          { kind: "day100_handoff", atSec: (chapters[5]?.startSec ?? 290) - 4, label: "Day 100 quiet-minds chime" },
          ...[2, 4, 8, 16, 32, 64, 128].map((mult, idx) => ({
            kind: "doubling_swell",
            atSec: (chapters[5]?.startSec ?? 290) + idx * 8,
            label: `Act II doubling ${idx + 1}/7 (${mult}x Dawn sunrise lift)`,
          })),
          { kind: "dawn_climax_end", atSec: manifestDurationSec - 14, label: "189x Dawn sunrise climax resolution" },
        ]
      : [
          { kind: "twin_duet_open", atSec: 0, label: "Twin-civilization rhythmic stereo duet (Neon L / Sol R)" },
          { kind: "primary_lead", atSec: chapters[1]?.startSec ?? 55, label: "Primary voice 73-day Act I lead" },
          { kind: "five_rules_tension", atSec: chapters[3]?.startSec ?? 170, label: "Forensic five-rules tension" },
          { kind: "day117_overtake", atSec: (chapters[4]?.startSec ?? 235) + 21, label: "Day 117 sibling overtake chime (Sol passes Neon)" },
          { kind: "day129_reversal_friction", atSec: (chapters[4]?.startSec ?? 235) + 33, label: "Day 129 mechanical friction & primary decrescendo" },
          { kind: "sibling_dawn_ascent", atSec: chapters[5]?.startSec ?? 300, label: "Primary quiet; sibling Dawn harmony ascends" },
        ];

  return {
    episodeNumber: epNum,
    episodeId: String(manifest?.id || FALLBACK_MANIFESTS[epNum].id),
    title: String(manifest?.title || FALLBACK_MANIFESTS[epNum].title),
    manifestDurationSec,
    startSec,
    durationSec,
    endSec: startSec + durationSec,
    sampleRate,
    bpm,
    seed,
    numSamples,
    wavBytes,
    chapters,
    cues,
  };
}

/** Episode 2 ("The City That Slept") DSP profile at episode timestamp `tSec`. */
function evaluateEp2Profile(plan, tSec) {
  const ch1End = plan.chapters[0]?.endSec ?? 55;
  const ch2End = plan.chapters[1]?.endSec ?? 110;
  const ch3End = plan.chapters[2]?.endSec ?? 165;
  const ch4End = plan.chapters[3]?.endSec ?? 230;
  const ch5End = plan.chapters[4]?.endSec ?? 290;
  const totalEnd = plan.manifestDurationSec;

  const masterEnv =
    smoothstep(0, 1.8, tSec) * (1 - smoothstep(totalEnd - 3.6, totalEnd - 0.08, tSec));

  if (tSec < ch1End) {
    const rise = smoothstep(0, 14, tSec);
    return {
      masterEnv,
      padGain: lerp(0.14, 0.31, rise),
      padCutoffHz: lerp(210, 1120, rise),
      bassGain: lerp(0.0, 0.19, smoothstep(14, 24, tSec)),
      clockGain: 0.0,
      arpGain: lerp(0.02, 0.09, smoothstep(12, 30, tSec)),
      airGain: lerp(0.025, 0.052, rise),
      doublingIndex: -1,
    };
  }
  if (tSec < ch2End) {
    return {
      masterEnv,
      padGain: 0.34,
      padCutoffHz: 1240,
      bassGain: 0.24,
      clockGain: 0.0,
      arpGain: 0.12,
      airGain: 0.055,
      doublingIndex: -1,
    };
  }
  // Ch 3: The board goes silent — hushed sleep-streak pulse
  if (tSec < ch3End) {
    const hush = smoothstep(ch2End, ch2End + 6, tSec);
    return {
      masterEnv,
      padGain: lerp(0.34, 0.28, hush),
      padCutoffHz: lerp(1240, 840, hush),
      bassGain: lerp(0.24, 0.12, hush),
      clockGain: lerp(0.0, 0.05, smoothstep(ch2End + 20, ch3End, tSec)),
      arpGain: lerp(0.12, 0.1, hush),
      airGain: 0.05,
      doublingIndex: -1,
    };
  }
  // Ch 4: Four days nobody woke — Day 95 quiet factory clockwork!
  if (tSec < ch4End) {
    const factoryIn = smoothstep(ch3End, ch3End + 6, tSec);
    return {
      masterEnv,
      padGain: 0.29,
      padCutoffHz: lerp(840, 1080, factoryIn),
      bassGain: lerp(0.12, 0.06, factoryIn),
      clockGain: lerp(0.06, 0.2, factoryIn),
      arpGain: lerp(0.11, 0.18, factoryIn),
      airGain: 0.044,
      doublingIndex: -1,
    };
  }
  // Ch 5: Ninety-nine percent machine — momentum into Day 100 handoff
  if (tSec < ch5End) {
    const ramp = smoothstep(ch4End, ch5End - 6, tSec);
    const handoff = 1 - smoothstep(ch5End - 5.5, ch5End - 1.2, tSec);
    return {
      masterEnv,
      padGain: lerp(0.31, 0.39, ramp) * (0.45 + 0.55 * handoff),
      padCutoffHz: lerp(1040, 1520, ramp) * (0.55 + 0.45 * handoff),
      bassGain: lerp(0.14, 0.21, ramp) * handoff,
      clockGain: lerp(0.16, 0.12, ramp),
      arpGain: 0.16 * handoff,
      airGain: 0.048,
      doublingIndex: -1,
    };
  }
  // Ch 6: 7-doubling Dawn sunrise climax (290..360s, zero Act I bass pulse!)
  const elapsed = tSec - ch5End;
  const climb = smoothstep(0, 56, elapsed);
  const doublingIndex = Math.min(6, Math.max(0, Math.floor(elapsed / 8)));
  const endClockFade = 1 - smoothstep(54, 62, elapsed);
  return {
    masterEnv,
    padGain: lerp(0.26, 0.44, climb),
    padCutoffHz: lerp(720, 1860, climb),
    bassGain: 0.0,
    clockGain: 0.13 * endClockFade,
    arpGain: lerp(0.1, 0.22, climb),
    airGain: lerp(0.045, 0.062, climb),
    doublingIndex,
  };
}

/** Episode 3 ("When the Machine Stops") twin-voice duet + reversal friction DSP profile. */
function evaluateEp3Profile(plan, tSec) {
  const ch1End = plan.chapters[0]?.endSec ?? 55;
  const ch2End = plan.chapters[1]?.endSec ?? 115;
  const ch3End = plan.chapters[2]?.endSec ?? 170;
  const ch4End = plan.chapters[3]?.endSec ?? 235;
  const ch5End = plan.chapters[4]?.endSec ?? 300;
  const totalEnd = plan.manifestDurationSec;

  const masterEnv =
    smoothstep(0, 1.8, tSec) * (1 - smoothstep(totalEnd - 3.6, totalEnd - 0.08, tSec));

  // Ch 1: Twin-civilization rhythmic stereo duet
  if (tSec < ch1End) {
    const rise = smoothstep(0, 12, tSec);
    return {
      masterEnv,
      primaryWeight: lerp(0.35, 0.88, rise),
      siblingWeight: lerp(0.35, 0.88, rise),
      padCutoffHz: lerp(260, 1180, rise),
      bassGain: lerp(0.0, 0.21, smoothstep(10, 20, tSec)),
      frictionGain: 0.0,
      primaryDetuneCents: 0,
      siblingAscent: 0,
      airGain: 0.048,
    };
  }
  // Ch 2: Seventy-three days ahead — Primary Left voice leads strongly
  if (tSec < ch2End) {
    return {
      masterEnv,
      primaryWeight: 1.05,
      siblingWeight: 0.68,
      padCutoffHz: 1280,
      bassGain: 0.25,
      frictionGain: 0.0,
      primaryDetuneCents: 0,
      siblingAscent: 0,
      airGain: 0.052,
    };
  }
  // Ch 3: Fifteen wakes, zero errors — crisp Nordic precision duet
  if (tSec < ch3End) {
    return {
      masterEnv,
      primaryWeight: 0.96,
      siblingWeight: 0.78,
      padCutoffHz: 1320,
      bassGain: 0.22,
      frictionGain: 0.0,
      primaryDetuneCents: 0,
      siblingAscent: 0,
      airGain: 0.04,
    };
  }
  // Ch 4: Inside the five rules — forensic calm + subtle tension
  if (tSec < ch4End) {
    const tension = smoothstep(ch3End + 10, ch4End, tSec);
    return {
      masterEnv,
      primaryWeight: lerp(0.92, 0.76, tension),
      siblingWeight: lerp(0.78, 0.86, tension),
      padCutoffHz: lerp(1120, 860, tension),
      bassGain: lerp(0.2, 0.11, tension),
      frictionGain: 0.0,
      primaryDetuneCents: lerp(0, -6, tension),
      siblingAscent: 0,
      airGain: 0.042,
    };
  }
  // Ch 5: Day 117 overtake -> Day 129 mechanical friction & primary decrescendo while sibling ascends
  if (tSec < ch5End) {
    const elapsed = tSec - ch4End; // 0..65s
    const overtake = smoothstep(16, 26, elapsed);
    const reversal = smoothstep(30, 58, elapsed);
    return {
      masterEnv,
      primaryWeight: lerp(0.8, 0.14, reversal),
      siblingWeight: lerp(0.84, 1.18, overtake),
      padCutoffHz: lerp(880, 1280, overtake),
      bassGain: 0.0, // Act II: Act I bass pulse dissolves
      frictionGain: smoothstep(28, 36, elapsed) * (1 - smoothstep(58, 65, elapsed)) * 0.2,
      primaryDetuneCents: lerp(-6, -44, reversal),
      siblingAscent: smoothstep(20, 65, elapsed),
      airGain: 0.048,
    };
  }
  // Ch 6: What survives when you leave — primary stopped; sibling Dawn harmony ascends to full stereo
  const elapsed = tSec - ch5End; // 0..60s
  const bloom = smoothstep(0, 44, elapsed);
  return {
    masterEnv,
    primaryWeight: 0.0,
    siblingWeight: lerp(1.05, 1.24, bloom),
    padCutoffHz: lerp(960, 1680, bloom),
    bassGain: 0.0,
    frictionGain: 0.0,
    primaryDetuneCents: 0,
    siblingAscent: 1.0,
    airGain: lerp(0.048, 0.06, bloom),
  };
}

/** Deterministic pure-Node render of Episode 2 or Episode 3 Dawn Dreamwave stereo audio. */
export function renderEpisode23Soundtrack(plan) {
  const { episodeNumber, sampleRate, numSamples, startSec, durationSec, bpm, seed } = plan;
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);

  const eighthSec = 60 / bpm / 2;
  const chordDurSec = eighthSec * 16;
  const invSr = 1 / sampleRate;
  const rng = createSeededRng(seed);

  // Stereo tape delay lines
  const delayLenL = Math.max(64, Math.round(eighthSec * 1.0 * sampleRate));
  const delayLenR = Math.max(64, Math.round(eighthSec * 1.5 * sampleRate));
  const delayBufL = new Float32Array(delayLenL);
  const delayBufR = new Float32Array(delayLenR);
  let dIdxL = 0;
  let dIdxR = 0;
  let dDampL = 0;
  let dDampR = 0;
  const dDampCoeff = clamp((TWO_PI * 1480) / sampleRate, 0.05, 0.45);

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

  const chapterStats = plan.chapters.map((ch) => ({
    index: ch.index,
    id: ch.id,
    title: ch.title,
    act: ch.act,
    samples: 0,
    sumSq: 0,
    bassSumSq: 0,
    clockSumSq: 0,
    frictionSumSq: 0,
    primarySumSq: 0,
    siblingSumSq: 0,
  }));

  const fadeIn = Math.min(0.15, durationSec * 0.1);
  const fadeOut = Math.min(0.35, durationSec * 0.15);
  const ep3OvertakeAt = (plan.chapters[4]?.startSec ?? 235) + 21;

  let peakAbs = 0;
  let totalSumSq = 0;

  for (let blockStart = 0; blockStart < numSamples; blockStart += BLOCK_SIZE) {
    const blockEnd = Math.min(numSamples, blockStart + BLOCK_SIZE);
    const midSec = startSec + (blockStart + (blockEnd - blockStart) * 0.5) * invSr;

    let activeStat = null;
    for (let c = 0; c < plan.chapters.length; c++) {
      const ch = plan.chapters[c];
      if (midSec >= ch.startSec && midSec < ch.endSec) {
        activeStat = chapterStats[c];
        break;
      }
    }

    if (episodeNumber === 2) {
      const prof = evaluateEp2Profile(plan, midSec);
      const chordIdx = Math.floor(midSec / chordDurSec);
      const chordFrac = (midSec / chordDurSec) - chordIdx;
      const chord =
        prof.doublingIndex >= 0
          ? EP2_DOUBLING_CHORDS[prof.doublingIndex]
          : EP2_SLEEP_CHORDS[chordIdx % EP2_SLEEP_CHORDS.length];
      const padFreqs = chord.padHz;
      const padBreath = 0.74 + 0.26 * Math.sin(Math.PI * chordFrac);
      const cutHz = clamp(
        prof.padCutoffHz * (1 + 0.14 * Math.sin(TWO_PI * 0.07 * midSec)),
        180,
        2600,
      );
      const padFCoeff = clamp(2 * Math.sin((Math.PI * cutHz) / sampleRate), 0.008, 0.55);
      const norm = 1 / Math.max(1, padFreqs.length * 1.15);

      for (let i = blockStart; i < blockEnd; i++) {
        const localSec = i * invSr;
        const tSec = startSec + localSec;
        const winEnv =
          smoothstep(0, fadeIn, localSec) * (1 - smoothstep(durationSec - fadeOut, durationSec, localSec));

        // Analog pad voices
        let dryL = 0;
        let dryR = 0;
        for (let v = 0; v < padFreqs.length; v++) {
          const f = padFreqs[v];
          phaseA[v] = (phaseA[v] + f * (1 - 0.003) * invSr) % 1;
          phaseB[v] = (phaseB[v] + f * (1 + 0.003) * invSr) % 1;
          const a = 0.58 * sampleTable(TABLES.warmSaw, phaseA[v]) + 0.42 * sampleTable(TABLES.triangle, phaseA[v]);
          const b = 0.55 * sampleTable(TABLES.triangle, phaseB[v]) + 0.45 * sampleTable(TABLES.sine, phaseB[v]);
          const pan = padFreqs.length > 1 ? ((v / (padFreqs.length - 1)) * 2 - 1) * 0.54 : 0;
          dryL += (a * (0.5 * (1 - pan)) + b * 0.35) * norm;
          dryR += (a * (0.5 * (1 + pan)) + b * 0.35) * norm;
        }
        const padL = svfLowpass(svfL, dryL, padFCoeff, 0.8) * prof.padGain * padBreath;
        const padR = svfLowpass(svfR, dryR, padFCoeff, 0.8) * prof.padGain * padBreath;

        // Muted sleep-streak bass pulse (0 in Ch 6 Act II)
        let bass = 0;
        if (prof.bassGain > 0.0005 && "bassHz" in chord) {
          const stepFloat = tSec / eighthSec;
          const stepIdx = Math.floor(stepFloat);
          const stepPos = (stepFloat - stepIdx) * eighthSec;
          const accent = stepIdx % 4 === 0 ? 1.0 : 0.7;
          const env = smoothstep(0, 0.014, stepPos) * Math.exp(-stepPos / (eighthSec * 0.42));
          const bCut = 115 + 270 * accent * Math.exp(-stepPos / (eighthSec * 0.3));
          const bF = clamp(2 * Math.sin((Math.PI * bCut) / sampleRate), 0.008, 0.32);
          bassPhase = (bassPhase + chord.bassHz * invSr) % 1;
          bass =
            (0.68 * svfLowpass(bassSvf, sampleTable(TABLES.warmSaw, bassPhase), bF, 0.88) +
              0.52 * sampleTable(TABLES.sine, bassPhase)) *
            env *
            prof.bassGain *
            accent;
        }

        // Day 95 quiet factory clockwork (interlocking half-beat precision escapement)
        let clock = 0;
        if (prof.clockGain > 0.001) {
          const tickPeriod = eighthSec * 2; // crisp 16th/quarter factory clockwork
          const tickNum = Math.floor(tSec / tickPeriod);
          const tickPos = tSec - tickNum * tickPeriod;
          if (tickPos >= 0 && tickPos < 0.05) {
            const basePitch = tickNum % 2 === 0 ? 920 : 760;
            const accent = tickNum % 4 === 0 ? 1.0 : 0.65;
            const env = smoothstep(0, 0.0025, tickPos) * Math.exp(-tickPos / 0.013);
            clock = Math.sin(TWO_PI * basePitch * Math.exp(-tickPos * 24) * tickPos) * env * prof.clockGain * accent * 0.46;
          }
        }

        // Shimmer / 7-doubling sunlit harmonic overtone chime
        let arpL = 0;
        let arpR = 0;
        if (prof.arpGain > 0.001) {
          const stepFloat = tSec / (eighthSec * 2);
          const stepIdx = Math.floor(stepFloat);
          const stepPos = (stepFloat - stepIdx) * (eighthSec * 2);
          const noteHz =
            prof.doublingIndex >= 0
              ? chord.peakHz * (stepIdx % 2 === 0 ? 1.0 : 0.75)
              : chord.arpHz[stepIdx % chord.arpHz.length];
          arpPhase = (arpPhase + noteHz * invSr) % 1;
          const env = smoothstep(0, 0.03, stepPos) * Math.exp(-stepPos / 0.45);
          const sig = sampleTable(TABLES.triangle, arpPhase) * env * prof.arpGain * 0.26;
          arpL = sig * (stepIdx % 2 === 0 ? 0.68 : 0.32);
          arpR = sig * (stepIdx % 2 === 0 ? 0.32 : 0.68);
        }

        // Coastal air
        airBrownL = (airBrownL + 0.028 * rng()) / 1.028;
        airBrownR = (airBrownR + 0.028 * rng()) / 1.028;
        airLpL += 0.055 * (airBrownL * 2.1 - airLpL);
        airLpR += 0.055 * (airBrownR * 2.1 - airLpR);
        const airL = airLpL * prof.airGain;
        const airR = airLpR * prof.airGain;

        // Stereo tape delay
        const sendL = padL * 0.5 + arpL * 0.9 + clock * 0.3;
        const sendR = padR * 0.5 + arpR * 0.9 + clock * 0.3;
        dDampL += dDampCoeff * (delayBufL[dIdxL] - dDampL);
        dDampR += dDampCoeff * (delayBufR[dIdxR] - dDampR);
        delayBufL[dIdxL] = sendL + dDampR * 0.32;
        delayBufR[dIdxR] = sendR + dDampL * 0.3;
        dIdxL = (dIdxL + 1) % delayLenL;
        dIdxR = (dIdxR + 1) % delayLenR;

        const env = prof.masterEnv * winEnv;
        const outL = Math.tanh((padL + bass + clock * 0.85 + arpL + airL + dDampL * 0.27) * env * 1.18) * 0.89;
        const outR = Math.tanh((padR + bass + clock * 1.0 + arpR + airR + dDampR * 0.25) * env * 1.18) * 0.89;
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
        }
      }
    } else {
      // Episode 3 ("When the Machine Stops"): Twin-civilization stereo duet + Day 129 friction decrescendo
      const prof = evaluateEp3Profile(plan, midSec);
      const chordIdx = Math.floor(midSec / chordDurSec);
      const duetChord = EP3_DUET_CHORDS[chordIdx % EP3_DUET_CHORDS.length];
      const siblingAscentChord =
        EP3_SIBLING_DAWN_ASCENT[Math.min(3, Math.floor(prof.siblingAscent * 3.99))];
      const cutHz = clamp(
        prof.padCutoffHz * (1 + 0.12 * Math.sin(TWO_PI * 0.08 * midSec)),
        200,
        2400,
      );
      const padFCoeff = clamp(2 * Math.sin((Math.PI * cutHz) / sampleRate), 0.008, 0.55);
      const detuneRatio = Math.pow(2, prof.primaryDetuneCents / 1200);

      for (let i = blockStart; i < blockEnd; i++) {
        const localSec = i * invSr;
        const tSec = startSec + localSec;
        const winEnv =
          smoothstep(0, fadeIn, localSec) * (1 - smoothstep(durationSec - fadeOut, durationSec, localSec));

        // Primary Left voice (neon-solo-01-b) — detunes & fades during Day 129 reversal
        let primarySig = 0;
        if (prof.primaryWeight > 0.001) {
          const pNorm = 1 / duetChord.primaryHz.length;
          for (let v = 0; v < duetChord.primaryHz.length; v++) {
            const f = duetChord.primaryHz[v] * detuneRatio;
            phaseA[v] = (phaseA[v] + f * invSr) % 1;
            primarySig +=
              (0.62 * sampleTable(TABLES.warmSaw, phaseA[v]) +
                0.38 * sampleTable(TABLES.triangle, phaseA[v])) *
              pNorm;
          }
          primarySig = svfLowpass(svfL, primarySig, padFCoeff, 0.82) * 0.31 * prof.primaryWeight;
        }

        // Sibling Right voice (sol-solo-01-b) — rises steadily & widens into Dawn harmony in Ch 6
        const sFreqs = prof.siblingAscent > 0.25 ? siblingAscentChord : duetChord.siblingHz;
        const sNorm = 1 / sFreqs.length;
        let siblingSig = 0;
        for (let v = 0; v < sFreqs.length; v++) {
          const f = sFreqs[v];
          phaseB[v] = (phaseB[v] + f * invSr) % 1;
          siblingSig +=
            (0.55 * sampleTable(TABLES.triangle, phaseB[v]) +
              0.45 * sampleTable(TABLES.sine, phaseB[v])) *
            sNorm;
        }
        siblingSig = svfLowpass(svfR, siblingSig, padFCoeff, 0.78) * 0.31 * prof.siblingWeight;

        // Twin rhythmic bass duet in Act I (dissolves cleanly in Act II!)
        let bass = 0;
        if (prof.bassGain > 0.0005) {
          const stepFloat = tSec / eighthSec;
          const stepIdx = Math.floor(stepFloat);
          const stepPos = (stepFloat - stepIdx) * eighthSec;
          const accent = stepIdx % 4 === 0 ? 1.0 : 0.72;
          const env = smoothstep(0, 0.014, stepPos) * Math.exp(-stepPos / (eighthSec * 0.4));
          const bCut = 120 + 300 * accent * Math.exp(-stepPos / (eighthSec * 0.3));
          const bF = clamp(2 * Math.sin((Math.PI * bCut) / sampleRate), 0.008, 0.34);
          bassPhase = (bassPhase + duetChord.bassHz * invSr) % 1;
          bass =
            (0.7 * svfLowpass(bassSvf, sampleTable(TABLES.warmSaw, bassPhase), bF, 0.86) +
              0.5 * sampleTable(TABLES.sine, bassPhase)) *
            env *
            prof.bassGain *
            accent;
        }

        // Day 129 mechanical friction: irregular damped metallic stutter & gritty gear drag on Left channel
        let friction = 0;
        if (prof.frictionGain > 0.001) {
          const stutterPeriod = eighthSec * 1.5;
          const idx = Math.floor(tSec / stutterPeriod);
          const pos = tSec - idx * stutterPeriod;
          if (pos >= 0 && pos < 0.095) {
            const env = smoothstep(0, 0.004, pos) * Math.exp(-pos / 0.028);
            const f1 = 192 - 38 * (idx % 3);
            const f2 = f1 * 1.414; // inharmonic tritone gear rub
            friction =
              (0.55 * Math.sin(TWO_PI * f1 * pos) +
                0.35 * Math.sin(TWO_PI * f2 * pos) +
                0.25 * rng()) *
              env *
              prof.frictionGain *
              0.68;
          }
        }

        // Day 117 sibling overtake chime (rising luminous fifth on Right channel)
        let cueR = 0;
        const ovDt = tSec - ep3OvertakeAt;
        if (ovDt >= 0 && ovDt < 2.8) {
          const env = smoothstep(0, 0.02, ovDt) * Math.exp(-ovDt / 1.05);
          cueR = (0.55 * Math.sin(TWO_PI * 440.0 * ovDt) + 0.45 * Math.sin(TWO_PI * 659.25 * ovDt)) * env * 0.14;
        }

        // Coastal air
        airBrownL = (airBrownL + 0.028 * rng()) / 1.028;
        airBrownR = (airBrownR + 0.028 * rng()) / 1.028;
        airLpL += 0.055 * (airBrownL * 2.1 - airLpL);
        airLpR += 0.055 * (airBrownR * 2.1 - airLpR);
        const airL = airLpL * prof.airGain;
        const airR = airLpR * prof.airGain;

        // Stereo blend: Primary leans Left, Sibling leans Right (widening to full stereo in Ch 6)
        const siblingCenterMix = prof.primaryWeight <= 0.001 ? 0.5 : 0.25;
        const dryL = primarySig * 0.78 + siblingSig * siblingCenterMix + bass + friction + airL;
        const dryR = primarySig * 0.22 + siblingSig * (1 - siblingCenterMix * 0.45) + bass + cueR + airR;

        // Stereo tape delay
        dDampL += dDampCoeff * (delayBufL[dIdxL] - dDampL);
        dDampR += dDampCoeff * (delayBufR[dIdxR] - dDampR);
        delayBufL[dIdxL] = (primarySig * 0.45 + siblingSig * 0.35) + dDampR * 0.32;
        delayBufR[dIdxR] = (siblingSig * 0.55 + cueR * 0.8) + dDampL * 0.3;
        dIdxL = (dIdxL + 1) % delayLenL;
        dIdxR = (dIdxR + 1) % delayLenR;

        const env = prof.masterEnv * winEnv;
        const outL = Math.tanh((dryL + dDampL * 0.26) * env * 1.16) * 0.89;
        const outR = Math.tanh((dryR + dDampR * 0.28) * env * 1.16) * 0.89;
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
          activeStat.frictionSumSq += friction * friction * env * env;
          activeStat.primarySumSq += primarySig * primarySig * env * env;
          activeStat.siblingSumSq += siblingSig * siblingSig * env * env;
        }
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
      frictionRms: s.samples > 0 ? Math.sqrt(s.frictionSumSq / s.samples) : 0,
      primaryRms: s.samples > 0 ? Math.sqrt(s.primarySumSq / s.samples) : 0,
      siblingRms: s.samples > 0 ? Math.sqrt(s.siblingSumSq / s.samples) : 0,
    })),
    plan,
  };
}

/** CLI runner for Episode 2 & Episode 3 soundtrack synthesis. */
export function runCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    printHelp();
    return { exitCode: 0 };
  }

  const defaultManifestPath = path.join(
    VIEWER_ROOT,
    "public",
    "episodes",
    `ep${opts.episodeNumber}.json`,
  );
  const manifestPath = opts.manifestPath
    ? path.resolve(VIEWER_ROOT, opts.manifestPath)
    : defaultManifestPath;

  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    : FALLBACK_MANIFESTS[opts.episodeNumber];

  const plan = buildEpisode23Plan(opts.episodeNumber, manifest, opts);
  const outPath = path.resolve(
    VIEWER_ROOT,
    opts.outPath || path.join("renders", `${plan.episodeId}-soundtrack.wav`),
  );

  if (opts.dryRun) {
    const mb = (plan.wavBytes / (1024 * 1024)).toFixed(2);
    console.log(`[soundtrack-ep${plan.episodeNumber}] DRY RUN — ${plan.episodeId} ("${plan.title}")`);
    console.log(
      `[soundtrack-ep${plan.episodeNumber}] Window: ${plan.startSec.toFixed(1)}s -> ${plan.endSec.toFixed(1)}s (${plan.durationSec.toFixed(1)}s) @ ${plan.sampleRate} Hz stereo 16-bit PCM (${plan.wavBytes.toLocaleString()} bytes / ${mb} MiB)`,
    );
    console.log(`[soundtrack-ep${plan.episodeNumber}] Tempo: ${plan.bpm} BPM · Seed: 0x${plan.seed.toString(16)}`);
    for (const ch of plan.chapters) {
      console.log(`  Ch ${ch.index} [${ch.startSec}..${ch.endSec}s] Act ${ch.act} · ${ch.title} -> ${ch.musicalRole}`);
    }
    for (const cue of plan.cues) {
      console.log(`  Cue @ ${cue.atSec.toFixed(1)}s · ${cue.kind}: ${cue.label}`);
    }
    console.log(`[soundtrack-ep${plan.episodeNumber}] Output path: ${outPath}`);
    return { exitCode: 0, plan, outPath };
  }

  const t0 = Date.now();
  const rendered = renderEpisode23Soundtrack(plan);
  const wavBytes = encodeStereoWavPcm16(rendered.left, rendered.right, rendered.sampleRate);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, wavBytes);
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);

  console.log(
    `[soundtrack-ep${plan.episodeNumber}] Rendered ${plan.durationSec.toFixed(1)}s stereo WAV (${wavBytes.length.toLocaleString()} bytes) -> ${outPath} in ${elapsedSec}s (peak=${rendered.peakAbs.toFixed(3)}, rms=${rendered.rmsDb.toFixed(1)} dBFS)`,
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
    console.error(`[soundtrack-ep23] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
