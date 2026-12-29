import { beforeAll, describe, expect, it, vi } from "vitest";

interface TrailerBeatPlan {
  index: number;
  id: string;
  title: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  role: string;
}

interface TrailerSoundtrackPlan {
  id: string;
  title: string;
  manifestDurationSec: number;
  startSec: number;
  durationSec: number;
  endSec: number;
  sampleRate: number;
  bpm: number;
  seed: number;
  numSamples: number;
  wavBytes: number;
  beats: TrailerBeatPlan[];
  cues: Array<{ kind: string; atSec: number; label: string }>;
}

interface TrailerBeatStats {
  index: number;
  id: string;
  title: string;
  role: string;
  samples: number;
  rms: number;
  bassRms: number;
  clockRms: number;
  bloomRms: number;
  frictionRms: number;
  finaleRms: number;
}

interface RenderedTrailer {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  startSec: number;
  durationSec: number;
  numSamples: number;
  peakAbs: number;
  rmsDb: number;
  beatStats: TrailerBeatStats[];
  plan: TrailerSoundtrackPlan;
}

interface TrailerModule {
  parseCliArgs(argv: string[]): {
    manifestPath: string | null;
    outPath: string | null;
    durationSec: number | null;
    startSec: number;
    sampleRate: number;
    bpm: number;
    seed: number;
    dryRun: boolean;
    help: boolean;
  };
  buildTrailerSoundtrackPlan(
    manifest?: unknown,
    options?: Partial<{
      startSec: number;
      durationSec: number;
      sampleRate: number;
      bpm: number;
      seed: number;
    }>,
  ): TrailerSoundtrackPlan;
  renderTrailerSoundtrack(plan: TrailerSoundtrackPlan): RenderedTrailer;
  encodeStereoWavPcm16(left: Float32Array, right: Float32Array, sampleRate?: number): Uint8Array;
  runCli(argv: string[]): { exitCode: number; plan?: TrailerSoundtrackPlan; outPath?: string };
}

async function loadTrailerModule(): Promise<TrailerModule> {
  const modPath = "../../../scripts/render-trailer-soundtrack.mjs";
  return (await import(/* @vite-ignore */ modPath)) as TrailerModule;
}

function readAscii(bytes: Uint8Array, offset: number, len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[offset + i] ?? 0);
  return out;
}

describe("90-second launch trailer procedural Dawn Dreamwave soundtrack (Two Sunrises)", () => {
  let mod: TrailerModule;

  beforeAll(async () => {
    mod = await loadTrailerModule();
  }, 30_000);

  it("parses CLI flags cleanly including --dry-run, --duration, --start, and --out", () => {
    const parsed = mod.parseCliArgs([
      "--dry-run",
      "--duration=6",
      "--start=60",
      "--sample-rate=44100",
      "--bpm=92",
      "--out=renders/trailer.wav",
    ]);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.durationSec).toBe(6);
    expect(parsed.startSec).toBe(60);
    expect(parsed.sampleRate).toBe(44100);
    expect(parsed.bpm).toBe(92);
    expect(parsed.outPath).toBe("renders/trailer.wav");
  });

  it("builds the exact 6-beat 90-second Two Sunrises plan and adapts cleanly to a 6-chapter manifest", () => {
    const defaultPlan = mod.buildTrailerSoundtrackPlan();
    expect(defaultPlan.title).toBe("Two Sunrises");
    expect(defaultPlan.manifestDurationSec).toBe(90);
    expect(defaultPlan.durationSec).toBe(90);
    expect(defaultPlan.sampleRate).toBe(44100);
    expect(defaultPlan.numSamples).toBe(90 * 44100);
    expect(defaultPlan.wavBytes).toBe(44 + 90 * 44100 * 4);
    expect(defaultPlan.beats).toHaveLength(6);
    expect(defaultPlan.beats.map((b) => b.role)).toEqual([
      "dawn_horizon_swell",
      "day43_urgent_pulse",
      "day45_hushed_clockwork",
      "ascending_harmonic_bloom",
      "day129_tension_drop",
      "luminous_dawn_dmaj9_finale",
    ]);

    const customManifest = {
      id: "trailer-90s",
      title: "Two Sunrises: Custom Timing",
      chapters: [
        { index: 1, id: "b1", title: "Dawn", durationSec: 12 },
        { index: 2, id: "b2", title: "Day 43", durationSec: 16 },
        { index: 3, id: "b3", title: "Day 45", durationSec: 14 },
        { index: 4, id: "b4", title: "189x", durationSec: 18 },
        { index: 5, id: "b5", title: "Day 129", durationSec: 12 },
        { index: 6, id: "b6", title: "Finale", durationSec: 18 },
      ],
    };
    const synced = mod.buildTrailerSoundtrackPlan(customManifest);
    expect(synced.manifestDurationSec).toBe(90);
    expect(synced.beats[1]).toMatchObject({ startSec: 12, endSec: 28, role: "day43_urgent_pulse" });
    expect(synced.beats[5]).toMatchObject({ startSec: 72, endSec: 90, role: "luminous_dawn_dmaj9_finale" });
  });

  it("renders a deterministic 4-second 44.1kHz 16-bit stereo RIFF WAV with valid headers and safe headroom", () => {
    const plan = mod.buildTrailerSoundtrackPlan(null, { durationSec: 4, sampleRate: 44100 });
    const renderA = mod.renderTrailerSoundtrack(plan);
    const renderB = mod.renderTrailerSoundtrack(plan);
    const wavA = mod.encodeStereoWavPcm16(renderA.left, renderA.right, 44100);
    const wavB = mod.encodeStereoWavPcm16(renderB.left, renderB.right, 44100);

    const expectedBytes = 44 + 4 * 44100 * 4;
    expect(wavA.length).toBe(expectedBytes);
    expect(readAscii(wavA, 0, 4)).toBe("RIFF");
    expect(readAscii(wavA, 8, 4)).toBe("WAVE");
    expect(readAscii(wavA, 12, 4)).toBe("fmt ");
    expect(readAscii(wavA, 36, 4)).toBe("data");

    const view = new DataView(wavA.buffer, wavA.byteOffset, wavA.byteLength);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint16(34, true)).toBe(16);

    expect(renderA.peakAbs).toBeGreaterThan(0.02);
    expect(renderA.peakAbs).toBeLessThanOrEqual(0.92);
    for (let i = 0; i < 2048; i++) expect(wavA[i]).toBe(wavB[i]);
  }, 20_000);

  it("executes the complete 6-beat musical arc across Dawn swell -> Day 43 pulse -> Day 45 clockwork -> 189.33x bloom -> Day 129 tension -> Dmaj9 finale", () => {
    const fullFastPlan = mod.buildTrailerSoundtrackPlan(null, {
      durationSec: 90,
      sampleRate: 8000,
    });
    const rendered = mod.renderTrailerSoundtrack(fullFastPlan);
    const [b1, b2, b3, b4, b5, b6] = rendered.beatStats;

    // Beat 1: Dawn Rise horizon swell — zero bass, clean warm pad swell
    expect(b1!.bassRms).toBe(0);
    expect(b1!.rms).toBeGreaterThan(0.03);

    // Beat 2: Day 43 urgent pulse — strongest driving bass pulse in the trailer
    expect(b2!.bassRms).toBeGreaterThan(0.04);
    expect(b2!.bassRms).toBeGreaterThan(b3!.bassRms * 2);

    // Beat 3: Day 45 hushed clockwork — crisp clockwork escapement surges while bass hushes
    expect(b3!.clockRms).toBeGreaterThan(b2!.clockRms * 2);
    expect(b3!.clockRms).toBeGreaterThan(0.004);

    // Beat 4: 189.33x ascending harmonic bloom — shimmer bloom surges above earlier beats
    expect(b4!.bloomRms).toBeGreaterThan(b2!.bloomRms * 1.5);
    expect(b4!.rms).toBeGreaterThan(b3!.rms);

    // Beat 5: Day 129 brief tension drop — bass cuts to zero, mechanical friction enters
    expect(b5!.bassRms).toBe(0);
    expect(b5!.frictionRms).toBeGreaterThan(0.002);

    // Beat 6: Luminous Dawn Orange Dmaj9 finale — radiant finale bell/chord & click-free release to silence
    expect(b6!.finaleRms).toBeGreaterThan(0.02);
    expect(b6!.frictionRms).toBe(0);
    expect(Math.abs(rendered.left[rendered.numSamples - 1]!)).toBeLessThan(0.002);
    expect(Math.abs(rendered.right[rendered.numSamples - 1]!)).toBeLessThan(0.002);
  }, 20_000);

  it("executes --dry-run cleanly via runCli and prints the 90s trailer cue plan", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const res = mod.runCli(["--dry-run"]);
      expect(res.exitCode).toBe(0);
      expect(res.plan?.durationSec).toBe(90);
      expect(res.plan?.beats).toHaveLength(6);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
