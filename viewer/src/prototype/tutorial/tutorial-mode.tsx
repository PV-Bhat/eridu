import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "preact/hooks";
import {
  consumePendingTutorialMystery,
  initialTutorial,
  MYSTERIES,
  TOUR_BEATS,
  tutorialReducer,
  type MysteryId,
  type Step,
} from "./tutorial-machine";
import { chooseCart, chooseRule } from "./tutorial-data";
import { mysteryShot, tourBeatShot } from "./tutorial-shots";
import {
  LiveAutopilotRuleCard,
  MysteryCardGrid,
  ResourceChainStrip,
  TwinOvertakeScrubber,
} from "./tutorial-panels";
import { DEFAULT_EPISODE } from "../platform/episode-registry";
import type { Doors } from "../platform/open-eridu-landing";
import { landingSeries, millions, type Scores } from "../platform/score-series";
import { seatInFrame } from "../platform/screens";
import { soundscape } from "../soundscape";
import type { MountedObservatoryScene } from "../scene";
import type { ObservatoryState, ResearchDayFrame } from "../types";
import "./tutorial-mode.css";

type Props = Doors & {
  state: ObservatoryState;
  ready: boolean;
  sound: boolean;
  scene: MountedObservatoryScene | null;
  frame: ResearchDayFrame | null;
  patch: (state: Partial<ObservatoryState>) => void;
  machineDay: (day: number | null) => void;
  showcase: () => void;
};

function parseInitialTutorialParam(): { step: number; mystery: MysteryId | null } {
  const staged = consumePendingTutorialMystery();
  const sp = new URLSearchParams(location.search);
  const rawMystery = staged ?? sp.get("mystery");
  const mystery = MYSTERIES.find((m) => m.id === rawMystery)?.id ?? null;
  const rawStep = Number(sp.get("step"));
  return { step: rawStep, mystery };
}

export default function TutorialMode({
  ready,
  scene,
  frame,
  patch,
  machineDay,
  sound,
  navigate,
  atlas,
  watch,
}: Props) {
  const bootParams = useMemo(() => parseInitialTutorialParam(), []);
  const [tut, send] = useReducer(tutorialReducer, bootParams.step, initialTutorial);
  const [beatProgress01, setBeatProgress01] = useState(0);
  const [series, setSeries] = useState<{ winner?: Scores; twin?: Scores }>({});
  const [overtakeDay, setOvertakeDay] = useState(167);
  const mountedMysteryHandled = useRef(false);

  // Deep-link directly into a mystery if `?screen=tutorial&mystery=traffic-jam` was opened!
  useEffect(() => {
    if (mountedMysteryHandled.current || !bootParams.mystery) return;
    mountedMysteryHandled.current = true;
    send({ type: "selectMystery", id: bootParams.mystery });
  }, [bootParams.mystery]);

  // Load real Act II twin scores for Mystery 3 & Beat 6
  useEffect(() => {
    let alive = true;
    void landingSeries()
      .then((d) => {
        if (!alive) return;
        setSeries({
          winner: d.series.find((s) => s.runId === DEFAULT_EPISODE.runId),
          twin: d.series.find((s) => s.runId === DEFAULT_EPISODE.compareRunId),
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const activeBeat = tut.screen !== "mysteries" ? TOUR_BEATS[tut.screen - 1]! : null;
  const activeMysteryObj = tut.activeMystery
    ? MYSTERIES.find((m) => m.id === tut.activeMystery) ?? null
    : null;

  const wantedDay = activeMysteryObj
    ? activeMysteryObj.day
    : activeBeat
      ? activeBeat.step === 6 && tut.lightsOutTriggered
        ? 100
        : activeBeat.day
      : 100;

  const shown = ready && frame?.runName === DEFAULT_EPISODE.runId && frame.day === wantedDay;
  const mossSeat = seatInFrame(frame, "Agent-15") ?? "Agent-15";

  const livePolicyCart = useMemo(() => {
    if (!shown || !scene || !frame) return undefined;
    if (activeMysteryObj?.followPolicyCart) {
      return chooseCart(frame.carts, mossSeat, (id) => !!scene.getGuideAnchor({ kind: "cart", id }));
    }
    return undefined;
  }, [shown, scene, frame, mossSeat, activeMysteryObj]);

  const liveAutopilotRule = useMemo(() => {
    if (!shown || !frame || activeMysteryObj?.id !== "sleeping-city") return undefined;
    return chooseRule(frame, livePolicyCart);
  }, [shown, frame, activeMysteryObj, livePolicyCart]);

  // Cleanup all 3D Director FX & camera states on unmount
  useEffect(() => {
    return () => {
      scene?.stopJourney();
      scene?.setDirectorStageFx?.(null);
      scene?.setEpisodeStageCues(null, null);
      scene?.setInferenceState?.("live");
      scene?.setAmbientMotion(false);
      machineDay(null);
    };
  }, [scene]);

  // Sync URL, simulation day, view lens, and sky atmosphere for active beat or mystery
  useLayoutEffect(() => {
    if (tut.screen !== "mysteries") {
      history.replaceState(null, "", location.pathname + "?screen=tutorial&step=" + tut.screen);
    } else if (tut.activeMystery) {
      history.replaceState(null, "", location.pathname + "?screen=tutorial&mystery=" + tut.activeMystery);
    } else {
      history.replaceState(null, "", location.pathname + "?screen=tutorial");
    }

    if (activeBeat) {
      const lightsOut = activeBeat.step === 6 && tut.lightsOutTriggered;
      patch({
        day: lightsOut ? 100 : activeBeat.day,
        playing: false,
        selectedSeat: null,
        selectedBuilding: null,
        selectedCartId: null,
        selectedPolicyId: null,
        view: activeBeat.view,
        cartFilter: "all",
        atmospherePreset: lightsOut ? "dawn_rise" : activeBeat.atmosphere,
      });
      machineDay(null);
    } else if (activeMysteryObj) {
      const isComeback = activeMysteryObj.id === "lights-out-comeback";
      patch({
        day: activeMysteryObj.day,
        playing: false,
        selectedSeat: null,
        selectedBuilding: null,
        selectedCartId: null,
        selectedPolicyId: null,
        view: activeMysteryObj.view,
        cartFilter: "all",
        atmospherePreset: activeMysteryObj.atmosphere,
      });
      if (isComeback) {
        setOvertakeDay(167);
      }
      machineDay(null);
    } else {
      // Mystery Picker overview over the sunlit Day-100 metropolis
      patch({
        day: 100,
        playing: false,
        selectedSeat: null,
        selectedBuilding: null,
        selectedCartId: null,
        selectedPolicyId: null,
        view: "city",
        atmospherePreset: "golden_harbor",
      });
      machineDay(null);
    }
  }, [tut.screen, tut.activeMystery, tut.lightsOutTriggered, activeBeat, activeMysteryObj]);

  // Drive 3D Director Stage FX, curated camera swoops, and ambient motion once the day frame is live
  useEffect(() => {
    if (!scene || !shown) return;
    scene.stopJourney();
    scene.setAmbientMotion(true);

    if (activeBeat) {
      const lightsOut = activeBeat.step === 6 && tut.lightsOutTriggered;
      if (lightsOut) {
        scene.setInferenceState?.("machine");
        scene.setDirectorStageFx?.({
          preset: "overtake_pillars",
          progress01: 1,
          winnerLabel: "THIS CITY · 851.7M",
          winnerSublabel: "Still growing with zero AI",
          twinLabel: "TWIN CITY · 519.5M",
          twinSublabel: "Overtaken on Day 167",
        });
        scene.setEpisodeStageCues(null, null);
        void tourBeatShot(scene, 6, { lightsOut: true });
      } else {
        scene.setInferenceState?.("live");
        scene.setDirectorStageFx?.(activeBeat.fx);
        scene.setEpisodeStageCues(null, null);
        void tourBeatShot(scene, activeBeat.step, { seat: mossSeat, lightsOut: false });
      }
      if (sound) soundscape.triggerCue(activeBeat.step === 1 ? "dawn" : "chapter");
      return;
    }

    if (activeMysteryObj) {
      if (activeMysteryObj.id === "lights-out-comeback") {
        scene.setInferenceState?.("machine");
        const p = Math.max(0.22, Math.min(1, (overtakeDay - 100) / 300));
        const idx = Math.max(0, Math.min(300, overtakeDay - 100));
        const wScore = series.winner?.scores[idx] ?? 113_970_000;
        const tScore = series.twin?.scores[idx] ?? 113_690_000;
        scene.setDirectorStageFx?.({
          preset: "overtake_pillars",
          progress01: p,
          winnerLabel: `THIS CITY · ${millions(wScore)}`,
          winnerSublabel: `Day ${overtakeDay} · ${overtakeDay >= 167 ? "In the lead!" : "Trailing twin"}`,
          twinLabel: `TWIN CITY · ${millions(tScore)}`,
          twinSublabel: `Day ${overtakeDay} · Same AI, diff seed`,
        });
        scene.setEpisodeStageCues(null, null);
        void mysteryShot(scene, "lights-out-comeback");
      } else {
        scene.setInferenceState?.("live");
        scene.setDirectorStageFx?.(activeMysteryObj.fx);
        scene.setEpisodeStageCues(
          activeMysteryObj.focusMonument
            ? { publicWorks: [activeMysteryObj.focusMonument], activePublicWork: activeMysteryObj.focusMonument }
            : null,
          null,
        );
        void mysteryShot(scene, activeMysteryObj.id, {
          seat: activeMysteryObj.focusSeat,
          cartId: livePolicyCart?.id,
        });
      }
      if (sound) soundscape.triggerCue("chapter");
      return;
    }

    // Mystery picker overview
    scene.setInferenceState?.("live");
    scene.setDirectorStageFx?.({
      preset: "governor_pins",
      badgeText: "PICK A MYSTERY",
      badgeSubtext: "3 wild real moments inside this 3D city",
      accentHex: 0xf08a45,
    });
    scene.setEpisodeStageCues(null, null);
    const castle = scene.getCastleAnchor?.()?.pos ?? [0, 4, 0];
    void scene.directShot?.({
      target: [castle[0], 8, castle[2]],
      distance: 175,
      yawDeg: -26,
      pitchDeg: 28,
      durationMs: 1200,
      ease: "glide",
      orbitDegPerSec: 2.2,
    });
  }, [scene, shown, activeBeat, activeMysteryObj, tut.lightsOutTriggered, mossSeat, livePolicyCart]);

  // Smoothly update Act II overtake day & live 3D pillar labels while scrubbing inside Mystery 3
  function handleScrubOvertake(nextDay: number) {
    setOvertakeDay(nextDay);
    const p = Math.max(0.22, Math.min(1, (nextDay - 100) / 300));
    const idx = Math.max(0, Math.min(300, nextDay - 100));
    const wScore = series.winner?.scores[idx] ?? 113_970_000;
    const tScore = series.twin?.scores[idx] ?? 113_690_000;
    scene?.setDirectorStageFx?.({
      preset: "overtake_pillars",
      progress01: p,
      winnerLabel: `THIS CITY · ${millions(wScore)}`,
      winnerSublabel: `Day ${nextDay} · ${nextDay >= 167 ? "In the lead!" : "Trailing twin"}`,
      twinLabel: `TWIN CITY · ${millions(tScore)}`,
      twinSublabel: `Day ${nextDay} · Same AI, diff seed`,
    });
  }

  // Snappy auto-pacing timer for the 6 animated tour beats
  useEffect(() => {
    if (!activeBeat || !shown || !tut.playing) return;
    const durationMs = activeBeat.durationSec * 1000;
    const startMs = performance.now();
    let raf = 0;
    let triggeredHalfwayLightsOut = false;

    const tick = (now: number) => {
      const elapsed = now - startMs;
      const p = Math.min(1, elapsed / durationMs);
      setBeatProgress01(p);

      // On Beat 6, automatically pull the Lights-Out plug halfway through so the viewer sees BOTH autopilot Zzz AND the surge after it!
      if (activeBeat.step === 6 && !tut.lightsOutTriggered && !triggeredHalfwayLightsOut && p >= 0.46) {
        triggeredHalfwayLightsOut = true;
        if (sound) soundscape.triggerCue("shutoff");
        scene?.setInferenceState?.("shutting", { durationMs: 1200 });
        send({ type: "triggerLightsOut" });
      }

      if (p >= 1) {
        send({ type: "next" });
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    setBeatProgress01(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeBeat?.step, shown, tut.playing]);

  // Keyboard shortcuts: Space (play/pause), ArrowRight/Enter (next), ArrowLeft (back)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.target as Element)?.closest("input,textarea,button,a")) return;
      if (e.code === "Space" && activeBeat) {
        e.preventDefault();
        send({ type: "togglePlay" });
      } else if (e.key === "ArrowRight" && activeBeat) {
        e.preventDefault();
        send({ type: "next" });
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        send({ type: "back" });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeBeat]);

  function openLiveInspect(m: (typeof MYSTERIES)[number]) {
    scene?.setDirectorStageFx?.(null);
    scene?.stopJourney();
    navigate("explore");
    if (m.act2Day) {
      machineDay(overtakeDay);
      patch({ day: 100, view: "score", playing: false });
    } else {
      machineDay(null);
      patch({
        day: m.day,
        view: m.view,
        playing: false,
        selectedSeat: m.focusSeat ?? null,
        cartFilter: m.view === "trade" ? "policy" : "all",
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Render: Interactive Detective Mysteries Finale (Picker or Active Mystery)
  // ---------------------------------------------------------------------------
  if (tut.screen === "mysteries") {
    if (activeMysteryObj) {
      return (
        <>
          <div class="tour-top-pill" role="status">
            <span>{activeMysteryObj.badge}</span>
            <b>{activeMysteryObj.title}</b>
          </div>

          <aside class="tour-hud is-mystery" data-testid="tutorial-mystery-active">
            <div class="tour-kicker-row">
              <span class="tour-kicker">{activeMysteryObj.badge}</span>
              <span class="tour-solved-count">
                {tut.solvedMysteries.length} of {MYSTERIES.length} explored
              </span>
            </div>
            <h2>{activeMysteryObj.revealHeadline}</h2>
            <p>{activeMysteryObj.revealBody}</p>

            {activeMysteryObj.id === "sleeping-city" && liveAutopilotRule && (
              <LiveAutopilotRuleCard rule={liveAutopilotRule} />
            )}

            {activeMysteryObj.id === "lights-out-comeback" && series.winner && (
              <TwinOvertakeScrubber
                winner={series.winner}
                twin={series.twin}
                day={overtakeDay}
                onScrub={handleScrubOvertake}
              />
            )}

            <div class="tour-proof">{activeMysteryObj.proofLine}</div>

            <nav class="tour-nav">
              <button type="button" onClick={() => send({ type: "selectMystery", id: null })}>
                ← All 3 mysteries
              </button>
              <button type="button" onClick={() => openLiveInspect(activeMysteryObj)}>
                Inspect live in 3D
              </button>
              <button
                type="button"
                class="tour-primary"
                onClick={() => watch(DEFAULT_EPISODE)}
              >
                Watch Episode 1 (2:48) →
              </button>
            </nav>
          </aside>
        </>
      );
    }

    return (
      <section class="tour-mysteries-shell" data-testid="tutorial-graduation">
        <header class="tour-mysteries-head">
          <div>
            <span class="tour-kicker">Interactive 3D Detective Mode</span>
            <h2>Now you get the game. Pick a weird mystery to investigate!</h2>
          </div>
          <div class="tour-mysteries-actions">
            <button type="button" onClick={() => send({ type: "replayTour" })}>
              Replay 90s tour
            </button>
            <button type="button" onClick={atlas}>
              Explore 199 cities
            </button>
            <button
              type="button"
              class="tour-primary"
              onClick={() => watch(DEFAULT_EPISODE)}
            >
              Watch Episode 1 →
            </button>
          </div>
        </header>

        <MysteryCardGrid
          mysteries={MYSTERIES}
          solved={tut.solvedMysteries}
          onPick={(id) => send({ type: "selectMystery", id })}
        />
      </section>
    );
  }

  // ---------------------------------------------------------------------------
  // Render: Animated 3D Cutscene Tour (Beats 1..6)
  // ---------------------------------------------------------------------------
  const beat = activeBeat!;
  const isLightsOutReady = beat.step === 6 && !tut.lightsOutTriggered;

  return (
    <>
      {shown && (
        <div class="tour-top-pill" role="status">
          <span>3D Animated Tour · {beat.step} / 6</span>
          <b>{beat.statPill}</b>
        </div>
      )}

      <aside
        class="tour-hud"
        data-testid="tutorial-card"
        data-step={beat.step}
        aria-busy={!shown}
      >
        <div class="tour-pips" role="tablist" aria-label="Animated tour progress">
          {TOUR_BEATS.map((b) => {
            const isPast = b.step < beat.step;
            const isCurrent = b.step === beat.step;
            return (
              <button
                key={b.step}
                type="button"
                class="tour-pip"
                data-past={isPast}
                data-current={isCurrent}
                aria-label={`Beat ${b.step}: ${b.title}`}
                onClick={() => send({ type: "goto", step: b.step as Step })}
              >
                <span
                  style={{
                    transform: `scaleX(${isPast ? 1 : isCurrent ? beatProgress01 : 0})`,
                  }}
                />
              </button>
            );
          })}
        </div>

        <div class="tour-kicker-row">
          <span class="tour-kicker">{beat.kicker}</span>
          <button
            type="button"
            class="tour-play-toggle"
            onClick={() => send({ type: "togglePlay" })}
          >
            {tut.playing ? "Pause" : "Resume"}
          </button>
        </div>

        <h2>
          {beat.step === 6 && tut.lightsOutTriggered
            ? "Plug pulled! Zero AI running, yet it hit 851.7M."
            : beat.title}
        </h2>
        <p>
          {beat.step === 6 && tut.lightsOutTriggered
            ? "Every AI stayed off for 300 straight days. Their autopilot rules blew past the twin city on Day 167 and finished 332.2M ahead!"
            : beat.line}
        </p>

        {beat.chains && <ResourceChainStrip chains={beat.chains} />}

        {isLightsOutReady && shown && (
          <button
            type="button"
            class="tour-plug-btn"
            onClick={() => {
              if (sound) soundscape.triggerCue("shutoff");
              scene?.setInferenceState?.("shutting", { durationMs: 1000 });
              send({ type: "triggerLightsOut" });
            }}
          >
            Pull the Lights-Out plug now ⚡
          </button>
        )}

        <nav class="tour-nav">
          {beat.step > 1 && (
            <button type="button" onClick={() => send({ type: "back" })}>
              ← Back
            </button>
          )}
          <button type="button" onClick={() => send({ type: "skipToMysteries" })}>
            Skip to mysteries
          </button>
          <button
            type="button"
            class="tour-primary"
            disabled={!shown}
            onClick={() => send({ type: "next" })}
          >
            {beat.step === 6 ? "Pick a mystery →" : "Next →"}
          </button>
        </nav>
      </aside>
    </>
  );
}
