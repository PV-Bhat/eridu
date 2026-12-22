import { useEffect, useRef, useState } from "preact/hooks";
import type { MountedObservatoryScene } from "../scene";
import type { AfterlifeSeries, AtmospherePreset, ObservatoryState, ResearchDayFrame, RunOption } from "../types";
import { deriveBeats, deriveMachineBeats, summarizeSeek } from "../story-beats";
import { buildShareLinkUrl, parseShareLinkUrl, type ShareLinkState, type ShareScreenId } from "../share-link";
import { createEpisodeEngine, parseEpisodeFromToken, type EpisodeCameraPose, type EpisodeEngine,
  type EpisodeSnapshot, type EpisodeStepInsideSnapshot } from "../episode/episode-engine";
import type { StepInsideTarget } from "../episode/episode-manifest";
import { computeCameraPoseFromEvaluated, parseSemanticCameraTarget } from "../storyboard";
import { resolveSoundscapeAtmosphere, soundscape } from "../soundscape";
import { FEATURE, fetchEpisode, loadPlatformDay, onPlatformDayProgress } from "./platform-manifest";
import { applyPlatformSeoToDocument, PLATFORM_VERSION, resolvePlatformSeo, type PlatformSeoRouteInput } from "../platform-seo";

export type Screen = ShareScreenId;
export type Navigate = (screen: Screen) => void;

export function screenFromSearch(search: string): Screen {
  const route = parseShareLinkUrl(search);
  const params = new URLSearchParams(search);
  if (!params.has("screen") && params.has("run")) return "explore";
  if (route.screen) return route.screen;
  return ["run", "source", "sourceId", "city", "day", "era", "panel", "lens", "view", "pose", "zoom", "from", "follow", "beat",
    "gallery", "classic", "cinema", "arrival_preview"].some(key => params.has(key)) ? "explore" : "home";
}

// Preserve the existing viewer parameters (community city, filters, skyline, comparison).
// The canonical builder validates tokens and rounds chapter-local time only at the URL boundary.
export function platformUrl(url: URL, screen: Screen, fields: ShareLinkState) {
  const built = buildShareLinkUrl(url.pathname, { ...fields, screen });
  new URL(built, url.origin).searchParams.forEach((value, key) => url.searchParams.set(key, value));
  return url.href;
}

export function seatInFrame(frame: ResearchDayFrame | null, seat?: string | null) {
  if (!seat || !frame) return null;
  const exact = frame.agents.find(agent => agent.seat === seat);
  if (exact) return exact.seat;
  const number = /^Agent-(\d+)$/i.exec(seat);
  const legacy = /^S(\d+)$/i.exec(seat);
  const index = number ? Number(number[1]) - 1 : legacy ? Number(legacy[1]) : -1;
  return frame.agents[index]?.seat ?? null;
}

// Resolve shared captions from the replay. URL tokens never become display text.
export function useSharedBeat(entry: ShareLinkState, frame: ResearchDayFrame | null, run: RunOption | undefined,
  series: AfterlifeSeries | null, day: number | undefined, ready: boolean,
  show: (caption: { id: string; title: string; day: number } | null) => void) {
  const resolved = useRef(false);
  useEffect(() => {
    const id = entry.beat;
    if (resolved.current || !ready || !id || !frame || !day || entry.day !== day ||
        (entry.run && entry.run !== frame.runName && entry.run !== frame.sourceId && entry.run !== frame.submission?.slug)) return;
    if (day > frame.totalDays && series?.runName !== frame.runName) return;
    const controller = new AbortController();
    const resolve = async () => {
      const fallback = /^reel:fallback:([0-2])$/.exec(id);
      if (fallback) return ["Valley overview", "River and harbor", "Citadel piazza"][Number(fallback[1])];
      const milestone = /^milestone:(\d+)$/.exec(id);
      if (milestone) {
        const item = frame.milestones?.[Number(milestone[1])];
        return item?.day === day ? item.title : undefined;
      }
      if (id === "reel:final" && day === frame.totalDays) return "Day " + day + " — the last thought";
      if (id === "reel:machine" && series?.lastDay === day) return "×" + series.multToEnd.toFixed(1) + " since the minds went quiet";
      if (!id.startsWith(frame.runName + ":" + day + ":")) return;
      if (series && day > frame.totalDays) return deriveMachineBeats(series, day - 1, day).find(b => b.id === id)?.title;
      const seek = /:seek_summary:seek-(\d+)$/.exec(id);
      const previous = seek ? Number(seek[1]) : day - 1;
      if (previous < 1 || previous >= day) return;
      const before = await loadPlatformDay(run, frame.sourceId, previous, controller.signal, false);
      const beat = seek ? summarizeSeek(before, frame) :
        deriveBeats(before, frame, { followSeat: entry.follow }).find(b => b.id === id);
      return beat?.id === id ? beat.title : undefined;
    };
    void resolve().then(title => {
      if (controller.signal.aborted || !title) return;
      resolved.current = true;
      show({ id, day, title });
    }).catch(() => { /* An archive without the previous day can still restore the view. */ });
    return () => {
      controller.abort();
      if (resolved.current) show(null);
    };
  }, [ready, frame?.sourceId, day, series?.runName, entry, show]);
}

function readPose(scene: MountedObservatoryScene, fovDeg?: number): EpisodeCameraPose {
  const p = scene.getCameraPose();
  return { pos: [p[0]!, p[1]!, p[2]!], target: [p[3]!, p[4]!, p[5]!], fovDeg };
}

function shotPose(scene: MountedObservatoryScene, frame: ResearchDayFrame | null, snap: EpisodeSnapshot) {
  const cam = snap.evaluatedShot.camera;
  const focus = parseSemanticCameraTarget(cam.target);
  const solve = (pos: EpisodeCameraPose["target"]) => computeCameraPoseFromEvaluated(cam, pos);
  const cues = snap.shot?.stageCues;
  if (cues?.roleGroups?.length) {
    // Look down the long streets so the near plazas stay inside the letterbox.
    const seats = cues.roleGroups.map(({ seat }) => scene.getSeatAnchor?.(seatInFrame(frame, seat) ?? seat));
    const xs = seats.flatMap(a => a ? [a.pos[0]] : []);
    const zs = seats.flatMap(a => a ? [a.pos[2]] : []);
    if (xs.length) {
      const centre = (Math.min(...xs) + Math.max(...xs)) / 2;
      const span = Math.max(...xs) - Math.min(...xs);
      const front = Math.max(...zs);
      const depth = front - Math.min(...zs);
      const halfHeight = Math.max(depth * 0.60, span * 0.64 / (window.innerWidth / window.innerHeight));
      return computeCameraPoseFromEvaluated({
        ...cam, yawDeg: cam.yawDeg * 0.12, pitchDeg: 39 + cam.pitchDeg * 0.15,
        fovDeg: Math.max(cam.fovDeg, 2 * Math.atan(halfHeight / cam.distance) * 180 / Math.PI),
      }, [centre, 2, front - depth * 0.22]);
    }
  }
  if (cues?.publicWorks?.length && snap.evaluatedShot.view === "city") {
    // The forum lies behind the Citadel from the original approach. Orbit from its north side.
    const castle = scene.getCastleAnchor?.();
    if (castle) return computeCameraPoseFromEvaluated({
      ...cam, yawDeg: cam.yawDeg + 180, pitchDeg: cam.pitchDeg + 14,
    }, [castle.pos[0], 3, castle.pos[2] - 10]);
  }
  if (snap.evaluatedShot.act2Day != null && snap.evaluatedShot.view === "score" && focus.kind === "anchor" && focus.name === "citadel") {
    // Keep the entire total spire within the letterbox as the recorded score grows.
    const castle = scene.getCastleAnchor?.();
    if (castle) return computeCameraPoseFromEvaluated({ ...cam, distance: Math.max(380, cam.distance) },
      [castle.pos[0], 80, castle.pos[2]]);
  }
  if (focus.kind === "vec3") return solve(focus.pos);
  if (focus.kind === "seat") {
    const seat = seatInFrame(frame, focus.seat) ?? focus.seat;
    const a = scene.getSeatAnchor?.(seat);
    if (a) return solve([a.pos[0], Math.max(4, a.pos[1] + 4), a.pos[2]]);
  }
  if (focus.kind === "monument") {
    const a = scene.getMonumentAnchor?.(focus.monument);
    if (a) return solve([a.pos[0], Math.max(6, a.pos[1] + 5), a.pos[2]]);
  }
  if (focus.kind === "anchor" && focus.name !== "citadel" && focus.name !== "castle") {
    const anchor = scene.resolveAnchor(focus.name);
    if (anchor) return solve([anchor.pos[0], 5, anchor.pos[2]]);
  }
  const a = scene.getCastleAnchor?.();
  return solve(a ? [a.pos[0], Math.max(8, a.pos[1] + 6), a.pos[2]] : [0, 8, 0]);
}

function episodeFields(snap: EpisodeSnapshot): ShareLinkState {
  return { ep: FEATURE.episode, ch: snap.chapterIndex, t: snap.chapterLocalSec,
    beat: snap.activeCaption?.id, from: snap.steppedInside?.fromToken };
}

interface EpisodeRoomOptions {
  screen: Screen;
  frame: ResearchDayFrame | null;
  scene: { current: MountedObservatoryScene | null };
  canvas: { current: HTMLCanvasElement | null };
  ready: boolean;
  sharing: boolean;
  sparse: boolean;
  patch: (patch: Partial<ObservatoryState>) => void;
  machineDay: (day: number | null) => void;
  explore: (target: StepInsideTarget, manual: boolean) => void;
}

// The player owns the animation-rate subscription. Only shot changes, simulation
// days and whole-second URL checkpoints cross into the main viewer.
export function useEpisodeRoom(options: EpisodeRoomOptions) {
  const current = useRef(options);
  current.current = options;
  const { screen, frame, scene, canvas, ready, sharing, sparse } = options;
  const watching = screen === "watch";
  const [route] = useState(() => parseShareLinkUrl(location.search));
  const [engine, setEngine] = useState<EpisodeEngine | null>(null);
  const [fetchingEpisode, setFetchingEpisode] = useState(false);
  const [dayLoadFraction, setDayLoadFraction] = useState<number | null>(null);
  const [loadingDayNumber, setLoadingDayNumber] = useState<number>(FEATURE.day);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [shelf, setShelf] = useState(false);
  const [moment, setMoment] = useState<ShareLinkState>(() => route);
  const [playing, setPlaying] = useState(false);
  const [inside, setInside] = useState<EpisodeStepInsideSnapshot | null>(null);
  const [retracting, setRetracting] = useState(false);
  useEffect(() => {
    if (!retracting) return;
    const timer = window.setTimeout(() => setRetracting(false), 320);
    return () => window.clearTimeout(timer);
  }, [retracting]);
  const restore = useRef(parseEpisodeFromToken(route.from));
  const start = useRef(route.screen === "watch" ? route : null);
  const resumePose = useRef<EpisodeCameraPose | null>(null);
  // A shared still opens at its cited time. Plain chapter links autoplay.
  const sharedStill = useRef(route.screen === "watch" && !!route.pose && route.t != null);
  const gliding = useRef(false);
  const wanted = watching || !!restore.current;
  // Only the static preview lacks the days immediately around these two cuts.
  // Show the actual recorded day in the player and on manual camera takeover.
  const displayDay = (day: number) => !sparse ? day :
    day >= 44 && day <= 46 ? 45 : day >= 97 && day < 99 ? 99 : day;

  useEffect(() => {
    return onPlatformDayProgress(({ day, fraction }) => {
      setLoadingDayNumber(day);
      setDayLoadFraction(fraction);
    });
  }, []);

  useEffect(() => {
    if (!wanted || engine) return;
    const request = new AbortController();
    setError("");
    setFetchingEpisode(true);
    void fetchEpisode(request.signal).then(manifest => {
      if (request.signal.aborted) return;
      const player = createEpisodeEngine(manifest, { reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches });
      const link = restore.current ?? start.current;
      if (link?.ep === manifest.number || link?.ep == null) player.seekChapter(link?.ch ?? 1, link?.t ?? 0);
      if (sharedStill.current && watching) {
        const shot = player.getState().evaluatedShot;
        current.current.patch({ view: shot.curtain.enabled ? shot.curtain.rightView : shot.view,
          splitCompare: shot.curtain.enabled, splitRatio: shot.curtain.x });
      }
      if (restore.current?.ep === manifest.number && !watching) setInside(player.stepInside());
      restore.current = null;
      start.current = null;
      setFetchingEpisode(false);
      setEngine(player);
    }).catch(reason => {
      if (!request.signal.aborted) {
        setFetchingEpisode(false);
        setError(String(reason));
      }
    });
    return () => request.abort();
  }, [wanted, engine, retry, watching]);
  useEffect(() => () => engine?.dispose(), [engine]);

  const step = (target?: StepInsideTarget, manual = false) => {
    const camera = scene.current;
    if (!engine || !camera || engine.getState().steppedInside) return;
    const snap = engine.getState();
    const next = manual ? { day: displayDay(snap.day), era: snap.act === 2 ? "act2" as const : "act1" as const,
      lens: snap.evaluatedShot.view, curtain: snap.evaluatedShot.curtain.enabled ? snap.chapter.curtain : undefined,
      filter: snap.evaluatedShot.view === "trade" ? "policy" as const : undefined } : target ?? snap.chapter.stepInside;
    const saved = engine.stepInside({ pose: readPose(camera, snap.evaluatedShot.camera.fovDeg), targetOverride: next });
    setRetracting(!snap.reducedMotion);
    setInside(saved);
    current.current.explore(next, manual);
  };

  const active = watching && !!engine && ready;
  useEffect(() => {
    if (!active || !engine || !scene.current) return;
    const camera = scene.current;
    let previousShot = "", previousDay = -1, previousSecond = -1, previousChapter = 0;
    let previousStatus: EpisodeSnapshot["status"] | undefined;
    let animation = 0;
    const present = (snap: EpisodeSnapshot) => {
      if (snap.steppedInside || current.current.screen !== "watch") {
        camera.setAmbientMotion(false);
        camera.setEpisodeStageCues(null);
        return;
      }
      const { evaluatedShot: shot, day, chapterIndex } = snap;
      const changed = shot.shotId !== previousShot || chapterIndex !== previousChapter;
      const statusChanged = snap.status !== previousStatus;
      const frameChanged = changed || day !== previousDay;
      if (frameChanged) {
        const { patch, machineDay, frame } = current.current;
        const view = shot.curtain.enabled ? shot.curtain.rightView : shot.view;
        patch({ day: Math.min(displayDay(day), FEATURE.day), view, playing: false, splitCompare: shot.curtain.enabled,
          splitRatio: shot.curtain.x, atmospherePreset: resolveSoundscapeAtmosphere(shot.atmosphere) as AtmospherePreset,
          selectedSeat: seatInFrame(frame, shot.policyPlateSeat ?? shot.stageFocusSeat),
          selectedPolicyId: shot.policyCircuitId, selectedBuilding: null, selectedCartId: null,
          cartFilter: view === "trade" ? "policy" : "all" });
        machineDay(shot.act2Day);
        // Watch keeps its authored sky, so convey the score day independently of machine lighting.
        camera.setEpisodeStageCues(snap.shot?.stageCues ?? null, shot.act2Day);
        if (changed) {
          if (previousChapter !== chapterIndex) soundscape.triggerCue(chapterIndex === 1 ? "dawn" : "chapter");
          if (shot.ceremony === "last_thought") {
            camera.setInferenceState?.("shutting", { order: frame?.agents.filter(a => a.awake).map(a => a.seat),
              durationMs: snap.reducedMotion ? 400 : 3200 });
            soundscape.triggerCue("shutoff");
          } else camera.setInferenceState?.(snap.act === 2 ? "machine" : "live");
          previousChapter = chapterIndex;
        }
        previousShot = shot.shotId;
        previousDay = day;
      }
      if (frameChanged || statusChanged) {
        camera.setAmbientMotion(snap.status === "playing" && (snap.act === 2 || (day >= 1 && day <= FEATURE.day)));
      }
      previousStatus = snap.status;
      const pose = shotPose(camera, current.current.frame, snap);
      camera.setCameraPose(pose.pos, pose.target, pose.fovDeg);
      if (changed || statusChanged || Math.floor(snap.timeSec) !== previousSecond || snap.status !== "playing") {
        previousSecond = Math.floor(snap.timeSec);
        setMoment(episodeFields(snap));
        setPlaying(snap.status === "playing");
      }
    };
    const saved = resumePose.current;
    resumePose.current = null;
    const launch = () => {
      gliding.current = false;
      if (current.current.sharing || current.current.screen !== "watch") return;
      if (sharedStill.current) {
        sharedStill.current = false;
        present(engine.getState());
        const p = route.pose?.split(",").map(Number);
        if (p?.length === 6 && p.every(n => Number.isFinite(n) && Math.abs(n) < 4000) && p[1]! > p[4]!) {
          camera.setCameraPose([p[0]!, p[1]!, p[2]!], [p[3]!, p[4]!, p[5]!], engine.getState().evaluatedShot.camera.fovDeg);
        }
      } else engine.play();
    };
    const origin = saved ? readPose(camera) : null;
    if (engine.getState().steppedInside) {
      setInside(null);
      engine.resume({ autoPlay: false });
    }
    const off = engine.subscribe(present);
    if (saved && origin && !engine.getState().reducedMotion) {
      gliding.current = true;
      const from = origin;
      const startMs = performance.now();
      const glide = (now: number) => {
        const p = Math.min(1, (now - startMs) / 400);
        const t = p * p * (3 - 2 * p);
        const mix = (a: number[], b: number[]) => a.map((v, i) => v + (b[i]! - v) * t) as EpisodeCameraPose["pos"];
        camera.setCameraPose(mix(from.pos, saved.pos), mix(from.target, saved.target), saved.fovDeg);
        if (p < 1) animation = requestAnimationFrame(glide);
        else launch();
      };
      animation = requestAnimationFrame(glide);
    } else launch();
    return () => {
      off();
      camera.setAmbientMotion(false);
      camera.setEpisodeStageCues(null);
      cancelAnimationFrame(animation);
      gliding.current = false;
      engine.pause();
      setPlaying(false);
      setShelf(false);
    };
  }, [active, engine, scene, sparse]);

  // A paused seek can finish loading a different district after the seek event.
  useEffect(() => {
    const snap = engine?.getState();
    if (gliding.current || !active || !snap || snap.status !== "paused" || !scene.current) return;
    const pose = shotPose(scene.current, frame, snap);
    scene.current.setCameraPose(pose.pos, pose.target, pose.fovDeg);
  }, [frame?.day, active, engine, scene]);

  useEffect(() => {
    if (!active || !engine || !(sharing || shelf)) return;
    const wasPlaying = engine.getState().status === "playing";
    engine.pause();
    return () => {
      if (wasPlaying && current.current.screen === "watch" && !engine.getState().steppedInside) engine.play();
    };
  }, [engine, active, sharing || shelf]);

  useEffect(() => {
    const el = canvas.current;
    if (!active || !el || shelf || sharing) return;
    const takeCamera = () => step(undefined, true);
    const drag = (e: PointerEvent) => { if (e.buttons && (e.movementX || e.movementY)) takeCamera(); };
    el.addEventListener("pointermove", drag, true);
    el.addEventListener("wheel", takeCamera, { capture: true, passive: true });
    return () => {
      el.removeEventListener("pointermove", drag, true);
      el.removeEventListener("wheel", takeCamera, true);
    };
  }, [active, engine, canvas, shelf, sharing]);

  const loadState: { phase: "fetching" | "loading_day" | "ready"; day: number; fraction: number | null } =
    !engine || fetchingEpisode
      ? { phase: "fetching", day: FEATURE.day, fraction: null }
      : !ready
        ? { phase: "loading_day", day: loadingDayNumber, fraction: dayLoadFraction }
        : { phase: "ready", day: loadingDayNumber, fraction: 1 };
  const link = watching ? { ep: FEATURE.episode, ch: moment.ch ?? 1, t: moment.t ?? 0, beat: moment.beat } :
    inside ? { from: inside.fromToken } : {};
  return { engine, active, retracting, error, loadState, retry: () => setRetry(n => n + 1), shelf, setShelf, inside, step, link, displayDay,
    context: { number: FEATURE.episode, chapter: moment.ch ?? 1, playing, shelf, openShelf: () => setShelf(v => !v) },
    resume: () => { resumePose.current = inside?.pose ?? null; },
    dismiss: () => { setInside(null); engine?.resume({ autoPlay: false }); } };
}

export function useFigureDoor(chapter: number | null, open: boolean) {
  useEffect(() => {
    if (!open || chapter == null) return;
    // Wait for the lazy plate, then use Findings' chapter button so its
    // selected tab, stepper, and scroll position all change together.
    const index = chapter;
    const id = index === 0 ? "findings-cmp" : "findings-fig-" + index;
    const observer = new MutationObserver(reveal);
    function reveal() {
      const section = document.getElementById(id);
      const button = section?.closest(".fm-modal")?.querySelectorAll<HTMLButtonElement>(".fm-chap-btn")[index];
      if (!section || !button) return;
      observer.disconnect();
      section.scrollIntoView({ block: "start", behavior: "instant" });
      button.click();
    }
    observer.observe(document.body, { childList: true, subtree: true });
    reveal();
    return () => observer.disconnect();
  }, [chapter, open]);
}

const shortcuts: Record<string, Screen> = { w: "watch", e: "explore", r: "research", s: "studio" };

export function useRoomKeys(navigate: Navigate, citizens: () => void, blocked: boolean) {
  const actions = useRef({ navigate, citizens });
  actions.current = { navigate, citizens };
  useEffect(() => {
    if (blocked) return;
    let pending = 0;
    const cancel = () => { window.clearTimeout(pending); pending = 0; };
    function keydown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
          (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable=true]"))) {
        cancel();
        return;
      }
      const key = event.key.toLowerCase();
      if (pending) {
        cancel();
        const room = shortcuts[key];
        if (room) {
          event.preventDefault();
          event.stopImmediatePropagation();
          actions.current.navigate(room);
          return;
        }
      }
      if (key !== "g") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.shiftKey) actions.current.citizens();
      else pending = window.setTimeout(() => { pending = 0; actions.current.citizens(); }, 500);
    }
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("blur", cancel);
    };
  }, [blocked]);
}

export function useHomeCamera(active: boolean, scene: { current: MountedObservatoryScene | null },
  canvas: { current: HTMLCanvasElement | null }, enter: () => void, source?: string) {
  const onEnter = useRef(enter);
  onEnter.current = enter;
  useEffect(() => {
    const el = canvas.current;
    if (!active || !el) return;
    let start: PointerEvent | undefined;
    let interval = 0;
    let touched = false;
    function stop() {
      touched = true;
      window.clearInterval(interval);
    }
    const insideLanding = (e: Event) => e.target instanceof Element && e.target.closest(".home-door, .open-eridu-landing");
    function down(e: PointerEvent) {
      if (insideLanding(e)) return;
      stop();
      start = e;
    }
    function move(e: PointerEvent) {
      if (start && e.pointerId === start.pointerId && Math.hypot(e.clientX-start.clientX, e.clientY-start.clientY) > 3) {
        start = undefined;
        onEnter.current();
      }
    }
    function release() { start = undefined; }
    function wheel(e: WheelEvent) {
      if (insideLanding(e)) return;
      stop();
      onEnter.current();
    }
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    el.addEventListener("wheel", wheel, { passive: true });

    const camera = scene.current;
    camera?.setAmbientMotion(true);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (camera?.directShot && source && !new URLSearchParams(location.search).has("pose")) {
      const anchor = camera.resolveAnchor("overview") ?? camera.getCastleAnchor?.();
      const R = anchor?.radius && anchor.radius > 40 ? anchor.radius : 170;
      const views = [
        [24, 30, R * 1.38],
        [36, 33, R * 1.48],
        [14, 27, R * 1.32],
      ] as const;
      let i = 0;
      let first = true;
      const drift = () => {
        const [yawDeg, pitchDeg, distance] = views[i]!;
        const yawRad = (yawDeg * Math.PI) / 180;
        const shift = distance * 0.22;
        void camera.directShot?.({
          target: [
            (anchor?.pos[0] ?? 0) - Math.cos(yawRad) * shift,
            6,
            (anchor?.pos[2] ?? 0) + Math.sin(yawRad) * shift,
          ],
          distance,
          yawDeg,
          pitchDeg,
          durationMs: first ? 0 : 1400,
          ease: "glide",
          orbitDegPerSec: reduced ? 0 : 0.14,
        });
        first = false;
        i = (i + 1) % views.length;
      };
      drift();
      if (!reduced) interval = window.setInterval(drift, 32000);
    }
    return () => {
      camera?.setAmbientMotion(false);
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      el.removeEventListener("wheel", wheel);
      window.clearInterval(interval);
      // Manual input cancels the scene shot and owns the camera from that point.
      if (interval && !touched && camera) {
        const p = camera.getCameraPose();
        camera.setCameraPose([p[0]!, p[1]!, p[2]!], [p[3]!, p[4]!, p[5]!]);
      }
    };
  }, [active, source, scene, canvas]);
}

export function usePlatformSeoSync(input: PlatformSeoRouteInput): void {
  const { screen, ep, ch, t, run, day, era, lens, follow, curtain, beat, sky, from, figure, model, tool } = input;
  useEffect(() => {
    if (typeof document === "undefined") return;
    const siteUrl = typeof location !== "undefined" && /^https?:$/i.test(location.protocol) ? location.origin : undefined;
    const meta = resolvePlatformSeo(
      { screen, ep, ch, t, run, day, era, lens, follow, curtain, beat, sky, from, figure, model, tool },
      { siteUrl, version: PLATFORM_VERSION },
    );
    applyPlatformSeoToDocument(meta, document);
  }, [screen, ep, ch, t, run, day, era, lens, follow, curtain, beat, sky, from, figure, model, tool]);
}

/** Frame the city overview into the left ~40% while the Research archival sheet occupies the right side. */
export function frameResearchCamera(scene: MountedObservatoryScene | null): void {
  if (!scene) return;
  if (scene.directShot) {
    const anchor = scene.resolveAnchor("overview") ?? scene.getCastleAnchor?.();
    const R = anchor?.radius && anchor.radius > 40 ? anchor.radius : 170;
    const distance = R * 1.58;
    const yawRad = 0.36;
    const shift = distance * 0.24;
    void scene.directShot({
      target: [(anchor?.pos[0] ?? 0) + Math.cos(yawRad) * shift, 4, (anchor?.pos[2] ?? 0) - Math.sin(yawRad) * shift],
      distance,
      yawDeg: (yawRad * 180) / Math.PI,
      pitchDeg: (0.64 * 180) / Math.PI,
      durationMs: 750,
      ease: "glide",
      orbitDegPerSec: 0,
    });
    return;
  }
  scene.setCameraPreset("overview");
}

/** Preload the lazy ResearchScreen chunk on hover or keyboard focus of the Research nav tab. */
export function useResearchTabPreload(root: { current: HTMLElement | null }, preload: () => unknown): void {
  const fn = useRef(preload);
  fn.current = preload;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const trigger = (e: Event) => {
      const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".room-switcher button");
      if (!btn) return;
      const label = btn.textContent?.toLowerCase() ?? "";
      if (btn.dataset.room === "research" || label.includes("findings") || label.includes("research")) void fn.current();
    };
    el.addEventListener("pointerenter", trigger, true);
    el.addEventListener("focusin", trigger, true);
    return () => {
      el.removeEventListener("pointerenter", trigger, true);
      el.removeEventListener("focusin", trigger, true);
    };
  }, [root]);
}
