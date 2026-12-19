import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  coastalAmbienceSfx,
  computeCoastalAmbienceMix,
  createCoastalAmbienceSfx,
} from "./ambient-city-sfx";
import { resolveHarmonicPhase } from "./ui/dawn-audio-dock";

class MockAudioParam {
  value: number;

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime(value: number, startTime: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(startTime)) {
      throw new RangeError(`Invalid setValueAtTime(${value}, ${startTime})`);
    }
    this.value = value;
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(endTime)) {
      throw new RangeError(`Invalid linearRampToValueAtTime(${value}, ${endTime})`);
    }
    this.value = value;
    return this;
  }

  exponentialRampToValueAtTime(value: number, endTime: number): this {
    if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(endTime) || endTime <= 0) {
      throw new RangeError(`Invalid exponentialRampToValueAtTime(${value}, ${endTime})`);
    }
    this.value = value;
    return this;
  }

  cancelScheduledValues(_cancelTime: number): this {
    return this;
  }
}

class MockNode {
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

class MockGainNode extends MockNode {
  readonly gain = new MockAudioParam(1);
}

class MockBiquadFilterNode extends MockNode {
  type: BiquadFilterType = "lowpass";
  readonly frequency = new MockAudioParam(350);
  readonly Q = new MockAudioParam(1);
}

class MockOscillatorNode extends MockNode {
  type: OscillatorType = "sine";
  readonly frequency = new MockAudioParam(440);
  started = false;
  stopped = false;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }
}

class MockAudioBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly channels: Float32Array[];

  constructor(numCh: number, len: number, sr: number) {
    this.numberOfChannels = numCh;
    this.length = len;
    this.sampleRate = sr;
    this.channels = Array.from({ length: numCh }, () => new Float32Array(len));
  }

  getChannelData(ch: number): Float32Array {
    return this.channels[ch]!;
  }
}

class MockBufferSourceNode extends MockNode {
  buffer: MockAudioBuffer | null = null;
  loop = false;
  started = false;
  stopped = false;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }
}

class MockAudioContext {
  state: AudioContextState = "suspended";
  sampleRate = 48000;
  currentTime = 1.0;
  readonly destination = new MockNode();

  readonly gains: MockGainNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly oscillators: MockOscillatorNode[] = [];
  readonly bufferSources: MockBufferSourceNode[] = [];

  resumedCount = 0;
  closedCount = 0;

  createGain(): MockGainNode {
    const g = new MockGainNode();
    this.gains.push(g);
    return g;
  }

  createBiquadFilter(): MockBiquadFilterNode {
    const f = new MockBiquadFilterNode();
    this.filters.push(f);
    return f;
  }

  createOscillator(): MockOscillatorNode {
    const o = new MockOscillatorNode();
    this.oscillators.push(o);
    return o;
  }

  createBuffer(ch: number, len: number, sr: number): MockAudioBuffer {
    return new MockAudioBuffer(ch, len, sr);
  }

  createBufferSource(): MockBufferSourceNode {
    const s = new MockBufferSourceNode();
    this.bufferSources.push(s);
    return s;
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

describe("Project ERiDU procedural coastal ambience SFX", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts strictly muted by default and creates zero AudioContexts until unmuted", () => {
    const factory = vi.fn(() => new MockAudioContext() as unknown as AudioContext);
    const sfx = createCoastalAmbienceSfx({ audioContextFactory: factory });

    expect(sfx.isMuted()).toBe(true);
    expect(sfx.getAct()).toBe("act1");
    expect(sfx.getAtmosphere()).toBe("golden_harbor");

    sfx.setAct("act2");
    sfx.setAtmosphere("synthwave_dawn");
    sfx.setPopulation(80);
    sfx.setCameraAltitude(90);
    sfx.setVolume(0.8);
    sfx.triggerQuayCreak();

    expect(factory).not.toHaveBeenCalled();
    expect(coastalAmbienceSfx.isMuted()).toBe(true);
    sfx.dispose();
  });

  it("degrades gracefully with zero errors when AudioContext is unavailable (SSR / headless)", () => {
    const sfx = createCoastalAmbienceSfx({ audioContextFactory: () => null });

    expect(() => {
      sfx.setMuted(false);
      sfx.updateScene({
        act: "act1",
        atmosphere: "dawn_rise",
        activePopulation: 20,
        cameraAltitude: 85,
      });
      sfx.triggerQuayCreak();
      sfx.setAct("act2");
      sfx.setVolume(0.5);
      sfx.dispose();
      sfx.setMuted(false);
    }).not.toThrow();

    expect(sfx.getState().disposed).toBe(true);
    expect(sfx.isMuted()).toBe(true);
  });

  it("scales acoustic mix cleanly with active population, camera altitude, Act II quiet minds, and Dawn presets", () => {
    const mutedMix = computeCoastalAmbienceMix({
      act: "act1",
      atmosphere: "golden_harbor",
      activePopulation: 40,
      cameraAltitude: 80,
      volume: 0.7,
      muted: true,
    });
    expect(mutedMix.masterGain).toBeLessThanOrEqual(0.0001);
    expect(mutedMix.creakGain).toBe(0);

    // Population scaling in Act I at street/harbor altitude
    const hamlet = computeCoastalAmbienceMix({
      act: "act1",
      atmosphere: "golden_harbor",
      activePopulation: 3,
      cameraAltitude: 90,
      volume: 0.7,
      muted: false,
    });
    const metropolis = computeCoastalAmbienceMix({
      act: "act1",
      atmosphere: "golden_harbor",
      activePopulation: 20,
      cameraAltitude: 90,
      volume: 0.7,
      muted: false,
    });
    const grandPort = computeCoastalAmbienceMix({
      act: "act1",
      atmosphere: "golden_harbor",
      activePopulation: 100,
      cameraAltitude: 90,
      volume: 0.7,
      muted: false,
    });
    expect(metropolis.bustleGain).toBeGreaterThan(hamlet.bustleGain);
    expect(grandPort.bustleGain).toBeGreaterThan(metropolis.bustleGain);

    // Altitude scaling: seafront vs high macro sky
    const seafront = computeCoastalAmbienceMix({
      act: "act1",
      atmosphere: "golden_harbor",
      activePopulation: 20,
      cameraAltitude: 45,
      volume: 0.7,
      muted: false,
    });
    const macro = computeCoastalAmbienceMix({
      act: "act1",
      atmosphere: "golden_harbor",
      activePopulation: 20,
      cameraAltitude: 720,
      volume: 0.7,
      muted: false,
    });
    expect(seafront.surfFoamGain).toBeGreaterThan(macro.surfFoamGain);
    expect(seafront.seaGain).toBeGreaterThan(macro.seaGain);
    expect(seafront.bustleGain).toBeGreaterThan(macro.bustleGain);
    expect(seafront.creakGain).toBeGreaterThan(0);
    expect(macro.creakGain).toBe(0);
    expect(macro.breezeGain).toBeGreaterThan(seafront.breezeGain);

    // Act II ("The minds went quiet"): city bustle fades out completely, coastal breeze persists
    const act2Quiet = computeCoastalAmbienceMix({
      act: "act2",
      atmosphere: "synthwave_dawn",
      activePopulation: 100,
      cameraAltitude: 90,
      volume: 0.7,
      muted: false,
    });
    expect(act2Quiet.bustleGain).toBeLessThanOrEqual(0.0001);
    expect(act2Quiet.breezeGain).toBeGreaterThan(0.03);
    expect(act2Quiet.seaGain).toBeGreaterThan(0.05);

    // Atmosphere timbral shaping: Nordic Crisp air vs Synthwave Dawn warmth
    const nordic = computeCoastalAmbienceMix({
      act: "act1",
      atmosphere: "nordic_crisp",
      activePopulation: 20,
      cameraAltitude: 180,
      volume: 0.7,
      muted: false,
    });
    const synthDawn = computeCoastalAmbienceMix({
      act: "act1",
      atmosphere: "synthwave_dawn",
      activePopulation: 20,
      cameraAltitude: 180,
      volume: 0.7,
      muted: false,
    });
    expect(nordic.breezeCutoffHz).toBeGreaterThan(synthDawn.breezeCutoffHz);
  });

  it("builds the coastal Web Audio graph on unmute, fades bustle in Act II, triggers waterfront quay creaks, and disposes cleanly", () => {
    const ctx = new MockAudioContext();
    const sfx = createCoastalAmbienceSfx({
      initialAct: "act1",
      initialPopulation: 25,
      initialCameraAltitude: 75,
      creakIntervalMs: 3000,
      audioContextFactory: () => ctx as unknown as AudioContext,
    });

    const snapshots: string[] = [];
    const unsub = sfx.subscribe((s) => snapshots.push(`${s.act}:${s.muted}`));

    sfx.setMuted(false);
    expect(ctx.resumedCount).toBe(1);
    // 3 looping noise sources: sea swell/foam, harbor breeze, city bustle
    expect(ctx.bufferSources.length).toBe(3);
    expect(ctx.bufferSources.every((s) => s.loop && s.started)).toBe(true);

    // gains: [0]=masterGain, [1]=seaLfoGain, [2]=seaGain, [3]=foamLfoGain, [4]=foamGain,
    //        [5]=breezeLfoGain, [6]=breezeGain, [7]=bustleLfoGain, [8]=bustleGain, [9]=creakBus
    const seaGain = ctx.gains[2]!;
    const breezeGain = ctx.gains[6]!;
    const bustleGain = ctx.gains[8]!;

    expect(seaGain.gain.value).toBeGreaterThan(0.05);
    expect(breezeGain.gain.value).toBeGreaterThan(0.03);
    expect(bustleGain.gain.value).toBeGreaterThan(0.04);

    // Timer triggers subtle wooden quay creak at waterfront altitude
    const oscBeforeCreak = ctx.oscillators.length;
    vi.advanceTimersByTime(3100);
    expect(ctx.oscillators.length).toBeGreaterThan(oscBeforeCreak);

    // Raising camera to macro sky suppresses quay creaks
    sfx.setCameraAltitude(760);
    const oscAtMacro = ctx.oscillators.length;
    sfx.triggerQuayCreak();
    expect(ctx.oscillators.length).toBe(oscAtMacro);

    // Transitioning to Act II fades city bustle to silence while keeping coastal breeze
    sfx.updateScene({ act: "act2", cameraAltitude: 85, atmosphere: "synthwave_dusk" });
    expect(sfx.getAtmosphere()).toBe("synthwave_dawn");
    expect(bustleGain.gain.value).toBeLessThanOrEqual(0.0001);
    expect(breezeGain.gain.value).toBeGreaterThan(0.03);

    unsub();
    expect(snapshots.length).toBeGreaterThanOrEqual(2);

    // Dispose stops all looping sources, disconnects nodes, closes AudioContext
    sfx.dispose();
    expect(ctx.closedCount).toBe(1);
    expect(ctx.bufferSources.every((s) => s.stopped)).toBe(true);
    expect(ctx.gains[0]!.disconnected).toBe(true);
    expect(() => sfx.dispose()).not.toThrow();
    expect(ctx.closedCount).toBe(1);
  });

  it("maps modes & acts into the three Dawn harmonic phases cleanly", () => {
    expect(resolveHarmonicPhase("arrival").label).toBe("Dawn Rise");
    expect(resolveHarmonicPhase("home").label).toBe("Dawn Rise");
    expect(resolveHarmonicPhase("act1").label).toBe("Act I");
    expect(resolveHarmonicPhase("episode", "act1").label).toBe("Act I");
    expect(resolveHarmonicPhase("act2").label).toBe("Quiet Minds");
    expect(resolveHarmonicPhase("episode", "act2").label).toBe("Quiet Minds");
  });
});
