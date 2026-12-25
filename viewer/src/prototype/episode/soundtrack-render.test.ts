import { beforeAll, describe, expect, it, vi } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";

interface SoundtrackChapterPlan {
  index: number;
  id: string;
  title: string;
  act: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  musicalRole: string;
}

interface SoundtrackCuePlan {
  kind: string;
  atSec: number;
  label: string;
}

interface SoundtrackPlan {
  episodeId: string;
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
  shutoffAtSec: number;
  act2StartSec: number;
  endCardStartSec: number;
  chapters: SoundtrackChapterPlan[];
  cues: SoundtrackCuePlan[];
}

interface ChapterRenderStats {
  index: number;
  id: string;
  title: string;
  act: number;
  samples: number;
  rms: number;
  bassRms: number;
  clockRms: number;
}

interface RenderedSoundtrack {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  startSec: number;
  durationSec: number;
  numSamples: number;
  peakAbs: number;
  rmsDb: number;
  chapterStats: ChapterRenderStats[];
  plan: SoundtrackPlan;
}

interface SoundtrackModule {
  DEFAULT_SAMPLE_RATE: number;
  WAV_HEADER_BYTES: number;
  parseCliArgs(argv: string[]): {
    input: string | null;
    outPath: string | null;
    durationSec: number | null;
    startSec: number;
    sampleRate: number;
    bpm: number;
    seed: number;
    dryRun: boolean;
    help: boolean;
  };
  buildSoundtrackPlan(
    manifest: unknown,
    options?: Partial<{
      startSec: number;
      durationSec: number;
      sampleRate: number;
      bpm: number;
      seed: number;
    }>,
  ): SoundtrackPlan;
  renderSoundtrackBuffer(plan: SoundtrackPlan): RenderedSoundtrack;
  encodeStereoWavPcm16(left: Float32Array, right: Float32Array, sampleRate?: number): Uint8Array;
  runCli(argv: string[]): { exitCode: number; plan?: SoundtrackPlan; outPath?: string };
}

async function loadSoundtrackModule(): Promise<SoundtrackModule> {
  const modPath = "../../../scripts/render-ep1-soundtrack.mjs";
  return (await import(/* @vite-ignore */ modPath)) as SoundtrackModule;
}

function readAscii(bytes: Uint8Array, offset: number, len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[offset + i] ?? 0);
  return out;
}

describe("Episode 1 offline procedural Dawn Dreamwave soundtrack renderer", () => {
  let mod: SoundtrackModule;

  beforeAll(async () => {
    mod = await loadSoundtrackModule();
  }, 30_000);

  it("parses CLI flags cleanly including --dry-run, --duration=10, --start, and --out", () => {
    const parsed = mod.parseCliArgs([
      "public/episodes/ep1.json",
      "--dry-run",
      "--duration=10",
      "--start=332",
      "--sample-rate",
      "44100",
      "--bpm=84",
      "--out=renders/test.wav",
    ]);

    expect(parsed.input).toBe("public/episodes/ep1.json");
    expect(parsed.dryRun).toBe(true);
    expect(parsed.durationSec).toBe(10);
    expect(parsed.startSec).toBe(332);
    expect(parsed.sampleRate).toBe(44100);
    expect(parsed.bpm).toBe(84);
    expect(parsed.outPath).toBe("renders/test.wav");
  });

  it("aligns the soundtrack plan 1:1 with Episode 1 chapters and cues", () => {
    const plan = mod.buildSoundtrackPlan(ep1Json);
    const totalDur = ep1Json.chapters.reduce((acc, c) => acc + c.durationSec, 0);

    expect(plan.episodeId).toBe("ep1-the-minds-went-quiet");
    expect(plan.manifestDurationSec).toBe(totalDur);
    expect(plan.durationSec).toBe(totalDur);
    expect(plan.sampleRate).toBe(44100);
    expect(plan.numSamples).toBe(totalDur * 44100);
    expect(plan.wavBytes).toBe(44 + totalDur * 44100 * 4);

    expect(plan.chapters).toHaveLength(6);
    let cursor = 0;
    for (let i = 0; i < ep1Json.chapters.length; i++) {
      const ch = ep1Json.chapters[i]!;
      expect(plan.chapters[i]).toMatchObject({
        index: ch.index,
        startSec: cursor,
        endSec: cursor + ch.durationSec,
        act: ch.act,
      });
      cursor += ch.durationSec;
    }

    const act2Start = plan.chapters[5]!.startSec;
    expect(plan.act2StartSec).toBe(act2Start);
    expect(plan.shutoffAtSec).toBeGreaterThan(plan.chapters[4]!.startSec);
    expect(plan.shutoffAtSec).toBeLessThan(act2Start);
    expect(plan.endCardStartSec).toBeGreaterThan(act2Start);
    expect(plan.endCardStartSec).toBeLessThan(totalDur);
    expect(plan.cues.map((c) => c.kind)).toEqual(
      expect.arrayContaining([
        "dawn_swell",
        "bass_entry",
        "chapter_chime",
        "shutoff_sigh",
        "shutoff_bell",
        "act2_quiet_minds",
        "dawn_end_card",
      ]),
    );
  });

  it("renders a deterministic 5-second 44.1kHz 16-bit stereo PCM WAV with valid RIFF headers and zero clipping", () => {
    const plan = mod.buildSoundtrackPlan(ep1Json, { durationSec: 5, sampleRate: 44100 });

    const renderA = mod.renderSoundtrackBuffer(plan);
    const renderB = mod.renderSoundtrackBuffer(plan);
    const wavA = mod.encodeStereoWavPcm16(renderA.left, renderA.right, renderA.sampleRate);
    const wavB = mod.encodeStereoWavPcm16(renderB.left, renderB.right, renderB.sampleRate);

    // Exact 44.1 kHz 16-bit stereo RIFF WAV header & byte length
    const expectedBytes = 44 + 5 * 44100 * 4;
    expect(wavA.length).toBe(expectedBytes);
    expect(readAscii(wavA, 0, 4)).toBe("RIFF");
    expect(readAscii(wavA, 8, 4)).toBe("WAVE");
    expect(readAscii(wavA, 12, 4)).toBe("fmt ");
    expect(readAscii(wavA, 36, 4)).toBe("data");

    const view = new DataView(wavA.buffer, wavA.byteOffset, wavA.byteLength);
    expect(view.getUint32(4, true)).toBe(expectedBytes - 8);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // stereo
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(28, true)).toBe(44100 * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(5 * 44100 * 4);

    // Cinema mastering loudness & headroom invariants
    expect(renderA.peakAbs).toBeGreaterThan(0.02);
    expect(renderA.peakAbs).toBeLessThanOrEqual(0.92);
    expect(renderA.rmsDb).toBeGreaterThan(-42);
    expect(renderA.rmsDb).toBeLessThan(-6);

    // Bit-exact determinism across runs
    expect(wavA.length).toBe(wavB.length);
    for (let i = 0; i < 4096; i++) {
      expect(wavA[i]).toBe(wavB[i]);
    }
  }, 20_000);

  it("transitions musically from Act I bass pulse to Act II quiet clockwork bed and resolves softly on the Dawn end card", () => {
    const fullPlan = mod.buildSoundtrackPlan(ep1Json);
    const ch2Start = fullPlan.chapters[1]!.startSec;
    const ch6Start = fullPlan.chapters[5]!.startSec;

    // Act I (Ch 2): warm pad + active muted bass pulse, zero clockwork ticks
    const act1Plan = mod.buildSoundtrackPlan(ep1Json, {
      startSec: ch2Start,
      durationSec: 6,
      sampleRate: 11025,
    });
    const act1 = mod.renderSoundtrackBuffer(act1Plan);
    const ch2Stats = act1.chapterStats[1]!;
    expect(ch2Stats.rms).toBeGreaterThan(0.03);
    expect(ch2Stats.bassRms).toBeGreaterThan(0.015);
    expect(ch2Stats.clockRms).toBe(0);

    // Act II (Ch 6): bass pulse completely dissolved, sparse pad + quiet clockwork ticks active
    const act2Plan = mod.buildSoundtrackPlan(ep1Json, {
      startSec: ch6Start + 2,
      durationSec: 8,
      sampleRate: 11025,
    });
    const act2 = mod.renderSoundtrackBuffer(act2Plan);
    const ch6Stats = act2.chapterStats[5]!;
    expect(ch6Stats.rms).toBeGreaterThan(0.015);
    expect(ch6Stats.bassRms).toBe(0);
    expect(ch6Stats.clockRms).toBeGreaterThan(0.001);

    // Final Dawn End Card: warm Dawn chord swells & releases smoothly to silence
    const endStart = Math.max(ch6Start, fullPlan.endCardStartSec);
    const endPlan = mod.buildSoundtrackPlan(ep1Json, {
      startSec: endStart,
      durationSec: fullPlan.manifestDurationSec - endStart,
      sampleRate: 11025,
    });
    const endCard = mod.renderSoundtrackBuffer(endPlan);
    expect(endCard.peakAbs).toBeGreaterThan(0.04);
    expect(Math.abs(endCard.left[endCard.numSamples - 1]!)).toBeLessThan(0.002);
    expect(Math.abs(endCard.right[endCard.numSamples - 1]!)).toBeLessThan(0.002);
  }, 20_000);

  it("executes --dry-run cleanly via runCli and prints the Episode 1 cue plan", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const res = mod.runCli(["--dry-run"]);
      expect(res.exitCode).toBe(0);
      expect(res.plan?.durationSec).toBe(ep1Json.durationSec);
      expect(res.plan?.chapters).toHaveLength(6);
      expect(logSpy).toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
    }
  });
});
