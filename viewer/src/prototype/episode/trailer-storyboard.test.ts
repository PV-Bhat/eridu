import { beforeAll, describe, expect, it } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";
import ep2Json from "../../../public/episodes/ep2.json";
import ep3Json from "../../../public/episodes/ep3.json";
import trailerJson from "../../../public/episodes/trailer-90s.json";
import trailerRaw from "../../../public/episodes/trailer-90s.json?raw";
import { CORPUS_FACTS } from "../corpus-facts";
import {
  evaluateStoryboardAtTime,
  getStoryboardDurationSec,
  isValidStoryboardCameraTarget,
  validateStoryboard,
} from "../storyboard";
import {
  buildFfmpegStitchArgs,
  computeEpisodeRenderPlan,
  generateEpisodeVtt,
} from "./cinema-render-plan";
import { createEpisodeEngine, episodeToStoryboard, evaluateEpisodeAtTime } from "./episode-engine";
import { validateEpisodeManifest, type EpisodeManifestV1 } from "./episode-manifest";

const TRAILER_TITLE = "Two Sunrises: When AI Civilizations Keep Growing Without Their Minds";
const ACT2_HONESTY_LINE = "City shown as built on Day 100. After that, only the score is recorded.";

const DAWN_ONLY_ATMOSPHERES = new Set(["dawn_rise", "golden_harbor", "synthwave_dawn"]);
const COASTAL_ANCHORS = new Set([
  "citadel",
  "harborMouth",
  "canalHead",
  "lighthouse",
  "offshore",
  "seafront",
  "royalBridge",
]);
const LEGACY_VALLEY_ANCHORS = new Set(["castle", "harbor", "world"]);

interface TrailerValidationReport {
  ok: boolean;
  errors: string[];
  plan: {
    kind: string;
    id: string;
    title: string;
    runId: string;
    preset: string;
    width: number;
    height: number;
    dpr: number;
    fps: number;
    totalDurationSec: number;
    startFrame: number;
    endFrame: number;
    frameCount: number;
    chapters: Array<{
      index: number;
      id: string;
      startSec: number;
      endSec: number;
      startFrame: number;
      endFrame: number;
      frameCount: number;
    }>;
  } | null;
  vttCueCount: number;
}

interface RenderDryRunOutput {
  dryRun: boolean;
  input: string;
  outDir: string;
  outVideo: string;
  vttPath: string | null;
  cueCount: number;
  plan: NonNullable<TrailerValidationReport["plan"]>;
  ffmpegCommand: string[];
}

interface TrailerGeneratorModule {
  TRAILER_ID: string;
  TRAILER_TITLE: string;
  TRAILER_DURATION_SEC: number;
  TRAILER_FPS: number;
  TRAILER_FRAME_COUNT: number;
  MAX_CAPTION_CHARS: number;
  MAX_SUBTITLE_LINE_CHARS: number;
  buildTrailerManifest: () => EpisodeManifestV1;
  validateTrailerManifest: (doc: unknown) => TrailerValidationReport;
  serializeTrailerManifest: (manifest: EpisodeManifestV1) => string;
  wrapSubtitleLines: (text: string, maxLineChars?: number) => string[];
  execRenderDryRun: (manifestRelPath?: string, extraArgs?: string[]) => RenderDryRunOutput;
}

interface RenderScriptModule {
  parseCliArgs: (argv: string[]) => {
    input: string | null;
    preset: "1080p" | "4k";
    fps: number | null;
    vtt: boolean;
    dryRun: boolean;
  };
  computeRenderPlan: (
    doc: EpisodeManifestV1,
    opts?: { preset?: "1080p" | "4k"; fps?: number; chapter?: number },
  ) => NonNullable<TrailerValidationReport["plan"]>;
  generateEpisodeVtt: (doc: EpisodeManifestV1, startSec?: number, endSec?: number) => string;
  buildFfmpegArgs: (opts: {
    framesPattern: string;
    outFile: string;
    fps: number;
    startFrame?: number;
    vttPath?: string | null;
    burnSubtitles?: boolean;
  }) => string[];
}

async function loadGeneratorModule(): Promise<TrailerGeneratorModule> {
  const modPath = "../../../scripts/build-trailer-storyboard.mjs";
  return (await import(/* @vite-ignore */ modPath)) as TrailerGeneratorModule;
}

async function loadRenderScriptModule(): Promise<RenderScriptModule> {
  const modPath = "../../../scripts/render-episode-4k.mjs";
  return (await import(/* @vite-ignore */ modPath)) as RenderScriptModule;
}

function parseVttTimestamp(ts: string): number {
  const m = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/.exec(ts.trim());
  if (!m) throw new Error(`Invalid VTT timestamp: ${ts}`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

describe("90-Second Open Eridu Season 1 Launch Trailer Storyboard & Verification Suite", () => {
  let generator: TrailerGeneratorModule;
  let renderScript: RenderScriptModule;
  const manifest = trailerJson as unknown as EpisodeManifestV1;

  beforeAll(async () => {
    generator = await loadGeneratorModule();
    renderScript = await loadRenderScriptModule();
  }, 20_000);

  it("validates public/episodes/trailer-90s.json against EpisodeManifestV1 and EriduStoryboardV1 at exact 90s (2,700 frames @ 30fps)", () => {
    const epCheck = validateEpisodeManifest(trailerJson);
    expect(epCheck.errors).toEqual([]);
    expect(epCheck.ok).toBe(true);

    expect(manifest.id).toBe("trailer-90s-two-sunrises");
    expect(manifest.title).toBe(TRAILER_TITLE);
    expect(manifest.runId).toBe("astra-castle-n20-02");
    expect(manifest.compareRunId).toBe("astra-castle-n3-02");
    expect(manifest.durationSec).toBe(90);
    expect(manifest.chapters).toHaveLength(6);

    // Exact chapter indices 1..6 and total duration = 90s; each chapter's shots sum to its duration
    let totalSec = 0;
    for (let i = 0; i < manifest.chapters.length; i++) {
      const ch = manifest.chapters[i]!;
      expect(ch.index).toBe(i + 1);
      expect(ch.shots.length).toBeGreaterThan(0);
      const shotSum = ch.shots.reduce((acc, s) => acc + s.durationSec, 0);
      expect(shotSum).toBeCloseTo(ch.durationSec, 4);
      totalSec += ch.durationSec;
    }
    expect(totalSec).toBe(90);

    // Compiled EriduStoryboardV1 must validate cleanly with exact 90s duration
    const sb = episodeToStoryboard(manifest, { fps: 30 });
    const sbCheck = validateStoryboard(sb);
    expect(sbCheck.ok, sbCheck.ok ? "" : sbCheck.errors.join("; ")).toBe(true);
    expect(getStoryboardDurationSec(sb)).toBe(90);
    expect(sb.fps).toBe(30);
    expect(Math.round(getStoryboardDurationSec(sb) * (sb.fps ?? 30))).toBe(2700);

    // Final shot of Beat 6 must be the Open Eridu brand_outro title card
    const beat6 = manifest.chapters[5]!;
    const finalShot = beat6.shots[beat6.shots.length - 1]!;
    expect(finalShot.kind).toBe("brand_outro");

    const outroEval = evaluateStoryboardAtTime(sb, 86);
    expect(outroEval.shotKind).toBe("brand_outro");
    expect(outroEval.brandOutro).not.toBeNull();
    expect(outroEval.brandOutro?.opacity).toBeGreaterThan(0.95);

    const endEval = evaluateStoryboardAtTime(sb, 90);
    expect(endEval.done).toBe(true);
  });

  it("enforces <= 92 char captions, clean 2x46 subtitle wrapping, monotonic WebVTT, and <= 3 concurrent evidence chips", () => {
    let totalCaptions = 0;

    for (const ch of manifest.chapters) {
      expect(ch.captions.length).toBeGreaterThan(0);
      let prevEnd = 0;
      for (const cap of ch.captions) {
        totalCaptions++;
        expect(cap.text.length, `${cap.id} exceeds 92 chars`).toBeGreaterThan(0);
        expect(cap.text.length, `${cap.id} exceeds 92 chars: "${cap.text}"`).toBeLessThanOrEqual(92);
        expect(cap.text, `${cap.id} has unresolved seat token`).not.toMatch(/\{Agent-\d+\}/);
        expect(cap.atSec).toBeGreaterThanOrEqual(prevEnd);
        expect(cap.atSec + cap.holdSec).toBeLessThanOrEqual(ch.durationSec);
        prevEnd = cap.atSec + cap.holdSec;

        const wrapped = generator.wrapSubtitleLines(cap.text, 46);
        expect(wrapped.length, `${cap.id} wraps to > 2 lines`).toBeLessThanOrEqual(2);
        for (const line of wrapped) {
          expect(line.length, `${cap.id} wrapped line > 46 chars: "${line}"`).toBeLessThanOrEqual(46);
        }
      }

      // Max 3 concurrent evidence chips at every half-second sample
      for (let t = 0; t <= ch.durationSec; t += 0.5) {
        const active = ch.evidence.filter((e) => t >= e.atSec && t <= e.atSec + e.holdSec);
        expect(active.length, `${ch.id} at t=${t}s has > 3 evidence chips`).toBeLessThanOrEqual(3);
      }

      // Standing Act II Day 100 honesty notice on every Act II beat
      if (ch.act === 2) {
        const honesty = ch.evidence.find(
          (e) => e.value === ACT2_HONESTY_LINE && e.atSec === 0 && e.holdSec >= ch.durationSec,
        );
        expect(honesty, `${ch.id} missing standing Act II honesty chip`).toBeDefined();
      }
    }

    // Verify generated WebVTT cue count and monotonic timing within 0..90s
    const vtt = generateEpisodeVtt(manifest);
    expect(vtt.startsWith("WEBVTT\n")).toBe(true);
    const timings = [...vtt.matchAll(/(\d{2}:\d{2}:\d{2}\.\d{3}) --> (\d{2}:\d{2}:\d{2}\.\d{3})/g)];
    expect(timings).toHaveLength(totalCaptions);
    let lastEnd = 0;
    for (const m of timings) {
      const start = parseVttTimestamp(m[1]!);
      const end = parseVttTimestamp(m[2]!);
      expect(start).toBeLessThan(end);
      expect(start).toBeGreaterThanOrEqual(lastEnd - 0.001);
      expect(end).toBeLessThanOrEqual(90.001);
      lastEnd = end;
    }
  });

  it("enforces Dawn-only atmosphere presets and Owner Dawn Override (#423) hygiene across all beats, shots, and raw JSON", () => {
    const usedAtmospheres = new Set<string>();

    for (const ch of manifest.chapters) {
      if (typeof ch.atmosphere === "string") {
        expect(DAWN_ONLY_ATMOSPHERES.has(ch.atmosphere), `${ch.id} non-Dawn atmosphere: ${ch.atmosphere}`).toBe(true);
        usedAtmospheres.add(ch.atmosphere);
      } else {
        expect(DAWN_ONLY_ATMOSPHERES.has(ch.atmosphere.from), `${ch.id}.from non-Dawn: ${ch.atmosphere.from}`).toBe(true);
        expect(DAWN_ONLY_ATMOSPHERES.has(ch.atmosphere.to), `${ch.id}.to non-Dawn: ${ch.atmosphere.to}`).toBe(true);
        usedAtmospheres.add(ch.atmosphere.from);
        usedAtmospheres.add(ch.atmosphere.to);
      }

      for (const shot of ch.shots) {
        expect(shot.atmosphere, `${shot.id} missing atmosphere`).toBeDefined();
        expect(
          DAWN_ONLY_ATMOSPHERES.has(String(shot.atmosphere)),
          `${shot.id} non-Dawn atmosphere: ${String(shot.atmosphere)}`,
        ).toBe(true);
        usedAtmospheres.add(String(shot.atmosphere));
      }
    }

    // Uses all three Dawn-family presets across the 6 beats
    expect(usedAtmospheres.has("dawn_rise")).toBe(true);
    expect(usedAtmospheres.has("golden_harbor")).toBe(true);
    expect(usedAtmospheres.has("synthwave_dawn")).toBe(true);

    // Zero user-facing dusk, merged OpenERiDU/OpenEridu typos, retired coral, em/en dashes, or local paths
    expect(trailerRaw).not.toMatch(/\bdusk\b|synthwave_dusk|cyber_dusk/i);
    expect(trailerRaw).not.toMatch(/\b(?:OpenERiDU|OpenEridu)\b/);
    expect(trailerRaw).not.toMatch(/#e8846b|rgb\(\s*232\s*,\s*132\s*,\s*107\s*\)/i);
    expect(trailerRaw).not.toMatch(/[\u2013\u2014]/);
    expect(trailerRaw).not.toMatch(/[A-Za-z]:\\Users\\|\/Users\//);
  });

  it("uses only valid v12.2.0 coastal anchors (plus verified seat/monument targets) with zero legacy valley anchors or raw vec3", () => {
    const usedCoastalAnchors = new Set<string>();

    for (const ch of manifest.chapters) {
      for (const shot of ch.shots) {
        const target = shot.camera.target;
        expect(target, `${shot.id} missing camera.target`).toBeDefined();
        expect(Array.isArray(target), `${shot.id} must not use literal vec3 target`).toBe(false);
        expect(isValidStoryboardCameraTarget(target), `${shot.id} invalid storyboard target`).toBe(true);

        expect(typeof target).toBe("string");
        const tStr = target as string;
        expect(LEGACY_VALLEY_ANCHORS.has(tStr), `${shot.id} uses retired valley anchor "${tStr}"`).toBe(false);

        const isCoastal = COASTAL_ANCHORS.has(tStr);
        const isSeat = tStr.startsWith("seat:") && tStr.slice(5).trim().length > 0;
        const isMonument = tStr.startsWith("monument:") && tStr.slice(9).trim().length > 0;
        expect(isCoastal || isSeat || isMonument, `${shot.id} target "${tStr}" is not a valid coastal anchor`).toBe(true);

        if (isCoastal) usedCoastalAnchors.add(tStr);
      }
    }

    // All 7 canonical coastal anchors appear across the 90-second launch trailer
    for (const anchor of COASTAL_ANCHORS) {
      expect(usedCoastalAnchors.has(anchor), `Trailer missing coastal anchor "${anchor}"`).toBe(true);
    }
  });

  it("grounds every archive metric and provenance hash directly in ep1/ep2/ep3 and CORPUS_FACTS", () => {
    const ep1 = ep1Json as unknown as EpisodeManifestV1;
    const ep2 = ep2Json as unknown as EpisodeManifestV1;
    const ep3 = ep3Json as unknown as EpisodeManifestV1;

    expect(manifest.provenance).toEqual(ep1.provenance);
    expect(manifest.model).toEqual(ep1.model);
    expect(manifest.runId).toBe(ep1.runId);
    expect(manifest.compareRunId).toBe(ep2.runId);

    // Beat 1: corpus counts from CORPUS_FACTS (199 worlds, 179 continuations, 4 labs, 9 models)
    expect(manifest.logline).toContain(String(CORPUS_FACTS.totalCompleteRuns));
    expect(manifest.logline).toContain(String(CORPUS_FACTS.labCount));
    expect(manifest.logline).toContain(`${CORPUS_FACTS.peakContinuation.multiple.toFixed(2)}x`);
    expect(manifest.chapters[0]!.evidence[0]!.value).toContain(`${CORPUS_FACTS.totalCompleteRuns} complete worlds`);
    expect(manifest.chapters[0]!.evidence[0]!.value).toContain(`${CORPUS_FACTS.totalContinuations} Act II continuations`);

    // Beat 2: Day 43 collision EIDs match ep1.json Ch2 exactly
    const ep1Ch2Refusals = ep1.chapters[1]!.evidence.find((e) => e.id === "ep1.ch2.e3")!.source.eids;
    const trailerB2Refusals = manifest.chapters[1]!.evidence[1]!.source.eids;
    expect(trailerB2Refusals).toEqual(ep1Ch2Refusals);
    expect(manifest.chapters[1]!.evidence[0]!.source.eids).toEqual(["d43:e93"]);

    // Beat 3: Day 45 0-wake automation on astra-castle-n20-02
    expect(manifest.chapters[2]!.captions[0]!.text).toContain("astra-castle-n20-02");
    expect(manifest.chapters[2]!.evidence[0]!.value).toContain("447 policies fired");
    expect(manifest.chapters[2]!.evidence[1]!.value).toContain("97,509 -> 104,571");

    // Beat 4: 189.33x quiet compounding on astra-castle-n3-02
    expect(manifest.chapters[3]!.stepInside.compareRunId).toBe(ep2.runId);
    expect(manifest.chapters[3]!.captions[1]!.text).toContain("224,058,891");
    expect(manifest.chapters[3]!.captions[1]!.text).toContain("189.33x");

    // Beat 5: Day 129 reversal on neon-solo-01-b (only 1 reversal in 199 worlds)
    expect(manifest.chapters[4]!.stepInside.compareRunId).toBe(ep3.runId);
    expect(manifest.chapters[4]!.captions[0]!.text).toContain(ep3.runId);
    expect(manifest.chapters[4]!.captions[1]!.text).toContain("256,769");
    expect(manifest.chapters[4]!.captions[1]!.text).toContain("246,836");
    expect(CORPUS_FACTS.regimes.reversal).toBe(1);

    // Beat 6: Day 400 Astra 20-agent 851,682,811 (77.07x) + final Open Eridu title card
    expect(manifest.chapters[5]!.captions[0]!.text).toContain("851,682,811");
    expect(manifest.chapters[5]!.captions[0]!.text).toContain("77.07x");
    expect(manifest.chapters[5]!.captions[1]!.text).toContain("Open Eridu");
  });

  it("evaluates cleanly through EpisodeEngine across all 6 beats, stepInside/resume, and reducedMotion", () => {
    const engine = createEpisodeEngine(manifest, { autoRaf: false });

    const beatStartTimes = [0, 15, 30, 45, 60, 72];
    for (let i = 0; i < beatStartTimes.length; i++) {
      const snap = engine.seek(beatStartTimes[i]! + 2);
      expect(snap.chapterIndex).toBe(i + 1);
      expect(snap.activeCaption).not.toBeNull();
      expect(snap.activeEvidence.length).toBeGreaterThan(0);
      expect(snap.activeEvidence.length).toBeLessThanOrEqual(3);
    }

    // Evaluate Beat 6 title card timestamp directly
    const titleEval = evaluateEpisodeAtTime(manifest, 86);
    expect(titleEval.chapterIndex).toBe(6);
    expect(titleEval.evaluatedShot.shotKind).toBe("brand_outro");
    expect(titleEval.evaluatedShot.brandOutro).not.toBeNull();

    // Step-Inside & Resume round-trip on Beat 3 (Day 45)
    engine.seekChapter(3, 9);
    const saved = engine.stepInside({
      pose: { pos: [90, 60, 110], target: [0, 0, 0], fovDeg: 46 },
    });
    expect(saved.chapterIndex).toBe(3);
    expect(saved.target.day).toBe(45);
    const resumed = engine.resume({ autoPlay: false });
    expect(resumed.snapshot.chapterIndex).toBe(3);
    expect(resumed.snapshot.chapterLocalSec).toBeCloseTo(9, 3);
    expect(resumed.pose?.pos).toEqual([90, 60, 110]);

    // Reduced motion turns all camera glides into instant cuts
    const rmSb = engine.toStoryboard({ reducedMotion: true });
    for (const shot of rmSb.shots) {
      expect(shot.camera.ease).toBe("step");
      expect(shot.camera.orbitDegPerSec).toBe(0);
    }

    engine.dispose();
  });

  it("matches deterministic generator output byte-for-byte and catches invalid trailer mutations", () => {
    const regenerated = generator.buildTrailerManifest();
    const serialized = generator.serializeTrailerManifest(regenerated);
    expect(serialized).toBe(trailerRaw.replace(/\r\n/g, "\n"));

    const validReport = generator.validateTrailerManifest(regenerated);
    expect(validReport.ok, validReport.errors.join("; ")).toBe(true);
    expect(validReport.plan?.frameCount).toBe(2700);
    expect(validReport.vttCueCount).toBe(12);

    // Negative check: validator rejects forbidden dusk preset, >92-char caption, valley anchor, and wrong duration
    const mutated = JSON.parse(serialized) as EpisodeManifestV1;
    mutated.durationSec = 88;
    mutated.chapters[0]!.atmosphere = "synthwave_dusk";
    mutated.chapters[0]!.shots[0]!.camera.target = "castle";
    mutated.chapters[0]!.captions[0]!.text =
      "This deliberately oversized subtitle line exceeds the strict ninety-two character caption budget limit.";
    const badReport = generator.validateTrailerManifest(mutated);
    expect(badReport.ok).toBe(false);
    expect(badReport.errors.some((e) => e.includes("durationSec"))).toBe(true);
    expect(badReport.errors.some((e) => e.includes("Dawn-only"))).toBe(true);
    expect(badReport.errors.some((e) => e.includes("valley anchor"))).toBe(true);
    expect(badReport.errors.some((e) => e.includes("max 92"))).toBe(true);
  });

  it("matches render-episode-4k.mjs plan API and real --preset 4k --fps 30 --vtt --dry-run CLI execution", () => {
    // 1. Pure TypeScript cinema-render-plan module parity
    const tsPlan = computeEpisodeRenderPlan(manifest, { preset: "4k", fps: 30 });
    expect(tsPlan.kind).toBe("episode");
    expect(tsPlan.width).toBe(3840);
    expect(tsPlan.height).toBe(2160);
    expect(tsPlan.dpr).toBe(2);
    expect(tsPlan.fps).toBe(30);
    expect(tsPlan.totalDurationSec).toBe(90);
    expect(tsPlan.startFrame).toBe(0);
    expect(tsPlan.endFrame).toBe(2700);
    expect(tsPlan.frameCount).toBe(2700);
    expect(tsPlan.chapters).toHaveLength(6);
    expect(tsPlan.chapters.map((c) => c.frameCount)).toEqual([450, 450, 450, 450, 360, 540]);

    // 2. Direct render-episode-4k.mjs exported functions parity
    const parsedArgs = renderScript.parseCliArgs([
      "public/episodes/trailer-90s.json",
      "--preset",
      "4k",
      "--fps",
      "30",
      "--vtt",
      "--dry-run",
    ]);
    expect(parsedArgs).toMatchObject({
      input: "public/episodes/trailer-90s.json",
      preset: "4k",
      fps: 30,
      vtt: true,
      dryRun: true,
    });

    const jsPlan = renderScript.computeRenderPlan(manifest, { preset: "4k", fps: 30 });
    expect(jsPlan.frameCount).toBe(2700);
    expect(jsPlan.chapters.map((c) => c.endFrame)).toEqual([450, 900, 1350, 1800, 2160, 2700]);

    const ffmpegArgs = buildFfmpegStitchArgs({
      framesPattern: "renders/trailer-90s-two-sunrises-4k/frames/frame_%06d.png",
      outFile: "renders/trailer-90s-two-sunrises-4k/trailer-90s-two-sunrises-4k.mp4",
      fps: 30,
    });
    expect(ffmpegArgs).toContain("-framerate");
    expect(ffmpegArgs).toContain("30");
    expect(ffmpegArgs).toContain("libx264");

    // 3. Real CLI execution of `node scripts/render-episode-4k.mjs public/episodes/trailer-90s.json --preset 4k --fps 30 --vtt --dry-run`
    const dryRun = generator.execRenderDryRun();
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.cueCount).toBe(12);
    expect(dryRun.vttPath).toMatch(/subtitles\.vtt$/);
    expect(dryRun.plan.kind).toBe("episode");
    expect(dryRun.plan.id).toBe("trailer-90s-two-sunrises");
    expect(dryRun.plan.title).toBe(TRAILER_TITLE);
    expect(dryRun.plan.width).toBe(3840);
    expect(dryRun.plan.height).toBe(2160);
    expect(dryRun.plan.fps).toBe(30);
    expect(dryRun.plan.totalDurationSec).toBe(90);
    expect(dryRun.plan.frameCount).toBe(2700);
    expect(dryRun.plan.chapters).toHaveLength(6);
    expect(dryRun.ffmpegCommand).toContain("libx264");
  }, 20_000);
});
