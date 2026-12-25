import { makeMixer, protectOutput, readMix, saveMix, type Mixer, type Channel } from "./audio/audio-mixer";
import { cityEvent, coast, fadeCity, playSample, releaseCity, timing } from "./audio/city-events";
import { foley, type Lens, type Direction, type ClickKind } from "./audio/documentary-sfx";
import {
  makeSeededNoiseBuffer,
  scheduleDawnSting,
  type DawnStingOptions,
} from "./dawn-sting";

export const SOUNDSCAPE_MODES = ["arrival", "home", "act1", "act2", "episode"] as const;
export type SoundscapeMode = (typeof SOUNDSCAPE_MODES)[number];

export const SOUNDSCAPE_CUES = ["dawn", "chapter", "monument", "shutoff"] as const;
export type SoundscapeCueKind = (typeof SOUNDSCAPE_CUES)[number];

export type EpisodeWorldBedScene = "off" | "dawn" | "settlement" | "street" | "sea_only";

export const SOUNDSCAPE_ATMOSPHERE_IDS = [
  "dawn_rise",
  "mediterranean_noon",
  "golden_harbor",
  "nordic_crisp",
  "synthwave_dawn",
] as const;
export type SoundscapeAtmosphereId = (typeof SOUNDSCAPE_ATMOSPHERE_IDS)[number];

/** Silent legacy aliases so existing `?sky=` links and older presets resolve seamlessly. */
export const SOUNDSCAPE_ATMOSPHERE_ALIASES = {
  dawn_eridu: "dawn_rise",
  mediterranean: "mediterranean_noon",
  golden_hour: "golden_harbor",
  synthwave_dusk: "synthwave_dawn",
  cyber_dusk: "synthwave_dawn",
} as const satisfies Record<string, SoundscapeAtmosphereId>;

export type SoundscapeAtmospherePreset =
  | SoundscapeAtmosphereId
  | keyof typeof SOUNDSCAPE_ATMOSPHERE_ALIASES;

export type SoundMilestoneKind =
  | "castle"
  | "monument"
  | "trade"
  | "policy"
  | "crisis"
  | "wealth"
  | "rank_change";

export interface SoundscapeStateSnapshot {
  readonly mode: SoundscapeMode;
  readonly atmosphere: SoundscapeAtmosphereId;
  readonly muted: boolean;
  readonly volume: number;
  readonly ambientActive: boolean;
  readonly disposed: boolean;
}

export interface EriduSoundscapeOptions {
  /** Initial musical mode (default "home"). */
  initialMode?: SoundscapeMode;
  /** Initial atmosphere preset (default "golden_harbor"). */
  initialAtmosphere?: SoundscapeAtmospherePreset | string;
  /** Initial master volume in 0..1 (default 0.72). */
  initialVolume?: number;
  /** Tempo in BPM for the dreamwave chord & pulse grid (default 84). */
  bpm?: number;
  /** Lookahead scheduler interval in ms (default 120). */
  schedulerIntervalMs?: number;
  /** Optional custom AudioContext factory (for tests or shared audio graphs). */
  audioContextFactory?: () => AudioContext | null;
}

export interface EriduSoundscape {
  setMode(mode: SoundscapeMode): void;
  getMode(): SoundscapeMode;
  setAtmosphere(preset: SoundscapeAtmospherePreset | string): void;
  getAtmosphere(): SoundscapeAtmosphereId;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  setVolume(volume: number): void;
  getVolume(): number;
  triggerCue(cue: SoundscapeCueKind): void;
  getState(): Readonly<SoundscapeStateSnapshot>;
  dispose(): void;
}

/** Unified controller interface supporting both Sprint 7 and legacy viewer call sites. */
export interface SoundscapeController extends EriduSoundscape {
  getBusVolume(bus: Channel): number;
  setBusVolume(bus: Channel, value: number): void;
  playLensSwitch(lens: Lens): void;
  playCurtainWipe(direction: Direction): void;
  playUiClick(kind?: ClickKind): void;
  playFoundation(): void;
  playPolicyConfirmation(): void;
  playDayChange(): void;
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
  toggle(): boolean;
  subscribe(listener: (enabled: boolean) => void): () => void;
  setAmbientActive(active: boolean): void;
  playMilestone(kind: SoundMilestoneKind): void;
  playStoryBeat(beat: { kind: string; salience: number }): void;
  playActTransition(toAct2: boolean): void;
  playCameraSwoop(): void;
  playBranchSwitch(): void;
  playUiTick(): void;
  playDrawerFold(opening?: boolean): void;
  playWaxSeal(): void;
  playMonumentChime(monumentRole?: string): void;
  playDawnSting(opts?: DawnStingOptions): void;
  setEpisodeWorldScene(scene: EpisodeWorldBedScene, fadeSec?: number): void;
}

/** Resolve any canonical Sprint 7 or legacy atmosphere preset ID into a canonical SoundscapeAtmosphereId. */
export function resolveSoundscapeAtmosphere(preset?: string | null): SoundscapeAtmosphereId {
  if (typeof preset === "string") {
    if (Object.hasOwn(SOUNDSCAPE_ATMOSPHERE_ALIASES, preset)) {
      return SOUNDSCAPE_ATMOSPHERE_ALIASES[preset as keyof typeof SOUNDSCAPE_ATMOSPHERE_ALIASES];
    }
    const canonical = SOUNDSCAPE_ATMOSPHERE_IDS.find((id) => id === preset);
    if (canonical) return canonical;
  }
  return "golden_harbor";
}

interface ModeProfile {
  readonly padGain: number;
  readonly padCutoffHz: number;
  readonly bassGain: number;
  readonly shimmerGain: number;
  readonly clockGain: number;
  readonly harborGain: number;
  readonly useQuietAct2Voicing: boolean;
  readonly useArrivalRise: boolean;
}

const MODE_PROFILES: Readonly<Record<SoundscapeMode, ModeProfile>> = {
  arrival: {
    padGain: 0.24,
    padCutoffHz: 960,
    bassGain: 0.0,
    shimmerGain: 0.18,
    clockGain: 0.0,
    harborGain: 0.022,
    useQuietAct2Voicing: false,
    useArrivalRise: true,
  },
  home: {
    padGain: 0.21,
    padCutoffHz: 920,
    bassGain: 0.0,
    shimmerGain: 0.22,
    clockGain: 0.0,
    harborGain: 0.028,
    useQuietAct2Voicing: false,
    useArrivalRise: false,
  },
  act1: {
    padGain: 0.23,
    padCutoffHz: 1120,
    bassGain: 0.24,
    shimmerGain: 0.28,
    clockGain: 0.0,
    harborGain: 0.026,
    useQuietAct2Voicing: false,
    useArrivalRise: false,
  },
  act2: {
    // "The minds went quiet": bass & rhythmic pulse recede completely; glowing sparse bed + quiet clockwork ticks
    padGain: 0.19,
    padCutoffHz: 690,
    bassGain: 0.0,
    shimmerGain: 0.12,
    clockGain: 0.24,
    harborGain: 0.016,
    useQuietAct2Voicing: true,
    useArrivalRise: false,
  },
  episode: {
    // v12.8.0 warm documentary bed: world ambient leads; soft F-major sine/triangle ~60 BPM underneath, zero sawtooth/bass/tape echo
    padGain: 0.12,
    padCutoffHz: 760,
    bassGain: 0.0,
    shimmerGain: 0.04,
    clockGain: 0.0,
    harborGain: 0.02,
    useQuietAct2Voicing: true,
    useArrivalRise: false,
  },
};

interface AtmosphereTuning {
  readonly cutoffScale: number;
  readonly delayWetScale: number;
  readonly delayFeedback: number;
  readonly bassScale: number;
  readonly harborScale: number;
  readonly shimmerScale: number;
}

const ATMOSPHERE_TUNINGS: Readonly<Record<SoundscapeAtmosphereId, AtmosphereTuning>> = {
  dawn_rise: {
    cutoffScale: 1.02,
    delayWetScale: 1.15,
    delayFeedback: 0.35,
    bassScale: 0.92,
    harborScale: 1.05,
    shimmerScale: 1.18,
  },
  mediterranean_noon: {
    cutoffScale: 1.24,
    delayWetScale: 0.84,
    delayFeedback: 0.25,
    bassScale: 0.85,
    harborScale: 1.15,
    shimmerScale: 1.12,
  },
  golden_harbor: {
    cutoffScale: 1.0,
    delayWetScale: 1.0,
    delayFeedback: 0.32,
    bassScale: 1.0,
    harborScale: 1.0,
    shimmerScale: 1.0,
  },
  nordic_crisp: {
    cutoffScale: 1.14,
    delayWetScale: 0.68,
    delayFeedback: 0.19,
    bassScale: 0.78,
    harborScale: 0.62,
    shimmerScale: 0.88,
  },
  synthwave_dawn: {
    cutoffScale: 0.88,
    delayWetScale: 1.28,
    delayFeedback: 0.4,
    bassScale: 1.14,
    harborScale: 0.9,
    shimmerScale: 1.25,
  },
};

interface ChordVoicing {
  readonly bassHz: number;
  readonly padHz: readonly number[];
  readonly shimmerHz: readonly number[];
}

/** Act I / Home nostalgic dreamwave progression (original D minor-9 / F major harmonic warmth). */
const ACT1_PROGRESSION: readonly ChordVoicing[] = [
  {
    // Dm9
    bassHz: 73.42,
    padHz: [146.83, 220.0, 261.63, 329.63, 349.23],
    shimmerHz: [440.0, 659.25, 587.33, 523.25],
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

/** Act II ("The minds went quiet") sparse, poignant suspended atmospheric bed. */
const ACT2_QUIET_PROGRESSION: readonly ChordVoicing[] = [
  {
    // Dsus2(add11)
    bassHz: 73.42,
    padHz: [146.83, 220.0, 329.63, 392.0],
    shimmerHz: [659.25, 587.33],
  },
  {
    // Bbmaj7(#11)
    bassHz: 58.27,
    padHz: [116.54, 174.61, 220.0, 329.63],
    shimmerHz: [523.25, 440.0],
  },
  {
    // Fadd9
    bassHz: 87.31,
    padHz: [174.61, 261.63, 392.0, 440.0],
    shimmerHz: [587.33, 523.25],
  },
  {
    // Am7(11)
    bassHz: 55.0,
    padHz: [110.0, 164.81, 196.0, 293.66],
    shimmerHz: [440.0, 392.0],
  },
];

/** Episode 1 warm documentary F-major progression (pure sine + triangle, ~60 BPM). */
const EPISODE_F_MAJOR_PROGRESSION: readonly ChordVoicing[] = [
  {
    // Fmaj9
    bassHz: 87.31,
    padHz: [174.61, 220.0, 261.63, 329.63, 392.0],
    shimmerHz: [523.25, 440.0],
  },
  {
    // Bbmaj7
    bassHz: 116.54,
    padHz: [174.61, 233.08, 293.66, 349.23],
    shimmerHz: [440.0, 392.0],
  },
  {
    // Dm9
    bassHz: 73.42,
    padHz: [146.83, 220.0, 261.63, 329.63],
    shimmerHz: [440.0, 523.25],
  },
  {
    // C6/9
    bassHz: 130.81,
    padHz: [196.0, 220.0, 261.63, 293.66, 329.63],
    shimmerHz: [523.25, 392.0],
  },
];

const EPISODE_WORLD_BED_FILES = {
  sea: "/audio/sfx/ambient_sea_waves.mp3",
  birds: "/audio/sfx/ambient_birds_grove.mp3",
  settlement: "/audio/sfx/ambient_settlement_bed.mp3",
  street: "/audio/sfx/ambient_crowded_street.mp3",
} as const;

type WorldBedKey = keyof typeof EPISODE_WORLD_BED_FILES;

const EPISODE_WORLD_BED_MIX: Readonly<Record<EpisodeWorldBedScene, Readonly<Record<WorldBedKey, number>>>> = {
  off: { sea: 0, birds: 0, settlement: 0, street: 0 },
  dawn: { sea: 0.0, birds: 0.14, settlement: 0.0, street: 0.0 },
  settlement: { sea: 0.0, birds: 0.09, settlement: 0.18, street: 0.0 },
  street: { sea: 0.0, birds: 0.0, settlement: 0.13, street: 0.19 },
  sea_only: { sea: .26, birds: 0, settlement: 0, street: 0 },
};

/** Strict owner sound design rule: non-looping 7–15s randomized cooldown between one-shot ambient events. */
export const EPISODE_ONESHOT_COOLDOWN_MS = timing;

/** Arrival rising dawn chords: luminous, unhurried anticipation from first light. */
const ARRIVAL_DAWN_PROGRESSION: readonly ChordVoicing[] = [
  {
    // D5/9 sunrise swell
    bassHz: 73.42,
    padHz: [146.83, 220.0, 293.66, 329.63],
    shimmerHz: [440.0, 659.25],
  },
  {
    // Bbmaj9 horizon glow
    bassHz: 58.27,
    padHz: [116.54, 174.61, 220.0, 293.66],
    shimmerHz: [349.23, 587.33],
  },
];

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

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function rampLinear(param: AudioParam, target: number, now: number, fadeSec: number): void {
  try {
    const safeFade = Math.max(0.01, fadeSec);
    if (typeof param.cancelScheduledValues === "function") {
      param.cancelScheduledValues(now);
    }
    const current = Number.isFinite(param.value) ? param.value : target;
    param.setValueAtTime(current, now);
    param.linearRampToValueAtTime(target, now + safeFade);
  } catch {
    /* ignore Web Audio ramp edge cases */
  }
}

function rampExponential(param: AudioParam, target: number, now: number, fadeSec: number): void {
  try {
    const safeFade = Math.max(0.01, fadeSec);
    const safeTarget = Math.max(0.0001, target);
    if (typeof param.cancelScheduledValues === "function") {
      param.cancelScheduledValues(now);
    }
    const current = Math.max(0.0001, Number.isFinite(param.value) ? param.value : safeTarget);
    param.setValueAtTime(current, now);
    param.exponentialRampToValueAtTime(safeTarget, now + safeFade);
  } catch {
    /* ignore Web Audio ramp edge cases */
  }
}

function connectOptionalPan(
  ctx: AudioContext,
  source: AudioNode,
  dest: AudioNode,
  pan: number,
  atTime: number,
): void {
  if (typeof ctx.createStereoPanner === "function") {
    try {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clamp(pan, -1, 1), atTime);
      source.connect(panner);
      panner.connect(dest);
      return;
    } catch {
      /* fall back to mono connection */
    }
  }
  source.connect(dest);
}

/** Generate a seamless warm brown/pink coastal breeze & ocean swell buffer (~7.5s smooth crossfade, zero rhythmic buzz). */
function createCoastalWashBuffer(ctx: AudioContext): AudioBuffer | null {
  try {
    const raw = makeSeededNoiseBuffer(ctx, 7.5, 0x45a1d0);
    const sampleRate = raw.sampleRate || 48000;
    const length = raw.length;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const src = raw.getChannelData(0);
    const data = buffer.getChannelData(0);

    let last = 0;
    for (let i = 0; i < length; i++) {
      last = (last + 0.022 * (src[i] ?? 0)) / 1.022;
      data[i] = last * 2.05;
    }

    const fade = Math.min(Math.floor(sampleRate * 0.85), Math.floor(length / 4));
    for (let i = 0; i < fade; i++) {
      const t = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
      const tailIdx = length - fade + i;
      data[tailIdx] = (data[tailIdx] ?? 0) * (1 - t) + (data[i] ?? 0) * t;
    }
    return buffer;
  } catch {
    return null;
  }
}

interface SoundscapeAudioGraph {
  readonly ctx: AudioContext;
  readonly masterGain: GainNode;
  readonly limiter: DynamicsCompressorNode;
  readonly padBus: GainNode;
  readonly padMasterFilter: BiquadFilterNode;
  readonly padLfo: OscillatorNode;
  readonly padLfoGain: GainNode;
  readonly bassBus: GainNode;
  readonly clockBus: GainNode;
  readonly cueBus: GainNode;
  readonly delaySend: GainNode;
  readonly delayWetL: GainNode | null;
  readonly delayWetR: GainNode | null;
  readonly delayFbL: GainNode | null;
  readonly delayFbR: GainNode | null;
  readonly delayNodes: AudioNode[];
  readonly mixer: Mixer;
  readonly washBuffer: AudioBuffer | null;
}

class ProceduralDreamwaveSoundscape implements SoundscapeController {
  private mode: SoundscapeMode;
  private atmosphere: SoundscapeAtmosphereId;
  private muted = true; // Strictly muted by default until user enables Sound.
  private volume: number;
  private ambientActive = true;
  private disposed = false;

  private readonly bpm: number;
  private readonly eighthSec: number;
  private readonly schedulerIntervalMs: number;
  private readonly audioContextFactory?: () => AudioContext | null;

  private graph: SoundscapeAudioGraph | null = null;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private lastCueMs = -Infinity;
  private listeners = new Set<(enabled: boolean) => void>();
  private visibilityBound = false;
  private episodeWorldScene: EpisodeWorldBedScene = "off";
  private readonly levels = readMix();
  private suspendTimer?: ReturnType<typeof setTimeout>;
  private removeUnlock = () => {
    if (typeof document === "undefined") return;
    document.removeEventListener("pointerdown",this.unlock);
    document.removeEventListener("keydown",this.unlock);
  };
  private unlock = () => {
    if (this.muted || this.disposed || isTabHidden()) return;
    if (this.ensureGraph()) {
      this.removeUnlock();
      this.syncScheduler();
    }
  };
  private readonly onVisibilityChange = () => {
    clearTimeout(this.suspendTimer);
    const ctx = this.graph?.ctx;
    if (isTabHidden()) {
      this.suspendTimer = setTimeout(() => {
        if (isTabHidden()) void ctx?.suspend?.().catch(() => {});
      },180);
    } else if (!this.muted) void ctx?.resume?.().catch(() => {});
    this.syncAudioMix(.12);
    this.syncScheduler();
  };

  constructor(options: EriduSoundscapeOptions = {}) {
    this.mode = options.initialMode && SOUNDSCAPE_MODES.includes(options.initialMode)
      ? options.initialMode
      : "home";
    this.atmosphere = resolveSoundscapeAtmosphere(options.initialAtmosphere);
    this.bpm = clamp(options.bpm ?? 84, 60, 130);
    this.volume = this.levels.master = clamp(options.initialVolume ?? this.levels.master,0,1);
    this.muted = this.levels.muted;
    if (!this.muted && typeof document !== "undefined") {
      document.addEventListener("pointerdown",this.unlock);
      document.addEventListener("keydown",this.unlock);
    }
    this.eighthSec = 60 / this.bpm / 2;
    this.schedulerIntervalMs = clamp(options.schedulerIntervalMs ?? 120, 25, 500);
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

  private ensureGraph(): SoundscapeAudioGraph | null {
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
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, now);
      protectOutput(ctx, masterGain);

      // Cinema mastering bus glue compressor / limiter
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(-6.0, now);
      limiter.knee.setValueAtTime(12.0, now);
      limiter.ratio.setValueAtTime(6.0, now);
      limiter.attack.setValueAtTime(0.004, now);
      limiter.release.setValueAtTime(0.18, now);
      limiter.connect(masterGain);

      // Warm stereo tape delay send (zero external impulse files)
      const delaySend = ctx.createGain();
      delaySend.gain.setValueAtTime(1.0, now);
      const delayNodes: AudioNode[] = [delaySend];
      let delayWetL: GainNode | null = null;
      let delayWetR: GainNode | null = null;
      let delayFbL: GainNode | null = null;
      let delayFbR: GainNode | null = null;

      if (typeof ctx.createDelay === "function") {
        try {
          const dL = ctx.createDelay(2.0);
          const dR = ctx.createDelay(2.0);
          dL.delayTime.setValueAtTime(Math.min(1.5, this.eighthSec * 1.0), now);
          dR.delayTime.setValueAtTime(Math.min(1.5, this.eighthSec * 1.5), now);

          const dampL = ctx.createBiquadFilter();
          dampL.type = "lowpass";
          dampL.frequency.setValueAtTime(1550, now);
          dampL.Q.setValueAtTime(0.65, now);

          const dampR = ctx.createBiquadFilter();
          dampR.type = "lowpass";
          dampR.frequency.setValueAtTime(1380, now);
          dampR.Q.setValueAtTime(0.65, now);

          delayFbL = ctx.createGain();
          delayFbR = ctx.createGain();
          delayFbL.gain.setValueAtTime(0.32, now);
          delayFbR.gain.setValueAtTime(0.30, now);

          delayWetL = ctx.createGain();
          delayWetR = ctx.createGain();
          delayWetL.gain.setValueAtTime(0.24, now);
          delayWetR.gain.setValueAtTime(0.22, now);

          delaySend.connect(dL);
          delaySend.connect(dR);

          dL.connect(dampL);
          dampL.connect(delayFbL);
          delayFbL.connect(dR);
          dampL.connect(delayWetL);


          dR.connect(dampR);
          dampR.connect(delayFbR);
          delayFbR.connect(dL);
          dampR.connect(delayWetR);


          delayNodes.push(dL, dR, dampL, dampR, delayFbL, delayFbR, delayWetL, delayWetR);
        } catch {
          delayWetL = null;
          delayWetR = null;
          delayFbL = null;
          delayFbR = null;
        }
      }

      // Analog pad master bus with breathing low-pass filter
      const padBus = ctx.createGain();
      padBus.gain.setValueAtTime(0.0001, now);

      const padMasterFilter = ctx.createBiquadFilter();
      padMasterFilter.type = "lowpass";
      padMasterFilter.frequency.setValueAtTime(920, now);
      padMasterFilter.Q.setValueAtTime(0.85, now);

      const padLfo = ctx.createOscillator();
      padLfo.type = "sine";
      padLfo.frequency.setValueAtTime(0.075, now); // ~13.3s slow horizon breath
      const padLfoGain = ctx.createGain();
      padLfoGain.gain.setValueAtTime(125, now);
      padLfo.connect(padLfoGain);
      padLfoGain.connect(padMasterFilter.frequency);
      padLfo.start(now);

      padBus.connect(padMasterFilter);

      padMasterFilter.connect(delaySend);

      // Warm muted analog bass bus (recedes completely in Act II)
      const bassBus = ctx.createGain();
      bassBus.gain.setValueAtTime(0.0001, now);


      // Quiet Act II automated clockwork escapement bus
      const clockBus = ctx.createGain();
      clockBus.gain.setValueAtTime(0.0001, now);

      clockBus.connect(delaySend);

      // Cue & milestone bus (warm musical stings & bronze chimes)
      const cueBus = ctx.createGain();
      cueBus.gain.setValueAtTime(0.95, now);
      const mixer = makeMixer(ctx, limiter, this.levels);
      cueBus.connect(mixer.buses.interaction);
      padMasterFilter.connect(mixer.buses.music);
      bassBus.connect(mixer.buses.music);
      clockBus.connect(mixer.buses.music);
      if (delayWetL && delayWetR) {
        connectOptionalPan(ctx, delayWetL, mixer.buses.music, -.58, now);
        connectOptionalPan(ctx, delayWetR, mixer.buses.music, .58, now);
      }
      const washBuffer = createCoastalWashBuffer(ctx);
      this.nextWorldCheck = now + 7 + Math.random()*8;
      if (this.mode === "act1") foley(mixer,true).chronicle();

      this.graph = {
        ctx,
        masterGain,
        limiter,
        padBus,
        padMasterFilter,
        padLfo,
        padLfoGain,
        bassBus,
        clockBus,
        cueBus,
        delaySend,
        delayWetL,
        delayWetR,
        delayFbL,
        delayFbR,
        delayNodes,
        mixer,
        washBuffer,
      };

      this.ensureVisibilityListener();
      if (ctx.state === "suspended") {
        void ctx.resume?.().catch?.(() => {});
      }
      this.syncAudioMix(0.08);
      return this.graph;
    } catch {
      return null;
    }
  }

  /** Smoothly synchronize all bus gains, filter cutoffs, and delay depth to current mode & atmosphere. */
  private syncAudioMix(fadeSec: number): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;
    const profile = MODE_PROFILES[this.mode];
    const atmo = ATMOSPHERE_TUNINGS[this.atmosphere];

    const audible = !this.muted && !this.disposed && !isTabHidden();
    const bedAudible = audible && this.ambientActive;

    const targetMaster = audible ? this.volume * .72 : 0;
    rampLinear(g.masterGain.gain, targetMaster, now, Math.min(fadeSec, 0.45));

    const targetPad = bedAudible ? profile.padGain : 0.0001;
    const targetCutoff = clamp(profile.padCutoffHz * atmo.cutoffScale, 280, 2600);
    const targetBass = bedAudible ? profile.bassGain * atmo.bassScale : 0.0001;
    const targetClock = bedAudible ? profile.clockGain : 0.0001;

    rampLinear(g.padBus.gain, targetPad, now, fadeSec);
    rampExponential(g.padMasterFilter.frequency, targetCutoff, now, fadeSec);
    rampLinear(g.bassBus.gain, targetBass, now, fadeSec);
    rampLinear(g.clockBus.gain, targetClock, now, fadeSec);

    const isEpisode = this.mode === "episode";
    if (g.delayWetL && g.delayWetR) {
      rampLinear(g.delayWetL.gain, isEpisode ? 0.0001 : 0.24 * atmo.delayWetScale, now, fadeSec);
      rampLinear(g.delayWetR.gain, isEpisode ? 0.0001 : 0.22 * atmo.delayWetScale, now, fadeSec);
    }
    if (g.delayFbL && g.delayFbR) {
      rampLinear(g.delayFbL.gain, isEpisode ? 0.0001 : atmo.delayFeedback, now, fadeSec);
      rampLinear(g.delayFbR.gain, isEpisode ? 0.0001 : Math.max(0.14, atmo.delayFeedback - 0.02), now, fadeSec);
    }
    if (!bedAudible) fadeCity(.15);
  }

  private syncScheduler(): void {
    const shouldRun =
      !this.muted && !this.disposed && this.ambientActive && !isTabHidden() && this.graph !== null;

    if (!shouldRun) {
      if (this.schedulerTimer !== null) {
        clearInterval(this.schedulerTimer);
        this.schedulerTimer = null;
      }
      return;
    }

    if (this.schedulerTimer !== null) return;
    const g = this.graph;
    if (!g) return;

    this.nextStepTime = g.ctx.currentTime + 0.05;
    // Schedule an immediate first chord & lookahead window so unmuting feels alive right away.
    this.pumpScheduler();
    this.schedulerTimer = setInterval(() => {
      this.pumpScheduler();
    }, this.schedulerIntervalMs);
  }

  private pumpScheduler(): void {
    const g = this.graph;
    if (!g || this.muted || this.disposed || !this.ambientActive || isTabHidden()) {
      this.syncScheduler();
      return;
    }
    this.pumpWorld(g);
    const lookaheadSec = 0.28;
    const horizon = g.ctx.currentTime + lookaheadSec;
    // Guard against huge catch-up bursts after tab sleep
    if (this.nextStepTime < g.ctx.currentTime - 0.5) {
      this.nextStepTime = g.ctx.currentTime + 0.04;
    }
    let scheduled = 0;
    const stepDur = this.mode === "episode" ? 0.5 : this.eighthSec;
    while (this.nextStepTime < horizon && scheduled < 8) {
      this.scheduleGridStep(g, this.stepIndex, this.nextStepTime);
      this.nextStepTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 64;
      scheduled++;
    }
  }

  private getCurrentProgression(): readonly ChordVoicing[] {
    if (this.mode === "episode") return EPISODE_F_MAJOR_PROGRESSION;
    const profile = MODE_PROFILES[this.mode];
    if (profile.useQuietAct2Voicing) return ACT2_QUIET_PROGRESSION;
    if (profile.useArrivalRise) return ARRIVAL_DAWN_PROGRESSION;
    return ACT1_PROGRESSION;
  }

  private scheduleGridStep(g: SoundscapeAudioGraph, step: number, stepTime: number): void {
    const profile = MODE_PROFILES[this.mode];
    const atmo = ATMOSPHERE_TUNINGS[this.atmosphere];
    const progression = this.getCurrentProgression();
    const chordIndex = Math.floor(step / 16) % progression.length;
    const chord = progression[chordIndex]!;
    const stepInChord = step % 16;

    // 1. Overlapping warm analog pad chord every 2 bars (16 eighth-notes)
    if (stepInChord === 0) {
      const stepDur = this.mode === "episode" ? 0.5 : this.eighthSec;
      const chordDur = stepDur * 16;
      this.scheduleAnalogPadChord(
        g,
        chord.padHz,
        stepTime,
        chordDur,
        profile.useArrivalRise,
        profile.useQuietAct2Voicing,
      );
    }

    // 2. Warm muted 8th-note analog bass pulse (Act I & gently in Episode; silent in Act II!)
    if (profile.bassGain > 0.001) {
      const accent = stepInChord % 4 === 0 ? 1.0 : stepInChord % 2 === 0 ? 0.8 : 0.65;
      this.scheduleBassPulseNote(g, chord.bassHz, stepTime, accent);
    }

    // 3. Act II quiet clockwork escapement ticks ("the city's machinery keeps ticking")
    if (profile.clockGain > 0.001 && stepInChord % 4 === 0) {
      const isStrongTick = stepInChord % 8 === 0;
      this.playEscapementTick(
        g.ctx,
        g.clockBus,
        stepTime,
        isStrongTick ? 880 : 740,
        isStrongTick ? 0.055 : 0.038,
      );
    }

    // 4. Sparse nostalgic glassy shimmer notes floating into stereo tape delay
    if (
      profile.shimmerGain > 0.001 &&
      (stepInChord === 4 || stepInChord === 10) &&
      chord.shimmerHz.length > 0
    ) {
      const noteIdx = (chordIndex + (stepInChord === 10 ? 1 : 0)) % chord.shimmerHz.length;
      const freq = chord.shimmerHz[noteIdx]!;
      this.scheduleShimmerNote(
        g,
        freq,
        stepTime,
        0.052 * profile.shimmerGain * atmo.shimmerScale,
        stepInChord === 4 ? -0.42 : 0.42,
      );
    }
  }

  /** Soft stereo-detuned sawtooth + triangle analog pad with slow attack & creamy low-pass envelope. */
  private scheduleAnalogPadChord(
    g: SoundscapeAudioGraph,
    freqs: readonly number[],
    startTime: number,
    chordDur: number,
    isArrivalRise: boolean,
    isSparseAct2: boolean,
  ): void {
    try {
      const { ctx } = g;
      const totalDur = chordDur + 1.5; // generous crossfade overlap between chords
      const attack = isArrivalRise ? 2.1 : 1.35;
      const releaseStart = startTime + chordDur * 0.84;
      const endTime = startTime + totalDur;

      const voiceFilter = ctx.createBiquadFilter();
      voiceFilter.type = "lowpass";
      voiceFilter.Q.setValueAtTime(isSparseAct2 ? 0.75 : 1.05, startTime);
      const startCut = isArrivalRise ? 240 : isSparseAct2 ? 420 : 480;
      const peakCut = isArrivalRise ? 1480 : isSparseAct2 ? 860 : 1320;
      voiceFilter.frequency.setValueAtTime(startCut, startTime);
      voiceFilter.frequency.exponentialRampToValueAtTime(peakCut, startTime + chordDur * 0.58);
      voiceFilter.frequency.exponentialRampToValueAtTime(Math.max(260, startCut * 0.9), endTime);

      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(0.0001, startTime);
      voiceGain.gain.linearRampToValueAtTime(isSparseAct2 ? 0.22 : 0.26, startTime + attack);
      voiceGain.gain.setValueAtTime(isSparseAct2 ? 0.19 : 0.23, releaseStart);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

      voiceFilter.connect(voiceGain);
      voiceGain.connect(g.padBus);

      const perVoiceGain = 1 / Math.max(1, freqs.length * 1.35);
      freqs.forEach((freq, idx) => {
        const pan = freqs.length > 1 ? ((idx / (freqs.length - 1)) * 2 - 1) * 0.52 : 0;
        // Warm silky triangle + sine voicing across all modes (eliminates harsh sawtooth buzz)
        const layers: ReadonlyArray<{ type: OscillatorType; detune: number; weight: number }> =
          isSparseAct2
            ? [
                { type: "triangle", detune: -4.5, weight: 0.72 },
                { type: "sine", detune: 4.5, weight: 0.58 },
              ]
            : [
                { type: "triangle", detune: -5.2 + idx * 0.9, weight: 0.68 },
                { type: "sine", detune: 5.2 - idx * 0.8, weight: 0.62 },
              ];

        for (const layer of layers) {
          const osc = ctx.createOscillator();
          osc.type = layer.type;
          osc.frequency.setValueAtTime(freq, startTime);
          osc.detune.setValueAtTime(layer.detune, startTime);
          const lg = ctx.createGain();
          lg.gain.setValueAtTime(perVoiceGain * layer.weight, startTime);
          osc.connect(lg);
          connectOptionalPan(ctx, lg, voiceFilter, pan, startTime);
          osc.start(startTime);
          osc.stop(endTime + 0.04);
        }
      });
    } catch {
      /* ignore Web Audio voice error */
    }
  }

  /** Deep, muted analog warm 8th-note bass pulse (low-pass triangle + sub-sine, zero harsh sawtooth buzz). */
  private scheduleBassPulseNote(
    g: SoundscapeAudioGraph,
    freq: number,
    startTime: number,
    accent: number,
  ): void {
    try {
      const { ctx } = g;
      const dur = this.eighthSec * 0.92;

      const body = ctx.createOscillator();
      body.type = "triangle";
      body.frequency.setValueAtTime(freq, startTime);

      const sub = ctx.createOscillator();
      sub.type = "sine";
      sub.frequency.setValueAtTime(freq, startTime);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.setValueAtTime(0.95, startTime);
      filter.frequency.setValueAtTime(340 * accent, startTime);
      filter.frequency.exponentialRampToValueAtTime(105, startTime + dur);

      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.0001, startTime);
      bodyGain.gain.linearRampToValueAtTime(0.28 * accent, startTime + 0.016);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.0001, startTime);
      subGain.gain.linearRampToValueAtTime(0.24 * accent, startTime + 0.018);
      subGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

      body.connect(filter);
      filter.connect(bodyGain);
      bodyGain.connect(g.bassBus);

      sub.connect(subGain);
      subGain.connect(g.bassBus);

      body.start(startTime);
      body.stop(startTime + this.eighthSec);
      sub.start(startTime);
      sub.stop(startTime + this.eighthSec);
    } catch {
      /* ignore */
    }
  }

  /** Whisper-quiet glassy upper-register dreamwave shimmer note into stereo delay. */
  private scheduleShimmerNote(
    g: SoundscapeAudioGraph,
    freq: number,
    startTime: number,
    peakGain: number,
    pan: number,
  ): void {
    try {
      const { ctx } = g;
      const endTime = startTime + 1.65;

      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, startTime);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1750, startTime);
      filter.frequency.exponentialRampToValueAtTime(620, endTime);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

      osc.connect(filter);
      filter.connect(gain);
      connectOptionalPan(ctx, gain, g.delaySend, pan, startTime);
      connectOptionalPan(ctx, gain, g.mixer.buses.music, pan * 0.65, startTime);

      osc.start(startTime);
      osc.stop(endTime + 0.04);
    } catch {
      /* ignore */
    }
  }

  /** Warm archival bronze bell partial stack with natural harmonic decay. */
  private playBellNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    startTime: number,
    gainPeak: number,
    decaySec: number,
    bright = 0.22,
  ): void {
    try {
      const osc1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(freq, startTime);
      g1.gain.setValueAtTime(0.0001, startTime);
      g1.gain.linearRampToValueAtTime(gainPeak, startTime + 0.014);
      g1.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);
      osc1.connect(g1);
      g1.connect(dest);
      osc1.start(startTime);
      osc1.stop(startTime + decaySec + 0.04);

      const osc2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(freq * 2.002, startTime);
      g2.gain.setValueAtTime(0.0001, startTime);
      g2.gain.linearRampToValueAtTime(gainPeak * bright, startTime + 0.01);
      g2.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec * 0.58);
      osc2.connect(g2);
      g2.connect(dest);
      osc2.start(startTime);
      osc2.stop(startTime + decaySec * 0.64);

      const osc3 = ctx.createOscillator();
      const g3 = ctx.createGain();
      osc3.type = "sine";
      osc3.frequency.setValueAtTime(freq * 2.997, startTime);
      g3.gain.setValueAtTime(0.0001, startTime);
      g3.gain.linearRampToValueAtTime(gainPeak * (bright * 0.4), startTime + 0.008);
      g3.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec * 0.34);
      osc3.connect(g3);
      g3.connect(dest);
      osc3.start(startTime);
      osc3.stop(startTime + decaySec * 0.38);
    } catch {
      /* ignore */
    }
  }

  /** Crisp, quiet clockwork escapement click for UI feedback and Act II automated machinery. */
  private playEscapementTick(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    pitch = 880,
    peakGain = 0.045,
  ): void {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(pitch, startTime);
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.38, startTime + 0.028);
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(peakGain, startTime + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);
      osc.connect(g);
      g.connect(dest);
      osc.start(startTime);
      osc.stop(startTime + 0.055);
    } catch {
      /* ignore */
    }
  }

  private allowMilestoneCue(): boolean {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - this.lastCueMs < 1800) return false;
    this.lastCueMs = now;
    return true;
  }

  private notify(): void {
    const enabled = !this.muted;
    for (const fn of this.listeners) {
      try {
        fn(enabled);
      } catch {
        /* ignore subscriber errors */
      }
    }
  }

  // ------------------------------------------------------- Public Sprint 7 API

  setMode(mode: SoundscapeMode): void {
    if (this.disposed) return;
    if (!SOUNDSCAPE_MODES.includes(mode)) return;
    const prev = this.mode;
    this.mode = mode;
    if (prev !== mode && this.graph) {
      if (prev === "episode" || mode === "episode") fadeCity(.2);
      // Smoothly crossfade mix parameters (e.g., receding bass pulse over 2.2s into Act II)
      const fadeSec = mode === "act2" ? 2.2 : mode === "arrival" ? 1.8 : 1.4;
      this.syncAudioMix(fadeSec);
      this.syncScheduler();
    }
  }

  getMode(): SoundscapeMode {
    return this.mode;
  }

  setAtmosphere(preset: SoundscapeAtmospherePreset | string): void {
    if (this.disposed) return;
    const resolved = resolveSoundscapeAtmosphere(preset);
    if (this.atmosphere === resolved) return;
    this.atmosphere = resolved;
    if (this.graph) {
      this.syncAudioMix(1.2);
    }
  }

  getAtmosphere(): SoundscapeAtmosphereId {
    return this.atmosphere;
  }

  setMuted(muted: boolean): void {
    if (this.disposed) return;
    const nextMuted = Boolean(muted);
    if (this.muted === nextMuted) {
      if (!nextMuted) this.unlock();
      return;
    }
    this.muted = this.levels.muted = nextMuted;
    saveMix(this.levels);
    if (nextMuted) fadeCity(.15);

    if (!nextMuted) {
      const g = this.ensureGraph();
      if (g) {
        this.removeUnlock();
        this.syncAudioMix(0.65);
        this.syncScheduler();
      }
    } else {
      this.syncAudioMix(0.28);
      this.syncScheduler();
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
    this.volume = this.levels.master = clamped;
    saveMix(this.levels);
    if (this.graph) {
      this.syncAudioMix(0.18);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  triggerCue(cue: SoundscapeCueKind): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    if (!SOUNDSCAPE_CUES.includes(cue)) return;
    const g = this.ensureGraph();
    if (!g) return;

    const { ctx, cueBus } = g;
    const t = ctx.currentTime + 0.015;
    this.lastCueMs = typeof performance !== "undefined" ? performance.now() : Date.now();

    switch (cue) {
      case "dawn": {
        if (this.mode === "episode") {
          // Warm documentary opening: world sea + birds bed + single gentle F4 bronze bell (no sawtooth sting)
          this.setEpisodeWorldScene("dawn", 1.5);
          this.playBellNote(ctx, cueBus, 349.23, t + 0.08, 0.065, 2.4, 0.14);
        } else {
          scheduleDawnSting(ctx, cueBus, t, {
            flashSec: 0.58,
            durationSec: 7.5,
            bpm: this.bpm,
            gain: 0.62,
          });
        }
        break;
      }
      case "chapter": {
        if (this.mode === "episode") {
          // Single quiet bell at chapter change so speech/captions breathe cleanly
          this.playBellNote(ctx, cueBus, 523.25, t + 0.04, 0.045, 1.9, 0.14);
          break;
        }
        // Restrained cinema chapter transition: warm filtered fifth-to-ninth analog bloom
        try {
          const cf = ctx.createBiquadFilter();
          cf.type = "lowpass";
          cf.Q.setValueAtTime(0.9, t);
          cf.frequency.setValueAtTime(360, t);
          cf.frequency.exponentialRampToValueAtTime(1420, t + 0.65);
          cf.frequency.exponentialRampToValueAtTime(480, t + 2.2);

          const cg = ctx.createGain();
          cg.gain.setValueAtTime(0.0001, t);
          cg.gain.linearRampToValueAtTime(0.13, t + 0.32);
          cg.gain.exponentialRampToValueAtTime(0.0001, t + 2.25);

          cf.connect(cg);
          cg.connect(cueBus);

          for (const [freq, delay] of [
            [146.83, 0.0], // D3 anchor
            [220.0, 0.06], // A3 fifth
            [329.63, 0.16], // E4 luminous ninth
          ] as const) {
            const osc = ctx.createOscillator();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(freq, t + delay);
            osc.connect(cf);
            osc.start(t + delay);
            osc.stop(t + 2.3);
          }
          this.playBellNote(ctx, cueBus, 659.25, t + 0.18, 0.048, 1.85, 0.16);
        } catch {
          /* ignore */
        }
        break;
      }
      case "monument": {
        // Luminous nostalgic monument completion: warm D-major-9 bell-pad chord
        this.playBellNote(ctx, cueBus, 293.66, t, 0.105, 2.75, 0.18); // D4
        this.playBellNote(ctx, cueBus, 440.0, t + 0.07, 0.09, 2.6, 0.18); // A4
        this.playBellNote(ctx, cueBus, 659.25, t + 0.15, 0.07, 2.5, 0.15); // E5
        this.playBellNote(ctx, cueBus, 739.99, t + 0.24, 0.052, 2.3, 0.14); // F#5
        break;
      }
      case "shutoff": {
        if (this.mode === "episode") this.setEpisodeWorldScene("sea_only", .35);
        fadeCity(.09);
        foley(g.mixer).blackout();
        this.nextWorldCheck = ctx.currentTime + 3.2;
        break;
      }
    }
  }

  getState(): Readonly<SoundscapeStateSnapshot> {
    return {
      mode: this.mode,
      atmosphere: this.atmosphere,
      muted: this.muted,
      volume: this.volume,
      ambientActive: this.ambientActive,
      disposed: this.disposed,
    };
  }

  // ------------------------------------------------ Legacy Viewer Compat API

  isEnabled(): boolean {
    return !this.muted;
  }

  setEnabled(enabled: boolean): void {
    this.setMuted(!enabled);
  }

  toggle(): boolean {
    const nextMuted = !this.muted;
    this.setMuted(nextMuted);
    if (!nextMuted) {
      this.playUiTick();
    }
    return !this.muted;
  }

  subscribe(listener: (enabled: boolean) => void): () => void {
    this.listeners.add(listener);
    if (!this.muted) listener(true);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setAmbientActive(active: boolean): void {
    if (this.disposed) return;
    this.ambientActive = Boolean(active);
    if (this.graph) {
      this.syncAudioMix(this.ambientActive ? 1.2 : 0.85);
      this.syncScheduler();
    }
  }

  playMilestone(kind: SoundMilestoneKind): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    if (!this.allowMilestoneCue()) return;
    const g = this.ensureGraph();
    if (!g) return;

    const { ctx, cueBus } = g;
    const t = ctx.currentTime + 0.01;
    switch (kind) {
      case "castle":
        this.playBellNote(ctx, cueBus, 293.66, t, 0.12, 1.95, 0.24);
        this.playBellNote(ctx, cueBus, 440.0, t + 0.08, 0.085, 1.65, 0.2);
        break;
      case "monument":
        this.triggerCue("monument");
        break;
      case "rank_change":
        this.playEscapementTick(ctx, cueBus, t, 740);
        this.playEscapementTick(ctx, cueBus, t + 0.12, 980);
        break;
      case "wealth":
        this.playBellNote(ctx, cueBus, 392.0, t, 0.09, 1.45, 0.22);
        this.playBellNote(ctx, cueBus, 587.33, t + 0.065, 0.072, 1.35, 0.18);
        break;
      case "trade":
        playSample(g.mixer,"coins",.47);
        break;
      case "policy":
        this.playPolicyConfirmation();
        break;
      case "crisis":
        // Stately solemn bronze cadence (G3 -> E3 -> D3, warm minor gravity with zero harsh semitone clash)
        this.playBellNote(ctx, cueBus, 196.0, t, 0.095, 1.55, 0.14);
        this.playBellNote(ctx, cueBus, 164.81, t + 0.14, 0.085, 1.65, 0.13);
        this.playBellNote(ctx, cueBus, 146.83, t + 0.28, 0.105, 2.0, 0.12);
        break;
    }
  }

  playStoryBeat(beat: { kind: string; salience: number }): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    if (beat.kind === "seek_summary") return;
    if (!Number.isFinite(beat.salience) || beat.salience < 0.7) return;
    switch (beat.kind) {
      case "building_placed": case "foundation": case "building_done": return this.playFoundation();
      case "day_change": case "day_changed": return this.playDayChange();
      case "trade": case "trade_done": return this.playMilestone("trade");
      case "castle_up":
        this.playMilestone("castle");
        break;
      case "monument_done":
        this.playMilestone("monument");
        break;
      case "rank_change":
        this.playMilestone("rank_change");
        break;
      case "inference_shutoff":
        this.playActTransition(true);
        break;
      case "wealth_cross":
      case "machine_multiple":
        this.playMilestone("wealth");
        break;
      default:
        this.playMilestone("policy");
        break;
    }
  }

  playActTransition(toAct2: boolean): void {
    if (this.disposed) return;
    this.setMode(toAct2 ? "act2" : "act1");
    if (this.muted || isTabHidden()) return;
    if (toAct2) {
      this.triggerCue("shutoff");
    } else {
      const g = this.ensureGraph();
      if (!g) return;
      const t = g.ctx.currentTime + 0.015;
      this.playBellNote(g.ctx, g.cueBus, 196.0, t, 0.1, 1.5, 0.18);
      this.playBellNote(g.ctx, g.cueBus, 293.66, t + 0.09, 0.09, 1.45, 0.2);
      this.playBellNote(g.ctx, g.cueBus, 392.0, t + 0.19, 0.068, 1.6, 0.18);
    }
  }

  playCameraSwoop(): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    const g = this.ensureGraph();
    if (!g || !g.washBuffer) return;
    try {
      const { ctx, cueBus } = g;
      const t = ctx.currentTime + 0.005;
      const src = ctx.createBufferSource();
      src.buffer = g.washBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.setValueAtTime(1.4, t);
      filter.frequency.setValueAtTime(220, t);
      filter.frequency.exponentialRampToValueAtTime(760, t + 0.18);
      filter.frequency.exponentialRampToValueAtTime(240, t + 0.42);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.055, t + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(cueBus);
      src.start(t);
      src.stop(t + 0.48);
    } catch {
      /* ignore */
    }
  }

  playBranchSwitch(): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    const g = this.ensureGraph();
    if (!g) return;
    const t = g.ctx.currentTime + 0.005;
    this.playEscapementTick(g.ctx, g.cueBus, t, 1080);
    this.playBellNote(g.ctx, g.cueBus, 392.0, t + 0.025, 0.052, 0.55, 0.16);
  }

  playUiTick(): void {
    this.playUiClick('tap');
  }

  /** Soft archival parchment fold + wooden latch sound for drawers and inspector panels. */
  playDrawerFold(opening = true): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    const g = this.ensureGraph();
    if (!g) return;
    try {
      const { ctx, cueBus } = g;
      const t = ctx.currentTime + 0.004;
      if (g.washBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = g.washBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.Q.setValueAtTime(2.2, t);
        bp.frequency.setValueAtTime(opening ? 920 : 1280, t);
        bp.frequency.exponentialRampToValueAtTime(opening ? 1480 : 760, t + 0.14);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(0.042, t + 0.03);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(cueBus);
        src.start(t);
        src.stop(t + 0.18);
      }
      this.playEscapementTick(ctx, cueBus, t + 0.02, opening ? 780 : 640, 0.028);
    } catch {
      /* ignore */
    }
  }

  /** Warm wax-seal press thud + subtle archival bronze confirmation chime for Decree Desk submissions. */
  playWaxSeal(): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    const g = this.ensureGraph();
    if (!g) return;
    try {
      const { ctx, cueBus } = g;
      const t = ctx.currentTime + 0.005;
      // Soft tactile wax stamp press body
      const thud = ctx.createOscillator();
      thud.type = "sine";
      thud.frequency.setValueAtTime(165, t);
      thud.frequency.exponentialRampToValueAtTime(68, t + 0.11);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, t);
      tg.gain.linearRampToValueAtTime(0.095, t + 0.012);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      thud.connect(tg);
      tg.connect(cueBus);
      thud.start(t);
      thud.stop(t + 0.15);
      // Warm crimson-seal bronze chime fifth (D4 -> A4)
      this.playBellNote(ctx, cueBus, 293.66, t + 0.06, 0.068, 1.35, 0.16);
      this.playBellNote(ctx, cueBus, 440.0, t + 0.14, 0.052, 1.45, 0.14);
    } catch {
      /* ignore */
    }
  }

  /** Distinct warm architectural resonance tailored to each major Roman/Mediterranean monument. */
  playMonumentChime(monumentRole?: string): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    const g = this.ensureGraph();
    if (!g) return;
    const { ctx, cueBus } = g;
    const t = ctx.currentTime + 0.01;
    const role = (monumentRole ?? "").toLowerCase();
    const voicings: Record<string, readonly [number, number, number]> = {
      colosseum: [220.0, 329.63, 440.0], // Heroic A fifth + octave
      hippodrome: [261.63, 329.63, 523.25], // Bright civic C triad
      palatine_forum: [293.66, 369.99, 440.0], // Stately D major marble chord
      imperial_baths: [329.63, 440.0, 587.33], // Warm watery E-A-D pentatonic
      grand_port: [174.61, 261.63, 349.23], // Deep harbor F fifth + octave
      citadel: [196.0, 293.66, 440.0], // Sovereign G-D-A open fifths
      temple: [349.23, 440.0, 659.25], // Serene Fmaj7 temple bell
      theatre: [293.66, 440.0, 523.25], // Lyrical D-A-C warm chord
      aqueduct: [392.0, 493.88, 587.33], // Cascading water-bell triad
      lighthouse: [246.94, 369.99, 493.88], // Clear coastal beacon fifth
    };
    const key = Object.keys(voicings).find((k) => role.includes(k));
    const notes = key ? voicings[key]! : [293.66, 440.0, 659.25];
    notes.forEach((hz, idx) => {
      this.playBellNote(ctx, cueBus, hz, t + idx * 0.075, 0.072 - idx * 0.012, 2.2 - idx * 0.15, 0.16);
    });
  }

  playDawnSting(opts?: DawnStingOptions): void {
    if (this.muted || this.disposed || isTabHidden()) return;
    const g = this.ensureGraph();
    if (!g) return;
    scheduleDawnSting(g.ctx, g.cueBus, g.ctx.currentTime + 0.01, {
      bpm: this.bpm,
      gain: 0.72,
      ...opts,
    });
  }

  setEpisodeWorldScene(scene: EpisodeWorldBedScene, fadeSec = 1.6): void {
    if (scene !== this.episodeWorldScene && this.mode === "episode") fadeCity(Math.min(.6,fadeSec));
    this.episodeWorldScene = scene;
    this.nextWorldCheck = 0;
  }

  private nextWorldCheck = 0;
  private pumpWorld(g: SoundscapeAudioGraph) {
    if (!g.ctx.decodeAudioData || g.ctx.currentTime < this.nextWorldCheck) return;
    this.nextWorldCheck = g.ctx.currentTime + .45;
    const episode = this.mode === "episode";
    const mix = episode ? EPISODE_WORLD_BED_MIX[this.episodeWorldScene] : null;
    const water = mix ? mix.sea : coast.enabled ? coast.water : MODE_PROFILES[this.mode].harborGain * 5;
    const market = mix ? mix.street || mix.settlement : coast.market;
    const events = [
      { role: "quay", gain: water * ATMOSPHERE_TUNINGS[this.atmosphere].harborScale, pan: -.18 },
      { role: "market", gain: market, pan: .14 },
      { role: "grove", gain: mix?.birds ?? 0, pan: -.35 },
      { role: "rigging", gain: episode ? 0 : coast.creak, pan: .25 },
    ];
    const start = Math.floor(Math.random()*events.length);
    const choices = events.slice(start).concat(events.slice(0,start));
    if (water > .05 && !episode && Math.random() < .02) choices.unshift({ role:"gull", gain:.065, pan:.42 });
    cityEvent(g.mixer, choices);
  }

  getMixer() {
    if (this.disposed || this.muted || isTabHidden()) return;
    if (!this.graph) this.unlock();
    return this.graph?.mixer;
  }
  getBusVolume(bus: Channel) { return this.levels[bus]; }
  setBusVolume(bus: Channel, value: number) {
    if (this.disposed) return;
    if (bus === "master") return this.setVolume(value);
    this.levels[bus] = clamp(value,0,1);
    saveMix(this.levels);
    if (this.graph) rampLinear(this.graph.mixer.buses[bus].gain, this.levels[bus], this.graph.ctx.currentTime, .12);
  }
  playLensSwitch(lens: Lens) { const m = this.getMixer(); if (m) foley(m).lens(lens); }
  playCurtainWipe(direction: Direction) { const m = this.getMixer(); if (m) foley(m).wipe(direction); }
  playUiClick(kind: ClickKind = "tap") { const m = this.getMixer(); if (m) foley(m,true).click(kind); }
  playFoundation() { const m = this.getMixer(); if (m) playSample(m,"foundation"); }
  playDayChange() { const m = this.getMixer(); if (m) foley(m,true).chronicle(); }
  playPolicyConfirmation() {
    const m = this.getMixer();
    if (!m) return;
    const t = m.ctx.currentTime;
    this.playEscapementTick(m.ctx,m.buses.interaction,t,840);
    this.playBellNote(m.ctx,m.buses.interaction,523.25,t+.087,.055,.9,.18);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.muted = true;
    this.listeners.clear();

    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    clearTimeout(this.suspendTimer);
    this.removeUnlock();
    if (this.graph) releaseCity(this.graph.ctx);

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
      try {
        g.padLfo.stop();
      } catch {
        /* ignore */
      }

      const nodes: Array<AudioNode | null> = [
        g.padLfo,
        g.padLfoGain,
        g.padBus,
        g.padMasterFilter,
        g.bassBus,
        g.clockBus,
        g.cueBus,

        ...g.delayNodes,
        g.limiter,
        g.masterGain,
      ];
      for (const node of nodes) {
        try {
          node?.disconnect();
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

/** Factory for a fresh, strictly muted-by-default Project ERiDU procedural dreamwave soundscape. */
export function createEriduSoundscape(options: EriduSoundscapeOptions = {}): SoundscapeController {
  return new ProceduralDreamwaveSoundscape(options);
}

/** Shared muted-by-default singleton controller for Project ERiDU. */
const shared = new ProceduralDreamwaveSoundscape();
export const soundscape: SoundscapeController = shared;
export const getSharedMixer = () => shared.getMixer();
export const playLensSwitch = (lens: Lens) => shared.playLensSwitch(lens);
export const playCurtainWipe = (direction: Direction) => shared.playCurtainWipe(direction);
export const playUiClick = (kind?: ClickKind) => shared.playUiClick(kind);
