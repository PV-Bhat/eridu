/**
 * Project ERiDU — Procedural WebAudio Soundscape Engine
 *
 * Zero-external-asset, muted-by-default archival-maritime-clockwork audio palette.
 * Completely SSR / Node / headless-browser safe: every WebAudio and localStorage
 * call is guarded so missing APIs or autoplay restrictions degrade silently.
 *
 * Palette:
 *   - Soft ambient valley/harbor bed (ultra-gentle filtered water wash & breeze).
 *   - Milestone bronze bell harmonics (fifth / octave / major triad for triumphs,
 *     low damped brass toll for crises & refusals).
 *   - Day-100 "Inference Shutoff" Act transition (deep Mesopotamian bronze gong,
 *     falling harmonic shimmer, and quiet clockwork escapement ticks).
 *   - Subtle parchment / brass micro-feedback for camera swoops, branch switches,
 *     and UI ticks.
 */

export type SoundMilestoneKind =
  | "castle"
  | "monument"
  | "trade"
  | "policy"
  | "crisis"
  | "wealth"
  | "rank_change";

export interface SoundscapeController {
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
  /** Play the lazy-loaded 86 BPM twilight-dawn synth sting (muted by default; zero AudioContext before unmute). */
  playDawnSting(opts?: { flashSec?: number; durationSec?: number; bpm?: number }): void;
  dispose(): void;
}

const STORAGE_KEY = "eridu:soundscape:v1";

function readStoredEnabled(): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    /* ignore storage denial */
  }
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  try {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
      AudioContext?: AudioContextCtor;
      webkitAudioContext?: AudioContextCtor;
    };
    return w.AudioContext ?? w.webkitAudioContext ?? null;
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

/** Generate a softly colored brown/pink noise buffer (~3s loop) for harbor/breeze bed. */
function createHarborNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  try {
    const sampleRate = ctx.sampleRate || 44100;
    const duration = 3.5;
    const length = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    // Gentle brownian walk filtered toward warm water/breeze energy
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.025 * white) / 1.025;
      data[i] = last * 2.2;
    }

    // Crossfade the final 0.35s back to the beginning for a seamless loop
    const fade = Math.min(Math.floor(sampleRate * 0.35), Math.floor(length / 4));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      const tailIdx = length - fade + i;
      data[tailIdx] = data[tailIdx]! * (1 - t) + data[i]! * t;
    }
    return buffer;
  } catch {
    return null;
  }
}

interface AmbientNodes {
  source: AudioBufferSourceNode;
  lfo: OscillatorNode;
  lfoGain: GainNode;
  filter: BiquadFilterNode;
  bedGain: GainNode;
}

class ProceduralSoundscape implements SoundscapeController {
  private enabled: boolean;
  private ambientActive = false;
  private disposed = false;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambient: AmbientNodes | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastCueMs = -Infinity;
  private listeners = new Set<(enabled: boolean) => void>();
  private visibilityBound = false;
  private readonly onVisibilityChange = () => {
    this.syncAmbientGain(0.45);
  };

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (!this.noiseBuffer) {
      this.noiseBuffer = createHarborNoiseBuffer(ctx);
    }
    return this.noiseBuffer;
  }

  private allowCue(): boolean {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - this.lastCueMs < 2000) return false;
    this.lastCueMs = now;
    return true;
  }

  constructor() {
    // Strictly muted by default; only restore explicit opt-in if stored.
    this.enabled = readStoredEnabled();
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

  private ensureContext(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        try {
          void this.ctx.resume().catch(() => {});
        } catch {
          /* ignore */
        }
      }
      return this.ctx;
    }
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.setValueAtTime(this.enabled ? 0.55 : 0.0, ctx.currentTime);
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = master;
      this.ensureVisibilityListener();
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  private ensureAmbient(ctx: AudioContext): AmbientNodes | null {
    if (this.ambient) return this.ambient;
    if (!this.masterGain) return null;
    const buffer = this.getNoiseBuffer(ctx);
    if (!buffer) return null;
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(340, ctx.currentTime);
      filter.Q.setValueAtTime(0.75, ctx.currentTime);

      // Slow tidal sway on filter cutoff (0.11 Hz -> ~9s wave cycle)
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(0.11, ctx.currentTime);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(115, ctx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const bedGain = ctx.createGain();
      bedGain.gain.setValueAtTime(0.0001, ctx.currentTime);

      source.connect(filter);
      filter.connect(bedGain);
      bedGain.connect(this.masterGain);

      source.start(ctx.currentTime);
      lfo.start(ctx.currentTime);

      this.ambient = { source, lfo, lfoGain, filter, bedGain };
      return this.ambient;
    } catch {
      return null;
    }
  }

  private syncAmbientGain(fadeSeconds: number): void {
    const ctx = this.ctx;
    const amb = this.ambient;
    if (!ctx || !amb) return;
    try {
      const now = ctx.currentTime;
      const shouldPlay = this.enabled && this.ambientActive && !isTabHidden() && !this.disposed;
      const target = shouldPlay ? 0.032 : 0.0001; // ~-30 dB harbor bed
      amb.bedGain.gain.cancelScheduledValues(now);
      amb.bedGain.gain.setValueAtTime(Math.max(0.0001, amb.bedGain.gain.value), now);
      amb.bedGain.gain.linearRampToValueAtTime(target, now + fadeSeconds);
    } catch {
      /* ignore */
    }
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn(this.enabled);
      } catch {
        /* ignore subscriber errors */
      }
    }
  }

  /** Play a single warm bronze bell partial stack with natural metallic decay. */
  private playBellNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    startTime: number,
    gainPeak: number,
    decaySec: number,
    bright = 0.25,
  ): void {
    try {
      // Fundamental (warm sine)
      const osc1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(freq, startTime);
      g1.gain.setValueAtTime(0.0001, startTime);
      g1.gain.linearRampToValueAtTime(gainPeak, startTime + 0.012);
      g1.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);
      osc1.connect(g1);
      g1.connect(dest);
      osc1.start(startTime);
      osc1.stop(startTime + decaySec + 0.04);

      // Slightly stretched octave overtone (bronze chime shimmer)
      const osc2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(freq * 2.003, startTime);
      g2.gain.setValueAtTime(0.0001, startTime);
      g2.gain.linearRampToValueAtTime(gainPeak * bright, startTime + 0.008);
      g2.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec * 0.58);
      osc2.connect(g2);
      g2.connect(dest);
      osc2.start(startTime);
      osc2.stop(startTime + decaySec * 0.65);

      // Subtle third harmonic for archival bell warmth
      const osc3 = ctx.createOscillator();
      const g3 = ctx.createGain();
      osc3.type = "sine";
      osc3.frequency.setValueAtTime(freq * 2.996, startTime);
      g3.gain.setValueAtTime(0.0001, startTime);
      g3.gain.linearRampToValueAtTime(gainPeak * (bright * 0.45), startTime + 0.006);
      g3.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec * 0.32);
      osc3.connect(g3);
      g3.connect(dest);
      osc3.start(startTime);
      osc3.stop(startTime + decaySec * 0.36);
    } catch {
      /* ignore */
    }
  }

  /** Crisp quiet clockwork escapement click. */
  private playEscapementTick(ctx: AudioContext, dest: AudioNode, startTime: number, pitch = 920): void {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(pitch, startTime);
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.38, startTime + 0.028);
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(0.045, startTime + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);
      osc.connect(g);
      g.connect(dest);
      osc.start(startTime);
      osc.stop(startTime + 0.055);
    } catch {
      /* ignore */
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    if (this.disposed) return;
    const next = Boolean(enabled);
    if (this.enabled === next) return;
    this.enabled = next;
    writeStoredEnabled(next);

    if (next) {
      const ctx = this.ensureContext();
      if (ctx && this.masterGain) {
        try {
          const now = ctx.currentTime;
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
          this.masterGain.gain.linearRampToValueAtTime(0.55, now + 0.25);
        } catch {
          /* ignore */
        }
        if (this.ambientActive) {
          this.ensureAmbient(ctx);
          this.syncAmbientGain(1.2);
        }
      }
    } else if (this.ctx && this.masterGain) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
        this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
      } catch {
        /* ignore */
      }
      this.syncAmbientGain(0.3);
    }
    this.notify();
  }

  toggle(): boolean {
    const next = !this.enabled;
    this.setEnabled(next);
    if (next) {
      this.playUiTick();
    }
    return this.enabled;
  }

  subscribe(listener: (enabled: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setAmbientActive(active: boolean): void {
    this.ambientActive = Boolean(active);
    if (this.ambientActive && this.enabled && !this.disposed) {
      const ctx = this.ensureContext();
      if (ctx) {
        this.ensureAmbient(ctx);
        this.syncAmbientGain(1.2);
      }
    } else {
      this.syncAmbientGain(0.9);
    }
  }

  playMilestone(kind: SoundMilestoneKind): void {
    if (!this.enabled || this.disposed || isTabHidden()) return;
    if (!this.allowCue()) return;
    const ctx = this.ensureContext();
    const dest = this.masterGain;
    if (!ctx || !dest) return;

    const t = ctx.currentTime + 0.01;
    switch (kind) {
      case "castle":
        // Warm D4 bronze bell
        this.playBellNote(ctx, dest, 293.66, t, 0.13, 1.95, 0.28);
        this.playBellNote(ctx, dest, 440.0, t + 0.08, 0.09, 1.65, 0.22);
        break;
      case "monument":
        // Open-fifth sustained pad (A3 + E4)
        this.playBellNote(ctx, dest, 220.0, t, 0.1, 2.8, 0.12);
        this.playBellNote(ctx, dest, 329.63, t + 0.06, 0.085, 2.7, 0.12);
        break;
      case "rank_change":
        // Crisp two-note brass tick
        this.playEscapementTick(ctx, dest, t, 740);
        this.playEscapementTick(ctx, dest, t + 0.12, 980);
        break;
      case "wealth":
        // Bright brass fifth shimmer
        this.playBellNote(ctx, dest, 392.0, t, 0.095, 1.45, 0.26);
        this.playBellNote(ctx, dest, 587.33, t + 0.065, 0.075, 1.35, 0.22);
        break;
      case "trade":
        // Plucked harbor bell pair (warm fourth -> fifth)
        this.playBellNote(ctx, dest, 329.63, t, 0.085, 1.05, 0.25);
        this.playBellNote(ctx, dest, 493.88, t + 0.06, 0.065, 1.15, 0.2);
        break;
      case "policy":
        // Crisp clockwork chime
        this.playEscapementTick(ctx, dest, t, 840);
        this.playBellNote(ctx, dest, 523.25, t + 0.03, 0.065, 0.9, 0.2);
        break;
      case "crisis":
        // Low damped brass toll (minor-second warmth, non-harsh)
        this.playBellNote(ctx, dest, 146.83, t, 0.15, 1.9, 0.18);
        this.playBellNote(ctx, dest, 155.56, t + 0.04, 0.05, 1.4, 0.12);
        break;
    }
  }

  playStoryBeat(beat: { kind: string; salience: number }): void {
    if (!this.enabled || this.disposed || isTabHidden()) return;
    if (beat.kind === "seek_summary") return;
    if (!Number.isFinite(beat.salience) || beat.salience < 0.7) return;
    switch (beat.kind) {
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
    if (!this.enabled || this.disposed || isTabHidden()) return;
    const ctx = this.ensureContext();
    const dest = this.masterGain;
    if (!ctx || !dest) return;

    this.lastCueMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const t = ctx.currentTime + 0.015;
    if (toAct2) {
      // Day-100 "The Last Thought": descending drone (1.8s), 1s of silence, then a single low bell (2.8s)
      try {
        const drone = ctx.createOscillator();
        const dg = ctx.createGain();
        drone.type = "triangle";
        drone.frequency.setValueAtTime(164.81, t);
        drone.frequency.exponentialRampToValueAtTime(65.41, t + 1.85);
        dg.gain.setValueAtTime(0.0001, t);
        dg.gain.linearRampToValueAtTime(0.14, t + 0.12);
        dg.gain.exponentialRampToValueAtTime(0.0001, t + 1.88);
        drone.connect(dg);
        dg.connect(dest);
        drone.start(t);
        drone.stop(t + 1.92);
      } catch {
        /* ignore */
      }
      // 1s of silence -> single low bronze bell at t + 2.9s
      this.playBellNote(ctx, dest, 110.0, t + 2.9, 0.16, 2.8, 0.18);
    } else {
      // Returning to Act I ("Agents Playing"): warm rising sunlit fifth chord
      this.playBellNote(ctx, dest, 196.0, t, 0.11, 1.5, 0.2);
      this.playBellNote(ctx, dest, 293.66, t + 0.09, 0.095, 1.45, 0.24);
      this.playBellNote(ctx, dest, 392.0, t + 0.19, 0.07, 1.6, 0.22);
    }
  }

  playCameraSwoop(): void {
    if (!this.enabled || this.disposed || isTabHidden()) return;
    const ctx = this.ensureContext();
    const dest = this.masterGain;
    if (!ctx || !dest) return;
    const buffer = this.getNoiseBuffer(ctx);
    if (!buffer) return;
    try {
      const t = ctx.currentTime + 0.005;
      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.setValueAtTime(1.4, t);
      filter.frequency.setValueAtTime(220, t);
      filter.frequency.exponentialRampToValueAtTime(760, t + 0.18);
      filter.frequency.exponentialRampToValueAtTime(240, t + 0.42);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);

      src.connect(filter);
      filter.connect(g);
      g.connect(dest);
      src.start(t);
      src.stop(t + 0.48);
    } catch {
      /* ignore */
    }
  }

  playBranchSwitch(): void {
    if (!this.enabled || this.disposed || isTabHidden()) return;
    const ctx = this.ensureContext();
    const dest = this.masterGain;
    if (!ctx || !dest) return;
    const t = ctx.currentTime + 0.005;
    // Tactile brass compass detent + subtle harmonic ping
    this.playEscapementTick(ctx, dest, t, 1080);
    this.playBellNote(ctx, dest, 392.0, t + 0.025, 0.055, 0.55, 0.16);
  }

  playUiTick(): void {
    if (!this.enabled || this.disposed || isTabHidden()) return;
    const ctx = this.ensureContext();
    const dest = this.masterGain;
    if (!ctx || !dest) return;
    this.playEscapementTick(ctx, dest, ctx.currentTime + 0.005, 860);
  }

  playDawnSting(opts?: { flashSec?: number; durationSec?: number; bpm?: number }): void {
    if (!this.enabled || this.disposed || isTabHidden()) return;
    const ctx = this.ensureContext();
    const dest = this.masterGain;
    if (!ctx || !dest) return;
    void import("./dawn-sting")
      .then(({ scheduleDawnSting }) => {
        if (!this.enabled || this.disposed || !this.ctx || !this.masterGain) return;
        scheduleDawnSting(this.ctx, this.masterGain, this.ctx.currentTime + 0.01, opts);
      })
      .catch(() => {});
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
    if (this.visibilityBound && typeof document !== "undefined") {
      try {
        document.removeEventListener("visibilitychange", this.onVisibilityChange);
      } catch {
        /* ignore */
      }
      this.visibilityBound = false;
    }
    if (this.ambient) {
      try {
        this.ambient.source.stop();
        this.ambient.lfo.stop();
        this.ambient.source.disconnect();
        this.ambient.lfo.disconnect();
        this.ambient.filter.disconnect();
        this.ambient.bedGain.disconnect();
      } catch {
        /* ignore */
      }
      this.ambient = null;
    }
    if (this.ctx) {
      try {
        void this.ctx.close().catch(() => {});
      } catch {
        /* ignore */
      }
      this.ctx = null;
      this.masterGain = null;
    }
  }
}

/** Shared muted-by-default singleton controller for Project ERiDU. */
export const soundscape: SoundscapeController = new ProceduralSoundscape();
