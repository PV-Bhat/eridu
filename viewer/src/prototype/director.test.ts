import { describe, expect, it } from "vitest";
import {
  DIRECTOR_COOLDOWN_MS,
  DIRECTOR_MIN_DWELL_MS,
  DIRECTOR_YIELD_MS,
  createDirectorState,
  directorSpeedGate,
  step,
  suggestBeatVisualChoreography,
} from "./director";
import type { StoryBeat } from "./story-beats";

function makeBeat(id: string, kind: StoryBeat["kind"], salience: number, day = 10, seat?: string): StoryBeat {
  return {
    id,
    day,
    kind,
    salience,
    title: `Beat ${id}`,
    line: `Evidence line for ${id}`,
    ...(seat ? { seat } : {}),
    focus: seat ? { kind: "seat", seat, radius: 18 } : { kind: "castle", radius: 24 },
    evidence: `${kind} test`,
  };
}

describe("director state machine", () => {
  it("gates automated cuts by playback speed", () => {
    expect(directorSpeedGate(1)).toBe(0.5);
    expect(directorSpeedGate(2)).toBe(0.7);
    expect(directorSpeedGate(4)).toBe(0.9);
    expect(directorSpeedGate(8)).toBe(0.9);

    const s0 = createDirectorState({ speed: 4 });
    const rLow = step(s0, { type: "beats", beats: [makeBeat("b1", "rank_change", 0.75)] }, 1000);
    expect(rLow.shot).toBeUndefined();
    expect(rLow.chronicleBeats).toHaveLength(1);

    const rHigh = step(rLow.state, { type: "beats", beats: [makeBeat("b2", "castle_up", 1.0)] }, 2000);
    expect(rHigh.shot).toBeDefined();
    expect(rHigh.shot!.beatId).toBe("b2");
  });

  it("merges same-day beats into a single highest-salience shot and sends all to chronicle", () => {
    const s0 = createDirectorState({ speed: 1 });
    const res = step(
      s0,
      {
        type: "beats",
        beats: [
          makeBeat("low", "board_post", 0.4),
          makeBeat("mid", "rank_change", 0.75),
          makeBeat("top", "monument_done", 0.95),
        ],
      },
      10_000,
    );
    expect(res.shot).toBeDefined();
    expect(res.shot!.beatId).toBe("top");
    expect(res.chronicleBeats.map((b) => b.id)).toEqual(["top", "mid", "low"]);
  });

  it("enforces minimum dwell & cooldown, queues pending beats, and preempts on +0.25 salience margin", () => {
    const s0 = createDirectorState({ speed: 1 });
    const r1 = step(s0, { type: "beats", beats: [makeBeat("first", "tower_rises", 0.5, 10)] }, 10_000);
    expect(r1.shot).toBeDefined();

    // 1.5s later: queued in pending (not dropped!) because < 2.5s preempt window
    const r2 = step(r1.state, { type: "beats", beats: [makeBeat("mon", "monument_done", 0.95, 11)] }, 11_500);
    expect(r2.shot).toBeUndefined();
    expect(r2.state.pending?.beat.id).toBe("mon");

    // 2.6s after first cut: pending monument (+0.45 margin >= +0.25) preempts cleanly on tick!
    const rPreempt = step(r2.state, { type: "tick", day: 11 }, 12_600);
    expect(rPreempt.shot).toBeDefined();
    expect(rPreempt.shot!.beatId).toBe("mon");
    expect(rPreempt.state.pending).toBeNull();

    // 3s later: salience 1.0 interrupts immediately
    const r3 = step(rPreempt.state, { type: "beats", beats: [makeBeat("urgent", "castle_up", 1.0, 12)] }, 15_600);
    expect(r3.shot).toBeDefined();
    expect(r3.shot!.beatId).toBe("urgent");

    // After dwell + cooldown passes, another beat may cut
    const after = 15_600 + r3.shot!.durationMs + DIRECTOR_MIN_DWELL_MS + DIRECTOR_COOLDOWN_MS;
    const r4 = step(r3.state, { type: "beats", beats: [makeBeat("later", "trade_boom", 0.6, 15)] }, after);
    expect(r4.shot).toBeDefined();
    expect(r4.shot!.beatId).toBe("later");
  });

  it("fires a non-preempting pending beat on tick once cooldown clears and drops stale beats", () => {
    const s0 = createDirectorState({ speed: 1 });
    const r1 = step(s0, { type: "beats", beats: [makeBeat("lead", "rank_change", 0.75, 10)] }, 10_000);
    expect(r1.shot).toBeDefined();

    // 1s later: 0.80 first_guild (+0.05 margin) waits in pending
    const r2 = step(r1.state, { type: "beats", beats: [makeBeat("guild", "first_guild", 0.8, 10)] }, 11_000);
    expect(r2.shot).toBeUndefined();
    expect(r2.state.pending?.beat.id).toBe("guild");

    // After dwell + cooldown clears (7s < 8s max age), pending fires on tick
    const readyAt = 10_000 + r1.shot!.durationMs + DIRECTOR_MIN_DWELL_MS;
    const rFire = step(r2.state, { type: "tick", day: 11 }, readyAt);
    expect(rFire.shot).toBeDefined();
    expect(rFire.shot!.beatId).toBe("guild");
    expect(rFire.state.pending).toBeNull();
  });

  it("yields to user camera input in both director and follow modes for 12s", () => {
    const s0 = createDirectorState({ speed: 1 });
    const rYield = step(s0, { type: "user_input" }, 5_000);
    expect(rYield.yieldRemainingSec).toBe(12);

    const rDuring = step(rYield.state, { type: "beats", beats: [makeBeat("b1", "castle_up", 1.0)] }, 10_000);
    expect(rDuring.shot).toBeUndefined();
    expect(rDuring.yieldRemainingSec).toBe(7);

    const rAfter = step(rDuring.state, { type: "beats", beats: [makeBeat("b2", "castle_up", 1.0)] }, 5_000 + DIRECTOR_YIELD_MS + 10);
    expect(rAfter.shot).toBeDefined();
    expect(rAfter.yieldRemainingSec).toBe(0);

    // Follow mode also yields for 12s on user input
    const f0 = createDirectorState({ mode: "follow", followSeat: "seat-1" });
    const fYield = step(f0, { type: "user_input" }, 2_000);
    expect(fYield.yieldRemainingSec).toBe(12);
    const fMid = step(fYield.state, { type: "tick" }, 7_000);
    expect(fMid.yieldRemainingSec).toBe(7);
  });

  it("never auto-returns to establishing shot while paused", () => {
    const s0 = createDirectorState({ speed: 1, playing: true });
    const r1 = step(s0, { type: "beats", beats: [makeBeat("b1", "rank_change", 0.75)] }, 10_000);
    expect(r1.state.atEstablishing).toBe(false);

    const paused = step(r1.state, { type: "set_playing", playing: false }, 12_000);
    const later = 10_000 + r1.shot!.durationMs + DIRECTOR_MIN_DWELL_MS + DIRECTOR_COOLDOWN_MS + 5_000;
    const rTickPaused = step(paused.state, { type: "tick" }, later);
    expect(rTickPaused.shot).toBeUndefined();
    expect(rTickPaused.state.atEstablishing).toBe(false);

    const resumed = step(rTickPaused.state, { type: "set_playing", playing: true }, later + 100);
    const rTickResumed = step(resumed.state, { type: "tick" }, later + 200);
    expect(rTickResumed.shot).toBeDefined();
    expect(rTickResumed.shot!.beatId).toBe("establishing");
  });

  it("uses 400ms cut ease when reducedMotion is enabled", () => {
    const s0 = createDirectorState({ speed: 1, reducedMotion: true });
    const res = step(s0, { type: "beats", beats: [makeBeat("rm", "castle_up", 1.0)] }, 1_000);
    expect(res.shot).toBeDefined();
    expect(res.shot!.ease).toBe("cut");
    expect(res.shot!.durationMs).toBe(400);
    expect(res.shot!.orbitDegPerSec).toBe(0);
  });

  it("returns to establishing shot after dwell expires", () => {
    const s0 = createDirectorState({ speed: 1 });
    const r1 = step(s0, { type: "beats", beats: [makeBeat("b1", "rank_change", 0.75)] }, 10_000);
    expect(r1.state.atEstablishing).toBe(false);

    const later = 10_000 + r1.shot!.durationMs + DIRECTOR_MIN_DWELL_MS + DIRECTOR_COOLDOWN_MS;
    const r2 = step(r1.state, { type: "tick" }, later);
    expect(r2.shot).toBeDefined();
    expect(r2.shot!.beatId).toBe("establishing");
    expect(r2.state.atEstablishing).toBe(true);
  });

  it("suggests layer/filter/curtain/atmosphere choreography and attaches it only when choreographLayers is true", () => {
    const tradeChoreo = suggestBeatVisualChoreography(makeBeat("tb", "trade_boom", 0.6));
    expect(tradeChoreo.recommendedView).toBe("trade");
    expect(tradeChoreo.curtainSweep).toEqual({ from: 0.15, to: 0.85, rightView: "trade" });

    const policyChoreo = suggestBeatVisualChoreography(makeBeat("ps", "policy_surge", 0.55));
    expect(policyChoreo.recommendedView).toBe("policies");

    const rankChoreo = suggestBeatVisualChoreography(makeBeat("rc", "rank_change", 0.75, 12, "seat-2"));
    expect(rankChoreo.recommendedView).toBe("custom");
    expect(rankChoreo.recommendedFilter?.highlightSeats).toEqual(["seat-2"]);
    expect(rankChoreo.recommendedFilter?.dimOthers).toBe(true);

    expect(suggestBeatVisualChoreography(makeBeat("sh", "inference_shutoff", 1.0)).atmosphereHint).toBe("cyber_dusk");
    expect(suggestBeatVisualChoreography(makeBeat("cu", "castle_up", 1.0)).atmosphereHint).toBe("golden_hour");

    // Disabled by default (backwards compatibility)
    const sOff = createDirectorState({ speed: 1 });
    expect(sOff.choreographLayers).toBe(false);
    const rOff = step(sOff, { type: "beats", beats: [makeBeat("tb1", "trade_boom", 0.6, 10)] }, 10_000);
    expect(rOff.shot?.recommendedView).toBeUndefined();
    expect(rOff.shot?.curtainSweep).toBeUndefined();

    // Enabled via event
    const enabled = step(sOff, { type: "set_choreograph_layers", enabled: true }, 1_000);
    expect(enabled.state.choreographLayers).toBe(true);
    const rOn = step(enabled.state, { type: "beats", beats: [makeBeat("tb2", "trade_boom", 0.6, 11)] }, 10_000);
    expect(rOn.shot?.recommendedView).toBe("trade");
    expect(rOn.shot?.curtainSweep).toEqual({ from: 0.15, to: 0.85, rightView: "trade" });
  });
});
