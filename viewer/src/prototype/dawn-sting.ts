/**
 * Project ERiDU — Procedural Dreamwave Twilight-Dawn Synth Sting (Web Audio Module)
 *
 * Mood-only original synthesis ("nostalgia for a civilization that hasn't happened yet" —
 * warm analog synthwave cinema feel; zero melodic, harmonic-hook, or sample quotation):
 *   - 0 -> P1 Flash: stereo-detuned analog foundation pad (±6/±10 cents) into a creamy
 *     low-pass sweep (160 Hz -> 2,150 Hz) + silkier band-passed seeded coastal-air riser
 *   - P2 -> P3: warm nostalgic chord progression (Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9) voiced
 *     with detuned saw/triangle pairs through a breathing low-pass filter and dual-tap
 *     warm stereo tape delay
 *   - Driving yet muted 84 BPM 8th-note analog bass pulse + whisper-quiet dawn shimmer notes
 *   - Master DynamicsCompressorNode limiter at -1 dBTP
 *
 * Pure deterministic OfflineAudioContext WAV export for `render-video.mjs --audio procedural`.
 */

export interface DawnStingOptions {
  /** Time offset in seconds when the P1 flash peaks (default 0.58s). */
  flashSec?: number;
  /** Total duration in seconds (default 8.5s for standalone sting; video duration for cinema). */
  durationSec?: number;
  /** Tempo in BPM (default 84 BPM). */
  bpm?: number;
  /** Overall linear gain scale (default 1.0, clamped 0..1.5). */
  gain?: number;
}

interface StingChord {
  readonly bassHz: number;
  readonly padHz: readonly number[];
  readonly shimmerHz: readonly number[];
}

/** Original nostalgic dreamwave progression in D minor-9 / F major color. */
const DAWN_PROGRESSION: readonly StingChord[] = [
  {
    // Dm9
    bassHz: 73.42,
    padHz: [146.83, 220.0, 261.63, 329.63, 349.23],
    shimmerHz: [440.0, 659.25, 523.25, 587.33],
  },
  {
    // Bbmaj9
    bassHz: 58.27,
    padHz: [116.54, 174.61, 220.0, 261.63, 293.66],
    shimmerHz: [349.23, 523.25, 587.33, 440.0],
  },
  {
    // Fmaj7
    bassHz: 87.31,
    padHz: [174.61, 261.63, 329.63, 440.0],
    shimmerHz: [523.25, 659.25, 587.33, 440.0],
  },
  {
    // C6/9
    bassHz: 65.41,
    padHz: [130.81, 196.0, 220.0, 293.66, 329.63],
    shimmerHz: [392.0, 587.33, 659.25, 523.25],
  },
];

/** Safely route a node through a StereoPannerNode when supported by the AudioContext. */
function connectPanned(
  ctx: BaseAudioContext,
  source: AudioNode,
  dest: AudioNode,
  pan: number,
  atTime: number,
): void {
  if (typeof ctx.createStereoPanner === "function") {
    try {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), atTime);
      source.connect(panner);
      panner.connect(dest);
      return;
    } catch {
      /* fall through to direct connection */
    }
  }
  source.connect(dest);
}

/** Deterministic Mulberry32 PRNG stereo noise buffer so offline procedural audio is bit-reproducible. */
export function makeSeededNoiseBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  seed = 0x51a7e2,
): AudioBuffer {
  const sr = ctx.sampleRate || 48000;
  const len = Math.max(1, Math.floor(sr * Math.max(0.05, durationSec)));
  const buf = ctx.createBuffer(2, len, sr);
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) out[i] = next();
  }
  return buf;
}

/** Build a warm dual-tap analog tape echo bus (zero external impulse responses). */
function createWarmTapeDelay(
  ctx: BaseAudioContext,
  dest: AudioNode,
  startTime: number,
  eighthSec: number,
): AudioNode {
  const send = ctx.createGain();
  send.gain.setValueAtTime(1.0, startTime);

  if (typeof ctx.createDelay !== "function") {
    return send;
  }

  try {
    const leftDelay = ctx.createDelay(2.0);
    const rightDelay = ctx.createDelay(2.0);
    leftDelay.delayTime.setValueAtTime(Math.min(1.5, Math.max(0.12, eighthSec * 1.0)), startTime);
    rightDelay.delayTime.setValueAtTime(Math.min(1.5, Math.max(0.18, eighthSec * 1.5)), startTime);

    const dampL = ctx.createBiquadFilter();
    dampL.type = "lowpass";
    dampL.frequency.setValueAtTime(1450, startTime);
    dampL.Q.setValueAtTime(0.65, startTime);

    const dampR = ctx.createBiquadFilter();
    dampR.type = "lowpass";
    dampR.frequency.setValueAtTime(1320, startTime);
    dampR.Q.setValueAtTime(0.65, startTime);

    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.setValueAtTime(0.32, startTime);
    fbR.gain.setValueAtTime(0.30, startTime);

    const wetL = ctx.createGain();
    const wetR = ctx.createGain();
    wetL.gain.setValueAtTime(0.24, startTime);
    wetR.gain.setValueAtTime(0.22, startTime);

    // Cross-coupled warm ping-pong echo
    send.connect(leftDelay);
    send.connect(rightDelay);

    leftDelay.connect(dampL);
    dampL.connect(fbL);
    fbL.connect(rightDelay);
    dampL.connect(wetL);
    connectPanned(ctx, wetL, dest, -0.58, startTime);

    rightDelay.connect(dampR);
    dampR.connect(fbR);
    fbR.connect(leftDelay);
    dampR.connect(wetR);
    connectPanned(ctx, wetR, dest, 0.58, startTime);
  } catch {
    /* keep send silent/no-op if delay unavailable */
  }
  return send;
}

/** Schedule the original nostalgic dreamwave twilight-dawn synth sting on any AudioContext or OfflineAudioContext. */
export function scheduleDawnSting(
  ctx: BaseAudioContext,
  destination: AudioNode,
  startTime: number,
  opts: DawnStingOptions = {},
): void {
  const bpm = Math.max(60, Math.min(130, opts.bpm ?? 84));
  const eighth = 60 / bpm / 2; // ~0.3571s at 84 BPM
  const barSec = eighth * 8; // ~2.857s per bar
  const totalDur = Math.max(2.0, Number.isFinite(opts.durationSec) ? opts.durationSec! : 8.5);
  const flashAt = Math.min(totalDur * 0.35, Math.max(0.22, opts.flashSec ?? 0.58));
  const releaseTail = Math.min(2.2, totalDur * 0.28);
  const pulseEnd = Math.max(flashAt + eighth * 4, totalDur - releaseTail);
  const gainScale = Math.max(0, Math.min(1.5, opts.gain ?? 1.0));
  if (gainScale <= 0.0001) return;

  // Master -1 dBTP limiter
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-2.0, startTime);
  limiter.knee.setValueAtTime(4, startTime);
  limiter.ratio.setValueAtTime(16, startTime);
  limiter.attack.setValueAtTime(0.003, startTime);
  limiter.release.setValueAtTime(0.14, startTime);

  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(0.86 * gainScale, startTime);
  limiter.connect(outGain);
  outGain.connect(destination);

  const delaySend = createWarmTapeDelay(ctx, limiter, startTime, eighth);

  // 1. Pre-dawn -> P1 warm analog foundation swell (D2 + A2 detuned pairs, 160 Hz -> 2,150 Hz)
  const swellFilter = ctx.createBiquadFilter();
  swellFilter.type = "lowpass";
  swellFilter.Q.setValueAtTime(1.5, startTime);
  swellFilter.frequency.setValueAtTime(160, startTime);
  swellFilter.frequency.exponentialRampToValueAtTime(2150, startTime + flashAt + 0.16);
  swellFilter.frequency.exponentialRampToValueAtTime(520, startTime + totalDur);

  const swellGain = ctx.createGain();
  swellGain.gain.setValueAtTime(0.0001, startTime);
  swellGain.gain.exponentialRampToValueAtTime(0.115, startTime + flashAt);
  swellGain.gain.setValueAtTime(0.095, startTime + pulseEnd);
  swellGain.gain.exponentialRampToValueAtTime(0.0001, startTime + totalDur);

  swellFilter.connect(swellGain);
  swellGain.connect(limiter);
  swellGain.connect(delaySend);

  const swellVoices: ReadonlyArray<{ freq: number; detune: number; type: OscillatorType; pan: number }> = [
    { freq: 73.42, detune: -6.5, type: "sawtooth", pan: -0.35 },
    { freq: 73.42, detune: 6.5, type: "sawtooth", pan: 0.35 },
    { freq: 110.0, detune: -9.5, type: "triangle", pan: -0.22 },
    { freq: 110.0, detune: 9.5, type: "triangle", pan: 0.22 },
  ];
  for (const voice of swellVoices) {
    const osc = ctx.createOscillator();
    osc.type = voice.type;
    osc.frequency.setValueAtTime(voice.freq, startTime);
    osc.detune.setValueAtTime(voice.detune, startTime);
    connectPanned(ctx, osc, swellFilter, voice.pan, startTime);
    osc.start(startTime);
    osc.stop(startTime + totalDur + 0.05);
  }

  // 2. Band-passed seeded coastal-air noise riser peaking on the P1 sunrise flash
  const riserStart = Math.max(startTime, startTime + flashAt - 0.62);
  const riserEnd = Math.min(startTime + totalDur, startTime + flashAt + 0.32);
  if (riserEnd > riserStart + 0.05) {
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = makeSeededNoiseBuffer(ctx, riserEnd - riserStart + 0.12);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.setValueAtTime(1.9, riserStart);
    bp.frequency.setValueAtTime(280, riserStart);
    bp.frequency.exponentialRampToValueAtTime(2800, Math.max(riserStart + 0.02, startTime + flashAt));
    const riserGain = ctx.createGain();
    riserGain.gain.setValueAtTime(0.0001, riserStart);
    riserGain.gain.exponentialRampToValueAtTime(0.11, Math.max(riserStart + 0.02, startTime + flashAt));
    riserGain.gain.exponentialRampToValueAtTime(0.0001, riserEnd);
    noiseSrc.connect(bp);
    bp.connect(riserGain);
    riserGain.connect(limiter);
    riserGain.connect(delaySend);
    noiseSrc.start(riserStart);
    noiseSrc.stop(riserEnd + 0.02);
  }

  // 3. P2 -> P3 Lush analog dreamwave chord progression (changes every 1 or 2 bars cleanly)
  const padStart = startTime + flashAt;
  const chordStepSec = totalDur <= 10.5 ? barSec * 1.25 : barSec * 2;
  const numChords = Math.max(1, Math.ceil((pulseEnd - padStart) / chordStepSec));

  for (let c = 0; c < numChords; c++) {
    const chord = DAWN_PROGRESSION[c % DAWN_PROGRESSION.length]!;
    const chordStart = padStart + c * chordStepSec;
    if (chordStart >= startTime + totalDur - 0.25) break;
    const isLast = c === numChords - 1;
    const chordEnd = isLast
      ? startTime + totalDur
      : Math.min(startTime + totalDur, chordStart + chordStepSec + 0.85);
    const chordDur = Math.max(0.4, chordEnd - chordStart);
    const attackEnd = Math.min(chordEnd - 0.15, chordStart + Math.min(0.65, chordDur * 0.28));
    const releaseStart = Math.max(attackEnd + 0.05, isLast ? Math.min(chordEnd - 0.15, startTime + pulseEnd) : chordEnd - 0.85);

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.Q.setValueAtTime(1.05, chordStart);
    padFilter.frequency.setValueAtTime(460, chordStart);
    padFilter.frequency.exponentialRampToValueAtTime(1820, Math.min(chordEnd - 0.05, chordStart + Math.min(1.5, chordDur * 0.45)));
    padFilter.frequency.exponentialRampToValueAtTime(540, chordEnd);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, chordStart);
    padGain.gain.linearRampToValueAtTime(0.088, attackEnd);
    padGain.gain.setValueAtTime(0.078, releaseStart);
    padGain.gain.exponentialRampToValueAtTime(0.0001, chordEnd);

    padFilter.connect(padGain);
    padGain.connect(limiter);
    padGain.connect(delaySend);

    chord.padHz.forEach((freq, idx) => {
      const pan = chord.padHz.length > 1 ? ((idx / (chord.padHz.length - 1)) * 2 - 1) * 0.55 : 0;
      for (const layer of [
        { type: "sawtooth" as OscillatorType, detune: (idx - 2) * 3.2 - 5.5 },
        { type: "triangle" as OscillatorType, detune: (idx - 2) * 2.4 + 5.5 },
      ]) {
        const osc = ctx.createOscillator();
        osc.type = layer.type;
        osc.frequency.setValueAtTime(freq, chordStart);
        osc.detune.setValueAtTime(layer.detune, chordStart);
        connectPanned(ctx, osc, padFilter, pan, chordStart);
        osc.start(chordStart);
        osc.stop(chordEnd + 0.05);
      }
    });

    // 4. Whisper-quiet dawn shimmer notes floating into the stereo tape delay
    chord.shimmerHz.forEach((freq, idx) => {
      const noteT = chordStart + (idx + 0.5) * (eighth * 2.0);
      if (noteT >= releaseStart - 0.1) return;
      const noteEnd = Math.min(startTime + totalDur, noteT + 1.45);
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, noteT);
      const nf = ctx.createBiquadFilter();
      nf.type = "lowpass";
      nf.frequency.setValueAtTime(1950, noteT);
      nf.frequency.exponentialRampToValueAtTime(680, noteEnd);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, noteT);
      ng.gain.linearRampToValueAtTime(0.026, noteT + 0.035);
      ng.gain.exponentialRampToValueAtTime(0.0001, noteEnd);
      osc.connect(nf);
      nf.connect(ng);
      connectPanned(ctx, ng, delaySend, idx % 2 === 0 ? -0.45 : 0.45, noteT);
      connectPanned(ctx, ng, limiter, idx % 2 === 0 ? -0.35 : 0.35, noteT);
      osc.start(noteT);
      osc.stop(noteEnd + 0.03);
    });
  }

  // 5. Warm muted 8th-note analog bass pulse aligned to the chord progression
  const numSteps = Math.max(8, Math.floor((pulseEnd - padStart) / eighth));
  for (let i = 0; i < numSteps; i++) {
    const stepT = padStart + i * eighth;
    if (stepT >= startTime + totalDur - 0.18) break;
    const chordIdx = Math.floor((stepT - padStart) / chordStepSec) % DAWN_PROGRESSION.length;
    const bassFreq = DAWN_PROGRESSION[chordIdx]!.bassHz;
    const accent = i % 4 === 0 ? 1.0 : i % 2 === 0 ? 0.82 : 0.68;

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(bassFreq, stepT);

    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(bassFreq, stepT);

    const bf = ctx.createBiquadFilter();
    bf.type = "lowpass";
    bf.Q.setValueAtTime(1.1, stepT);
    bf.frequency.setValueAtTime(420 * accent, stepT);
    bf.frequency.exponentialRampToValueAtTime(115, stepT + eighth * 0.86);

    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, stepT);
    bg.gain.linearRampToValueAtTime(0.115 * accent, stepT + 0.014);
    bg.gain.exponentialRampToValueAtTime(0.0001, stepT + eighth * 0.92);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, stepT);
    subGain.gain.linearRampToValueAtTime(0.075 * accent, stepT + 0.016);
    subGain.gain.exponentialRampToValueAtTime(0.0001, stepT + eighth * 0.92);

    osc.connect(bf);
    bf.connect(bg);
    bg.connect(limiter);

    sub.connect(subGain);
    subGain.connect(limiter);

    osc.start(stepT);
    osc.stop(stepT + eighth);
    sub.start(stepT);
    sub.stop(stepT + eighth);
  }
}

/** Encode an AudioBuffer to a 16-bit PCM stereo RIFF WAV Uint8Array. */
function encodeWavPcm16(buf: AudioBuffer): Uint8Array {
  const numCh = Math.min(2, buf.numberOfChannels);
  const sampleRate = buf.sampleRate;
  const numSamples = buf.length;
  const dataBytes = numSamples * numCh * 2;
  const out = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(out);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  v.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, numCh, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * numCh * 2, true);
  v.setUint16(32, numCh * 2, true);
  v.setUint16(34, 16, true);
  writeStr(36, "data");
  v.setUint32(40, dataBytes, true);
  const channels = Array.from({ length: numCh }, (_, c) => buf.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let c = 0; c < numCh; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c]![i] ?? 0));
      v.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(out);
}

/** Deterministic offline render of the twilight-dawn synth sting to base64 WAV for `render-video.mjs --audio procedural`. */
export async function renderProceduralStingWavBase64(
  durationSec: number,
  opts: DawnStingOptions = {},
): Promise<string> {
  const OfflineCtor =
    typeof window !== "undefined"
      ? (window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext)
      : typeof globalThis !== "undefined"
        ? (globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext
        : undefined;
  if (!OfflineCtor) {
    throw new Error("OfflineAudioContext is unavailable in this environment.");
  }
  const sampleRate = 48000;
  const safeDur = Math.max(1.0, Number.isFinite(durationSec) ? durationSec : 10.0);
  const ctx = new OfflineCtor(2, Math.round(safeDur * sampleRate), sampleRate);
  scheduleDawnSting(ctx, ctx.destination, 0, { ...opts, durationSec: safeDur });
  const rendered = await ctx.startRendering();
  const wavBytes = encodeWavPcm16(rendered);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < wavBytes.length; i += chunk) {
    bin += String.fromCharCode(...wavBytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
