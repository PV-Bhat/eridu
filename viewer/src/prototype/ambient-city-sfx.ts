import { coast, cityEvent } from "./audio/city-events";
import { getSharedMixer } from "./soundscape";
import { makeSeededNoiseBuffer } from "./dawn-sting";
import {
  resolveSoundscapeAtmosphere,
  type SoundscapeAtmosphereId,
  type SoundscapeAtmospherePreset,
} from "./soundscape";

export type CoastalAmbienceAct = "act1" | "act2";
export type CoastalAmbienceZone =
  | "default"
  | "city_core"
  | "residential"
  | "farmland"
  | "harbor"
  | "fountain"
  | "monument";

export interface CoastalAmbienceParams {
  readonly act: CoastalAmbienceAct;
  readonly atmosphere: SoundscapeAtmosphereId;
  /** Active awake / working population count (e.g. 0..200). */
  readonly activePopulation: number;
  /** Camera altitude above sea level in world units (e.g. 10..900). */
  readonly cameraAltitude: number;
  /** Master ambience volume in 0..1. */
  readonly volume: number;
  readonly muted: boolean;
  /** Optional contextual urban/coastal acoustic zone. */
  readonly zone?: CoastalAmbienceZone;
}

export interface CoastalAmbienceMix {
  readonly masterGain: number;
  readonly seaGain: number;
  readonly surfFoamGain: number;
  readonly seaCutoffHz: number;
  readonly breezeGain: number;
  readonly breezeCutoffHz: number;
  readonly bustleGain: number;
  readonly bustleCutoffHz: number;
  readonly creakGain: number;
}

export interface CoastalAmbienceSnapshot extends CoastalAmbienceParams {
  readonly disposed: boolean;
  readonly mix: CoastalAmbienceMix;
}

export interface CoastalAmbienceOptions {
  initialAct?: CoastalAmbienceAct;
  initialAtmosphere?: SoundscapeAtmospherePreset | string;
  initialPopulation?: number;
  initialCameraAltitude?: number;
  initialVolume?: number;
  creakIntervalMs?: number;
  audioContextFactory?: () => AudioContext | null;
}

export interface CoastalAmbienceController {
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  setVolume(volume: number): void;
  getVolume(): number;
  setAct(act: CoastalAmbienceAct): void;
  getAct(): CoastalAmbienceAct;
  setAtmosphere(preset: SoundscapeAtmospherePreset | string): void;
  getAtmosphere(): SoundscapeAtmosphereId;
  setPopulation(activePopulation: number): void;
  getPopulation(): number;
  setCameraAltitude(altitude: number): void;
  getCameraAltitude(): number;
  updateScene(
    params: Partial<{
      act: CoastalAmbienceAct;
      atmosphere: SoundscapeAtmospherePreset | string;
      activePopulation: number;
      cameraAltitude: number;
      zone: CoastalAmbienceZone;
    }>,
  ): void;
  triggerQuayCreak(): void;
  getState(): Readonly<CoastalAmbienceSnapshot>;
  subscribe(listener: (state: Readonly<CoastalAmbienceSnapshot>) => void): () => void;
  dispose(): void;
}

interface CoastalAtmosphereProfile {
  readonly seaScale: number;
  readonly breezeScale: number;
  readonly breezeCutoffHz: number;
  readonly seaCutoffHz: number;
}

const COASTAL_ATMO_PROFILES: Readonly<Record<SoundscapeAtmosphereId, CoastalAtmosphereProfile>> = {
  dawn_rise: {
    seaScale: 1.04,
    breezeScale: 1.0,
    breezeCutoffHz: 560,
    seaCutoffHz: 270,
  },
  mediterranean_noon: {
    seaScale: 1.08,
    breezeScale: 0.94,
    breezeCutoffHz: 680,
    seaCutoffHz: 320,
  },
  golden_harbor: {
    seaScale: 1.0,
    breezeScale: 1.0,
    breezeCutoffHz: 590,
    seaCutoffHz: 290,
  },
  nordic_crisp: {
    seaScale: 0.92,
    breezeScale: 1.16,
    breezeCutoffHz: 760,
    seaCutoffHz: 310,
  },
  synthwave_dawn: {
    seaScale: 0.98,
    breezeScale: 1.06,
    breezeCutoffHz: 510,
    seaCutoffHz: 245,
  },
};

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

const ZONE_MODIFIERS: Readonly<
  Record<CoastalAmbienceZone, { sea: number; breeze: number; bustle: number; creak: number }>
> = {
  default: { sea: 1.0, breeze: 1.0, bustle: 1.0, creak: 1.0 },
  city_core: { sea: 0.72, breeze: 0.85, bustle: 1.25, creak: 0.5 },
  residential: { sea: 0.85, breeze: 1.05, bustle: 0.58, creak: 0.6 },
  farmland: { sea: 0.68, breeze: 1.22, bustle: 0.28, creak: 0.3 },
  harbor: { sea: 1.28, breeze: 1.08, bustle: 0.92, creak: 1.35 },
  fountain: { sea: 0.78, breeze: 0.95, bustle: 0.7, creak: 0.25 },
  monument: { sea: 0.82, breeze: 1.12, bustle: 0.62, creak: 0.35 },
};

/**
 * Pure deterministic acoustic mix law mapping coastal world state (act, atmosphere,
 * active population, camera altitude, volume, muted, optional spatial zone) to Web Audio gains & filter cutoffs.
 */
export function computeCoastalAmbienceMix(params: CoastalAmbienceParams): CoastalAmbienceMix {
  const atmo = COASTAL_ATMO_PROFILES[params.atmosphere] ?? COASTAL_ATMO_PROFILES.golden_harbor;
  const zoneMod = ZONE_MODIFIERS[params.zone ?? "default"] ?? ZONE_MODIFIERS.default;
  const vol = clamp(params.volume, 0, 1);
  const alt = clamp(params.cameraAltitude, 0, 1200);
  const pop = Math.max(0, Number.isFinite(params.activePopulation) ? params.activePopulation : 0);

  // Smooth altitude proximity factors (0 = seafront/street, 1 = high macro sky)
  const highAltFactor = clamp((alt - 60) / 560, 0, 1);
  const nearShoreFactor = 1 - clamp((alt - 40) / 380, 0, 1);
  const nearCityFactor = 1 - clamp((alt - 35) / 420, 0, 1);

  // Soft population saturation curve: hamlet (pop=3) ~0.18, metropolis (pop=20) ~0.63, grand port (pop=100) ~0.95
  const popFactor = pop <= 0 ? 0 : 1 - Math.exp(-pop / 20);

  const isAct2Quiet = params.act === "act2";

  if (params.muted || vol <= 0.0001) {
    return {
      masterGain: 0.0001,
      seaGain: 0.0001,
      surfFoamGain: 0.0001,
      seaCutoffHz: atmo.seaCutoffHz,
      breezeGain: 0.0001,
      breezeCutoffHz: atmo.breezeCutoffHz,
      bustleGain: 0.0001,
      bustleCutoffHz: 480,
      creakGain: 0,
    };
  }

  // Sea swell persists gently at all altitudes, strongest near coast; slightly hushed in Act II
  const seaGain =
    (0.055 + 0.095 * nearShoreFactor) * atmo.seaScale * zoneMod.sea * (isAct2Quiet ? 0.82 : 1.0);

  // Shoreline surf foam is prominent near the beach/quay and fades smoothly at overview altitude
  const surfFoamGain =
    0.048 * nearShoreFactor * atmo.seaScale * zoneMod.sea * (isAct2Quiet ? 0.72 : 1.0);

  // Harbor breeze opens softly with altitude and becomes the calm coastal bed in Act II
  const breezeGain =
    (0.036 + 0.058 * highAltFactor) * atmo.breezeScale * zoneMod.breeze * (isAct2Quiet ? 1.08 : 1.0);

  // City bustle scales with active population & proximity, fading completely to silence in Act II
  const bustleGain = isAct2Quiet
    ? 0.0001
    : Math.max(0.0001, 0.092 * popFactor * nearCityFactor * zoneMod.bustle);

  // Wooden quay / hull creaks are audible near the harbor/seafront, quieter in Act II
  const creakGain =
    nearShoreFactor > 0.15
      ? 0.068 * nearShoreFactor * zoneMod.creak * (isAct2Quiet ? 0.45 : 1.0)
      : 0;

  return {
    masterGain: Math.max(0.0001, vol * 0.68),
    seaGain: Math.max(0.0001, seaGain),
    surfFoamGain: Math.max(0.0001, surfFoamGain),
    seaCutoffHz: clamp(atmo.seaCutoffHz * (0.72 + 0.45 * nearShoreFactor), 150, 520),
    breezeGain: Math.max(0.0001, breezeGain),
    breezeCutoffHz: clamp(atmo.breezeCutoffHz * (0.88 + 0.32 * highAltFactor), 340, 1100),
    bustleGain,
    bustleCutoffHz: clamp(420 + 260 * nearCityFactor, 320, 760),
    creakGain,
  };
}

type AudioContextCtor = typeof AudioContext;

function getDefaultAudioContextCtor(): AudioContextCtor | null {
  try {
    if (typeof window !== "undefined") {
      const w = window as unknown as {
        AudioContext?: AudioContextCtor;
        webkitAudioContext?: AudioContextCtor;
      };
      if (w.AudioContext) return w.AudioContext;
      if (w.webkitAudioContext) return w.webkitAudioContext;
    }
    if (typeof globalThis !== "undefined") {
      const g = globalThis as unknown as {
        AudioContext?: AudioContextCtor;
        webkitAudioContext?: AudioContextCtor;
      };
      if (g.AudioContext) return g.AudioContext;
      if (g.webkitAudioContext) return g.webkitAudioContext;
    }
    return null;
  } catch {
    return null;
  }
}

function isTabHidden(): boolean {
  try {
    return typeof document !== "undefined" && document.hidden === true;
  } catch {
    return false;
  }
}

function rampLinear(param: AudioParam, target: number, now: number, fadeSec: number): void {
  try {
    const safeFade = Math.max(0.01, fadeSec);
    if (typeof param.cancelScheduledValues === "function") {
      param.cancelScheduledValues(now);
    }
    const cur = Number.isFinite(param.value) ? param.value : target;
    param.setValueAtTime(cur, now);
    param.linearRampToValueAtTime(target, now + safeFade);
  } catch {
    /* ignore */
  }
}

function rampExponential(param: AudioParam, target: number, now: number, fadeSec: number): void {
  try {
    const safeFade = Math.max(0.01, fadeSec);
    const safeTarget = Math.max(0.0001, target);
    if (typeof param.cancelScheduledValues === "function") {
      param.cancelScheduledValues(now);
    }
    const cur = Math.max(0.0001, Number.isFinite(param.value) ? param.value : safeTarget);
    param.setValueAtTime(cur, now);
    param.exponentialRampToValueAtTime(safeTarget, now + safeFade);
  } catch {
    /* ignore */
  }
}

/** Generate a seamless crossfaded pink/brown noise loop buffer from seeded noise. */
function createLoopingColoredBuffer(
  ctx: AudioContext,
  durationSec: number,
  seed: number,
  smoothing: number,
): AudioBuffer | null {
  try {
    const raw = makeSeededNoiseBuffer(ctx, durationSec, seed);
    const sr = raw.sampleRate || 48000;
    const len = raw.length;
    const buf = ctx.createBuffer(2, len, sr);

    for (let ch = 0; ch < 2; ch++) {
      const src = raw.getChannelData(ch);
      const dst = buf.getChannelData(ch);
      let acc = 0;
      const alpha = clamp(smoothing, 0.005, 0.35);
      const norm = 1 / Math.sqrt(alpha);
      for (let i = 0; i < len; i++) {
        acc = (acc + alpha * (src[i] ?? 0)) / (1 + alpha);
        dst[i] = clamp(acc * norm * 0.42, -0.95, 0.95);
      }
      // Equal-power raised-cosine crossfade across 0.85s so loop boundaries are inaudible
      const fade = Math.min(Math.floor(sr * 0.85), Math.floor(len / 4));
      for (let i = 0; i < fade; i++) {
        const theta = (i / fade) * Math.PI * 0.5;
        const tailIdx = len - fade + i;
        dst[tailIdx] = (dst[tailIdx] ?? 0) * Math.cos(theta) + (dst[i] ?? 0) * Math.sin(theta);
      }
    }
    return buf;
  } catch {
    return null;
  }
}

interface CoastalGraph {
  readonly ctx: AudioContext;
  readonly masterGain: GainNode;
  readonly seaSource: AudioBufferSourceNode;
  readonly seaFilter: BiquadFilterNode;
  readonly seaLfo: OscillatorNode;
  readonly seaLfoGain: GainNode;
  readonly seaGain: GainNode;
  readonly foamFilter: BiquadFilterNode;
  readonly foamLfo: OscillatorNode;
  readonly foamLfoGain: GainNode;
  readonly foamGain: GainNode;
  readonly breezeSource: AudioBufferSourceNode;
  readonly breezeFilter: BiquadFilterNode;
  readonly breezeLfo: OscillatorNode;
  readonly breezeLfoGain: GainNode;
  readonly breezeGain: GainNode;
  readonly bustleSource: AudioBufferSourceNode;
  readonly bustleFilterLow: BiquadFilterNode;
  readonly bustleFilterMid: BiquadFilterNode;
  readonly bustleLfo: OscillatorNode;
  readonly bustleLfoGain: GainNode;
  readonly bustleGain: GainNode;
  readonly creakBus: GainNode;
}

class ProceduralCoastalAmbience implements CoastalAmbienceController {
  private act: CoastalAmbienceAct;
  private atmosphere: SoundscapeAtmosphereId;
  private zone: CoastalAmbienceZone = "default";
  private activePopulation: number;
  private cameraAltitude: number;
  private volume: number;
  private muted = true; // Strictly muted by default.
  private disposed = false;

  private readonly fixedCreakIntervalMs: number | null;
  private readonly audioContextFactory?: () => AudioContext | null;
  private graph: CoastalGraph | null = null;
  private creakTimer: ReturnType<typeof setTimeout> | null = null;
  private creakStep = 0;
  private listeners = new Set<(state: Readonly<CoastalAmbienceSnapshot>) => void>();
  private visibilityBound = false;

  private readonly onVisibilityChange = () => {
    this.syncMix(0.5);
    this.syncCreakTimer();
  };

  constructor(options: CoastalAmbienceOptions = {}) {
    this.act = options.initialAct === "act2" ? "act2" : "act1";
    this.atmosphere = resolveSoundscapeAtmosphere(options.initialAtmosphere);
    this.activePopulation = Math.max(0, options.initialPopulation ?? 20);
    this.cameraAltitude = clamp(options.initialCameraAltitude ?? 180, 0, 1200);
    this.volume = clamp(options.initialVolume ?? 0.64, 0, 1);
    this.fixedCreakIntervalMs =
      options.creakIntervalMs !== undefined ? clamp(options.creakIntervalMs, 1000, 30000) : null;
    this.audioContextFactory = options.audioContextFactory;
  }

  private createContext(): AudioContext | null {
    if (this.audioContextFactory) {
      try {
        return this.audioContextFactory();
      } catch {
        return null;
      }
    }
    const Ctor = getDefaultAudioContextCtor();
    if (!Ctor) return null;
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }

  private ensureVisibilityListener(): void {
    if (this.visibilityBound || typeof document === "undefined") return;
    try {
      document.addEventListener("visibilitychange", this.onVisibilityChange);
      this.visibilityBound = true;
    } catch {
      /* ignore */
    }
  }

  private ensureGraph(): CoastalGraph | null {
    if (this.disposed) return null;
    if (this.graph) {
      if (this.graph.ctx.state === "suspended") {
        try {
          void this.graph.ctx.resume?.().catch?.(() => {});
        } catch {
          /* ignore */
        }
      }
      return this.graph;
    }

    const ctx = this.createContext();
    if (!ctx) return null;

    try {
      const now = ctx.currentTime;
      // Prime/incommensurate >8s buffers prevent perceptible periodic swell artifacts
      const seaBuf = createLoopingColoredBuffer(ctx, 8.3, 0x20c0a5, 0.028);
      const airBuf = createLoopingColoredBuffer(ctx, 9.7, 0x71b3e2, 0.085);
      const bustleBuf = createLoopingColoredBuffer(ctx, 11.1, 0x93d14f, 0.14);
      if (!seaBuf || !airBuf || !bustleBuf) return null;

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, now);


      // 1. Sea swell + shoreline surf foam
      const seaSource = ctx.createBufferSource();
      seaSource.buffer = seaBuf;
      seaSource.loop = true;

      const seaFilter = ctx.createBiquadFilter();
      seaFilter.type = "lowpass";
      seaFilter.frequency.setValueAtTime(280, now);
      seaFilter.Q.setValueAtTime(0.7, now);

      const seaLfo = ctx.createOscillator();
      seaLfo.type = "sine";
      seaLfo.frequency.setValueAtTime(0.09, now); // ~11s coastal swell
      const seaLfoGain = ctx.createGain();
      seaLfoGain.gain.setValueAtTime(95, now);
      seaLfo.connect(seaLfoGain);
      seaLfoGain.connect(seaFilter.frequency);

      const seaGain = ctx.createGain();
      seaGain.gain.setValueAtTime(0.0001, now);
      seaSource.connect(seaFilter);
      seaFilter.connect(seaGain);
      seaGain.connect(masterGain);

      // Parallel surf foam band-pass
      const foamFilter = ctx.createBiquadFilter();
      foamFilter.type = "bandpass";
      foamFilter.frequency.setValueAtTime(760, now);
      foamFilter.Q.setValueAtTime(0.85, now);

      const foamLfo = ctx.createOscillator();
      foamLfo.type = "sine";
      foamLfo.frequency.setValueAtTime(0.18, now); // ~5.5s shoreline foam wave
      const foamLfoGain = ctx.createGain();
      foamLfoGain.gain.setValueAtTime(0.022, now);

      const foamGain = ctx.createGain();
      foamGain.gain.setValueAtTime(0.0001, now);
      foamLfo.connect(foamLfoGain);
      foamLfoGain.connect(foamGain.gain);

      seaSource.connect(foamFilter);
      foamFilter.connect(foamGain);
      foamGain.connect(masterGain);

      // 2. Warm harbor breeze
      const breezeSource = ctx.createBufferSource();
      breezeSource.buffer = airBuf;
      breezeSource.loop = true;

      const breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = "bandpass";
      breezeFilter.frequency.setValueAtTime(580, now);
      breezeFilter.Q.setValueAtTime(0.9, now);

      const breezeLfo = ctx.createOscillator();
      breezeLfo.type = "sine";
      breezeLfo.frequency.setValueAtTime(0.065, now); // ~15s warm gust
      const breezeLfoGain = ctx.createGain();
      breezeLfoGain.gain.setValueAtTime(140, now);
      breezeLfo.connect(breezeLfoGain);
      breezeLfoGain.connect(breezeFilter.frequency);

      const breezeGain = ctx.createGain();
      breezeGain.gain.setValueAtTime(0.0001, now);
      breezeSource.connect(breezeFilter);
      breezeFilter.connect(breezeGain);
      breezeGain.connect(masterGain);

      // 3. Soft city bustle (warm low-mid market/workshop hum, silent in Act II)
      const bustleSource = ctx.createBufferSource();
      bustleSource.buffer = bustleBuf;
      bustleSource.loop = true;

      const bustleFilterLow = ctx.createBiquadFilter();
      bustleFilterLow.type = "bandpass";
      bustleFilterLow.frequency.setValueAtTime(380, now);
      bustleFilterLow.Q.setValueAtTime(1.1, now);

      const bustleFilterMid = ctx.createBiquadFilter();
      bustleFilterMid.type = "lowpass";
      bustleFilterMid.frequency.setValueAtTime(620, now);
      bustleFilterMid.Q.setValueAtTime(0.7, now);

      const bustleLfo = ctx.createOscillator();
      bustleLfo.type = "sine";
      bustleLfo.frequency.setValueAtTime(0.32, now);
      const bustleLfoGain = ctx.createGain();
      bustleLfoGain.gain.setValueAtTime(65, now);
      bustleLfo.connect(bustleLfoGain);
      bustleLfoGain.connect(bustleFilterLow.frequency);

      const bustleGain = ctx.createGain();
      bustleGain.gain.setValueAtTime(0.0001, now);

      bustleSource.connect(bustleFilterLow);
      bustleFilterLow.connect(bustleFilterMid);
      bustleFilterMid.connect(bustleGain);
      bustleGain.connect(masterGain);

      // 4. Subtle wooden quay / hull creak bus
      const creakBus = ctx.createGain();
      creakBus.gain.setValueAtTime(1.0, now);
      creakBus.connect(masterGain);

      // Standalone renderers supply a context. Bound the three texture grains
      // to one short opening gesture even if the source buffers are very short.
      const envelope = ctx.createGain();
      masterGain.connect(envelope);
      envelope.connect(ctx.destination);
      envelope.gain.setValueAtTime(0,now);
      envelope.gain.linearRampToValueAtTime(.42,now+.62);
      envelope.gain.linearRampToValueAtTime(0,now+2.35);
      seaSource.start(now);
      seaLfo.start(now);
      foamLfo.start(now);
      breezeSource.start(now);
      breezeLfo.start(now);
      bustleSource.start(now);
      bustleLfo.start(now);
      for (const grain of [seaSource,breezeSource,bustleSource,seaLfo,foamLfo,breezeLfo,bustleLfo]) {
        grain.stop(now+2.4);
      }

      this.graph = {
        ctx,
        masterGain,
        seaSource,
        seaFilter,
        seaLfo,
        seaLfoGain,
        seaGain,
        foamFilter,
        foamLfo,
        foamLfoGain,
        foamGain,
        breezeSource,
        breezeFilter,
        breezeLfo,
        breezeLfoGain,
        breezeGain,
        bustleSource,
        bustleFilterLow,
        bustleFilterMid,
        bustleLfo,
        bustleLfoGain,
        bustleGain,
        creakBus,
      };

      this.ensureVisibilityListener();
      if (ctx.state === "suspended") {
        void ctx.resume?.().catch?.(() => {});
      }
      this.syncMix(0.15);
      return this.graph;
    } catch {
      return null;
    }
  }

  private currentParams(): CoastalAmbienceParams {
    return {
      act: this.act,
      atmosphere: this.atmosphere,
      activePopulation: this.activePopulation,
      cameraAltitude: this.cameraAltitude,
      volume: this.volume,
      muted: this.muted || this.disposed || isTabHidden(),
      zone: this.zone,
    };
  }

  private syncMix(fadeSec: number): void {
    const mix = computeCoastalAmbienceMix(this.currentParams());
    if (!this.audioContextFactory) {
      coast.enabled = true;
      if (!this.disposed) this.ensureVisibilityListener();
      coast.water = mix.masterGain * (mix.seaGain + mix.surfFoamGain) * 2;
      coast.creak = mix.masterGain * mix.creakGain * 3;
      coast.market = mix.masterGain * mix.bustleGain * 2;
      return;
    }
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;

    rampLinear(g.masterGain.gain, mix.masterGain, now, Math.min(fadeSec, 0.5));
    rampLinear(g.seaGain.gain, mix.seaGain, now, fadeSec);
    rampLinear(g.foamGain.gain, mix.surfFoamGain, now, fadeSec);
    rampExponential(g.seaFilter.frequency, mix.seaCutoffHz, now, fadeSec);
    rampLinear(g.breezeGain.gain, mix.breezeGain, now, fadeSec);
    rampExponential(g.breezeFilter.frequency, mix.breezeCutoffHz, now, fadeSec);
    rampLinear(g.bustleGain.gain, mix.bustleGain, now, fadeSec);
    rampExponential(g.bustleFilterMid.frequency, mix.bustleCutoffHz, now, fadeSec);
  }

  private syncCreakTimer(): void {
    const shouldRun = this.fixedCreakIntervalMs !== null && !this.muted && !this.disposed && !isTabHidden() && this.graph !== null;
    if (!shouldRun) {
      if (this.creakTimer !== null) {
        clearTimeout(this.creakTimer);
        this.creakTimer = null;
      }
      return;
    }
    if (this.creakTimer !== null) return;
    // Explicit standalone preview only. Live coastal events use the city gate.
    const nextDelayMs = this.fixedCreakIntervalMs!;
    this.creakTimer = setTimeout(() => {
      this.creakTimer = null;
      this.triggerQuayCreak();
    }, nextDelayMs);
  }

  private notify(): void {
    const snapshot = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(snapshot);
      } catch {
        /* ignore subscriber errors */
      }
    }
  }

  setMuted(muted: boolean): void {
    if (this.disposed) return;
    const next = Boolean(muted);
    if (this.muted === next) return;
    this.muted = next;
    if (!this.audioContextFactory) {
      this.syncMix(.15);
    } else if (!next) {
      const g = this.ensureGraph();
      if (g) {
        this.syncMix(0.65);
        this.syncCreakTimer();
      }
    } else {
      this.syncMix(0.3);
      this.syncCreakTimer();
    }
    this.notify();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(volume: number): void {
    if (this.disposed) return;
    const clamped = clamp(volume, 0, 1);
    if (this.volume === clamped) return;
    this.volume = clamped;
    this.syncMix(0.2);
    this.notify();
  }

  getVolume(): number {
    return this.volume;
  }

  setAct(act: CoastalAmbienceAct): void {
    if (this.disposed) return;
    if (act !== "act1" && act !== "act2") return;
    if (this.act === act) return;
    this.act = act;
    if (!this.disposed) {
      // Smooth 2.4s fade into quiet coastal breeze when entering Act II ("the minds go quiet")
      this.syncMix(act === "act2" ? 2.4 : 1.4);
    }
    this.notify();
  }

  getAct(): CoastalAmbienceAct {
    return this.act;
  }

  setAtmosphere(preset: SoundscapeAtmospherePreset | string): void {
    if (this.disposed) return;
    const resolved = resolveSoundscapeAtmosphere(preset);
    if (this.atmosphere === resolved) return;
    this.atmosphere = resolved;
    this.syncMix(1.2);
    this.notify();
  }

  getAtmosphere(): SoundscapeAtmosphereId {
    return this.atmosphere;
  }

  setPopulation(activePopulation: number): void {
    if (this.disposed) return;
    const safe = Math.max(0, Number.isFinite(activePopulation) ? activePopulation : 0);
    if (this.activePopulation === safe) return;
    this.activePopulation = safe;
    this.syncMix(0.8);
    this.notify();
  }

  getPopulation(): number {
    return this.activePopulation;
  }

  setCameraAltitude(altitude: number): void {
    if (this.disposed) return;
    const safe = clamp(altitude, 0, 1200);
    if (Math.abs(this.cameraAltitude - safe) < 0.25) return;
    this.cameraAltitude = safe;
    this.syncMix(0.45);
    this.notify();
  }

  getCameraAltitude(): number {
    return this.cameraAltitude;
  }

  updateScene(
    params: Partial<{
      act: CoastalAmbienceAct;
      atmosphere: SoundscapeAtmospherePreset | string;
      activePopulation: number;
      cameraAltitude: number;
      zone: CoastalAmbienceZone;
    }>,
  ): void {
    if (this.disposed) return;
    let changed = false;
    let fadeSec = 0.6;
    if (params.act && (params.act === "act1" || params.act === "act2") && params.act !== this.act) {
      this.act = params.act;
      fadeSec = params.act === "act2" ? 2.4 : 1.4;
      changed = true;
    }
    if (params.atmosphere !== undefined) {
      const resolved = resolveSoundscapeAtmosphere(params.atmosphere);
      if (resolved !== this.atmosphere) {
        this.atmosphere = resolved;
        changed = true;
      }
    }
    if (params.activePopulation !== undefined) {
      const safePop = Math.max(0, Number.isFinite(params.activePopulation) ? params.activePopulation : 0);
      if (safePop !== this.activePopulation) {
        this.activePopulation = safePop;
        changed = true;
      }
    }
    if (params.cameraAltitude !== undefined) {
      const safeAlt = clamp(params.cameraAltitude, 0, 1200);
      if (Math.abs(safeAlt - this.cameraAltitude) >= 0.25) {
        this.cameraAltitude = safeAlt;
        changed = true;
      }
    }
    if (params.zone !== undefined && params.zone !== this.zone) {
      this.zone = params.zone;
      changed = true;
    }
    if (changed) {
      this.syncMix(fadeSec);
      this.notify();
    }
  }

  /** Synthesize a single subtle wooden quay / hull creak when near the waterfront. */
  triggerQuayCreak(): void {
    if (!this.audioContextFactory) {
      const m = getSharedMixer();
      if (m && !this.muted && !this.disposed) cityEvent(m,[{role:"rigging",gain:coast.creak,pan:.24}]);
      return;
    }
    if (this.muted || this.disposed || isTabHidden()) return;
    const g = this.ensureGraph();
    if (!g) return;
    const mix = computeCoastalAmbienceMix(this.currentParams());
    if (mix.creakGain <= 0.001) return;

    try {
      const { ctx, creakBus } = g;
      const t = ctx.currentTime + 0.02;
      const pitchSeeds = [132, 118, 146, 124];
      const baseHz = pitchSeeds[this.creakStep % pitchSeeds.length]!;
      this.creakStep++;
      const dur = 0.52;

      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(baseHz, t);
      osc.frequency.exponentialRampToValueAtTime(baseHz * 0.72, t + dur);

      const woodBody = ctx.createBiquadFilter();
      woodBody.type = "bandpass";
      woodBody.frequency.setValueAtTime(280, t);
      woodBody.Q.setValueAtTime(3.6, t);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(mix.creakGain, t + 0.14);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(woodBody);
      woodBody.connect(env);
      env.connect(creakBus);

      osc.start(t);
      osc.stop(t + dur + 0.04);
    } catch {
      /* ignore */
    }
  }

  getState(): Readonly<CoastalAmbienceSnapshot> {
    const params: CoastalAmbienceParams = {
      act: this.act,
      atmosphere: this.atmosphere,
      activePopulation: this.activePopulation,
      cameraAltitude: this.cameraAltitude,
      volume: this.volume,
      muted: this.muted,
    };
    return {
      ...params,
      disposed: this.disposed,
      mix: computeCoastalAmbienceMix(params),
    };
  }

  subscribe(listener: (state: Readonly<CoastalAmbienceSnapshot>) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.muted = true;
    this.listeners.clear();
    if (!this.audioContextFactory) this.syncMix(0);

    if (this.creakTimer !== null) {
      clearTimeout(this.creakTimer);
      this.creakTimer = null;
    }

    if (this.visibilityBound && typeof document !== "undefined") {
      try {
        document.removeEventListener("visibilitychange", this.onVisibilityChange);
      } catch {
        /* ignore */
      }
      this.visibilityBound = false;
    }

    const g = this.graph;
    this.graph = null;
    if (g) {
      const stoppables = [
        g.seaSource,
        g.seaLfo,
        g.foamLfo,
        g.breezeSource,
        g.breezeLfo,
        g.bustleSource,
        g.bustleLfo,
      ];
      for (const s of stoppables) {
        try {
          s.stop();
        } catch {
          /* ignore */
        }
      }
      const nodes: AudioNode[] = [
        g.seaSource,
        g.seaFilter,
        g.seaLfo,
        g.seaLfoGain,
        g.seaGain,
        g.foamFilter,
        g.foamLfo,
        g.foamLfoGain,
        g.foamGain,
        g.breezeSource,
        g.breezeFilter,
        g.breezeLfo,
        g.breezeLfoGain,
        g.breezeGain,
        g.bustleSource,
        g.bustleFilterLow,
        g.bustleFilterMid,
        g.bustleLfo,
        g.bustleLfoGain,
        g.bustleGain,
        g.creakBus,
        g.masterGain,
      ];
      for (const node of nodes) {
        try {
          node.disconnect();
        } catch {
          /* ignore */
        }
      }
      try {
        void g.ctx.close?.().catch?.(() => {});
      } catch {
        /* ignore */
      }
    }
  }
}

/** Factory for a fresh, strictly muted-by-default coastal ambience SFX engine. */
export function createCoastalAmbienceSfx(
  options: CoastalAmbienceOptions = {},
): CoastalAmbienceController {
  return new ProceduralCoastalAmbience(options);
}

/** Shared muted-by-default coastal ambience singleton for Project ERiDU. */
export const coastalAmbienceSfx: CoastalAmbienceController = createCoastalAmbienceSfx();
