/**
 * The 3D city on the Research page. It reuses the renderer and the replay loader of Explore on their fast settings,
 * without the interface of Explore.
 *
 * This file is the only door from the light pages to Three.js. Research imports it on demand, and
 * `scripts/check-site-bundle.mjs` fails the build if any other light page can reach it.
 */
import { presets, type Graphics } from "../prototype/graphics";
import { commodityHexFor } from "../prototype/motion";
import { loadResearchDay, prefetchResearchDay, registerPackedRunUrl } from "../prototype/run-adapter";
import { mountObservatoryScene, type MountedObservatoryScene, type ShowcaseCameraPreset } from "../prototype/scene";
import {
  DEFAULT_OBSERVATORY_STATE,
  DEFAULT_STAGE_FLOW_CONFIG,
  StageFlowFlag,
  type AtmospherePreset,
  type ObservatoryState,
  type InfoView,
  type ProjectedLabel,
  type ResearchDayFrame,
  type SpeechBubbleAnchor,
  type StageFlowConfig,
} from "../prototype/types";
import { createFrameCache, frameKey } from "./research/frame-cache";
import type { LensId } from "./research/lenses";
import { createOwnerGround, mountWithScene } from "./research/owner-ground";
import { StallError, createStageSync, type StageTarget } from "./research/stage-sync";

export type Spot = readonly [x: number, y: number, z: number];
export type StageCamera = { readonly preset: ShowcaseCameraPreset } | { readonly seat: string } | { readonly pose: readonly number[] };

export interface StageRequest extends StageTarget {
  readonly packPath: string;
  /** Final score of the run. The Economy columns keep this scale on every day. */
  readonly finalScore: number;
  readonly playing: boolean;
}

interface Draw extends StageRequest {
  /** A quick picture during a drag: new buildings, ground and loads. The lines of the lens wait for the full one. */
  readonly quick: boolean;
}

/** What stands on the screen right now. */
export interface StageShown {
  readonly runId: string;
  readonly day: number;
  readonly lens: LensId;
}

export interface StageBuilding {
  readonly name: string;
  readonly level: number;
  /** Buildings of this kind in the whole district. */
  readonly count: number;
}

/** Where the districts are on the canvas, in CSS pixels, and the tops of the wealth columns in Economy. */
export interface StageAnchors {
  /** Width of the canvas. */
  readonly width: number;
  readonly seats: ReadonlyMap<string, { readonly x: number; readonly y: number }>;
  readonly columns: readonly ProjectedLabel[];
  /** Economy: the boxes of the landmark names that the renderer writes, such as the Citadel and the Harbor. */
  readonly landmarks: readonly { readonly x: number; readonly y: number; readonly width: number; readonly height: number }[];
  readonly bubbles: readonly SpeechBubbleAnchor[];
  /** Lines on the city, and all lines of the day. A dense day shows the strongest ones. */
  readonly lines: { readonly shown: number; readonly total: number };
  /** Trade: the goods on the corridors of the city, heaviest first, in the colors of their roads. */
  readonly goods: readonly TradeGood[];
}

export interface TradeGood {
  readonly good: string;
  /** CSS color of its corridors. */
  readonly color: string;
  readonly amount: number;
}

/** Without a chosen agent, the renderer draws the heaviest corridors of a day. A chosen agent shows all of its own. */
const TRADE_ROUTES = 28;

/**
 * The corridors that the Trade view of the renderer draws, one for each sender, receiver and good, and the goods on
 * them. A chosen agent keeps only its own corridors in color.
 */
export function tradeOf(frame: Pick<ResearchDayFrame, "carts">, seat: string | null = null): { lines: StageAnchors["lines"]; goods: TradeGood[] } {
  const corridors = new Map<string, { good: string; amount: number }>();
  for (const { fromSeat, toSeat, good, qty } of frame.carts) {
    if (seat && fromSeat !== seat && toSeat !== seat) continue;
    const key = `${fromSeat}|${toSeat}|${good}`;
    corridors.set(key, { good, amount: (corridors.get(key)?.amount ?? 0) + qty });
  }
  const ranked = [...corridors.values()].sort((a, b) => b.amount - a.amount);
  const drawn = seat ? ranked : ranked.slice(0, TRADE_ROUTES);
  const goods = new Map<string, number>();
  for (const { good, amount } of drawn) goods.set(good, (goods.get(good) ?? 0) + amount);
  return {
    lines: { shown: drawn.length, total: ranked.length },
    goods: [...goods]
      .sort((a, b) => b[1] - a[1])
      .map(([good, amount]) => ({ good, amount, color: `#${commodityHexFor(good).toString(16).padStart(6, "0")}` })),
  };
}

/** Fetches a day in the background, so a later click on its finding draws at once. */
export function prefetchStageDay(runId: string, packPath: string, day: number): void {
  const source = sourceOf(runId);
  registerPackedRunUrl(source, packPath);
  prefetchResearchDay(source, day);
}

export interface StageCallbacks {
  readonly onShown: (shown: StageShown) => void;
  readonly onProgress: (fraction: number) => void;
  readonly onError: (failed: { readonly runId: string; readonly stalled: boolean }) => void;
  readonly onSelect: (seat: string | null, building: StageBuilding | null) => void;
  readonly onAnchors: (anchors: StageAnchors) => void;
}

export interface ResearchStage {
  /** `drag` coalesces to one day per animation frame. A `camera` moves the view after the city is on the screen. */
  show(request: StageRequest, opts?: { readonly drag?: boolean; readonly camera?: StageCamera }): void;
  setLens(lens: LensId): void;
  /** The fraction of the shown day (`0..1`) from the intraday clock. A `scrub` moves the walkers and boats with it. */
  setDayProgress(frac: number, scrub: boolean): void;
  /** Policies: every dependency of the day, or only the strongest ones. */
  setAllRoutes(all: boolean): void;
  clearSelection(): void;
  moveCamera(camera: StageCamera): void;
  pose(): number[];
  dispose(): void;
}

/**
 * The low settings of Explore, without the crowds and effects that say nothing about the run. The river and the harbor
 * keep a few steps of screen-space reflection and their sun glints, the cheap part of what makes water read as water.
 * A desktop presents the stage crisp (`crisp` in `mountObservatoryScene`): multisampled edges at the pixel density of
 * the screen, up to 1.75 on a capable GPU and 1.25 on a low tier one.
 */
export function fastGraphics(constrained: boolean): Graphics {
  return {
    ...presets.performance.graphics,
    resolution: constrained ? "75" : "auto",
    shadows: constrained ? "off" : "512",
    contact: constrained ? "off" : "low",
    reflections: constrained ? "off" : "low",
    glints: true,
    smoke: false,
    crowds: false,
    fountains: false,
  };
}

/** Every line of the day: the strongest ones in full, the rest thin behind them. */
const flows = (bits: number, showAllRoutes = true): StageFlowConfig => ({ ...DEFAULT_STAGE_FLOW_CONFIG, mask: bits, showAllRoutes });
/**
 * The view of the renderer that draws each lens. Its own "signals" view draws which rules read each other, not who wrote
 * to whom, so Comms uses the view that draws messages. Ownership is that view without the messages, and this page adds
 * the ground in agent colors. Trade is the Trade view of Explore: a corridor along the real roads for each sender,
 * receiver and good, in the color of the good.
 */
const SCENE: Readonly<Record<LensId, { readonly view: InfoView; readonly stageFlows: StageFlowConfig }>> = {
  city: { view: "city", stageFlows: flows(0) },
  agents: { view: "agents", stageFlows: flows(0) },
  trade: { view: "trade", stageFlows: flows(0) },
  policies: { view: "policies", stageFlows: flows(StageFlowFlag.ME_DIALS) },
  signals: { view: "agents", stageFlows: flows(StageFlowFlag.MESSAGES_BOARD) },
  awake: { view: "awake", stageFlows: flows(StageFlowFlag.SLEEP_WAKE) },
  score: { view: "score", stageFlows: flows(0) },
};
/**
 * Twenty agents can hold hundreds of policy dependencies, and all of them at once hide the harbor and the Citadel. Policies
 * opens on the strongest ones. A chosen agent shows its own dependencies only, and the visitor can ask for the whole web.
 */
const sceneFor = (lens: LensId, allPolicyRoutes: boolean) =>
  lens === "policies" ? { view: SCENE.policies.view, stageFlows: flows(StageFlowFlag.ME_DIALS, allPolicyRoutes) } : SCENE[lens];

const sourceOf = (runId: string) => `runs/${runId}/export`;
/** A camera flight ends well within this time. */
const FLIGHT_MS = 2200;
/** The angle of the overview, in degrees. */
const OVERVIEW = { yaw: 21, pitch: 36 };
/** On a phone the city is wide and the canvas is tall, so the camera looks down more steeply. */
const STEEP = 56;
/** Above this height the renderer draws one slab for a block. Only its widest distance setting lifts the limit in an overview. */
const SLAB_HEIGHT = 358;
const WIDEST = 2.45;
/** Half the vertical view angle of the renderer, as a tangent. */
const HALF_VIEW = Math.tan((21 * Math.PI) / 180);
const STALL_MS = 20_000;
/** A drag that rests this long gets the full picture. */
const SETTLE_MS = 160;
/** Drawn days kept in memory. Each is a shallow copy of a frame that the loader already holds. */
const FRAMES_KEPT = 48;
/** The sky of the city follows the theme of the page: golden hour by day, the nightfall photo with stars by night. */
const skyOfTheme = (): AtmospherePreset => (document.documentElement.dataset.theme === "dark" ? "synthwave_dawn" : "golden_harbor");

/**
 * The closest camera from which every place is in the picture, for any shape of the canvas. `room` is the ground kept
 * free around each place. Pure geometry, so the tests can project the places back.
 */
export function fitCamera(places: readonly Spot[], aspect: number, room = 54) {
  const yaw = (OVERVIEW.yaw * Math.PI) / 180;
  const pitchDeg = aspect < 0.9 ? STEEP : OVERVIEW.pitch;
  const fill = aspect < 0.9 ? 0.88 : 0.98;
  const pitch = (pitchDeg * Math.PI) / 180;
  // Ground axes of the picture: to the right, and towards the camera.
  const flat = places.map(([x, y, z]) => ({ right: x * Math.cos(yaw) - z * Math.sin(yaw), near: x * Math.sin(yaw) + z * Math.cos(yaw), y }));
  const corners = flat.flatMap((p) => [[-room, -room], [room, -room], [-room, room], [room, room]].map(([r, n]) => ({ right: p.right + r!, near: p.near + n!, y: p.y })));
  const mid = (values: readonly number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  let right = mid(corners.map((p) => p.right));
  let near = mid(corners.map((p) => p.near));
  let distance = 0;
  // What is near takes more of the picture than what is far, so the middle of the ground is not the middle of the
  // picture. Each round moves the target towards that middle and measures the distance again.
  for (let round = 0; round < 8; round++) {
    const seen = corners.map((p) => {
      const n = p.near - near;
      return { x: p.right - right, up: p.y * Math.cos(pitch) - n * Math.sin(pitch), closer: n * Math.cos(pitch) + p.y * Math.sin(pitch) };
    });
    distance = Math.max(60, ...seen.map((p) => p.closer + Math.max(Math.abs(p.x) / aspect, Math.abs(p.up)) / (HALF_VIEW * fill)));
    if (round === 7) break;
    right += mid(seen.map((p) => p.x / (distance - p.closer))) * distance;
    near -= (mid(seen.map((p) => p.up / (distance - p.closer))) * distance) / Math.sin(pitch);
  }
  const target: Spot = [right * Math.cos(yaw) + near * Math.sin(yaw), 0.4, near * Math.cos(yaw) - right * Math.sin(yaw)];
  return { target, distance, pitchDeg, yawDeg: OVERVIEW.yaw };
}

interface Pinch {
  readonly x: number;
  readonly y: number;
  readonly gap: number;
}

/** Two fingers zoom and turn the city. The renderer itself reads one pointer, a wheel and the right mouse button. */
function touchGestures(canvas: HTMLCanvasElement, area: HTMLElement): () => void {
  const fingers = new Map<number, { x: number; y: number }>();
  let last: Pinch | null = null;
  const pinch = (): Pinch => {
    const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  const send = (type: string, { x, y }: Pinch) =>
    canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 2, clientX: x, clientY: y, pointerId: 999, pointerType: "mouse" }));
  const on = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    // Until both fingers are up again, the renderer must not read either of them as a drag.
    const gesture = last !== null;
    if (e.type === "pointerdown" || fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.type === "pointerdown" && fingers.size === 2) {
      last = pinch();
      send("pointerdown", last);
      e.stopPropagation();
      return;
    }
    if (last && e.type === "pointermove" && fingers.size === 2) {
      const now = pinch();
      send("pointermove", now);
      canvas.dispatchEvent(new WheelEvent("wheel", { cancelable: true, clientX: now.x, clientY: now.y, deltaY: -Math.log(now.gap / last.gap) / 0.0011 }));
      last = now;
    }
    if (e.type === "pointerup" || e.type === "pointercancel") {
      fingers.delete(e.pointerId);
      if (last && fingers.size === 1) send("pointerup", last);
      if (!fingers.size) last = null;
    }
    if (gesture) e.stopPropagation();
  };
  const types = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
  for (const type of types) area.addEventListener(type, on, { capture: true });
  return () => types.forEach((type) => area.removeEventListener(type, on, { capture: true }));
}

/** Throws when the browser cannot open a WebGL view. */
export function bootResearchStage(canvas: HTMLCanvasElement, firstLens: LensId, calls: StageCallbacks): ResearchStage {
  const constrained = matchMedia("(pointer: coarse)").matches || innerWidth < 760 || (navigator.hardwareConcurrency || 8) <= 4;
  // The renderer keeps the roofs and the water in color under a lens while this is set. Watch uses the same switch.
  document.documentElement.dataset.eriduCinema = "1";
  let lens = firstLens;
  let shownLens = firstLens;
  let allPolicyRoutes = false;
  const sceneOf = (l: LensId) => sceneFor(l, allPolicyRoutes);
  let shownFrame: ResearchDayFrame | null = null;
  let current: StageRequest | null = null;
  let pendingRun: string | null = null;
  let trade: ReturnType<typeof tradeOf> = { lines: { shown: 0, total: 0 }, goods: [] };
  let state: ObservatoryState = {
    ...DEFAULT_OBSERVATORY_STATE,
    sourceId: "",
    ...sceneOf(lens),
    playing: false,
    graphics: fastGraphics(constrained),
    // The widest setting keeps the buildings standing when the whole city is in the picture.
    renderDistance: constrained ? presets.performance.renderDistance : "ultra",
    atmospherePreset: skyOfTheme(),
  };
  const holder: { scene: MountedObservatoryScene | null } = { scene: null };
  const view = () => holder.scene!;
  const patch = (next: Partial<ObservatoryState>) => {
    state = { ...state, ...next };
    view().updateState(state);
  };

  // A move that waits for its city. The visitor cancels it by moving the camera.
  let waiting: StageCamera | null = null;
  let flightUntil = 0;
  let touched = false;
  const fly = (camera: StageCamera) => {
    touched = false;
    if ("pose" in camera) {
      const [x, y, z, a, b, c] = camera.pose as [number, number, number, number, number, number];
      view().setCameraPose([x, y, z], [a, b, c]);
      return;
    }
    flightUntil = performance.now() + FLIGHT_MS;
    if ("preset" in camera && camera.preset === "overview" && shownFrame) {
      const places: Spot[] = [];
      for (const { seat } of shownFrame.agents) {
        const at = view().getSeatAnchor?.(seat);
        if (at) places.push(at.pos);
      }
      const castle = view().getCastleAnchor?.()?.pos;
      // In Economy the column of the whole city stands on the Citadel.
      if (castle) places.push([castle[0], shownLens === "score" ? 80 : 4, castle[2]]);
      const shot = fitCamera(places, Math.max(0.3, canvas.clientWidth / Math.max(1, canvas.clientHeight)));
      void view().directShot?.({ ...shot, durationMs: 220, ease: "glide" });
    } else if ("seat" in camera) view().focusSeat(camera.seat);
    else view().setCameraPreset(camera.preset);
  };

  const stage = canvas.parentElement!;
  let drawMs = 0;
  let settle: ReturnType<typeof setTimeout> | undefined;
  /** The days drawn last: the findings a visitor goes back to, and the days of a scrub on either side. */
  const frames = createFrameCache<ResearchDayFrame>(FRAMES_KEPT);
  const sync = createStageSync<Draw, ResearchDayFrame>({
    stallMs: STALL_MS,
    // Half of the time stays free for the pointer, however long a picture takes.
    nextFrame: (run) => void setTimeout(() => requestAnimationFrame(run), Math.min(250, drawMs)),
    async load(request, signal) {
      const source = sourceOf(request.runId);
      const key = frameKey(request.runId, request.day);
      // A finding or a day that the visitor saw before draws at once, as the same frame: no parse, no copy, no wait.
      let frame = frames.get(key);
      if (!frame) {
        registerPackedRunUrl(source, request.packPath);
        const loaded = await loadResearchDay(source, request.day, signal, false, (e) => {
          sync.alive();
          if (pendingRun === request.runId) calls.onProgress(e.phase === "download" ? e.fraction * 0.9 : 0.95);
        });
        if (loaded.day !== request.day || loaded.sourceId !== source) throw new Error(`The replay of ${request.runId} has no Day ${request.day}`);
        // Comms counts what agents write themselves. The copies that rules send are part of Policies.
        frame = { ...loaded, messages: loaded.messages?.filter((m) => !m.byPolicy) };
        frames.set(key, frame);
      }
      if (signal.aborted) return frame;
      // A worker lays the new roads first, so playback does not stop for them.
      if (request.playing && current?.runId === request.runId) await view().prepareFrame(frame, true);
      return frame;
    },
    draw(request, frame) {
      const source = sourceOf(request.runId);
      const newRun = state.sourceId !== source;
      if (newRun) {
        view().setRunScaleScore(request.finalScore);
        calls.onSelect(null, null);
      }
      patch({
        sourceId: source,
        day: frame.day,
        ...sceneOf(lens),
        playing: request.playing,
        ...(newRun ? { selectedSeat: null, selectedBuilding: null } : null),
      });
      shownLens = lens;
      shownFrame = frame;
      const start = performance.now();
      stage.toggleAttribute("data-quick", request.quick);
      view().setFrame(frame, { mode: request.quick ? "preview" : "commit" });
      paintLens();
      drawMs = performance.now() - start;
      // The renderer reports full pictures only. A quick one is on the screen after the next frame.
      if (request.quick) requestAnimationFrame(() => requestAnimationFrame(() => sync.presented()));
    },
    onShown(request) {
      current = request;
      if (pendingRun === request.runId) pendingRun = null;
      calls.onShown({ runId: request.runId, day: request.day, lens: shownLens });
      if (waiting && !pendingRun) {
        fly(waiting);
        waiting = null;
      }
      if (request.playing) prefetchResearchDay(sourceOf(request.runId), request.day + 1);
    },
    onError(request, error) {
      const stalled = error instanceof StallError;
      if (!stalled) console.warn(`The replay of ${request.runId} did not load`, error);
      calls.onError({ runId: request.runId, stalled });
    },
  });

  /** Measured once for each name, so a moving camera does not force a layout. */
  const pinWidths = new Map<string, number>();
  const landmarkBoxes = (): StageAnchors["landmarks"] =>
    [...stage.querySelectorAll<HTMLElement>(".eridu-landmark-pin")].flatMap((pin) => {
      const at = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(pin.style.transform);
      if (!at || pin.style.display === "none") return [];
      const name = pin.textContent ?? "";
      const width = pinWidths.get(name) ?? pin.offsetWidth;
      if (width) pinWidths.set(name, width);
      return [{ x: Number(at[1]), y: Number(at[2]), width, height: 22 }];
    });

  let labels: readonly ProjectedLabel[] = [];
  let lastAnchors: StageAnchors | null = null;
  /** The dependency count of Policies follows a switch or a chosen agent at once, even while the camera rests. */
  const recount = () =>
    requestAnimationFrame(() => {
      if (lastAnchors && holder.scene && shownLens === "policies") calls.onAnchors((lastAnchors = { ...lastAnchors, lines: view().getLensStats() }));
    });
  const { result: scene, scene: world } = mountWithScene(() => mountObservatoryScene(canvas, state, {
    onPresented: (frame) => {
      if (!stage.hasAttribute("data-quick") && frame.sourceId === state.sourceId && frame.day === state.day) sync.presented();
    },
    // The renderer takes the building style from the run.
    onStatePatch: (next) => {
      state = { ...state, ...next };
    },
    onSelectSeat: (seat) => {
      patch({ selectedSeat: seat, selectedBuilding: null });
      if (shownLens === "trade") paintLens();
      calls.onSelect(seat, null);
      recount();
    },
    onSelectBuilding: (building) => {
      if (!building) return;
      patch({ selectedBuilding: building, selectedSeat: null });
      calls.onSelect(building.seat ?? null, { name: building.displayName, level: building.level, count: building.totalRoleCount });
      recount();
    },
    onOpenPolicies: (seat) => {
      patch({ selectedSeat: seat, selectedBuilding: null });
      calls.onSelect(seat, null);
      recount();
    },
    onLabels: (next) => {
      labels = next;
    },
    // The renderer reports the bubbles right after the labels, so this runs once for each new picture.
    onBubbles: (bubbles) => {
      if (!holder.scene || !shownFrame) return;
      const seats = new Map<string, { x: number; y: number }>();
      for (const { seat } of shownFrame.agents) {
        const at = view().projectSeatToScreen(seat);
        if (at?.visible) seats.set(seat, at);
      }
      ground?.setFar(view().getCameraPose()[1]! > SLAB_HEIGHT * (constrained ? 1 : WIDEST));
      lastAnchors = {
        width: canvas.clientWidth,
        seats,
        columns: labels.filter((l) => l.wealth !== undefined),
        landmarks: shownLens === "score" ? landmarkBoxes() : [],
        bubbles,
        lines: shownLens === "trade" ? trade.lines : view().getLensStats(),
        goods: shownLens === "trade" ? trade.goods : [],
      };
      calls.onAnchors(lastAnchors);
    },
  }, { site: true, crisp: !constrained }));
  holder.scene = scene;
  scene.setStageFlows(sceneOf(lens).stageFlows);
  const ground = world && createOwnerGround(world);
  /** What this page adds for the lens and the day on the screen. The renderer draws the trade corridors itself. */
  function paintLens() {
    ground?.show(shownLens === "agents" ? shownFrame : null);
    if (shownLens === "trade" && shownFrame) trade = tradeOf(shownFrame, state.selectedSeat);
  }
  const stopListening = scene.onUserCameraInput?.(() => {
    waiting = null;
    touched = true;
    if (performance.now() > flightUntil) return;
    flightUntil = 0;
    scene.setCameraPreset("free_orbit");
  });
  const stopGestures = touchGestures(canvas, stage);
  // A switch of the theme turns the sky over the city with the page: the renderer cross-fades its own looks.
  const themed = new MutationObserver(() => {
    const sky = skyOfTheme();
    if (sky !== state.atmospherePreset) patch({ atmospherePreset: sky });
  });
  themed.observe(document.documentElement, { attributeFilter: ["data-theme"] });

  return {
    show(request, { drag, camera } = {}) {
      if (current?.runId === request.runId) pendingRun = null;
      else if (pendingRun !== request.runId) {
        pendingRun = request.runId;
        waiting = null;
      }
      if (camera) waiting = camera;
      clearTimeout(settle);
      // The columns of Economy have no quick picture. A new run has nothing to be quick with.
      const quick = Boolean(drag) && current?.runId === request.runId && lens !== "score";
      sync.show({ ...request, quick }, drag);
      if (quick) settle = setTimeout(() => sync.show({ ...request, quick: false }), SETTLE_MS);
    },
    setLens(next) {
      lens = next;
      // A new run brings its lens with it. Until then the old city keeps the lens that its figures describe.
      if (!current || pendingRun || shownLens === next) return;
      const pose = scene.getCameraPose();
      shownLens = next;
      patch(sceneOf(next));
      // The renderer moves the camera to its columns. Keep the view that the visitor chose, or show the whole city.
      if (next === "score") fly(touched ? { pose } : { preset: "overview" });
      paintLens();
      calls.onShown({ runId: current.runId, day: current.day, lens: next });
    },
    setDayProgress(frac, scrub) {
      scene.setDayProgress?.(frac, { scrub });
    },
    setAllRoutes(all) {
      if (all === allPolicyRoutes) return;
      allPolicyRoutes = all;
      if (shownLens !== "policies") return;
      patch(sceneOf("policies"));
      scene.setStageFlows(sceneOf("policies").stageFlows);
      recount();
    },
    clearSelection() {
      patch({ selectedSeat: null, selectedBuilding: null });
      recount();
      if (shownLens === "trade") paintLens();
      calls.onSelect(null, null);
    },
    moveCamera: fly,
    pose: () => scene.getCameraPose(),
    dispose() {
      clearTimeout(settle);
      themed.disconnect();
      sync.dispose();
      stopListening?.();
      stopGestures();
      ground?.dispose();
      scene.dispose();
      delete document.documentElement.dataset.eriduCinema;
    },
  };
}
