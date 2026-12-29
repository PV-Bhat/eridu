import { beforeAll, describe, expect, it, vi } from "vitest";
import ep2Json from "../../../public/episodes/ep2.json";
import ep3Json from "../../../public/episodes/ep3.json";

interface Ep23ChapterPlan {
  index: number;
  id: string;
  title: string;
  act: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  musicalRole: string;
}

interface Ep23Plan {
  episodeNumber: 2 | 3;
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
  chapters: Ep23ChapterPlan[];
  cues: Array<{ kind: string; atSec: number; label: string }>;
}

interface Ep23ChapterStats {
  index: number;
  id: string;
  title: string;
  act: number;
  samples: number;
  rms: number;
  bassRms: number;
  clockRms: number;
  frictionRms: number;
  primaryRms: number;
  siblingRms: number;
}

interface Ep23Rendered {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  startSec: number;
  durationSec: number;
  numSamples: number;
  peakAbs: number;
  rmsDb: number;
  chapterStats: Ep23ChapterStats[];
  plan: Ep23Plan;
}

interface Ep23Module {
  parseCliArgs(argv: string[]): {
    episodeNumber: 2 | 3;
    manifestPath: string | null;
    outPath: string | null;
    durationSec: number | null;
    startSec: number;
    sampleRate: number;
    seed: number | null;
    dryRun: boolean;
    help: boolean;
  };
  buildEpisode23Plan(
    episodeNumber: 2 | 3,
    manifest: unknown,
    options?: Partial<{
      startSec: number;
      durationSec: number;
      sampleRate: number;
      seed: number;
    }>,
  ): Ep23Plan;
  renderEpisode23Soundtrack(plan: Ep23Plan): Ep23Rendered;
  encodeStereoWavPcm16(left: Float32Array, right: Float32Array, sampleRate?: number): Uint8Array;
  runCli(argv: string[]): { exitCode: number; plan?: Ep23Plan; outPath?: string };
}

async function loadEp23Module(): Promise<Ep23Module> {
  const modPath = "../../../scripts/render-ep2-ep3-soundtracks.mjs";
  return (await import(/* @vite-ignore */ modPath)) as Ep23Module;
}

function readAscii(bytes: Uint8Array, offset: number, len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[offset + i] ?? 0);
  return out;
}

describe("Episodes 2 & 3 deterministic procedural Dawn Dreamwave soundtrack renderers", () => {
  let mod: Ep23Module;

  beforeAll(async () => {
    mod = await loadEp23Module();
  }, 30_000);

  it("parses --episode=2|3, --dry-run, --duration, --start, and --out flags cleanly", () => {
    const ep2 = mod.parseCliArgs(["--episode=2", "--dry-run", "--duration=8", "--out=renders/ep2.wav"]);
    expect(ep2.episodeNumber).toBe(2);
    expect(ep2.dryRun).toBe(true);
    expect(ep2.durationSec).toBe(8);
    expect(ep2.outPath).toBe("renders/ep2.wav");

    const ep3 = mod.parseCliArgs(["--episode", "3", "--start=240", "--duration", "12"]);
    expect(ep3.episodeNumber).toBe(3);
    expect(ep3.startSec).toBe(240);
    expect(ep3.durationSec).toBe(12);

    expect(() => mod.parseCliArgs(["--episode=9"])).toThrow(/Unsupported --episode/);
  });

  it("synthesizes Episode 2 (The City That Slept, 360s): sleep-streak hush -> Day 95 factory clockwork -> 7-doubling Dawn sunrise climax", () => {
    const fullPlan = mod.buildEpisode23Plan(2, ep2Json);

    expect(fullPlan.episodeId).toBe("ep2-the-city-that-slept");
    expect(fullPlan.manifestDurationSec).toBe(360);
    expect(fullPlan.durationSec).toBe(360);
    expect(fullPlan.wavBytes).toBe(44 + 360 * 44100 * 4);
    expect(fullPlan.chapters).toHaveLength(6);
    expect(fullPlan.cues.filter((c) => c.kind === "doubling_swell")).toHaveLength(7);

    // Deterministic 4s 44.1 kHz stereo RIFF WAV header check
    const previewPlan = mod.buildEpisode23Plan(2, ep2Json, { durationSec: 4, sampleRate: 44100 });
    const renderA = mod.renderEpisode23Soundtrack(previewPlan);
    const renderB = mod.renderEpisode23Soundtrack(previewPlan);
    const wavA = mod.encodeStereoWavPcm16(renderA.left, renderA.right, 44100);
    const wavB = mod.encodeStereoWavPcm16(renderB.left, renderB.right, 44100);

    expect(wavA.length).toBe(44 + 4 * 44100 * 4);
    expect(readAscii(wavA, 0, 4)).toBe("RIFF");
    expect(readAscii(wavA, 8, 4)).toBe("WAVE");
    expect(renderA.peakAbs).toBeGreaterThan(0.02);
    expect(renderA.peakAbs).toBeLessThanOrEqual(0.92);
    for (let i = 0; i < 2048; i++) expect(wavA[i]).toBe(wavB[i]);

    // Musical arc DSP verification across key chapters (fast 11.025 kHz windows)
    const ch2 = mod.renderEpisode23Soundtrack(
      mod.buildEpisode23Plan(2, ep2Json, { startSec: 70, durationSec: 6, sampleRate: 11025 }),
    ).chapterStats[1]!;
    const ch3 = mod.renderEpisode23Soundtrack(
      mod.buildEpisode23Plan(2, ep2Json, { startSec: 125, durationSec: 6, sampleRate: 11025 }),
    ).chapterStats[2]!;
    const ch4 = mod.renderEpisode23Soundtrack(
      mod.buildEpisode23Plan(2, ep2Json, { startSec: 180, durationSec: 8, sampleRate: 11025 }),
    ).chapterStats[3]!;
    const ch6 = mod.renderEpisode23Soundtrack(
      mod.buildEpisode23Plan(2, ep2Json, { startSec: 344, durationSec: 16, sampleRate: 11025 }),
    );
    const ch6Stats = ch6.chapterStats[5]!;

    // Ch 3 hushed sleep-streak pulse is softer than Ch 2 sunlit pulse
    expect(ch2.bassRms).toBeGreaterThan(ch3.bassRms);
    // Ch 4 Day 95 quiet factory drives prominent clockwork
    expect(ch4.clockRms).toBeGreaterThan(0.003);
    // Ch 6 7-doubling Dawn sunrise climax: zero Act I bass pulse, rich climax pad, click-free fade to silence
    expect(ch6Stats.bassRms).toBe(0);
    expect(ch6Stats.rms).toBeGreaterThan(0.03);
    expect(Math.abs(ch6.left[ch6.numSamples - 1]!)).toBeLessThan(0.002);
    expect(Math.abs(ch6.right[ch6.numSamples - 1]!)).toBeLessThan(0.002);
  }, 20_000);

  it("synthesizes Episode 3 (When the Machine Stops, 360s): twin duet -> Day 117 overtake -> Day 129 friction & decrescendo while sibling ascends", () => {
    const fullPlan = mod.buildEpisode23Plan(3, ep3Json);

    expect(fullPlan.episodeId).toBe("ep3-when-the-machine-stops");
    expect(fullPlan.manifestDurationSec).toBe(360);
    expect(fullPlan.durationSec).toBe(360);
    expect(fullPlan.wavBytes).toBe(44 + 360 * 44100 * 4);
    expect(fullPlan.chapters).toHaveLength(6);
    expect(fullPlan.cues.map((c) => c.kind)).toEqual(
      expect.arrayContaining([
        "twin_duet_open",
        "day117_overtake",
        "day129_reversal_friction",
        "sibling_dawn_ascent",
      ]),
    );

    // Deterministic 4s 44.1 kHz stereo WAV check
    const previewPlan = mod.buildEpisode23Plan(3, ep3Json, { durationSec: 4, sampleRate: 44100 });
    const renderA = mod.renderEpisode23Soundtrack(previewPlan);
    const wavA = mod.encodeStereoWavPcm16(renderA.left, renderA.right, 44100);
    expect(wavA.length).toBe(44 + 4 * 44100 * 4);
    expect(renderA.peakAbs).toBeGreaterThan(0.02);
    expect(renderA.peakAbs).toBeLessThanOrEqual(0.92);

    // Ch 2 (Act I 73-day lead): Primary Left voice leads Sibling Right voice with active duet bass
    const ch2 = mod.renderEpisode23Soundtrack(
      mod.buildEpisode23Plan(3, ep3Json, { startSec: 65, durationSec: 6, sampleRate: 11025 }),
    ).chapterStats[1]!;
    expect(ch2.primaryRms).toBeGreaterThan(ch2.siblingRms);
    expect(ch2.bassRms).toBeGreaterThan(0.015);
    expect(ch2.frictionRms).toBe(0);

    // Ch 5 (Day 129 reversal window 272..294s): bass dissolved, mechanical friction active, Sibling overtakes & ascends over Primary decrescendo!
    const ch5 = mod.renderEpisode23Soundtrack(
      mod.buildEpisode23Plan(3, ep3Json, { startSec: 272, durationSec: 20, sampleRate: 11025 }),
    ).chapterStats[4]!;
    expect(ch5.bassRms).toBe(0);
    expect(ch5.frictionRms).toBeGreaterThan(0.002);
    expect(ch5.siblingRms).toBeGreaterThan(ch5.primaryRms);

    // Ch 6 (What survives when you leave, 346..360s): primary quiet, friction gone, sibling Dawn harmony resolves cleanly
    const ch6 = mod.renderEpisode23Soundtrack(
      mod.buildEpisode23Plan(3, ep3Json, { startSec: 346, durationSec: 14, sampleRate: 11025 }),
    );
    const ch6Stats = ch6.chapterStats[5]!;
    expect(ch6Stats.primaryRms).toBe(0);
    expect(ch6Stats.frictionRms).toBe(0);
    expect(ch6Stats.siblingRms).toBeGreaterThan(0.03);
    expect(Math.abs(ch6.left[ch6.numSamples - 1]!)).toBeLessThan(0.002);
    expect(Math.abs(ch6.right[ch6.numSamples - 1]!)).toBeLessThan(0.002);
  }, 20_000);

  it("executes --dry-run cleanly via runCli for both Episode 2 and Episode 3", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const r2 = mod.runCli(["--episode=2", "--dry-run"]);
      expect(r2.exitCode).toBe(0);
      expect(r2.plan?.episodeNumber).toBe(2);
      expect(r2.plan?.durationSec).toBe(360);

      const r3 = mod.runCli(["--episode=3", "--dry-run"]);
      expect(r3.exitCode).toBe(0);
      expect(r3.plan?.episodeNumber).toBe(3);
      expect(r3.plan?.durationSec).toBe(360);
    } finally {
      spy.mockRestore();
    }
  });
});
