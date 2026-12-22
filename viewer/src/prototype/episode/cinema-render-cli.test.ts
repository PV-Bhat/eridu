import { describe, expect, it } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";
import { episodeToStoryboard } from "./episode-engine";
import type { EpisodeManifestV1 } from "./episode-manifest";
import {
  buildFfmpegStitchArgs,
  computeEpisodeRenderPlan,
  generateEpisodeVtt,
  parseEpisodeRenderArgs,
} from "./cinema-render-plan";

const EP1 = ep1Json as unknown as EpisodeManifestV1;

describe("4K Cinema Render CLI plan, chapter slices, VTT, and ffmpeg assembly", () => {
  it("parses CLI flags cleanly including preset, fps, chapter, burn-subtitles, prores, and dry-run", () => {
    const parsed = parseEpisodeRenderArgs([
      "public/episodes/ep1.json",
      "--preset",
      "1080p",
      "--fps",
      "24",
      "--chapter",
      "3",
      "--burn-subtitles",
      "--prores",
      "--dry-run",
    ]);
    expect(parsed.input).toBe("public/episodes/ep1.json");
    expect(parsed.preset).toBe("1080p");
    expect(parsed.fps).toBe(24);
    expect(parsed.chapter).toBe(3);
    expect(parsed.vtt).toBe(true);
    expect(parsed.burnSubtitles).toBe(true);
    expect(parsed.prores).toBe(true);
    expect(parsed.dryRun).toBe(true);
  });

  it("computes exact frame counts and chapter ranges for Episode 1 at 4K 30fps and 1080p 24fps", () => {
    const full4k = computeEpisodeRenderPlan(EP1, { preset: "4k", fps: 30 });
    expect(full4k.kind).toBe("episode");
    expect(full4k.width).toBe(3840);
    expect(full4k.height).toBe(2160);
    expect(full4k.cssWidth).toBe(1920);
    expect(full4k.cssHeight).toBe(1080);
    expect(full4k.dpr).toBe(2);
    expect(full4k.totalDurationSec).toBe(400);
    expect(full4k.frameCount).toBe(12_000);
    expect(full4k.chapters).toHaveLength(6);
    expect(full4k.chapters[0]).toMatchObject({ index: 1, startSec: 0, endSec: 70, startFrame: 0, endFrame: 2100, frameCount: 2100 });
    expect(full4k.chapters[2]).toMatchObject({ index: 3, startSec: 125, endSec: 200, startFrame: 3750, endFrame: 6000, frameCount: 2250 });

    // Single chapter slice at 1080p 24fps: Chapter 3 (75s -> 1,800 frames starting at frame 3,000)
    const ch3 = computeEpisodeRenderPlan(EP1, { preset: "1080p", fps: 24, chapter: 3 });
    expect(ch3.width).toBe(1920);
    expect(ch3.height).toBe(1080);
    expect(ch3.dpr).toBe(1);
    expect(ch3.startSec).toBe(125);
    expect(ch3.endSec).toBe(200);
    expect(ch3.startFrame).toBe(3000);
    expect(ch3.endFrame).toBe(4800);
    expect(ch3.frameCount).toBe(1800);

    // Also accepts compiled EriduStoryboardV1 directly
    const sb = episodeToStoryboard(EP1, { fps: 60 });
    const sbPlan = computeEpisodeRenderPlan(sb, { preset: "4k", fps: 60, startSec: 10, endSec: 20 });
    expect(sbPlan.kind).toBe("storyboard");
    expect(sbPlan.startFrame).toBe(600);
    expect(sbPlan.endFrame).toBe(1200);
    expect(sbPlan.frameCount).toBe(600);
  });

  it("generates valid WebVTT captions with quote attribution and chapter-relative timestamps", () => {
    const fullVtt = generateEpisodeVtt(EP1);
    expect(fullVtt.startsWith("WEBVTT\n")).toBe(true);
    expect(fullVtt).toContain("ep1.ch1.c4");
    expect(fullVtt).toContain("Agent-15 (Day 2):");
    expect(fullVtt).toContain("00:00:52.000 --> 00:01:08.000");
    // Agent tokens like {Agent-14} are cleaned to plain text
    expect(fullVtt).not.toContain("{Agent-14}");
    expect(fullVtt).toContain("Agent-14 gets there first.");

    // Chapter 3 window (125..200s) shifts timestamps to start near 00:00:01.000
    const ch3Vtt = generateEpisodeVtt(EP1, { startSec: 125, endSec: 200 });
    expect(ch3Vtt).toContain("ep1.ch3.c1");
    expect(ch3Vtt).toContain("00:00:01.000 --> 00:00:27.000");
    expect(ch3Vtt).not.toContain("ep1.ch1.c1");
  });

  it("assembles deterministic ffmpeg arguments for H.264, burned VTT subtitles, audio mux, and ProRes", () => {
    const h264 = buildFfmpegStitchArgs({
      framesPattern: "renders/ep1/frames/frame_%06d.png",
      outFile: "renders/ep1/ep1-4k.mp4",
      fps: 30,
      startFrame: 4050,
      vttPath: "C:\\renders\\ep1\\subtitles.vtt",
      burnSubtitles: true,
      audioPath: "renders/ep1/vo.wav",
    });
    expect(h264).toContain("-framerate");
    expect(h264).toContain("30");
    expect(h264).toContain("-start_number");
    expect(h264).toContain("4050");
    expect(h264).toContain("-vf");
    expect(h264.some((a) => a.startsWith("subtitles='C\\:/renders/ep1/subtitles.vtt'"))).toBe(true);
    expect(h264).toContain("libx264");
    expect(h264).toContain("-c:a");
    expect(h264).toContain("aac");
    expect(h264.at(-1)).toBe("renders/ep1/ep1-4k.mp4");

    const prores = buildFfmpegStitchArgs({
      framesPattern: "frames/frame_%06d.png",
      outFile: "ep1-master.mov",
      fps: 24,
      prores: true,
    });
    expect(prores).toContain("prores_ks");
    expect(prores).toContain("yuv422p10le");
    expect(prores).not.toContain("-start_number");
  });
});
