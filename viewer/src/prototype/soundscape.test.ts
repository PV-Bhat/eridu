import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  EPISODE_ONESHOT_COOLDOWN_MS,
  SOUNDSCAPE_ATMOSPHERE_IDS,
  SOUNDSCAPE_CUES,
  SOUNDSCAPE_MODES,
  createEriduSoundscape,
  resolveSoundscapeAtmosphere,
  soundscape,
} from "./soundscape";
import { makeSeededNoiseBuffer, scheduleDawnSting } from "./dawn-sting";

interface RecordedRamp {
  kind: "set" | "linear" | "exponential" | "cancel";
  value: number;
  time: number;
}

class MockAudioParam {
  value: number;
  readonly history: RecordedRamp[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime(value: number, startTime: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(startTime)) {
      throw new RangeError(`Invalid setValueAtTime(${value}, ${startTime})`);
    }
    this.value = value;
    this.history.push({ kind: "set", value, time: startTime });
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(endTime)) {
      throw new RangeError(`Invalid linearRampToValueAtTime(${value}, ${endTime})`);
    }
    this.value = value;
    this.history.push({ kind: "linear", value, time: endTime });
    return this;
  }

  exponentialRampToValueAtTime(value: number, endTime: number): this {
    // Enforce the real Web Audio API invariant: exponential ramps must be strictly positive.
    if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(endTime) || endTime <= 0) {
      throw new RangeError(`Invalid exponentialRampToValueAtTime(${value}, ${endTime})`);
    }
    this.value = value;
    this.history.push({ kind: "exponential", value, time: endTime });
    return this;
  }

  cancelScheduledValues(cancelTime: number): this {
    this.history.push({ kind: "cancel", value: this.value, time: cancelTime });
    return this;
  }
}

class MockAudioNode {
  readonly connections: unknown[] = [];
  disconnected = false;

  connect(dest: unknown): unknown {
    this.connections.push(dest);
    return dest;
  }

  disconnect(): void {
    this.disconnected = true;
  }
}

class MockGainNode extends MockAudioNode {
  readonly gain = new MockAudioParam(1);
}

class MockBiquadFilterNode extends MockAudioNode {
  type: BiquadFilterType = "lowpass";
  readonly frequency = new MockAudioParam(350);
  readonly Q = new MockAudioParam(1);
}

class MockDelayNode extends MockAudioNode {
  readonly delayTime = new MockAudioParam(0);
}

class MockStereoPannerNode extends MockAudioNode {
  readonly pan = new MockAudioParam(0);
}

class MockDynamicsCompressorNode extends MockAudioNode {
  readonly threshold = new MockAudioParam(-24);
  readonly knee = new MockAudioParam(30);
  readonly ratio = new MockAudioParam(12);
  readonly attack = new MockAudioParam(0.003);
  readonly release = new MockAudioParam(0.25);
}

class MockOscillatorNode extends MockAudioNode {
  type: OscillatorType = "sine";
  readonly frequency = new MockAudioParam(440);
  readonly detune = new MockAudioParam(0);
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class MockAudioBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel]!;
  }
}

class MockAudioBufferSourceNode extends MockAudioNode {
  buffer: MockAudioBuffer | null = null;
  loop = false;
  playbackRate = new MockAudioParam(1);
  onended?: () => void;
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class MockAudioContext {
  state: AudioContextState = "suspended";
  sampleRate = 48000;
  currentTime = 1.0;
  readonly destination = new MockAudioNode();

  readonly gains: MockGainNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly delays: MockDelayNode[] = [];
  readonly panners: MockStereoPannerNode[] = [];
  readonly compressors: MockDynamicsCompressorNode[] = [];
  readonly oscillators: MockOscillatorNode[] = [];
  readonly bufferSources: MockAudioBufferSourceNode[] = [];

  resumedCount = 0;
  closedCount = 0;

  createGain(): MockGainNode {
    const n = new MockGainNode();
    this.gains.push(n);
    return n;
  }

  createBiquadFilter(): MockBiquadFilterNode {
    const n = new MockBiquadFilterNode();
    this.filters.push(n);
    return n;
  }

  createDelay(): MockDelayNode {
    const n = new MockDelayNode();
    this.delays.push(n);
    return n;
  }

  createStereoPanner(): MockStereoPannerNode {
    const n = new MockStereoPannerNode();
    this.panners.push(n);
    return n;
  }

  createDynamicsCompressor(): MockDynamicsCompressorNode {
    const n = new MockDynamicsCompressorNode();
    this.compressors.push(n);
    return n;
  }

  createOscillator(): MockOscillatorNode {
    const n = new MockOscillatorNode();
    this.oscillators.push(n);
    return n;
  }

  createBuffer(numChannels: number, length: number, sampleRate: number): MockAudioBuffer {
    return new MockAudioBuffer(numChannels, length, sampleRate);
  }

  createBufferSource(): MockAudioBufferSourceNode {
    const n = new MockAudioBufferSourceNode();
    this.bufferSources.push(n);
    return n;
  }

  resume(): Promise<void> {
    this.resumedCount++;
    this.state = "running";
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closedCount++;
    this.state = "closed";
    return Promise.resolve();
  }
}

describe("Project ERiDU procedural dreamwave soundscape", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts strictly muted by default and creates zero AudioContexts until unmuted", () => {
    const factory = vi.fn(() => new MockAudioContext() as unknown as AudioContext);
    const engine = createEriduSoundscape({ audioContextFactory: factory });

    expect(engine.isMuted()).toBe(true);
    expect(engine.isEnabled()).toBe(false);
    expect(engine.getMode()).toBe("home");
    expect(engine.getAtmosphere()).toBe("golden_harbor");

    for (const mode of SOUNDSCAPE_MODES) engine.setMode(mode);
    engine.setAtmosphere("synthwave_dawn");
    engine.setVolume(0.8);
    for (const cue of SOUNDSCAPE_CUES) engine.triggerCue(cue);
    engine.playMilestone("monument");
    engine.playCameraSwoop();
    engine.playBranchSwitch();
    engine.playUiTick();

    expect(factory).not.toHaveBeenCalled();
    engine.dispose();
  });

  it("degrades gracefully with zero errors when AudioContext is missing (SSR / headless / Vitest)", () => {
    const engine = createEriduSoundscape({ audioContextFactory: () => null });

    expect(() => {
      engine.setMuted(false);
      engine.setMode("arrival");
      engine.setAtmosphere("dawn_rise");
      engine.triggerCue("dawn");
      engine.setMode("act1");
      engine.triggerCue("monument");
      engine.setMode("act2");
      engine.triggerCue("shutoff");
      engine.setMode("episode");
      engine.triggerCue("chapter");
      engine.setVolume(0.5);
      engine.playActTransition(true);
      engine.playActTransition(false);
      engine.playStoryBeat({ kind: "castle_up", salience: 0.9 });
      engine.dispose();
      engine.setMuted(false); // post-dispose safe no-op
    }).not.toThrow();

    expect(engine.getState().disposed).toBe(true);
    expect(engine.isMuted()).toBe(true);
  });

  it("resolves Dawn-oriented canonical atmosphere presets and silent legacy aliases", () => {
    expect(SOUNDSCAPE_ATMOSPHERE_IDS).toContain("synthwave_dawn");
    expect(SOUNDSCAPE_ATMOSPHERE_IDS.every((id) => !id.includes("dusk"))).toBe(true);

    expect(resolveSoundscapeAtmosphere("dawn_rise")).toBe("dawn_rise");
    expect(resolveSoundscapeAtmosphere("dawn_eridu")).toBe("dawn_rise");
    expect(resolveSoundscapeAtmosphere("mediterranean_noon")).toBe("mediterranean_noon");
    expect(resolveSoundscapeAtmosphere("mediterranean")).toBe("mediterranean_noon");
    expect(resolveSoundscapeAtmosphere("golden_harbor")).toBe("golden_harbor");
    expect(resolveSoundscapeAtmosphere("golden_hour")).toBe("golden_harbor");
    expect(resolveSoundscapeAtmosphere("nordic_crisp")).toBe("nordic_crisp");
    expect(resolveSoundscapeAtmosphere("synthwave_dawn")).toBe("synthwave_dawn");
    expect(resolveSoundscapeAtmosphere("synthwave_dusk")).toBe("synthwave_dawn");
    expect(resolveSoundscapeAtmosphere("cyber_dusk")).toBe("synthwave_dawn");
    expect(resolveSoundscapeAtmosphere("unknown_sky")).toBe("golden_harbor");
    expect(resolveSoundscapeAtmosphere(undefined)).toBe("golden_harbor");
  });

  it("clamps volume strictly into 0..1 and updates master gain smoothly", () => {
    const ctx = new MockAudioContext();
    const engine = createEriduSoundscape({
      audioContextFactory: () => ctx as unknown as AudioContext,
    });

    engine.setVolume(-0.4);
    expect(engine.getVolume()).toBe(0);
    engine.setVolume(2.8);
    expect(engine.getVolume()).toBe(1);
    engine.setVolume(Number.NaN);
    expect(engine.getVolume()).toBe(0);
    engine.setVolume(0.5);
    expect(engine.getVolume()).toBe(0.5);

    engine.setMuted(false);
    const masterGain = ctx.gains[0]!;
    expect(masterGain.gain.value).toBeCloseTo(0.5 * 0.72, 3);

    engine.setVolume(1.0);
    expect(masterGain.gain.value).toBeCloseTo(0.72, 3);

    engine.dispose();
  });

  it("builds the cinema dreamwave bus graph on unmute and transitions cleanly from Act I pulse to Act II quiet clockwork", () => {
    const ctx = new MockAudioContext();
    const factory = vi.fn(() => ctx as unknown as AudioContext);
    const engine = createEriduSoundscape({
      initialMode: "act1",
      initialAtmosphere: "golden_harbor",
      audioContextFactory: factory,
      schedulerIntervalMs: 100,
    });

    engine.setMuted(false);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(ctx.resumedCount).toBe(1);

    // Cinema mastering bus topology: limiter, stereo tape delay, low-pass filters, coastal wash
    expect(ctx.compressors.length).toBeGreaterThanOrEqual(1);
    expect(ctx.delays.length).toBeGreaterThanOrEqual(2);
    expect(ctx.filters.some((f) => f.type === "lowpass")).toBe(true);
    expect(ctx.bufferSources.length).toBeGreaterThanOrEqual(1);

    // Identify persistent buses created in ensureGraph():
    // gains: [0]=masterGain, [1]=delaySend, [2]=fbL, [3]=fbR, [4]=wetL, [5]=wetR,
    //        [6]=padBus, [7]=padLfoGain, [8]=bassBus, [9]=clockBus, [10]=cueBus
    const padBus = ctx.gains[6]!;
    const bassBus = ctx.gains[8]!;
    const clockBus = ctx.gains[9]!;
    // filters: [0]=dampL, [1]=dampR, [2]=padMasterFilter
    const padMasterFilter = ctx.filters[2]!;

    // Act I: warm pad active, bass pulse active, clockwork ticks quiet
    expect(padBus.gain.value).toBeGreaterThan(0.15);
    expect(bassBus.gain.value).toBeGreaterThan(0.15);
    expect(clockBus.gain.value).toBeLessThan(0.01);
    const act1Cutoff = padMasterFilter.frequency.value;

    // Advance clock realistically in 200ms steps over 2s to schedule Act I beats (pad + bass pulse)
    const oscBeforeAct1Steps = ctx.oscillators.length;
    const bassConnectionsBeforeAct1 = ctx.gains.filter((g) => g.connections.includes(bassBus)).length;
    for (let i = 0; i < 10; i++) {
      ctx.currentTime += 0.2;
      vi.advanceTimersByTime(200);
    }
    expect(ctx.oscillators.length).toBeGreaterThan(oscBeforeAct1Steps);
    const bassConnectionsAfterAct1 = ctx.gains.filter((g) => g.connections.includes(bassBus)).length;
    expect(bassConnectionsAfterAct1).toBeGreaterThan(bassConnectionsBeforeAct1);

    // Transition to Act II ("The minds went quiet"): bass recedes to ~0, clockwork bus rises, pad warms down
    engine.setMode("act2");
    expect(bassBus.gain.value).toBeLessThan(0.001);
    expect(clockBus.gain.value).toBeGreaterThan(0.15);
    expect(padBus.gain.value).toBeGreaterThan(0.12);
    expect(padMasterFilter.frequency.value).toBeLessThan(act1Cutoff);

    // Advance clock realistically over 2.4s in Act II: zero new bass notes, quiet escapement ticks keep firing
    const oscBeforeAct2 = ctx.oscillators.length;
    const bassConnectionsBeforeAct2 = ctx.gains.filter((g) => g.connections.includes(bassBus)).length;
    const clockConnectionsBeforeAct2 = ctx.gains.filter((g) => g.connections.includes(clockBus)).length;
    for (let i = 0; i < 12; i++) {
      ctx.currentTime += 0.2;
      vi.advanceTimersByTime(200);
    }
    expect(ctx.oscillators.length).toBeGreaterThan(oscBeforeAct2);
    const bassConnectionsAfterAct2 = ctx.gains.filter((g) => g.connections.includes(bassBus)).length;
    const clockConnectionsAfterAct2 = ctx.gains.filter((g) => g.connections.includes(clockBus)).length;
    expect(bassConnectionsAfterAct2).toBe(bassConnectionsBeforeAct2);
    expect(clockConnectionsAfterAct2).toBeGreaterThan(clockConnectionsBeforeAct2);

    // Atmosphere shaping: Mediterranean Noon brightens pad cutoff vs Synthwave Dawn warms it + deepens delay
    engine.setMode("act1");
    engine.setAtmosphere("mediterranean_noon");
    const noonCutoff = padMasterFilter.frequency.value;
    const noonDelayWet = ctx.gains[4]!.gain.value;

    engine.setAtmosphere("synthwave_dawn");
    const dawnCutoff = padMasterFilter.frequency.value;
    const dawnDelayWet = ctx.gains[4]!.gain.value;

    expect(noonCutoff).toBeGreaterThan(dawnCutoff);
    expect(dawnDelayWet).toBeGreaterThan(noonDelayWet);

    engine.dispose();
  });

  it("triggers all four restrained musical cues (dawn, chapter, monument, shutoff) cleanly", () => {
    const ctx = new MockAudioContext();
    const engine = createEriduSoundscape({
      audioContextFactory: () => ctx as unknown as AudioContext,
    });
    engine.setMuted(false);

    for (const cue of SOUNDSCAPE_CUES) {
      const before = ctx.oscillators.length;
      expect(() => engine.triggerCue(cue)).not.toThrow();
      expect(ctx.oscillators.length).toBeGreaterThan(before);
    }

    engine.dispose();
  });

  it("supports legacy viewer singleton API (subscribe, toggle, playActTransition, playStoryBeat) and cleans up on dispose", () => {
    const ctx = new MockAudioContext();
    const engine = createEriduSoundscape({
      audioContextFactory: () => ctx as unknown as AudioContext,
    });

    const events: boolean[] = [];
    const unsub = engine.subscribe((enabled) => events.push(enabled));

    expect(engine.toggle()).toBe(true);
    expect(engine.isEnabled()).toBe(true);
    expect(events).toEqual([true]);

    engine.playStoryBeat({ kind: "inference_shutoff", salience: 0.95 });
    expect(engine.getMode()).toBe("act2");

    engine.playActTransition(false);
    expect(engine.getMode()).toBe("act1");

    expect(engine.toggle()).toBe(false);
    expect(events).toEqual([true, false]);

    unsub();
    engine.setEnabled(true);
    expect(events).toEqual([true, false]); // unsubscribed

    // Dispose tears down timers, stops persistent sources, disconnects nodes, closes context
    engine.dispose();
    expect(ctx.closedCount).toBe(1);
    expect(ctx.gains[0]!.disconnected).toBe(true);
    expect(engine.getState().disposed).toBe(true);

    // Double dispose is idempotent
    expect(() => engine.dispose()).not.toThrow();
    expect(ctx.closedCount).toBe(1);
  });

  it("exposes the default muted singleton `soundscape` safely", () => {
    expect(soundscape.isMuted()).toBe(true);
    expect(soundscape.isEnabled()).toBe(false);
  });

  it("renders deterministic dawn-sting synthesis across short and long cinema durations", () => {
    const ctxA = new MockAudioContext();
    const ctxB = new MockAudioContext();

    const bufA = makeSeededNoiseBuffer(ctxA as unknown as BaseAudioContext, 0.25, 0x51a7e2);
    const bufB = makeSeededNoiseBuffer(ctxB as unknown as BaseAudioContext, 0.25, 0x51a7e2);
    expect(Array.from(bufA.getChannelData(0).slice(0, 32))).toEqual(
      Array.from(bufB.getChannelData(0).slice(0, 32)),
    );

    expect(() => {
      scheduleDawnSting(
        ctxA as unknown as BaseAudioContext,
        ctxA.destination as unknown as AudioNode,
        0.05,
        { durationSec: 2.5, flashSec: 0.5, bpm: 84 },
      );
      scheduleDawnSting(
        ctxB as unknown as BaseAudioContext,
        ctxB.destination as unknown as AudioNode,
        0.05,
        { durationSec: 18.0, flashSec: 0.58, bpm: 84 },
      );
    }).not.toThrow();

    expect(ctxA.compressors.length).toBe(1);
    expect(ctxB.oscillators.length).toBeGreaterThan(ctxA.oscillators.length);
  });

  it("enforces 7–15s non-looping episode ambient cooldowns and warm tactile UI / monument cues with zero sawtooth buzz", () => {
    expect(EPISODE_ONESHOT_COOLDOWN_MS.minIntervalMs).toBe(7000);
    expect(EPISODE_ONESHOT_COOLDOWN_MS.maxIntervalMs).toBe(15000);
    expect(EPISODE_ONESHOT_COOLDOWN_MS.perRoleCooldownMs).toBeGreaterThanOrEqual(45000);

    const ctx = new MockAudioContext();
    const engine = createEriduSoundscape({
      initialMode: "act1",
      audioContextFactory: () => ctx as unknown as AudioContext,
    });
    engine.setMuted(false);

    const before = ctx.oscillators.length;
    engine.playDrawerFold(true);
    engine.playDrawerFold(false);
    engine.playWaxSeal();
    engine.playMonumentChime("colosseum");
    engine.playMonumentChime("imperial_baths");
    engine.playMonumentChime("grand_port");
    engine.triggerCue("shutoff");
    expect(ctx.oscillators.length).toBeGreaterThan(before + 10);
    // Zero harsh sawtooth oscillators anywhere in the graph
    expect(ctx.oscillators.some((o) => o.type === "sawtooth")).toBe(false);

    engine.dispose();
  });
});

describe("Audio routing and immediate foley", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("persists master, mute and independent bus levels across fresh engines", () => {
    const store = new Map<string,string>();
    vi.stubGlobal("localStorage", {
      getItem: (key:string) => store.get(key),
      setItem: (key:string, value:string) => store.set(key,value),
    });
    const first = createEriduSoundscape({ audioContextFactory: () => null });
    first.setVolume(.49);
    first.setBusVolume("music",0);
    first.setBusVolume("environment",.38);
    first.setBusVolume("interaction",.6);
    first.setBusVolume("documentary",2);
    first.setMuted(false);
    first.dispose();
    const second = createEriduSoundscape();
    expect(second.isMuted()).toBe(false);
    expect(second.getVolume()).toBe(.49);
    expect(second.getBusVolume("master")).toBe(.49);
    expect(second.getBusVolume("music")).toBe(0);
    expect(second.getBusVolume("environment")).toBe(.38);
    expect(second.getBusVolume("interaction")).toBe(.6);
    expect(second.getBusVolume("documentary")).toBe(1);
    second.setMuted(true);
    expect(createEriduSoundscape().isMuted()).toBe(true);
    second.dispose();
  });

  it("fires seven distinct detents, mirrored sweeps and successive UI gestures without cooldown", () => {
    const ctx = new MockAudioContext();
    const engine = createEriduSoundscape({ audioContextFactory: () => ctx as unknown as AudioContext });
    engine.playLensSwitch("city");
    expect(ctx.gains).toHaveLength(0);
    engine.setMuted(false);
    const pitches = new Set<number>();
    for (const lens of ["city","agents","trade","policies","signals","awake","score"] as const) {
      const n = ctx.oscillators.length;
      engine.playLensSwitch(lens);
      expect(ctx.oscillators).toHaveLength(n+2);
      pitches.add(ctx.oscillators[n]!.frequency.history[0]!.value);
    }
    expect(pitches.size).toBe(7);
    const start = ctx.panners.length;
    engine.playCurtainWipe("left");
    engine.playCurtainWipe("right");
    expect(ctx.panners[start]!.pan.value).toBe(-ctx.panners[start+2]!.pan.value);
    const before = ctx.bufferSources.length;
    for (const kind of ["tap","tab","drawer","wax-seal","dive-in"] as const) engine.playUiClick(kind);
    engine.playDayChange();
    expect(ctx.bufferSources).toHaveLength(before+6);
    expect(ctx.bufferSources.every(s => !s.loop && s.stoppedAt !== null)).toBe(true);
    engine.dispose();
  });

  it("collapses electrical transients before the quiet hold and recovers after 2.8 seconds", () => {
    const ctx = new MockAudioContext();
    const engine = createEriduSoundscape({ audioContextFactory: () => ctx as unknown as AudioContext });
    engine.setMuted(false);
    const n = ctx.oscillators.length;
    engine.playActTransition(true);
    const drops = ctx.oscillators.slice(n);
    expect(drops.length).toBe(3);
    for (const osc of drops) {
      expect(osc.frequency.value).toBeLessThan(osc.frequency.history[0]!.value);
      expect(osc.stoppedAt).toBeLessThan(ctx.currentTime+1.3);
    }
    expect(ctx.gains.some(g => g.gain.history.some(r => r.value === 0 && r.time === ctx.currentTime+2.8)
      && g.gain.history.some(r => r.value === 1 && r.time === ctx.currentTime+4))).toBe(true);
    engine.dispose();
  });

  it("loads only finite quay takes in sea_only and waits for onended before starting quiet time", async () => {
    vi.useFakeTimers();
    const fetchClip = vi.fn(async () => ({ok:true,arrayBuffer:async () => new ArrayBuffer(16)}));
    vi.stubGlobal("fetch",fetchClip);
    const ctx = Object.assign(new MockAudioContext(),{decodeAudioData:async () => ({duration:4})});
    const engine = createEriduSoundscape({initialMode:"episode",audioContextFactory:()=>ctx as unknown as AudioContext});
    engine.setMuted(false);
    engine.setEpisodeWorldScene("sea_only");
    ctx.currentTime += 16;
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchClip).toHaveBeenCalledOnce();
    expect(fetchClip.mock.calls[0]).toEqual([expect.stringMatching(/quay-[123]\.mp3$/),expect.anything()]);
    const source = ctx.bufferSources.at(-1)!;
    expect(source.loop).toBe(false);
    expect(source.startedAt).toBe(ctx.currentTime);
    ctx.currentTime += 100;
    await vi.advanceTimersByTimeAsync(100000);
    expect(fetchClip).toHaveBeenCalledOnce();
    source.onended!();
    ctx.currentTime += 54;
    await vi.advanceTimersByTimeAsync(54000);
    expect(fetchClip).toHaveBeenCalledOnce();
    // Advance the independent AudioContext clock after wall time has elapsed.
    await vi.advanceTimersByTimeAsync(37000);
    ctx.currentTime += 37;
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchClip).toHaveBeenCalledTimes(2);
    expect(fetchClip.mock.calls.map(args => (args as unknown[])[0])).toEqual([expect.any(String),expect.any(String)]);
    expect(new Set(fetchClip.mock.calls.map(args => (args as unknown[])[0])).size).toBe(2);
    ctx.bufferSources.at(-1)!.onended!();
    engine.dispose();
  });

  it("suspends after the hidden-tab fade and resumes on return", () => {
    vi.useFakeTimers();
    const doc = Object.assign(new EventTarget(), { hidden:false });
    vi.stubGlobal("document",doc);
    const ctx = Object.assign(new MockAudioContext(),{ suspend:vi.fn(async () => {}) });
    const engine = createEriduSoundscape({audioContextFactory: () => ctx as unknown as AudioContext});
    engine.setMuted(false);
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(ctx.gains[0]!.gain.value).toBe(0);
    vi.advanceTimersByTime(200);
    expect(ctx.suspend).toHaveBeenCalledOnce();
    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(ctx.resumedCount).toBe(2);
    engine.dispose();
  });
});
