/**
 * Project ERiDU — Procedural Twilight-Dawn Synth Sting (Lazy Web Audio Module, <= 3 KB)
 *
 * Mood-only original synthesis (zero melodic, harmonic-hook, or sample quotation):
 *   - 0 -> P1 Flash: two detuned sawtooth oscillators (±7 cents) into a low-pass filter
 *     sweeping 180 Hz -> 2,400 Hz, swelling from silence to -18 dBFS
 *   - P1 Peak: 600ms band-passed seeded noise riser peaking on the sunrise flash
 *   - P2 -> P3: wide original D-minor-9 twilight pad + 8th-note 86 BPM analog bass pulse
 *     for 2 bars (extending cleanly across longer cinema renders), followed by a 2s release
 *   - Master DynamicsCompressorNode limiter at -1 dBTP
 *
 * Pure deterministic OfflineAudioContext WAV export for `render-video.mjs --audio procedural`.
 */

export interface DawnStingOptions {
  /** Time offset in seconds when the P1 flash peaks (default 0.58s). */
  flashSec?: number;
  /** Total duration in seconds (default 8.5s for standalone sting; video duration for cinema). */
  durationSec?: number;
  /** Tempo in BPM (default 86 BPM). */
  bpm?: number;
}

/** Deterministic Mulberry32 PRNG so offline procedural audio is bit-reproducible. */
function makeSeededNoiseBuffer(ctx: BaseAudioContext, durationSec: number, seed = 0x51a7e2): AudioBuffer {
  const sr = ctx.sampleRate || 48000;
  const len = Math.max(1, Math.floor(sr * durationSec));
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

/** Schedule the original 86 BPM twilight-dawn synth sting on any AudioContext or OfflineAudioContext. */
export function scheduleDawnSting(
  ctx: BaseAudioContext,
  destination: AudioNode,
  startTime: number,
  opts: DawnStingOptions = {},
): void {
  const bpm = opts.bpm ?? 86;
  const eighth = 60 / bpm / 2; // 0.348837s at 86 BPM
  const flashAt = Math.max(0.25, opts.flashSec ?? 0.58);
  const totalDur = Math.max(4.0, opts.durationSec ?? 8.5);
  const releaseTail = Math.min(2.0, totalDur * 0.25);
  const pulseEnd = Math.max(flashAt + eighth * 16, totalDur - releaseTail);

  // Master -1 dBTP limiter
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-1.5, startTime);
  limiter.knee.setValueAtTime(2, startTime);
  limiter.ratio.setValueAtTime(18, startTime);
  limiter.attack.setValueAtTime(0.002, startTime);
  limiter.release.setValueAtTime(0.12, startTime);
  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(0.88, startTime); // ~ -1.1 dBFS ceiling
  limiter.connect(outGain);
  outGain.connect(destination);

  // 1. Pre-dawn -> P1 detuned sawtooth swell (±7 cents, 180 Hz -> 2.4 kHz, -inf -> -18 dBFS)
  const swellFilter = ctx.createBiquadFilter();
  swellFilter.type = "lowpass";
  swellFilter.Q.setValueAtTime(2.2, startTime);
  swellFilter.frequency.setValueAtTime(180, startTime);
  swellFilter.frequency.exponentialRampToValueAtTime(2400, startTime + flashAt + 0.12);
  swellFilter.frequency.exponentialRampToValueAtTime(680, startTime + totalDur);

  const swellGain = ctx.createGain();
  swellGain.gain.setValueAtTime(0.0001, startTime);
  swellGain.gain.exponentialRampToValueAtTime(0.126, startTime + flashAt); // -18 dBFS
  swellGain.gain.setValueAtTime(0.11, startTime + pulseEnd);
  swellGain.gain.exponentialRampToValueAtTime(0.0001, startTime + totalDur);

  swellFilter.connect(swellGain);
  swellGain.connect(limiter);

  for (const detune of [-7, 7]) {
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(73.42, startTime); // D2 anchor
    osc.detune.setValueAtTime(detune, startTime);
    osc.connect(swellFilter);
    osc.start(startTime);
    osc.stop(startTime + totalDur + 0.05);
  }

  // 2. 600ms band-passed noise riser peaking exactly on the P1 flash
  const riserStart = Math.max(startTime, startTime + flashAt - 0.6);
  const riserEnd = startTime + flashAt + 0.25;
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = makeSeededNoiseBuffer(ctx, riserEnd - riserStart + 0.1);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.setValueAtTime(2.8, riserStart);
  bp.frequency.setValueAtTime(320, riserStart);
  bp.frequency.exponentialRampToValueAtTime(3400, startTime + flashAt);
  const riserGain = ctx.createGain();
  riserGain.gain.setValueAtTime(0.0001, riserStart);
  riserGain.gain.exponentialRampToValueAtTime(0.14, startTime + flashAt);
  riserGain.gain.exponentialRampToValueAtTime(0.0001, riserEnd);
  noiseSrc.connect(bp);
  bp.connect(riserGain);
  riserGain.connect(limiter);
  noiseSrc.start(riserStart);
  noiseSrc.stop(riserEnd + 0.02);

  // 3. P2 -> P3 Wide original D-minor-9 pad chord (D2, A2, E3, F3, C4)
  const padStart = startTime + flashAt;
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.frequency.setValueAtTime(520, padStart);
  padFilter.frequency.exponentialRampToValueAtTime(1950, padStart + 1.4);
  padFilter.frequency.exponentialRampToValueAtTime(620, startTime + totalDur);
  const padGain = ctx.createGain();
  padGain.gain.setValueAtTime(0.0001, padStart);
  padGain.gain.linearRampToValueAtTime(0.11, padStart + 0.45);
  padGain.gain.setValueAtTime(0.095, startTime + pulseEnd);
  padGain.gain.exponentialRampToValueAtTime(0.0001, startTime + totalDur);
  padFilter.connect(padGain);
  padGain.connect(limiter);

  const chordFreqs = [146.83, 220.0, 261.63, 329.63, 349.23]; // D3, A3, C4, E4, F4 (Dm9)
  chordFreqs.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    osc.type = idx % 2 === 0 ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(freq, padStart);
    osc.detune.setValueAtTime((idx - 2) * 3.5, padStart);
    osc.connect(padFilter);
    osc.start(padStart);
    osc.stop(startTime + totalDur + 0.05);
  });

  // 4. 86 BPM 8th-note driving analog bass pulse (2+ bars aligned to beat grid)
  const bassNotes = [73.42, 73.42, 73.42, 73.42, 65.41, 65.41, 69.30, 82.41]; // D2 -> C2 -> C#2 -> E2 original progression
  const numSteps = Math.max(16, Math.floor((pulseEnd - padStart) / eighth));
  for (let i = 0; i < numSteps; i++) {
    const stepT = padStart + i * eighth;
    if (stepT >= startTime + totalDur - 0.15) break;
    const freq = bassNotes[Math.floor(i / 4) % bassNotes.length]!;
    const accent = i % 4 === 0 ? 1.0 : 0.72;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, stepT);
    const bf = ctx.createBiquadFilter();
    bf.type = "lowpass";
    bf.frequency.setValueAtTime(540 * accent, stepT);
    bf.frequency.exponentialRampToValueAtTime(140, stepT + eighth * 0.85);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, stepT);
    bg.gain.linearRampToValueAtTime(0.14 * accent, stepT + 0.012);
    bg.gain.exponentialRampToValueAtTime(0.0001, stepT + eighth * 0.9);
    osc.connect(bf);
    bf.connect(bg);
    bg.connect(limiter);
    osc.start(stepT);
    osc.stop(stepT + eighth);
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
