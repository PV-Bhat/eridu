/**
 * The live 3D city of the home page. It reuses the renderer and the replay loader of Explore on fast settings, like the
 * stage of Research, and shows each slide of the walk as a real run, day, lens and camera of the viewer.
 *
 * One WebGL canvas lives for the whole walk. A new slide loads its day (the newest request wins), then the camera glides
 * to its shot (`HOME_FRAMING`). While the visitor scrolls through a slide the camera keeps turning around the city, closes
 * in and changes height with the scroll, and drifts slowly on top so the picture is never still. As night falls on the
 * page, the photo sky of the 3D city crosses into the nightfall photo with stars, and its fog and light turn to midnight
 * indigo, so the city sits in the page sky.
 *
 * The canvas never takes the pointer, the wheel or the camera keys, so the page always scrolls, and nothing in the
 * frame shows a tooltip. The only words over the city are a few names of agents, spaced so that they never touch.
 *
 * This file is the only door from Home to Three.js. The walk imports it on demand, and `scripts/check-site-bundle.mjs`
 * fails the build if any page can reach it at once.
 */
import { Color, type BufferGeometry, type DirectionalLight, type HemisphereLight, type Mesh, type Scene, type ShaderMaterial } from "three";
import { buildAgentIdentityMap, type AgentColorIdentity } from "../../prototype/agent-palette";
import { presets, type Graphics } from "../../prototype/graphics";
import { awaitPrefetchDay, loadResearchDay, registerPackedRunUrl, seedCorpusAfterlifeSeries } from "../../prototype/run-adapter";
import { mountObservatoryScene, type MountedObservatoryScene, type ShowcaseCameraPreset } from "../../prototype/scene";
import {
  DEFAULT_OBSERVATORY_STATE,
  DEFAULT_STAGE_FLOW_CONFIG,
  StageFlowFlag,
  type AtmospherePreset,
  type InfoView,
  type ObservatoryState,
  type ProjectedLabel,
  type ResearchDayFrame,
  type StageFlowConfig,
} from "../../prototype/types";
import { createFrameCache, frameKey } from "../research/frame-cache";
import { createOwnerGround, mountWithScene, type OwnerGround } from "../research/owner-ground";
import { createStageSync, StallError } from "../research/stage-sync";
import { createTradeArcs, loadsOf, type Spot, type TradeArcs } from "../research/trade-arcs";
import type { HomeStageCallbacks, HomeStageHandle, HomeStageLens, HomeStageShot } from "./home-stage-contract";
import { HOME_FRAMING, HOME_SHOTS, HOME_SHOT_ORDER, type HomeFraming, type HomeShotId } from "./home-shots";

/** A camera glide between two slides when a shot has no framing of its own. */
const GLIDE_MS = 1200;
const STALL_MS = 20_000;
/** The angle of the overview, in degrees. East and west turn the same picture to either side. */
const OVERVIEW = { yaw: 21, pitch: 36 };
const SIDE_YAW = { east: OVERVIEW.yaw + 72, west: OVERVIEW.yaw - 72 } as const;
/** On a phone the city is wide and the canvas is tall, so the camera looks down more steeply. */
const STEEP = 56;
/** Half the vertical view angle of the renderer, as a tangent. */
const HALF_VIEW = Math.tan((21 * Math.PI) / 180);
/** Above this height the renderer draws one slab for a block. */
const SLAB_HEIGHT = 358;
/** Evening until this share of night, and lanterns from the higher one. The gap keeps the sky from flickering. */
const NIGHT_ON = 0.58;
const NIGHT_OFF = 0.4;
const EVENING: AtmospherePreset = "golden_harbor";
const LANTERNS: AtmospherePreset = "synthwave_dawn";
/** Seconds for the scroll position, and for the night, to catch up with the page. A wheel tick never jerks the camera. */
const SCROLL_LAG = 0.24;
const NIGHT_LAG = 0.7;
/** At most this many names over the city, with this much room between any two. */
const MOST_NAMES = 4;
const NAME_GAP = 14;
/** Keys that move the camera of the renderer. On this page they belong to the scroll. */
const CAMERA_KEYS = new Set(["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright", "home"]);

/**
 * Explore on its fast settings, with crisp light and a little life in the streets where the device can afford it. The
 * frame is large on the page, so it renders at the pixel density of the screen up to 1.5 on a desktop and at 1 on a phone.
 */
function homeGraphics(constrained: boolean): Graphics {
  const dpr = devicePixelRatio || 1;
  return {
    ...presets.balanced.graphics,
    resolution: constrained ? "100" : dpr >= 1.4 ? "150" : dpr >= 1.15 ? "125" : "100",
    bloom: constrained ? "off" : presets.balanced.graphics.bloom,
    shadows: constrained ? "off" : presets.balanced.graphics.shadows,
    // The frame never comes closer than a district, so the passes that only show up close stay cheap or off: screen-space
    // reflections and contact shade at their low step, and no chimney smoke or fountains, which are a few pixels here.
    reflections: constrained ? "off" : "low",
    contact: constrained ? "off" : "low",
    smoke: false,
    fountains: false,
    clouds: !constrained,
    crowds: !constrained,
    glints: !constrained,
  };
}

const flows = (bits: number, showAllRoutes = true): StageFlowConfig => ({ ...DEFAULT_STAGE_FLOW_CONFIG, mask: bits, showAllRoutes });
/**
 * The view of the renderer that draws each lens, as on Research. Comms is the view with the messages. Ownership and Trade
 * are the view without them: this stage colors the ground by owner for one, and draws the loads for the other. Policies
 * opens on the strongest dependencies, so twenty agents do not hide the harbor and the Citadel.
 */
const LENS: Readonly<Record<HomeStageLens, { readonly view: InfoView; readonly stageFlows: StageFlowConfig }>> = {
  city: { view: "city", stageFlows: flows(0) },
  agents: { view: "agents", stageFlows: flows(0) },
  trade: { view: "agents", stageFlows: flows(0) },
  policies: { view: "policies", stageFlows: flows(StageFlowFlag.ME_DIALS, false) },
  comms: { view: "agents", stageFlows: flows(StageFlowFlag.MESSAGES_BOARD) },
  awake: { view: "awake", stageFlows: flows(StageFlowFlag.SLEEP_WAKE) },
  score: { view: "score", stageFlows: flows(0) },
};

const sourceOf = (runId: string) => `runs/${runId}/export`;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/**
 * The closest camera from which every place is in the picture, for any shape of the canvas. The same geometry as the
 * overview of Research (`fitCamera` in `research-stage-boot.ts`), turned to `yawDeg` and tilted to `pitchDeg`. It lives
 * here as well because importing that file would open the door of Research from Home.
 */
export function fitShot(places: readonly Spot[], aspect: number, yawDeg = OVERVIEW.yaw, room = 54, pitchDeg?: number) {
  const yaw = (yawDeg * Math.PI) / 180;
  const tilt = pitchDeg ?? (aspect < 0.9 ? STEEP : OVERVIEW.pitch);
  const fill = aspect < 0.9 ? 0.88 : 0.98;
  const pitch = (tilt * Math.PI) / 180;
  const flat = places.map(([x, y, z]) => ({ right: x * Math.cos(yaw) - z * Math.sin(yaw), near: x * Math.sin(yaw) + z * Math.cos(yaw), y }));
  const corners = flat.flatMap((p) =>
    [[-room, -room], [room, -room], [-room, room], [room, room]].map(([r, n]) => ({ right: p.right + r!, near: p.near + n!, y: p.y })),
  );
  if (!corners.length) return null;
  const mid = (values: readonly number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  let right = mid(corners.map((p) => p.right));
  let near = mid(corners.map((p) => p.near));
  let distance = 0;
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
  return { target, distance, pitchDeg: tilt, yawDeg };
}

/** 1,395,179 as "1.40M". */
export function compact(value: number): string {
  const abs = Math.abs(value);
  const [div, unit] = abs >= 1e9 ? [1e9, "B"] : abs >= 1e6 ? [1e6, "M"] : abs >= 1e3 ? [1e3, "K"] : [1, ""];
  const n = value / div;
  return `${div === 1 ? Math.round(n) : n.toFixed(Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2)}${unit}`;
}

// ---- Night sky of the 3D city ----------------------------------------------------------------------------------------
/** Midnight of the page sky, in the sRGB of CSS. Three.js turns them into its linear working colors. */
const MIDNIGHT = {
  zenith: new Color(0x050a1f),
  horizon: new Color(0x16204a),
  air: new Color(0x111a3c),
  ground: new Color(0x05070f),
  fog: new Color(0x0e1530),
  plate: new Color(0x0a1026),
  moon: new Color(0x9fb2ff),
  fill: new Color(0x34437e),
  hemiSky: new Color(0x2a3870),
  hemiGround: new Color(0x0b0f22),
};
const DOME_COLORS = ["uZenithColor", "uHorizonColor", "uAirColor", "uGroundColor", "uSunColor", "uDiscTop", "uDiscBottom"] as const;
const DOME_NIGHT: Partial<Record<(typeof DOME_COLORS)[number], Color>> = {
  uZenithColor: MIDNIGHT.zenith,
  uHorizonColor: MIDNIGHT.horizon,
  uAirColor: MIDNIGHT.air,
  uGroundColor: MIDNIGHT.ground,
};
/**
 * The photo sky of the dome at midnight (see `SKY_PHOTO_GLSL` in `materials.ts`): the nightfall photo, half in the indigo
 * of the page midnight so its clouds stand dark against a deep zenith, and the stars of the dome lit. `ramp` is the share
 * of night at which each one is complete.
 */
const PHOTO_NIGHT = [
  { key: "uSkyPhotoNight", value: 1, ramp: [0, 0.7] },
  { key: "uSkyPhotoTint", value: 0.5, ramp: [0.2, 1] },
  { key: "uSkyStars", value: 1, ramp: [0.3, 1] },
] as const;

interface NightSky {
  /** 0 keeps the sky of the renderer, 1 is midnight. */
  set(amount: number): void;
  dispose(): void;
}

/**
 * The renderer has no night of its own: its lantern sky is a warm dawn. This turns its photo sky to the nightfall photo
 * with stars, and its fog, the plate behind a lens and its lights toward midnight, for the length of each render, and puts
 * every value back right after. The state of the renderer never changes, so its own transitions go on as before. A render
 * inside a render (a mirror) is left alone.
 */
function createNightSky(scene: Scene): NightSky {
  let dome: Mesh<BufferGeometry, ShaderMaterial> | null = null;
  scene.traverse((o) => {
    const uniforms = ((o as Mesh).material as ShaderMaterial | undefined)?.uniforms;
    if (!dome && (o as Mesh).isMesh && uniforms?.uZenithColor && uniforms.uSkyCityMode) dome = o as Mesh<BufferGeometry, ShaderMaterial>;
  });
  const sky = (dome as Mesh<BufferGeometry, ShaderMaterial> | null)?.material.uniforms ?? null;
  const lights = scene.children.filter((o) => (o as DirectionalLight).isDirectionalLight || (o as HemisphereLight).isHemisphereLight) as (
    | DirectionalLight
    | HemisphereLight
  )[];
  const kept = {
    dome: DOME_COLORS.map(() => new Color()),
    photo: PHOTO_NIGHT.map(() => 0),
    city: 1,
    fog: new Color(),
    plate: new Color(),
    environment: 1,
    lights: lights.map(() => ({ color: new Color(), ground: new Color(), intensity: 0 })),
  };
  let amount = 0;
  let depth = 0;
  let applied = false;
  const before = scene.onBeforeRender;
  const after = scene.onAfterRender;
  const plate = () => (scene.background as Color | null)?.isColor ? (scene.background as Color) : null;

  scene.onBeforeRender = function (this: Scene, ...args: Parameters<Scene["onBeforeRender"]>) {
    before.apply(this, args);
    if (depth++ > 0) return;
    const a = amount;
    applied = a > 0.002;
    if (!applied) return;
    if (sky) {
      DOME_COLORS.forEach((key, i) => {
        const color = sky[key]?.value as Color | undefined;
        if (!color) return;
        kept.dome[i]!.copy(color);
        const night = DOME_NIGHT[key];
        if (night) color.lerp(night, a);
        // The sun sets: its disc, its glow and its light on the clouds go out.
        else color.multiplyScalar(1 - a);
      });
      PHOTO_NIGHT.forEach(({ key, value, ramp }, i) => {
        const uniform = sky[key];
        if (!uniform) return;
        kept.photo[i] = uniform.value as number;
        uniform.value = kept.photo[i]! + (value - kept.photo[i]!) * smoothstep(ramp[0], ramp[1], a);
      });
      // The photo sky carries the night itself. Without a photo yet, the drawn clouds dim so they never glow grey.
      const ready = sky.uSkyPhotoReady?.value as { x: number; y: number } | undefined;
      const photoReady = Math.max(ready?.x ?? 0, ready?.y ?? 0);
      kept.city = sky.uSkyCityMode!.value as number;
      sky.uSkyCityMode!.value = kept.city * (1 - 0.82 * a * (1 - photoReady));
    }
    const fog = scene.fog;
    if (fog) {
      kept.fog.copy(fog.color);
      fog.color.lerp(MIDNIGHT.fog, a);
    }
    const back = plate();
    if (back) {
      kept.plate.copy(back);
      back.lerp(MIDNIGHT.plate, 0.85 * a);
    }
    kept.environment = scene.environmentIntensity;
    scene.environmentIntensity = kept.environment * (1 - 0.55 * a);
    lights.forEach((light, i) => {
      const k = kept.lights[i]!;
      k.color.copy(light.color);
      k.intensity = light.intensity;
      if ((light as HemisphereLight).isHemisphereLight) {
        const hemi = light as HemisphereLight;
        k.ground.copy(hemi.groundColor);
        hemi.color.lerp(MIDNIGHT.hemiSky, 0.6 * a);
        hemi.groundColor.lerp(MIDNIGHT.hemiGround, 0.6 * a);
        hemi.intensity *= 1 - 0.3 * a;
      } else if (light.castShadow) {
        // The sun becomes the moon: cooler and much weaker, so the lanterns carry the city.
        light.color.lerp(MIDNIGHT.moon, 0.62 * a);
        light.intensity *= 1 - 0.62 * a;
      } else {
        light.color.lerp(MIDNIGHT.fill, 0.5 * a);
        light.intensity *= 1 - 0.25 * a;
      }
    });
  };
  scene.onAfterRender = function (this: Scene, ...args: Parameters<Scene["onAfterRender"]>) {
    if (--depth === 0 && applied) {
      applied = false;
      if (sky) {
        DOME_COLORS.forEach((key, i) => (sky[key]?.value as Color | undefined)?.copy(kept.dome[i]!));
        PHOTO_NIGHT.forEach(({ key }, i) => {
          const uniform = sky[key];
          if (uniform) uniform.value = kept.photo[i];
        });
        sky.uSkyCityMode!.value = kept.city;
      }
      scene.fog?.color.copy(kept.fog);
      plate()?.copy(kept.plate);
      scene.environmentIntensity = kept.environment;
      lights.forEach((light, i) => {
        const k = kept.lights[i]!;
        light.color.copy(k.color);
        light.intensity = k.intensity;
        if ((light as HemisphereLight).isHemisphereLight) (light as HemisphereLight).groundColor.copy(k.ground);
      });
    }
    depth = Math.max(0, depth);
    after.apply(this, args);
  };

  return {
    set(next) {
      amount = clamp01(next);
    },
    dispose() {
      scene.onBeforeRender = before;
      scene.onAfterRender = after;
    },
  };
}

// ---- The stage ------------------------------------------------------------------------------------------------------
const STYLE = `
.home-live-stage,.home-live-stage *{pointer-events:none!important;user-select:none;-webkit-user-select:none}
.hs-view{position:absolute;inset:0;overflow:hidden;contain:strict;isolation:isolate}
.hs-view>canvas{display:block;width:100%;height:100%;touch-action:auto}
.hs-marks{position:absolute;inset:0;opacity:1;transition:opacity .45s ease;font-family:inherit;font-size:12px;font-weight:600;line-height:1.2;letter-spacing:.01em}
.hs-view[data-flying] .hs-marks{opacity:0;transition-duration:.18s}
.hs-mark{position:absolute;left:0;top:0;display:flex;align-items:center;gap:7px;max-width:200px;padding:4px 10px 4px 8px;border-radius:999px;
 background:rgba(10,14,32,.72);color:#f4efe4;white-space:nowrap;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);
 box-shadow:0 0 0 1px rgba(255,255,255,.12),0 6px 18px rgba(0,0,0,.32);transition:transform 110ms linear;will-change:transform}
.hs-mark>i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--c);box-shadow:0 0 0 2px rgba(255,255,255,.16),0 0 8px var(--c)}
.hs-mark>span{overflow:hidden;text-overflow:ellipsis}
.hs-mark>b{font-weight:700;font-variant-numeric:tabular-nums;color:#ffd58a}
@media (prefers-reduced-motion:reduce){.hs-mark,.hs-marks{transition:none}}
.home-live-stage :is(.eridu-landmark-pin,.eridu-seat-tag){display:none!important}
.home-live-stage .hs-marks{display:none!important}
`;

interface ShotRequest {
  readonly runId: string;
  readonly day: number;
  readonly shot: HomeStageShot;
}

interface Placed {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly text: string;
  readonly value?: string;
}

/** Where the camera is: what it looks at, how far, and from which side and height, in degrees. */
interface Pose {
  readonly target: Spot;
  readonly distance: number;
  readonly yaw: number;
  readonly pitch: number;
}

/** The camera on one slide: the shot it holds, the pose it leaves, and how far it has drifted. */
interface Motion {
  readonly shot: HomeStageShot;
  readonly framing: HomeFraming;
  readonly base: Pose;
  readonly from: Pose;
  readonly start: number;
  readonly ms: number;
  drift: number;
}

function blend(a: Pose, b: Pose, t: number): Pose {
  const turn = ((((b.yaw - a.yaw) % 360) + 540) % 360) - 180;
  return {
    target: [0, 1, 2].map((i) => a.target[i]! + (b.target[i]! - a.target[i]!) * t) as unknown as Spot,
    // Distance blends on a log scale, so a long pull back feels as even as a short one.
    distance: Math.exp(Math.log(a.distance) + (Math.log(b.distance) - Math.log(a.distance)) * t),
    yaw: a.yaw + turn * t,
    pitch: a.pitch + (b.pitch - a.pitch) * t,
  };
}

const INERT: HomeStageHandle = { show() {}, setScrollProgress() {}, setNight() {}, resize() {}, setPaused() {}, dispose() {} };

export function mountHomeStage(container: HTMLElement, initialShot: HomeStageShot, callbacks: HomeStageCallbacks = {}): HomeStageHandle {
  const constrained = matchMedia("(pointer: coarse)").matches || innerWidth < 760 || (navigator.hardwareConcurrency || 8) <= 4;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const connection = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  const thrifty = connection?.saveData === true || /(?:^|-)2g$/.test(connection?.effectiveType ?? "");

  if (getComputedStyle(container).position === "static") container.style.position = "relative";
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.append(style);
  const view = document.createElement("div");
  view.className = "hs-view";
  view.setAttribute("aria-hidden", "true");
  const canvas = document.createElement("canvas");
  canvas.style.pointerEvents = "none";
  canvas.tabIndex = -1;
  const marks = document.createElement("div");
  marks.className = "hs-marks";
  view.append(canvas, marks);
  container.append(view);

  // Nothing in the frame may show a browser tooltip, whoever adds the title.
  const untitle = (root: Element) => {
    if (root.hasAttribute("title")) root.removeAttribute("title");
    for (const el of root.querySelectorAll("[title]")) el.removeAttribute("title");
  };
  untitle(container);
  const titles = new MutationObserver(() => untitle(container));
  titles.observe(container, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });

  // The renderer keeps the roofs and the water in color under a lens while this is set, as on Research.
  document.documentElement.dataset.eriduCinema = "1";
  // The renderer reads the camera keys on the window. Here they scroll the page, so they stop at the document.
  const shield = (e: KeyboardEvent) => {
    if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
    if (CAMERA_KEYS.has(e.key.toLowerCase())) e.stopPropagation();
  };
  document.addEventListener("keydown", shield);

  const look = LENS[initialShot.lens];
  let state: ObservatoryState = {
    ...DEFAULT_OBSERVATORY_STATE,
    sourceId: "",
    view: look.view,
    stageFlows: look.stageFlows,
    playing: false,
    graphics: homeGraphics(constrained),
    // The widest setting keeps the buildings standing when the whole city is in the picture.
    renderDistance: constrained ? presets.performance.renderDistance : "ultra",
    atmospherePreset: EVENING,
    livingCity: true,
    // Comms shows its messages as arcs in the city. Their words would cover it.
    showSpeechBubbles: false,
  };

  let disposed = false;
  /** The newest shot that the walk asked for. */
  let wanted: HomeStageShot | null = initialShot;
  /** The shot whose day and lens are on the screen. */
  let presented: HomeStageShot | null = null;
  let shownFrame: ResearchDayFrame | null = null;
  let identities = new Map<string, AgentColorIdentity>();
  let wealth = new Map<string, number>();
  let labels: readonly ProjectedLabel[] = [];
  let night = 0;
  let nightShown = 0;
  let sky: AtmospherePreset = EVENING;
  let ready = false;
  let paused = false;
  // Timers and frames. Declared before the renderer starts, because its callbacks reach them.
  let landTimer: ReturnType<typeof setTimeout> | undefined;
  let markFrame = 0;
  let cameraFrame = 0;
  let refit = 0;
  const pool = new Map<string, HTMLElement>();
  /** Days that are in the cache of the loader, or on their way. */
  const warm = new Set<string>();
  /** Days that this stage drew, ready to draw again. Every slide of the walk fits. */
  const frames = createFrameCache<ResearchDayFrame>(HOME_SHOT_ORDER.length + 2);
  let warming = false;
  let foreground = false;

  const holder: { scene: MountedObservatoryScene | null } = { scene: null };
  const patch = (next: Partial<ObservatoryState>) => {
    state = { ...state, ...next };
    holder.scene?.updateState(state);
  };

  const sync = createStageSync<ShotRequest, ResearchDayFrame>({
    stallMs: STALL_MS,
    nextFrame: (run) => void requestAnimationFrame(run),
    async load(request, signal) {
      const source = sourceOf(request.runId);
      // A slide that changes only the lens or the camera keeps the city that stands.
      if (shownFrame && shownFrame.sourceId === source && shownFrame.day === request.day) return shownFrame;
      // A city that the walk showed before comes back at once, as the same frame.
      const key = frameKey(request.runId, request.day);
      const cached = frames.get(key);
      if (cached) return cached;
      foreground = true;
      registerPackedRunUrl(source, request.shot.packPath);
      // The home page shows recorded days only. An empty series spares a request for the days after them.
      seedCorpusAfterlifeSeries(request.runId, { to: 400, series: {} });
      const frame = await loadResearchDay(source, request.day, signal, false, () => sync.alive());
      if (frame.day !== request.day || frame.sourceId !== source) throw new Error(`The replay of ${request.runId} has no Day ${request.day}`);
      // Comms counts what agents write themselves. The copies that rules send are part of Policies.
      const ready = { ...frame, messages: frame.messages?.filter((m) => !m.byPolicy) };
      frames.set(key, ready);
      return ready;
    },
    draw(request, frame) {
      const scene = holder.scene!;
      const source = sourceOf(request.runId);
      const same = frame === shownFrame;
      if (state.sourceId !== source) scene.setRunScaleScore(request.shot.finalScore);
      const lens = LENS[request.shot.lens];
      patch({ sourceId: source, day: frame.day, view: lens.view, stageFlows: lens.stageFlows, playing: false, selectedSeat: null, selectedBuilding: null });
      scene.setStageFlows(lens.stageFlows);
      if (!same) {
        shownFrame = frame;
        identities = buildAgentIdentityMap(frame.agents);
        wealth = new Map(frame.agents.map((a) => [a.seat, a.wealth]));
        scene.setFrame(frame, { mode: "commit" });
      }
      presented = request.shot;
      paintLens();
      // The renderer reports new days only. A new lens on the same day is on the screen after the next frame.
      if (same) requestAnimationFrame(() => requestAnimationFrame(() => sync.presented()));
    },
    onShown(request) {
      foreground = false;
      if (!ready) {
        ready = true;
        // The first picture also ends the dawn wash that the renderer plays for a city on the home screen.
        holder.scene?.setAtmospherePreset(sky);
        callbacks.onReady?.();
      }
      applySky();
      fly(request.shot);
      callbacks.onShotPresented?.(request.shot.id);
      warmNext();
    },
    onError(request, error) {
      foreground = false;
      const stalled = error instanceof StallError;
      // A failed load may be asked for again. A stalled one goes on and can still finish.
      if (!stalled && request.shot === wanted) wanted = null;
      if (!stalled) console.warn(`The replay of ${request.runId} did not load`, error);
      callbacks.onError?.(stalled ? `The replay of ${request.runId} stopped arriving` : `The replay of ${request.runId} did not load`);
    },
  });

  let ground: OwnerGround | null = null;
  let arcs: TradeArcs | null = null;
  let nightSky: NightSky | null = null;
  const start = () => {
    try {
      return mountWithScene(() =>
        mountObservatoryScene(canvas, state, {
          onPresented: (frame) => {
            if (frame.sourceId === state.sourceId && frame.day === state.day) sync.presented();
          },
          // The renderer takes the building style from the run, and reports the sky it chose.
          onStatePatch: (next) => {
            state = { ...state, ...next };
          },
          onLabels: (next) => {
            labels = next;
          },
          // The renderer reports the bubbles right after the labels, so this runs once for each new picture.
          onBubbles: () => {
            if (holder.scene) ground?.setFar(holder.scene.getCameraPose()[1]! > SLAB_HEIGHT * (constrained ? 1 : 2.45));
            drawMarksSoon();
          },
        }),
      );
    } catch (error) {
      console.warn("The live city could not start", error);
      return null;
    }
  };
  const mounted = start();
  if (!mounted) {
    // No WebGL view: the walk keeps its stills.
    sync.dispose();
    titles.disconnect();
    document.removeEventListener("keydown", shield);
    view.remove();
    style.remove();
    delete document.documentElement.dataset.eriduCinema;
    callbacks.onError?.("This browser cannot show the live city");
    return INERT;
  }
  const scene = mounted.result;
  holder.scene = scene;
  scene.setStageFlows(look.stageFlows);
  scene.setAmbientMotion(!calm);
  if (mounted.scene) {
    ground = createOwnerGround(mounted.scene);
    arcs = createTradeArcs(mounted.scene);
    try {
      nightSky = createNightSky(mounted.scene);
    } catch (error) {
      console.warn("The night sky of the live city could not start", error);
    }
  }

  /** What this stage draws itself: the ground in the colors of the owners, or the loads between them. */
  function paintLens() {
    const lens = presented?.lens;
    ground?.show(lens === "agents" ? shownFrame : null);
    arcs?.hide();
    if (lens !== "trade" || !shownFrame || !arcs) return;
    const spotOf = (id: string) =>
      (id === "castle" ? scene.getCastleAnchor?.() : id === "harbor" ? scene.resolveAnchor("harbor") : scene.getSeatAnchor?.(id))?.pos ?? null;
    arcs.show(loadsOf(shownFrame), spotOf);
  }

  // ---- Camera ------------------------------------------------------------------------------------------------------
  const aspect = () => Math.max(0.3, canvas.clientWidth / Math.max(1, canvas.clientHeight));
  let motion: Motion | null = null;
  /** The share of the slide on the screen that the visitor has scrolled through, as the walk reports it. */
  let reported: { id: string; progress: number } | null = null;
  let scrolled = 0.5;
  let lastTick = 0;
  let aimed: Pose | null = null;
  const slides = new Map<string, HTMLElement | null>();

  /** The labels fade out while the camera travels, and back in where it lands. */
  function travel(ms: number) {
    clearTimeout(landTimer);
    view.setAttribute("data-flying", "");
    landTimer = setTimeout(() => {
      view.removeAttribute("data-flying");
      drawMarksSoon();
    }, ms);
  }

  function poseNow(): Pose {
    const [px, py, pz, tx, ty, tz] = scene.getCameraPose() as [number, number, number, number, number, number];
    const [dx, dy, dz] = [px - tx, py - ty, pz - tz];
    const horiz = Math.hypot(dx, dz);
    return {
      target: [tx, ty, tz],
      distance: Math.max(1, Math.hypot(horiz, dy)),
      yaw: (Math.atan2(dx, dz) * 180) / Math.PI,
      pitch: (Math.atan2(dy, horiz) * 180) / Math.PI,
    };
  }

  function aim(pose: Pose) {
    const last = aimed;
    if (
      last &&
      Math.abs(last.yaw - pose.yaw) < 0.002 &&
      Math.abs(last.pitch - pose.pitch) < 0.002 &&
      Math.abs(last.distance - pose.distance) < 0.01 &&
      Math.hypot(...pose.target.map((v, i) => v - last.target[i]!)) < 0.01
    )
      return;
    aimed = pose;
    void scene.directShot?.({ target: pose.target, distance: pose.distance, yawDeg: pose.yaw, pitchDeg: pose.pitch, durationMs: 0, ease: "cut" });
  }

  /** The pose that holds a shot: its focus fitted to the canvas from the side and the height of its framing. */
  function frameShot(shot: HomeStageShot, framing: HomeFraming): Pose | null {
    if (!shownFrame || !scene.directShot) return null;
    let places: Spot[] = [];
    for (const { seat } of shownFrame.agents) {
      const at = scene.getSeatAnchor?.(seat);
      if (at) places.push(at.pos);
    }
    const castle = scene.getCastleAnchor?.()?.pos;
    if (framing.focus === "core" && castle && places.length > 6) {
      const away = (p: Spot) => Math.hypot(p[0] - castle[0], p[2] - castle[2]);
      places = [...places].sort((a, b) => away(a) - away(b)).slice(0, Math.max(6, Math.ceil(places.length * 0.45)));
    }
    // In Economy the column of the whole city stands on the Citadel.
    if (castle) places.push([castle[0], shot.lens === "score" ? 80 : 4, castle[2]]);
    const steep = aspect() < 0.9;
    const pitch = steep ? Math.max(framing.pitch + 14, 46) : framing.pitch;
    const fit = fitShot(places, aspect(), framing.yaw, 54, pitch);
    if (!fit) return null;
    return { target: fit.target, distance: fit.distance * framing.zoom, yaw: framing.yaw, pitch };
  }

  /** How far the visitor is through the slide on the screen: what the walk reports, or else where the slide stands. */
  function progressWanted(): number {
    const id = presented?.id;
    if (!id) return 0.5;
    if (reported?.id === id) return reported.progress;
    if (!slides.has(id)) slides.set(id, document.querySelector<HTMLElement>(`.beat[data-slide="${id}"]`));
    const slide = slides.get(id);
    if (!slide?.isConnected) return scrolled;
    const box = slide.getBoundingClientRect();
    return clamp01((innerHeight / 2 - box.top) / Math.max(1, box.height));
  }

  function fly(shot: HomeStageShot, ms?: number) {
    const framing = HOME_FRAMING[shot.id as HomeShotId] as HomeFraming | undefined;
    const base = framing ? frameShot(shot, framing) : null;
    if (!framing || !base) {
      motion = null;
      fallbackFly(shot, ms ?? GLIDE_MS);
      return;
    }
    // A new framing of the same slide (a resize) keeps its drift, so the camera does not swing back.
    const drift = motion?.shot === shot ? motion.drift : 0;
    const glide = ms ?? framing.glideMs;
    motion = { shot, framing, base, from: poseNow(), start: performance.now(), ms: calm ? 0 : glide, drift };
    aimed = null;
    travel(Math.min(glide, 1400) + 120);
    if (calm) {
      aim(base);
      return;
    }
    wakeCamera();
  }

  /** The presets of the viewer, for a shot without a framing or a city without anchors. */
  function fallbackFly(shot: HomeStageShot, ms: number) {
    const camera = shot.camera;
    let landsIn = 1500;
    if ("seat" in camera) scene.focusSeat(camera.seat);
    else if (camera.preset === "overview" || camera.preset === "east" || camera.preset === "west") {
      const yaw = camera.preset === "overview" ? OVERVIEW.yaw : SIDE_YAW[camera.preset];
      const fit = shownFrame ? frameShot(shot, { focus: "city", yaw, pitch: OVERVIEW.pitch, zoom: 1, sweep: 0, dolly: 0, rise: 0, drift: 0, glideMs: ms }) : null;
      if (fit && scene.directShot) {
        void scene.directShot({ target: fit.target, distance: fit.distance, yawDeg: fit.yaw, pitchDeg: fit.pitch, durationMs: ms, ease: "glide" });
        landsIn = ms;
      } else scene.setCameraPreset("overview");
    } else scene.setCameraPreset(camera.preset satisfies ShowcaseCameraPreset);
    travel(landsIn + 120);
  }

  function wakeCamera() {
    if (!cameraFrame && !disposed && !paused && !calm) {
      lastTick = 0;
      cameraFrame = requestAnimationFrame(tick);
    }
  }

  /** One frame of the camera: the glide into the shot, the turn and the dolly of the scroll, the idle drift, the night. */
  function tick(now: number) {
    cameraFrame = 0;
    if (disposed || paused) return;
    const dt = lastTick ? Math.min(0.1, (now - lastTick) / 1000) : 0;
    lastTick = now;
    scrolled += (progressWanted() - scrolled) * (1 - Math.exp(-dt / SCROLL_LAG));
    nightShown += (nightWanted() - nightShown) * (1 - Math.exp(-dt / NIGHT_LAG));
    nightSky?.set(nightShown);
    const m = motion;
    if (m && presented === m.shot) {
      m.drift += m.framing.drift * dt;
      const p = scrolled - 0.5;
      const { base: b, framing: f } = m;
      const goal: Pose = {
        target: b.target,
        distance: b.distance * (1 - f.dolly * p),
        yaw: b.yaw + f.sweep * p + m.drift,
        pitch: b.pitch + f.rise * p,
      };
      const t = m.ms > 0 ? clamp01((now - m.start) / m.ms) : 1;
      aim(t >= 1 ? goal : blend(m.from, goal, smoother(t)));
    }
    cameraFrame = requestAnimationFrame(tick);
  }

  // ---- Night -------------------------------------------------------------------------------------------------------
  /** How dark the 3D sky should be: none at golden hour, midnight from the last finding on, and always on the finale. */
  const nightWanted = () => (presented?.panoramicOrbit ? 1 : smoothstep(0.45, 0.95, night));

  /** The renderer cross-fades its own skies, so the stage only picks evening or lanterns. The finale is always at night. */
  function applySky() {
    const nocturnal = presented?.panoramicOrbit || (sky === LANTERNS ? night > NIGHT_OFF : night >= NIGHT_ON);
    const next = nocturnal ? LANTERNS : EVENING;
    if (next !== sky) {
      sky = next;
      if (ready) scene.setAtmospherePreset(next);
    }
    // Without the camera loop the night follows at once.
    if (calm || paused) {
      nightShown = nightWanted();
      nightSky?.set(nightShown);
    }
  }

  // ---- Names of the agents -----------------------------------------------------------------------------------------
  function drawMarksSoon() {
    if (!markFrame && !disposed) markFrame = requestAnimationFrame(drawMarks);
  }

  /** The richest agents in the picture, never more than four, with room around each name. Landmarks keep no labels. */
  function choose(): Placed[] {
    if (!presented || !shownFrame || presented.panoramicOrbit) return [];
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const score = presented.lens === "score";
    const placed: Placed[] = [];
    const boxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const fits = (x: number, y: number, width: number, height: number) => {
      const box = { x1: x - width / 2 - NAME_GAP, y1: y - height - NAME_GAP, x2: x + width / 2 + NAME_GAP, y2: y + NAME_GAP };
      if (x - width / 2 < 10 || x + width / 2 > w - 10 || y - height < 40 || y > h - 48) return false;
      if (boxes.some((o) => box.x1 < o.x2 && box.x2 > o.x1 && box.y1 < o.y2 && box.y2 > o.y1)) return false;
      boxes.push(box);
      return true;
    };
    const agents = labels
      .filter((l) => l.kind === "agent" && l.visible)
      .sort((a, b) => (score ? (b.wealth ?? 0) - (a.wealth ?? 0) : (wealth.get(b.id) ?? 0) - (wealth.get(a.id) ?? 0)));
    for (const l of agents) {
      if (placed.length >= MOST_NAMES) break;
      const ident = identities.get(l.id);
      const text = ident?.nickname ?? l.text;
      const value = score && l.wealth !== undefined ? `+${compact(l.wealth)}` : undefined;
      const width = 32 + text.length * 6.8 + (value ? value.length * 7.2 + 7 : 0);
      if (!fits(l.x, l.y, width, 24)) continue;
      placed.push({ key: l.id, x: l.x, y: l.y, color: ident?.baseHex ?? l.colorCss, text, value });
    }
    return placed;
  }

  function drawMarks() {
    markFrame = 0;
    if (disposed) return;
    const placed = view.hasAttribute("data-flying") ? [] : choose();
    const used = new Set<string>();
    for (const p of placed) {
      used.add(p.key);
      let el = pool.get(p.key);
      const content = `${p.color}|${p.text}|${p.value ?? ""}`;
      if (!el) {
        el = document.createElement("div");
        el.className = "hs-mark";
        pool.set(p.key, el);
        marks.append(el);
      }
      if (el.dataset.content !== content) {
        el.dataset.content = content;
        el.style.setProperty("--c", p.color);
        const dot = document.createElement("i");
        const name = document.createElement("span");
        name.textContent = p.text;
        el.replaceChildren(dot, name);
        if (p.value) {
          const value = document.createElement("b");
          value.textContent = p.value;
          el.append(value);
        }
      }
      el.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) translate(-50%,-100%)`;
    }
    for (const [key, el] of pool) {
      if (used.has(key)) continue;
      el.remove();
      pool.delete(key);
    }
  }

  // ---- Warm cache --------------------------------------------------------------------------------------------------
  const idle = (run: () => void) =>
    "requestIdleCallback" in window ? requestIdleCallback(run, { timeout: 2500 }) : setTimeout(run, 400);

  /**
   * After the slide on the screen, the stage loads the days of the other slides one at a time, nearest first, so the
   * walk switches cities at once. A slow or metered connection and a small device fetch only the neighbors.
   */
  function warmNext() {
    if (warming || disposed || foreground || !presented) return;
    warm.add(`${presented.runId}@${presented.day}`);
    const order = HOME_SHOT_ORDER.map((id) => HOME_SHOTS[id]);
    const at = Math.max(0, order.findIndex((s) => s.id === presented!.id));
    const reach = thrifty ? 0 : constrained ? 1 : order.length;
    const next = order
      .map((shot, i) => ({ shot, distance: Math.abs(i - at) + (i < at ? 0.5 : 0) }))
      .filter(({ shot, distance }) => distance <= reach + 0.5 && !warm.has(`${shot.runId}@${shot.day}`))
      .sort((a, b) => a.distance - b.distance)[0]?.shot;
    if (!next) return;
    warming = true;
    idle(() => {
      if (disposed) return;
      // The slide that the visitor asked for has the line to itself. Its `onShown` starts the queue again.
      if (foreground) {
        warming = false;
        return;
      }
      const source = sourceOf(next.runId);
      registerPackedRunUrl(source, next.packPath);
      seedCorpusAfterlifeSeries(next.runId, { to: 400, series: {} });
      warm.add(`${next.runId}@${next.day}`);
      void awaitPrefetchDay(source, next.day).finally(() => {
        warming = false;
        warmNext();
      });
    });
  }

  // ---- Size --------------------------------------------------------------------------------------------------------
  /** The renderer measures its canvas itself. A new shape only needs the camera to frame the same shot again. */
  function resize() {
    if (refit || disposed) return;
    refit = requestAnimationFrame(() => {
      refit = 0;
      if (presented && !paused) fly(presented, 420);
    });
  }
  let lastBox = "";
  const sized = new ResizeObserver(() => {
    const box = `${container.clientWidth}x${container.clientHeight}`;
    if (box === lastBox) return;
    const first = !lastBox;
    lastBox = box;
    if (!first) resize();
  });
  sized.observe(container);

  sync.show({ runId: initialShot.runId, day: initialShot.day, shot: initialShot });

  return {
    show(shot) {
      if (disposed || shot === wanted) return;
      wanted = shot;
      sync.show({ runId: shot.runId, day: shot.day, shot });
    },
    setScrollProgress(slideId, progress) {
      if (disposed || !Number.isFinite(progress)) return;
      reported = { id: slideId, progress: clamp01(progress) };
      wakeCamera();
    },
    setNight(share) {
      night = clamp01(Number.isFinite(share) ? share : 0);
      applySky();
    },
    resize,
    setPaused(next) {
      if (disposed || paused === next) return;
      paused = next;
      scene.setPausedRender(next);
      scene.setAmbientMotion(!next && !calm);
      if (next) {
        cancelAnimationFrame(cameraFrame);
        cameraFrame = 0;
      } else wakeCamera();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(landTimer);
      cancelAnimationFrame(cameraFrame);
      cancelAnimationFrame(markFrame);
      cancelAnimationFrame(refit);
      sized.disconnect();
      titles.disconnect();
      sync.dispose();
      document.removeEventListener("keydown", shield);
      nightSky?.dispose();
      ground?.dispose();
      arcs?.dispose();
      scene.dispose();
      pool.clear();
      view.remove();
      style.remove();
      delete document.documentElement.dataset.eriduCinema;
    },
  };
}
