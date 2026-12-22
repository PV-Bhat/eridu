import { describe, expect, it, vi } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";
import { resolveSemanticTargetPosition } from "../cinema-api";
import { parseSemanticCameraTarget, validateStoryboard } from "../storyboard";
import {
  buildChapterTimeline,
  createEpisodeEngine,
  episodeToStoryboard,
  evaluateEpisodeAtTime,
  formatEpisodeFromToken,
  parseEpisodeFromToken,
  type EpisodeAudioClock,
} from "./episode-engine";
import type { EpisodeManifestV1 } from "./episode-manifest";

const EP1 = ep1Json as unknown as EpisodeManifestV1;

describe("EpisodeEngine clock, chapters, seek, speed, and audio sync (v12.3.0)", () => {
  it("computes exact 6-chapter timeline spans totaling 400s and resolves captions + evidence", () => {
    const spans = buildChapterTimeline(EP1);
    expect(spans).toHaveLength(6);
    expect(spans[0]!.startSec).toBe(0);
    expect(spans[0]!.endSec).toBe(70);
    expect(spans[2]!.startSec).toBe(125); // 70 + 55
    expect(spans[5]!.endSec).toBe(400);

    // Chapter 1 at 56s: Agent-15 Day 2 quote card active
    const ch1Eval = evaluateEpisodeAtTime(EP1, 56);
    expect(ch1Eval.chapterIndex).toBe(1);
    expect(ch1Eval.activeCaption?.id).toBe("ep1.ch1.c4");
    expect(ch1Eval.activeCaption?.quote?.seat).toBe("Agent-15");

    // Chapter 3 at 130s (5s into chapter 3): Five civic buildings evidence chip active
    const ch3Eval = evaluateEpisodeAtTime(EP1, 130);
    expect(ch3Eval.chapterIndex).toBe(3);
    expect(ch3Eval.chapterLocalSec).toBeCloseTo(5, 3);
    expect(ch3Eval.activeEvidence.length).toBeGreaterThan(0);
    expect(ch3Eval.activeEvidence.length).toBeLessThanOrEqual(3);
  });

  it("drives performance clock cleanly with 1x / 1.5x speed, seek, back 10s, and chapter stepping", () => {
    let now = 1000;
    const engine = createEpisodeEngine(EP1, {
      nowMs: () => now,
      autoRaf: false,
    });

    engine.play();
    expect(engine.getState().status).toBe("playing");
    expect(engine.getState().clockSource).toBe("performance");

    // Advance 200ms at 1x -> 0.2s
    now += 200;
    let snap = engine.tick();
    expect(snap.timeSec).toBeCloseTo(0.2, 4);

    // Switch to 1.5x and advance 200ms -> +0.3s = 0.5s
    engine.setSpeed(1.5);
    now += 200;
    snap = engine.tick();
    expect(snap.timeSec).toBeCloseTo(0.5, 4);

    // Jump to chapter 3 + 41s, then back 10s -> 31s into chapter 3
    snap = engine.seekChapter(3, 41);
    expect(snap.chapterIndex).toBe(3);
    expect(snap.chapterLocalSec).toBeCloseTo(41, 3);
    snap = engine.back(10);
    expect(snap.chapterLocalSec).toBeCloseTo(31, 3);

    // Next chapter jumps to Chapter 4 start (200s)
    snap = engine.nextChapter();
    expect(snap.chapterIndex).toBe(4);
    expect(snap.chapterLocalSec).toBeCloseTo(0, 3);

    // Prev chapter from 0s jumps to Chapter 3 start (125s)
    snap = engine.prevChapter();
    expect(snap.chapterIndex).toBe(3);
    expect(snap.timeSec).toBeCloseTo(125, 3);

    // Reaching end transitions cleanly to "ended"
    engine.seek(399.95);
    now += 200;
    snap = engine.tick();
    expect(snap.status).toBe("ended");
    expect(snap.timeSec).toBe(400);

    engine.dispose();
  });

  it("locks strictly to VO audio.currentTime when an audio stem clock is attached", () => {
    const audio: EpisodeAudioClock = {
      currentTime: 12.5,
      playbackRate: 1,
      play: vi.fn(),
      pause: vi.fn(),
    };
    const engine = createEpisodeEngine(EP1, { audioClock: audio, autoRaf: false });
    engine.play();
    expect(engine.getState().clockSource).toBe("audio");
    expect(audio.play).toHaveBeenCalledTimes(1);

    audio.currentTime = 77.25;
    const snap = engine.tick();
    expect(snap.timeSec).toBeCloseTo(77.25, 4);
    expect(snap.chapterIndex).toBe(2);

    engine.seek(140);
    expect(audio.currentTime).toBe(140);

    engine.setSpeed(1.5);
    expect(audio.playbackRate).toBe(1.5);

    engine.pause();
    expect(audio.pause).toHaveBeenCalled();
    engine.dispose();
  });

  it("preserves exact chapter, time, pose, and from-token across stepInside() -> resume() round-trip", () => {
    let now = 5000;
    const engine = createEpisodeEngine(EP1, { nowMs: () => now, autoRaf: false });
    engine.seekChapter(3, 41);
    engine.play();

    const savedPose = { pos: [120, 45, 210] as [number, number, number], target: [0, 8, 60] as [number, number, number], fovDeg: 42 };
    const step = engine.stepInside({ pose: savedPose });
    expect(engine.getState().status).toBe("stepped_inside");
    expect(step.chapterIndex).toBe(3);
    expect(step.chapterLocalSec).toBeCloseTo(41, 3);
    expect(step.timeSec).toBeCloseTo(166, 3);
    expect(step.fromToken).toBe("ep1.3@41");
    expect(step.pose).toEqual(savedPose);

    // Time must NOT auto-advance while stepped inside (replaces 12s auto-resume!)
    now += 25_000;
    const stillStepped = engine.tick();
    expect(stillStepped.status).toBe("stepped_inside");
    expect(stillStepped.timeSec).toBeCloseTo(166, 3);

    // Resume restores exact stored frame timestamp and camera pose
    const resumed = engine.resume();
    expect(resumed.snapshot.status).toBe("playing");
    expect(resumed.snapshot.timeSec).toBeCloseTo(166, 3);
    expect(resumed.snapshot.steppedInside).toBeNull();
    expect(resumed.pose).toEqual(savedPose);

    // Token format/parse round-trip
    expect(parseEpisodeFromToken(formatEpisodeFromToken(1, 3, 41))).toEqual({ ep: 1, ch: 3, t: 41 });

    engine.dispose();
  });

  it("converts camera glides to instant cuts under reducedMotion while preserving day progression and valid cinema storyboard", () => {
    const sbNormal = episodeToStoryboard(EP1, { reducedMotion: false });
    const sbReduced = episodeToStoryboard(EP1, { reducedMotion: true });

    expect(validateStoryboard(sbNormal).ok).toBe(true);
    expect(validateStoryboard(sbReduced).ok).toBe(true);

    // Reduced motion collapses yaw range & orbitDegPerSec -> 0, ease -> "step"
    expect(sbReduced.shots[0]!.camera.ease).toBe("step");
    expect(sbReduced.shots[0]!.camera.orbitDegPerSec).toBe(0);
    expect(typeof sbReduced.shots[0]!.camera.yawDeg).toBe("number");

    // Day progression still runs across Chapter 1 (Days 1 -> 2)
    const startEval = evaluateEpisodeAtTime(EP1, 0, { reducedMotion: true });
    const endCh1Eval = evaluateEpisodeAtTime(EP1, 69.9, { reducedMotion: true });
    expect(startEval.day).toBe(1);
    expect(endCh1Eval.day).toBe(2);
  });
});

describe("Semantic coastal anchor camera targets in storyboard & cinema-api (v12.2.0/v12.3.0)", () => {
  it("validates and resolves all named semantic coastal anchors, seat:<id>, and monument:<kind>", () => {
    const anchors = [
      "citadel",
      "harborMouth",
      "canalHead",
      "lighthouse",
      "offshore",
      "seafront",
      "royalBridge",
      "seat:Agent-14",
      "monument:town_hall",
    ] as const;

    const sb = {
      version: 1,
      title: "Coastal Anchor Test",
      shots: anchors.map((target, idx) => ({
        id: `shot-${idx}`,
        durationSec: 2,
        day: 43,
        camera: { kind: "orbit", target, distance: 120, yawDeg: 0, pitchDeg: 30 },
      })),
    };
    const res = validateStoryboard(sb);
    expect(res.ok).toBe(true);

    expect(parseSemanticCameraTarget("seat:Agent-14")).toEqual({ kind: "seat", seat: "Agent-14" });
    expect(parseSemanticCameraTarget("monument:town_hall")).toEqual({ kind: "monument", monument: "town_hall" });

    const resolvedMap: Record<string, [number, number, number]> = {
      citadel: [0, 0, 0],
      harborMouth: [-34, 0, 152],
      canalHead: [-34, 0, -109],
      lighthouse: [513, 0, 181],
      offshore: [0, 0, 340],
      seafront: [0, 0, 152],
      royalBridge: [-34, 0, 18],
    };
    const mockBridge = {
      getScene: () =>
        ({
          resolveAnchor: (name: unknown) => {
            if (typeof name === "string" && name in resolvedMap) {
              return { pos: resolvedMap[name]!, radius: 20 };
            }
            if (name && typeof name === "object" && "seat" in name && (name as { seat: string }).seat === "Agent-14") {
              return { pos: [88, 2, -44] as [number, number, number], radius: 38 };
            }
            if (name && typeof name === "object" && "monument" in name && (name as { monument: string }).monument === "town_hall") {
              return { pos: [24, 4, 16] as [number, number, number], radius: 18 };
            }
            return null;
          },
        }) as unknown as ReturnType<Parameters<typeof resolveSemanticTargetPosition>[1]["getScene"]>,
    };

    expect(resolveSemanticTargetPosition("lighthouse", mockBridge)).toEqual([513, 5, 181]);
    expect(resolveSemanticTargetPosition("harborMouth", mockBridge)).toEqual([-34, 5, 152]);
    expect(resolveSemanticTargetPosition("seat:Agent-14", mockBridge)).toEqual([88, 6, -44]);
    expect(resolveSemanticTargetPosition("monument:town_hall", mockBridge)).toEqual([24, 9, 16]);
  });
});
