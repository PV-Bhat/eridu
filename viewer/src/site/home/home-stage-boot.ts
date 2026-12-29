/**
 * The live 3D city of the home page. It reuses the renderer and the replay loader of Explore on fast settings, like the
 * stage of Research, and shows each slide of the walk as a real run, day, lens and camera of the viewer.
 *
 * One WebGL canvas lives for the whole walk, and one camera move runs through it (`cameraAt` in `home-shots.ts`): it turns
 * clockwise with the scroll, sinks and rises, and never stops or starts over at a heading. It depends on the scroll alone,
 * so a new city is seen from exactly where the last one was. The day of a slide loads ahead (the newest request wins).
 * The moment it is drawn, the last picture of the old city stays on top as a still and melts away over the new one, which
 * settles the last few percent of its height underneath. A slow sway keeps the picture alive while the page rests.
 *
 * The first slide sweeps a real 3D curtain across the live city and leaves the ownership of the swarm underneath, over
 * the same land and buildings. As night falls on the page, the photo sky of the 3D city crosses into the nightfall photo
 * with stars, and its fog, mountains, water and light settle into a dusk, so the city sits in the page sky.
 *
 * The canvas never takes the pointer, the wheel or the camera keys, so the page always scrolls. The only things in the
 * frame that take a click are small emblems of the agents: hovering one names it, clicking one picks out its district
 * and its connections and fades the rest, and clicking it again, the empty frame or the reset chip lets it go.
 *
 * This file is the only door from Home to Three.js. The walk imports it on demand, and `scripts/check-site-bundle.mjs`
 * fails the build if any page can reach it at once.
 */
import { Color } from "three";
import { buildAgentIdentityMap, type AgentColorIdentity } from "../../prototype/agent-palette";
import { presets, type Graphics } from "../../prototype/graphics";
import { loadResearchDay, registerPackedRunUrl, resolvePublicUrl, seedCorpusAfterlifeSeries } from "../../prototype/run-adapter";
import { mountObservatoryScene, type MountedObservatoryScene, type ShowcaseCameraPreset } from "../../prototype/scene";
import {
  DEFAULT_OBSERVATORY_STATE,
  DEFAULT_STAGE_FLOW_CONFIG,
  StageFlowFlag,
  type AtmospherePreset,
  type InfoView,
  type ObservatoryState,
  type ResearchDayFrame,
  type StageFlowConfig,
} from "../../prototype/types";
import { createFrameCache, frameKey } from "../research/frame-cache";
import { createOwnerGround, mountWithScene, type GroundFocus, type OwnerGround } from "../research/owner-ground";
import { createStageSync, StallError } from "../research/stage-sync";
import { createTradeArcs, loadsOf, type Spot, type TradeArcs } from "../research/trade-arcs";
import type { HomeStageCallbacks, HomeStageHandle, HomeStageLens, HomeStageShot } from "./home-stage-contract";
import { HOME_FRAMING, HOME_SHOTS, HOME_SHOT_ORDER, ORBIT, SWAY, cameraAt, walkAt, type HomeFraming, type HomeShotId } from "./home-shots";
import { curtainPhase, toggleFocus } from "./walk-path";

type BufferGeometry = import("three").BufferGeometry;
type DirectionalLight = import("three").DirectionalLight;
type HemisphereLight = import("three").HemisphereLight;
type Mesh = import("three").Mesh;
type SkyDome = import("three").Mesh<BufferGeometry, ShaderMaterial>;
type Object3D = import("three").Object3D;
type Scene = import("three").Scene;
type ShaderMaterial = import("three").ShaderMaterial;
/** A camera glide to a shot without a framing of its own, and to a new framing of the city that stands. */
const GLIDE_MS = 860;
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
/** The finale stops short of midnight, while the sunset still glows on the horizon and the water. */
const FINALE_NIGHT = 0.7;
const EVENING: AtmospherePreset = "golden_harbor";
const LANTERNS: AtmospherePreset = "synthwave_dawn";
/** Seconds for the camera to catch up with the walk, which already smooths the scroll, and for the night to follow. */
const SCROLL_LAG = 0.045;
const NIGHT_LAG = 0.7;
/** The fastest that the camera follows the scroll, in screens a second. A jump along the page never whips it around. */
const FASTEST = 6;
/** Seconds for the orbit of the finale to come up to speed. */
const ORBIT_EASE = 0.9;
/** Room between any two emblems of agents, in pixels, and the size of one. */
const EMBLEM_GAP = 7;
const EMBLEM = 26;
/** How much of itself an agent that is not picked out keeps. */
const FADED = 0.22;
/** Seconds of one idle sway of the camera, there and back. */
const SWAY_PERIOD = 16;
/** Milliseconds in which the last picture of a city melts into the next city. */
const MELT_MS = 420;
/** The longest wait for that last picture, in milliseconds. Past it the next city shows without one. */
const LAST_PICTURE_MS = 500;
/** Milliseconds in which a new city settles to its full height, and the share of the height it starts from. */
const SETTLE_MS = 520;
const SETTLE_FROM = 0.94;
/** Milliseconds in which the marks of the old city leave, and seconds in which those of the new one follow the camera. */
const MARKS_OUT_MS = 240;
const MARKS_LAG = 0.08;
/** The groups of the renderer that hold the buildings (`architecture.ts`). The land, roads and water stay put. */
const BUILDING_GROUPS = ["ClassicBuildingMorphGroup", "SumerSteampunkStyledCity", "OpenEriduSkyscrapers"];
/** Keys that move the camera of the renderer. On this page they belong to the scroll. */
const CAMERA_KEYS = new Set(["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright", "home"]);

/**
 * Explore on its fast settings, with crisp light and a little life in the streets where the device can afford it. The
 * frame is large on the page, so on a desktop the renderer presents it crisp (`crisp` in `mountObservatoryScene`): the
 * scene pass multisampled by the hardware, at the pixel density of the screen up to 1.75. A phone renders at 1. Bloom
 * stays off, so no glow hazes the roofs and the walls.
 */
function homeGraphics(constrained: boolean): Graphics {
  return {
    ...presets.balanced.graphics,
    resolution: constrained ? "100" : "auto",
    bloom: "off",
    shadows: constrained ? "off" : presets.balanced.graphics.shadows,
    // At district scale the extra screen-space passes cost more than the detail they resolve.
    reflections: "off",
    contact: "off",
    // Keep the home walk crisp and within 60fps budgets (1.0x render distance instead of 2.45x ultra).
    haze: "light",
    // Hearth smoke and fountains are small instanced layers, and they are what makes the city look lived in.
    smoke: !constrained,
    fountains: !constrained,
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
/** The source of a shot: the city built in code, or the export of its run. */
const sourceOfShot = (shot: HomeStageShot) => shot.sourceId ?? sourceOf(shot.runId);

/** A day as `scripts/bake-home-snapshots.mjs` writes it: the frame of the pack with its messages up to that day. */
interface BakedDay {
  readonly v: 1;
  readonly runId: string;
  readonly frame: ResearchDayFrame;
}
/** Baked days on their way or in memory, by path. A missing file answers null, and the shot falls back to its pack. */
const baked = new Map<string, Promise<ResearchDayFrame | null>>();
function readBakedDay(shot: HomeStageShot): Promise<ResearchDayFrame | null> {
  const path = shot.snapshotPath;
  if (!path) return Promise.resolve(null);
  let day = baked.get(path);
  if (!day) {
    day = fetch(resolvePublicUrl(path), { cache: "force-cache" })
      .then((r) => (r.ok ? (r.json() as Promise<BakedDay>) : null))
      .then((file) => {
        if (!file || file.v !== 1 || file.runId !== shot.runId || file.frame?.day !== shot.day) return null;
        const frame = file.frame;
        return {
          ...frame,
          sourceId: sourceOfShot(shot),
          labLogo: frame.labLogo ? resolvePublicUrl(frame.labLogo) : frame.labLogo,
          eventsUnavailable: false,
          eventsLoadError: null,
          afterlifeResult: { status: "missing", series: null },
        } satisfies ResearchDayFrame;
      })
      .catch(() => null);
    baked.set(path, day);
  }
  return day;
}

/**
 * The day of a shot: the city built in code, the baked day, or the day from the whole pack of its run. Comms counts what
 * agents write themselves, so the copies that rules send are left out here, as on Research.
 */
async function loadShotDay(shot: HomeStageShot, signal?: AbortSignal, alive?: () => void): Promise<ResearchDayFrame> {
  const source = sourceOfShot(shot);
  let frame = await readBakedDay(shot);
  if (!frame) {
    if (shot.packPath) {
      registerPackedRunUrl(source, shot.packPath);
      // The home page shows recorded days only. An empty series spares a request for the days after them.
      seedCorpusAfterlifeSeries(shot.runId, { to: 400, series: {} });
    }
    frame = await loadResearchDay(source, shot.day, signal, false, alive);
  }
  if (frame.day !== shot.day || frame.sourceId !== source) throw new Error(`The replay of ${shot.runId} has no Day ${shot.day}`);
  return { ...frame, messages: frame.messages?.filter((m) => !m.byPolicy) };
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Critically damped arrival, normalized to end exactly at the new fit. */
const glide = (t: number) => (1 - (1 + 8 * t) * Math.exp(-8 * t)) / (1 - 9 * Math.exp(-8));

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
/**
 * A clear night on the coast, in the sRGB of CSS. Three.js turns them into its linear working colors. The horizon keeps
 * a low ember of the sunset, the land a neutral slate, and nothing is violet. `horizon` is also the air where the sea
 * ends and what the water mirrors, so the sea meets the sky without a seam.
 */
const MIDNIGHT = {
  zenith: new Color(0x0b1326),
  horizon: new Color(0x8a5a44),
  ground: new Color(0x0b0f18),
  fog: new Color(0x1c2230),
  plate: new Color(0x0d1424),
  moon: new Color(0xb8c8e6),
  fill: new Color(0x44536c),
  hemiSky: new Color(0x32425e),
  hemiGround: new Color(0x1d2129),
  /** The glow that stays on the water. */
  ember: new Color(0xd98f58),
};
const DOME_COLORS = ["uZenithColor", "uHorizonColor", "uAirColor", "uGroundColor", "uSunColor", "uDiscTop", "uDiscBottom"] as const;
const DOME_NIGHT: Partial<Record<(typeof DOME_COLORS)[number], Color>> = {
  uZenithColor: MIDNIGHT.zenith,
  uHorizonColor: MIDNIGHT.horizon,
  uAirColor: MIDNIGHT.horizon,
  uGroundColor: MIDNIGHT.ground,
};
/**
 * The photo sky of the dome at midnight (see `SKY_PHOTO_GLSL` in `materials.ts`): the nightfall photo with its own
 * dusk clouds in view across the whole sky, only lightly toned to the night, and the stars of the dome lit.
 * `ramp` is the share of night at which each one is complete.
 */
const PHOTO_NIGHT = [
  { key: "uSkyPhotoNight", value: 1, ramp: [0, 0.7] },
  { key: "uSkyPhotoTint", value: 0.16, ramp: [0.2, 1] },
  { key: "uSkyStars", value: 1, ramp: [0.3, 1] },
] as const;

/** The uniforms of the terrain and the water that repeat a color of the sky (`userData` in `materials.ts`). */
const MIRRORED: readonly (readonly [string, Color])[] = [
  ["uHorizonHazeCol", MIDNIGHT.horizon],
  ["uSkyHorizonCol", MIDNIGHT.horizon],
  ["uSkyZenithCol", MIDNIGHT.zenith],
  ["uSunCol", MIDNIGHT.ember],
];

interface NightSky {
  /** 0 keeps the sky of the renderer, 1 is midnight. */
  set(amount: number): void;
  dispose(): void;
}

/**
 * The renderer has no night of its own: its lantern sky is a warm dawn. This turns its photo sky to the nightfall photo
 * with stars, and its fog, the haze on its mountains, the sky in its water, the plate behind a lens and its lights toward
 * midnight, for the length of each render, and puts every value back right after. The state of the renderer never changes, so its own transitions go on as before. A render
 * inside a render (a mirror) is left alone.
 */
function createNightSky(scene: Scene): NightSky {
  let dome: SkyDome | null = null;
  scene.traverse((o) => {
    const uniforms = ((o as Mesh).material as ShaderMaterial | undefined)?.uniforms;
    if (!dome && (o as Mesh).isMesh && uniforms?.uZenithColor && uniforms.uSkyCityMode) dome = o as SkyDome;
  });
  const sky = (dome as SkyDome | null)?.material.uniforms ?? null;
  // The terrain and the water hold copies of the sky colors. They share these uniforms with their shaders.
  const tinted = new Map<{ value: Color }, Color>();
  scene.traverse((o) => {
    for (const material of [(o as Mesh).material ?? []].flat()) {
      for (const [key, night] of MIRRORED) {
        const uniform = material.userData[key] as { value: Color } | undefined;
        if (uniform?.value?.isColor) tinted.set(uniform, night);
      }
    }
  });
  const mirrored = [...tinted].map(([uniform, night]) => ({ uniform, night, kept: new Color() }));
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
    // The sun goes down slower than the sky darkens, so at dusk it still lights the horizon and the water.
    const set = a * a;
    if (sky) {
      DOME_COLORS.forEach((key, i) => {
        const color = sky[key]?.value as Color | undefined;
        if (!color) return;
        kept.dome[i]!.copy(color);
        const night = DOME_NIGHT[key];
        if (night) color.lerp(night, night === MIDNIGHT.horizon ? set : a);
        // The sun sets: its disc, its glow and its light on the clouds go out.
        else color.multiplyScalar(1 - set);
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
    for (const m of mirrored) {
      m.kept.copy(m.uniform.value);
      m.uniform.value.lerp(m.night, m.night === MIDNIGHT.zenith ? a : set);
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
        hemi.intensity *= 1 - 0.15 * a;
      } else if (light.castShadow) {
        // The sun becomes the moon: cooler and much weaker, so the lanterns carry the city.
        light.color.lerp(MIDNIGHT.moon, 0.62 * set);
        light.intensity *= 1 - 0.62 * set;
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
      for (const m of mirrored) m.uniform.value.copy(m.kept);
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

/**
 * Clearer architecture for a frame that holds the whole city: a stronger warm sun against a weaker, cooler sky bounce,
 * so lit walls, shaded colonnades and the roofs part from one another. Like the night, it holds for the length of each
 * render only, on top of whatever the renderer and the night set, and every value goes back right after.
 */
const CLARITY = { sun: 1.16, fill: 1.08, hemi: 0.8, environment: 0.86, coolFill: new Color(0x8ba0c4), coolSky: new Color(0xa6bbd8) };

function createClarity(scene: Scene): { dispose(): void } {
  const lights = scene.children.filter((o) => (o as DirectionalLight).isDirectionalLight || (o as HemisphereLight).isHemisphereLight) as (
    | DirectionalLight
    | HemisphereLight
  )[];
  const kept = lights.map(() => ({ color: new Color(), intensity: 0 }));
  let environment = 1;
  let depth = 0;
  const before = scene.onBeforeRender;
  const after = scene.onAfterRender;
  scene.onBeforeRender = function (this: Scene, ...args: Parameters<Scene["onBeforeRender"]>) {
    before.apply(this, args);
    if (depth++ > 0) return;
    environment = scene.environmentIntensity;
    scene.environmentIntensity = environment * CLARITY.environment;
    lights.forEach((light, i) => {
      kept[i]!.color.copy(light.color);
      kept[i]!.intensity = light.intensity;
      if ((light as HemisphereLight).isHemisphereLight) {
        light.intensity *= CLARITY.hemi;
        light.color.lerp(CLARITY.coolSky, 0.25);
      } else if (light.castShadow) light.intensity *= CLARITY.sun;
      else {
        light.intensity *= CLARITY.fill;
        light.color.lerp(CLARITY.coolFill, 0.3);
      }
    });
  };
  scene.onAfterRender = function (this: Scene, ...args: Parameters<Scene["onAfterRender"]>) {
    if (--depth === 0) {
      scene.environmentIntensity = environment;
      lights.forEach((light, i) => {
        light.color.copy(kept[i]!.color);
        light.intensity = kept[i]!.intensity;
      });
    }
    depth = Math.max(0, depth);
    after.apply(this, args);
  };
  return {
    dispose() {
      scene.onBeforeRender = before;
      scene.onAfterRender = after;
    },
  };
}

/** Hears when the renderer has finished a picture. */
interface PictureTap {
  /** Runs once, when the next picture is whole on the canvas and before the browser takes it. Returns a way to cancel. */
  next(run: () => void): () => void;
  dispose(): void;
}

/**
 * The renderer does not keep its drawing buffer, so a copy of the canvas is only good in the task that drew it. The scene
 * reports the end of its pass, the renderer goes on to its last passes in the same task, and a microtask runs right after.
 */
function createPictureTap(scene: Scene): PictureTap {
  let waiting: (() => void) | null = null;
  let queued = false;
  const after = scene.onAfterRender;
  scene.onAfterRender = function (this: Scene, ...args: Parameters<Scene["onAfterRender"]>) {
    after.apply(this, args);
    if (!waiting || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const run = waiting;
      waiting = null;
      run?.();
    });
  };
  return {
    next(run) {
      waiting = run;
      return () => {
        if (waiting === run) waiting = null;
      };
    },
    dispose() {
      waiting = null;
      scene.onAfterRender = after;
    },
  };
}

// ---- The stage ------------------------------------------------------------------------------------------------------
/**
 * Nothing in the stage takes the pointer but the emblems and the reset chip, so the wheel and a touch always scroll
 * the page. The emblems are small coins in the color of each agent, with the first letter of its color name.
 */
const STYLE = `
.home-live-stage,.home-live-stage *{pointer-events:none!important;user-select:none;-webkit-user-select:none}
.home-live-stage :is(.hs-emblem,.hs-reset){pointer-events:auto!important}
.hs-view{position:absolute;inset:0;overflow:hidden;contain:strict;isolation:isolate}
.hs-view>canvas:first-child{display:block;width:100%;height:100%;touch-action:auto}
.hs-bridge{position:absolute;inset:0;z-index:5;width:100%;height:100%;display:none;will-change:opacity}
.hs-ghosts{position:absolute;inset:0;z-index:6}
.hs-emblems{position:absolute;inset:0;font-family:inherit;will-change:opacity}
.home-live-stage :is(.hs-ghosts,.hs-emblems[data-dim]) .hs-emblem{pointer-events:none!important}
.hs-emblem{position:absolute;left:0;top:0;display:grid;place-items:center;width:${EMBLEM}px;height:${EMBLEM}px;margin:0;padding:0;border:0;border-radius:4px;
 background:transparent;cursor:pointer;touch-action:manipulation;overflow:visible;
 filter:drop-shadow(0 3px 6px rgba(2,5,18,.58));transition:opacity .28s ease,filter .2s ease,scale .2s ease,box-shadow .2s ease;will-change:transform}
.hs-emblem>img{display:block;width:100%;height:100%;object-fit:contain;border-radius:4px;pointer-events:none}
.hs-emblem:is(:hover,:focus-visible){scale:1.22;box-shadow:0 0 0 2px #ffd58a,0 0 14px var(--c);outline:none}
.hs-emblem[aria-pressed="true"]{scale:1.28;z-index:6;box-shadow:0 0 0 2.5px #ffc66e,0 0 20px var(--c)}
.hs-emblem[data-faded]{opacity:${FADED}}
.hs-tip{position:absolute;left:0;top:0;z-index:20;display:grid;gap:3px;max-width:240px;padding:8px 11px 9px;border-radius:5px;
 background:rgba(10,12,30,.82);color:#f8f9f6;-webkit-backdrop-filter:blur(12px) saturate(140%);backdrop-filter:blur(12px) saturate(140%);
 box-shadow:0 0 0 1px rgba(255,215,150,.28),0 10px 28px rgba(2,5,18,.5);font:600 12.5px/1.25 var(--sans,Inter,system-ui,sans-serif);letter-spacing:-0.01em;white-space:nowrap;
 opacity:0;translate:0 4px;transition:opacity .16s ease,translate .16s ease}
.hs-tip[data-show]{opacity:1;translate:0 0}
.hs-tip>small{font:500 11px/1.3 var(--mono,"IBM Plex Mono",ui-monospace,SFMono-Regular,monospace);color:rgba(248,249,246,.76);font-variant-numeric:tabular-nums}
.hs-tip>small>b{color:#ffd58a;font-weight:500}
.hs-reset{position:absolute;top:16px;right:16px;z-index:25;display:flex;align-items:center;gap:8px;height:32px;padding:0 6px 0 11px;
 border:1px solid rgba(255,215,150,.32);border-radius:4px;background:rgba(10,12,30,.68);color:#f8f9f6;
 -webkit-backdrop-filter:blur(12px) saturate(140%);backdrop-filter:blur(12px) saturate(140%);font:500 12px/1 var(--sans,Inter,system-ui,sans-serif);letter-spacing:-0.006em;cursor:pointer;
 opacity:0;visibility:hidden;translate:0 -4px;transition:opacity .2s ease,translate .2s ease,visibility 0s linear .2s}
.hs-reset[data-show]{opacity:1;visibility:visible;translate:0 0;transition-delay:0s}
.hs-reset>i{width:7px;height:7px;border-radius:1px;background:var(--c,#ffc66e)}
.hs-reset>span{max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hs-reset>b{padding:5px 8px;border-radius:3px;background:rgba(255,198,110,.16);color:#ffd58a;font:500 11px/1 var(--mono,"IBM Plex Mono",ui-monospace,SFMono-Regular,monospace);letter-spacing:.03em;text-transform:uppercase}
.hs-reset:is(:hover,:focus-visible)>b{background:rgba(255,198,110,.3);outline:none}
.hs-curtain{position:absolute;top:0;bottom:0;left:0;width:0;z-index:1;opacity:0;transition:opacity .3s ease;will-change:transform}
.hs-curtain[data-show]{opacity:1}
.hs-curtain::before{content:"";position:absolute;top:0;bottom:0;left:-.5px;width:1px;
 background:linear-gradient(transparent,#ffd58a 12%,#ffe7b8 50%,#ffd58a 88%,transparent);box-shadow:0 0 10px rgba(255,200,120,.75),0 0 2px #fff3d6}
.hs-curtain>span{position:absolute;top:50%;left:0;display:flex;align-items:center;gap:9px;translate:-50% -50%;padding:6px 10px;border-radius:4px;
 background:rgba(10,12,30,.78);color:rgba(255,244,228,.94);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);
 box-shadow:0 0 0 1px rgba(255,215,150,.42),0 8px 22px rgba(2,5,18,.45);font:500 10px/1 var(--mono,"IBM Plex Mono",ui-monospace,SFMono-Regular,monospace);letter-spacing:.12em;white-space:nowrap}
.hs-curtain>span>i{width:1px;height:12px;background:#ffd58a}
@media (prefers-reduced-motion:reduce){.hs-emblem,.hs-tip,.hs-reset,.hs-curtain{transition:none}}
.home-live-stage :is(.eridu-landmark-pin,.eridu-seat-tag,.eridu-medallion-layer){display:none!important}
`;

interface ShotRequest {
  readonly runId: string;
  readonly day: number;
  readonly shot: HomeStageShot;
}

/** An emblem of an agent where its district stands on the canvas. */
interface Placed {
  readonly seat: string;
  readonly x: number;
  readonly y: number;
}

/** Where the camera is: what it looks at, how far, and from which side and height, in degrees. */
interface Pose {
  readonly target: Spot;
  readonly distance: number;
  readonly yaw: number;
  readonly pitch: number;
}

/** What the camera looks at in one city, and the closest distance that holds it. */
type Fit = Pick<Pose, "target" | "distance">;

/** The city under the camera: the shot, its fit to the canvas, and the fit that it glides from, if any. */
interface Rig {
  readonly shot: HomeStageShot;
  readonly fit: Fit;
  readonly from: Fit | null;
  readonly start: number;
  readonly ms: number;
}

/** The movement on top of the scroll: a slow sway that never starts over, and the orbit that the finale adds. */
export function idleYaw(held: number, orbit = 0): number {
  return SWAY * Math.sin((2 * Math.PI * held) / SWAY_PERIOD) + orbit;
}

/** The height of a new city at `t` (0 to 1): almost whole from the start, then it settles on the ground. */
export function settleAt(t: number): number {
  return SETTLE_FROM + (1 - SETTLE_FROM) * (1 - (1 - clamp01(t)) ** 3);
}

function blend(a: Fit, b: Fit, t: number): Fit {
  return {
    target: [0, 1, 2].map((i) => a.target[i]! + (b.target[i]! - a.target[i]!) * t) as unknown as Spot,
    // Distance blends on a log scale, so a long pull back feels as even as a short one.
    distance: Math.exp(Math.log(a.distance) + (Math.log(b.distance) - Math.log(a.distance)) * t),
  };
}

const INERT: HomeStageHandle = { show() {}, setScrollProgress() {}, setCurtain() {}, setNight() {}, resize() {}, setPaused() {}, dispose() {} };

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
  const canvas = document.createElement("canvas");
  canvas.style.pointerEvents = "none";
  canvas.tabIndex = -1;
  canvas.setAttribute("aria-hidden", "true");
  // The last picture of the city before, while it melts into the next one.
  const bridge = document.createElement("canvas");
  bridge.className = "hs-bridge";
  bridge.setAttribute("aria-hidden", "true");
  // The emblems of the agents, the name of the one under the pointer, and the chip that lets a picked agent go.
  const marks = document.createElement("div");
  marks.className = "hs-emblems";
  // A pointer shortcut over the picture. The words of the slide and Explore carry the same for a screen reader.
  marks.setAttribute("aria-hidden", "true");
  const tip = document.createElement("div");
  tip.className = "hs-tip";
  tip.setAttribute("aria-hidden", "true");
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "hs-reset";
  reset.tabIndex = -1;
  // The golden line of the curtain, with the name of each side.
  const curtain = document.createElement("div");
  curtain.className = "hs-curtain";
  curtain.setAttribute("aria-hidden", "true");
  curtain.innerHTML = "<span>LIVE CITY<i></i>SWARM LENS</span>";
  view.append(canvas, bridge, curtain, marks, tip, reset);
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
    // Keep balanced 1.0x render distance on Home (saves ~24% triangles vs ultra 2.45x while preserving monuments).
    renderDistance: constrained ? presets.performance.renderDistance : "balanced",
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
  /** The agent that the visitor picked out, if any. */
  let focus: string | null = null;
  /** The emblem under the pointer. */
  let hovered: string | null = null;
  /** The curtain of the slide on the screen, as the walk asks for it and as the renderer shows it. */
  let curtainWanted = 0;
  let curtainShown = -1;
  let phaseShown: ReturnType<typeof curtainPhase> = "city";
  /** The groups of buildings, and when the city on the screen began to settle. */
  let buildings: Object3D[] = [];
  let settleStart = -1;
  let night = 0;
  let nightShown = 0;
  let sky: AtmospherePreset = EVENING;
  let ready = false;
  let paused = false;
  // Timers and frames. Declared before the renderer starts, because its callbacks reach them.
  let markFrame = 0;
  let cameraFrame = 0;
  let refit = 0;
  let meltFrame = 0;
  const pool = new Map<string, HTMLElement>();
  /** Days that are in the cache of the loader, or on their way. */
  const warm = new Set<string>();
  /** Days that this stage drew, ready to draw again. Every slide of the walk fits. */
  const frames = createFrameCache<ResearchDayFrame>(HOME_SHOT_ORDER.length + 2);
  let warming = 0;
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
      const source = sourceOfShot(request.shot);
      // A slide that changes only the lens or the camera keeps the city that stands.
      if (shownFrame && shownFrame.sourceId === source && shownFrame.day === request.day) return shownFrame;
      // A city that the walk showed before, or that the warm queue fetched, comes back at once as the same frame.
      const key = frameKey(request.runId, request.day);
      let day = frames.get(key);
      if (!day) {
        foreground = true;
        day = await loadShotDay(request.shot, signal, () => sync.alive());
        frames.set(key, day);
      }
      // The new city is drawn in the same task that keeps the last picture of the old one, so nothing shows in between.
      if (shownFrame) await keepLastPicture(signal);
      return day;
    },
    draw(request, frame) {
      const scene = holder.scene!;
      const source = sourceOfShot(request.shot);
      const same = frame === shownFrame;
      if (state.sourceId !== source) scene.setRunScaleScore(request.shot.finalScore);
      const lens = LENS[request.shot.lens];
      // A new shot opens on its own lens, without the curtain of the slide before it, and with nobody picked out.
      curtainShown = -1;
      phaseShown = "city";
      setFocus(null, false);
      scene.setCurtainSplit(false, 1, lens.view);
      patch({
        sourceId: source,
        day: frame.day,
        view: lens.view,
        stageFlows: lens.stageFlows,
        playing: false,
        selectedSeat: null,
        selectedBuilding: null,
        splitCompare: false,
        splitRatio: 1,
      });
      scene.setStageFlows(lens.stageFlows);
      if (!same) {
        shownFrame = frame;
        identities = buildAgentIdentityMap(frame.agents);
        wealth = new Map(frame.agents.map((a) => [a.seat, a.wealth]));
        raiseBridge();
        // The emblems of the last city belong to its agents.
        leaveGhosts();
        for (const el of pool.values()) el.remove();
        pool.clear();
        hideTip();
        scene.setFrame(frame, { mode: "commit" });
        beginSettle();
        // Under the last picture, the camera may join the page wherever it is by now.
        walk = walkWanted;
        orbit = 0;
        orbitSpeed = 0;
      }
      presented = request.shot;
      // The renderer opens each new city on a view of its own. The camera goes back to its move before anything is drawn.
      place(request.shot, same ? GLIDE_MS : 0);
      applyCurtain();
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
      startSettle();
      meltBridge();
      callbacks.onShotPresented?.(request.shot.id);
      warmNext();
    },
    onError(request, error) {
      foreground = false;
      // A city that could not be drawn never leaves the last picture frozen over the frame.
      meltBridge();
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
  let clarity: { dispose(): void } | null = null;
  let picture: PictureTap | null = null;
  const start = () => {
    try {
      return mountWithScene(() =>
        mountObservatoryScene(
          canvas,
          state,
          {
            onPresented: (frame) => {
              if (frame.sourceId === state.sourceId && frame.day === state.day) sync.presented();
            },
            // The renderer takes the building style from the run, reports the sky it chose, and the state of its curtain.
            onStatePatch: (next) => {
              state = { ...state, ...next };
            },
            // The renderer reports the bubbles after each new picture.
            onBubbles: () => {
              if (holder.scene) ground?.setFar(holder.scene.getCameraPose()[1]! > SLAB_HEIGHT * (constrained ? 1 : 2.45));
              drawMarksSoon();
            },
          },
          // Home uses a 1x render buffer (no hardware MSAA overhead) for steady 60fps frame pacing.
          { site: true, crisp: false },
        ),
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
      // After the night, so it grades the light the night has set and gives it back first.
      clarity = createClarity(mounted.scene);
      picture = createPictureTap(mounted.scene);
    } catch (error) {
      console.warn("The night sky of the live city could not start", error);
    }
    buildings = BUILDING_GROUPS.flatMap((name) => mounted.scene?.getObjectByName(name) ?? []);
  }

  /**
   * What this stage draws itself: the ground in the colors of the owners, and the loads between agents. Under a curtain
   * the ground belongs to the lens, so it stays right of the line. An agent picked out keeps its own district and its
   * loads, and the others fade.
   */
  function paintLens() {
    const frame = shownFrame;
    arcs?.hide();
    if (!frame || !presented) {
      ground?.show(null);
      return;
    }
    const under = presented.curtainLens;
    const phase = under ? phaseShown : "city";
    const showing = phase === "lens" && under ? under : presented.lens;
    const owners = showing === "agents" || (phase === "wipe" && under === "agents");
    const picked: GroundFocus | null = focus ? { seat: focus, only: !owners } : null;
    ground?.show(owners || (focus && showing !== "comms") ? frame : null, picked);
    ground?.setClip(phase === "wipe" ? 1 - curtainWanted : 0);
    if (!arcs || !(showing === "trade" || (focus && showing !== "comms"))) return;
    const spotOf = (id: string) =>
      (id === "castle" ? scene.getCastleAnchor?.() : id === "harbor" ? scene.resolveAnchor("harbor") : scene.getSeatAnchor?.(id))?.pos ?? null;
    arcs.show(loadsOf(frame, focus), spotOf);
  }

  // ---- Curtain -----------------------------------------------------------------------------------------------------
  /**
   * The real 3D curtain of the renderer for a shot with a curtain lens: its own lens left of the line and the curtain
   * lens right of it, both drawn from the one camera over the same land and buildings. The line sweeps from the right
   * edge to the left as the share grows. At 0 the curtain is off, and once open it stays split at the left edge, so the
   * lens never replays its fade in from the city.
   */
  function applyCurtain() {
    const shot = presented;
    const under = shot?.curtainLens;
    if (!shot || !under || !shownFrame) {
      curtain.removeAttribute("data-show");
      if (shot && state.splitCompare) {
        scene.setCurtainSplit(false, 1, LENS[shot.lens].view);
        scene.setStageFlows(LENS[shot.lens].stageFlows);
      }
      return;
    }
    const share = curtainWanted;
    if (share === curtainShown) return;
    curtainShown = share;
    const phase = curtainPhase(share);
    const ratio = 1 - share;
    if (phase === "city") {
      if (state.splitCompare) {
        scene.setCurtainSplit(false, 1, LENS[shot.lens].view);
        scene.setStageFlows(LENS[shot.lens].stageFlows);
      }
    } else {
      const lens = LENS[under];
      const at = phase === "lens" ? 0 : ratio;
      if (!state.splitCompare || state.view !== lens.view) {
        // The renderer reports the new curtain through `onStatePatch`, so the state here follows it.
        scene.setCurtainSplit(true, at, lens.view);
        scene.setStageFlows(lens.stageFlows);
      } else if (Math.abs(at - state.splitRatio) > 1e-4) {
        scene.setCurtainSplitLive(at);
        state = { ...state, splitRatio: at };
      }
    }
    // The golden line and its badge, which stays inside the frame near either edge.
    const width = viewWidth;
    const x = ratio * width;
    curtain.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
    const badge = curtain.firstElementChild as HTMLElement | null;
    if (badge) {
      const half = badgeHalf;
      const shift = Math.min(Math.max(x, half), Math.max(half, width - half)) - x;
      badge.style.translate = `calc(-50% + ${shift.toFixed(1)}px) -50%`;
    }
    curtain.toggleAttribute("data-show", phase === "wipe");
    if (phase !== phaseShown) {
      phaseShown = phase;
      paintLens();
    } else if (phase === "wipe") ground?.setClip(ratio);
  }

  // ---- From one city into the next ---------------------------------------------------------------------------------
  /** The 2D context of the bridge, whether it holds a picture that is not shown yet, and its fade. */
  const still = bridge.getContext("2d", { alpha: false });
  let kept = false;
  let melting: Animation | null = null;
  let bridgeShown = false;
  let bridgeFadeStart = 0;

  /** Waits for the renderer to finish its next picture and copies it to the bridge, on the GPU and without encoding. */
  function keepLastPicture(signal: AbortSignal): Promise<void> {
    if (!picture || !still || calm || paused || document.hidden || signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(late);
        signal.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        drop();
        done();
      };
      const drop = picture!.next(() => {
        if (!signal.aborted && !disposed) copyPicture();
        done();
      });
      const late = setTimeout(() => {
        drop();
        done();
      }, LAST_PICTURE_MS);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  function copyPicture() {
    const { width, height } = canvas;
    if (!still || !width || !height) return;
    // Estimate remaining opacity without calling getComputedStyle (avoids synchronous style/layout flush).
    const left = bridgeShown
      ? melting && bridgeFadeStart > 0
        ? clamp01(1 - (performance.now() - bridgeFadeStart) / MELT_MS)
        : 1
      : 0;
    const resized = bridge.width !== width || bridge.height !== height;
    if (resized) {
      bridge.width = width;
      bridge.height = height;
    }
    const share = resized ? 1 : 1 - left;
    still.globalAlpha = share;
    still.drawImage(canvas, 0, 0);
    // The lines of a lens lie on a canvas of their own above the city.
    const ink = view.querySelector<HTMLCanvasElement>(".eridu-ink-canvas");
    if (ink?.width && ink.style.display !== "none") {
      const inkOp = ink.style.opacity === "" ? 1 : Number(ink.style.opacity) || 0;
      if (inkOp > 0.01) {
        still.globalAlpha = share * inkOp;
        still.drawImage(ink, 0, 0, width, height);
      }
    }
    kept = true;
  }

  /** Lays the last picture over the canvas, in the same task that builds the next city under it. */
  function raiseBridge() {
    cancelAnimationFrame(meltFrame);
    melting?.cancel();
    melting = null;
    bridgeFadeStart = 0;
    bridgeShown = kept;
    bridge.style.display = kept ? "block" : "none";
    kept = false;
  }
  /** Melts the last picture away, from the second picture of the new city on: the first one still uploads its textures. */
  function meltBridge() {
    if (!bridgeShown) return;
    cancelAnimationFrame(meltFrame);
    meltFrame = requestAnimationFrame(() => {
      meltFrame = requestAnimationFrame(() => {
        bridgeFadeStart = performance.now();
        const fade = bridge.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MELT_MS, easing: "cubic-bezier(0.36, 0, 0.24, 1)", fill: "forwards" });
        melting = fade;
        fade.onfinish = () => {
          bridgeShown = false;
          bridgeFadeStart = 0;
          bridge.style.display = "none";
          fade.cancel();
          if (melting === fade) melting = null;
        };
      });
    });
  }

  /** The marks of the old city fade where they stood, while those of the new one come up. */
  function leaveGhosts() {
    if (calm) return;
    const ghosts = document.createElement("div");
    ghosts.className = "hs-ghosts";
    ghosts.setAttribute("aria-hidden", "true");
    if (marks.childElementCount && marksShown > 0) ghosts.append(marks.cloneNode(true));
    marksShown = 0;
    showMarks();
    if (!ghosts.childElementCount) return;
    view.append(ghosts);
    ghosts.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MARKS_OUT_MS, easing: "ease-out", fill: "forwards" }).onfinish = () => ghosts.remove();
  }
  function showMarks() {
    const opacity = marksShown > 0.99 ? "1" : marksShown.toFixed(2);
    if (opacity === marksOpacity) return;
    marksOpacity = opacity;
    marks.style.opacity = opacity;
    marks.toggleAttribute("data-dim", marksShown < 0.5);
  }

  /**
   * A new city stands almost whole from its first picture, under the last picture of the old one, and settles the rest of
   * its height as that melts. The land, the coast and the water stay put.
   */
  const WAITING = -2;
  function beginSettle() {
    if (calm || paused || !buildings.length) return;
    settleStart = WAITING;
    for (const group of buildings) group.scale.y = SETTLE_FROM;
  }
  function startSettle() {
    if (settleStart !== WAITING) return;
    settleStart = performance.now();
    wakeCamera();
  }
  function stepSettle(now: number) {
    if (settleStart < 0) return;
    const t = (now - settleStart) / SETTLE_MS;
    for (const group of buildings) group.scale.y = settleAt(t);
    if (t >= 1) endSettle();
  }
  /** Stands the city at its full height without forcing an extra full shadow-map bake. */
  function endSettle() {
    if (settleStart === -1) return;
    settleStart = -1;
    for (const group of buildings) group.scale.y = 1;
  }

  // ---- Agents picked out -------------------------------------------------------------------------------------------
  /** Picks out one agent, or lets it go: its district, its loads and its messages stay, and the rest fade. */
  function setFocus(next: string | null, repaint = true) {
    const seat = next && shownFrame?.agents.some((a) => a.seat === next) ? next : null;
    if (seat === focus && repaint) return;
    focus = seat;
    holder.scene?.setFocusSeats?.(seat ? new Set([seat]) : null, FADED);
    const agent = seat ? shownFrame?.agents.find((a) => a.seat === seat) : undefined;
    if (agent) {
      reset.style.setProperty("--c", identities.get(agent.seat)?.baseHex ?? "#ffc66e");
      const dot = document.createElement("i");
      const name = document.createElement("span");
      name.textContent = `Showing ${agent.displayName}`;
      const back = document.createElement("b");
      back.textContent = "Reset";
      reset.replaceChildren(dot, name, back);
      reset.setAttribute("aria-label", `Showing ${agent.displayName}. Show every agent again`);
      reset.toggleAttribute("data-show", true);
    } else reset.removeAttribute("data-show");
    for (const [key, el] of pool) {
      el.setAttribute("aria-pressed", String(key === seat));
      el.toggleAttribute("data-faded", seat !== null && key !== seat);
    }
    if (hovered) showTip(hovered);
    if (repaint) paintLens();
    drawMarksSoon();
  }

  // ---- Camera ------------------------------------------------------------------------------------------------------
  let viewWidth = container.clientWidth;
  let viewHeight = container.clientHeight;
  let badgeHalf = 110;
  let tipWidth = 0;
  let tipHeight = 0;
  const aspect = () => Math.max(0.3, viewWidth / Math.max(1, viewHeight));
  let rig: Rig | null = null;
  /** The monuments in the last whole city framing, and when the stage last looked for more. */
  let framedWonders = -1;
  let wondersChecked = 0;
  /** Frames to wait for the districts of a new city before framing it. */
  const retry = { count: 0, frame: 0 };
  /** Where the visitor is along the walk (`walkAt`) as the page reports it, and where the camera is. */
  let walkWanted = walkOf(initialShot);
  let walk = walkWanted;
  let reported = false;
  /** Seconds that the camera has swayed, and how far and how fast the finale has turned on its own, in degrees. */
  let held = 0;
  let orbit = 0;
  let orbitSpeed = 0;
  /** How much of the emblems shows: less while the camera turns fast, none until a new city is on the screen. */
  let marksShown = 1;
  let marksOpacity = "1";
  let lastTick = 0;
  let samples = 0;
  let sampleSeconds = 0;
  let lowered = false;
  let lastYaw = 0;
  let sortedOrder: ResearchDayFrame["agents"][number][] = [];
  let sortedOrderKey = "";
  let aimed: Pose | null = null;
  let lastMarksPoseKey = "";

  /** Where a shot stands along the walk when nobody scrolls. */
  function walkOf(shot: HomeStageShot): number {
    const framing = HOME_FRAMING[shot.id as HomeShotId] as HomeFraming | undefined;
    return framing ? walkAt(shot.id as HomeShotId, framing.at) : 0;
  }

  function aim(pose: Pose): boolean {
    const last = aimed;
    if (last) {
      const dx = pose.target[0] - last.target[0];
      const dy = pose.target[1] - last.target[1];
      const dz = pose.target[2] - last.target[2];
      if (
        Math.abs(last.yaw - pose.yaw) < 0.002 &&
        Math.abs(last.pitch - pose.pitch) < 0.002 &&
        Math.abs(last.distance - pose.distance) < 0.01 &&
        dx * dx + dy * dy + dz * dz < 0.0001
      ) {
        return false;
      }
    }
    aimed = pose;
    if (scene.setWalkPose) {
      scene.setWalkPose(pose.target[0], pose.target[1], pose.target[2], pose.distance, pose.yaw, pose.pitch);
    } else {
      void scene.directShot?.({ target: pose.target, distance: pose.distance, yawDeg: pose.yaw, pitchDeg: pose.pitch, durationMs: 0, ease: "cut" });
    }
    return true;
  }

  /** On a tall canvas the camera looks down more steeply. */
  const tilt = (pitch: number) => (aspect() < 0.9 ? Math.max(pitch + 14, 46) : pitch);

  /** The focus of a shot fitted to the canvas, from the side and the height of its framing. */
  function frameShot(shot: HomeStageShot, framing: Pick<HomeFraming, "focus" | "yaw" | "pitch">): Fit | null {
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
    // The city lens is the picture of the whole city: every monument that stands (the Hippodrome, the Colosseum, the
    // Baths...) and the harbor with its ships are in it, not only the districts.
    framedWonders = -1;
    if (shot.lens === "city") {
      const wonders = scene.getPlacedWonders();
      framedWonders = wonders.length;
      for (const { worldPos } of wonders) places.push([worldPos[0], 6, worldPos[2]]);
      const harbor = scene.resolveAnchor("harbor")?.pos;
      if (harbor && shot.id === "intro") places.push([harbor[0], 2, harbor[2]]);
    }
    const fit = fitShot(places, aspect(), framing.yaw, 54, tilt(framing.pitch));
    return fit && { target: fit.target, distance: fit.distance };
  }

  /** The fit under the camera now, part of the way through a glide if it has one. */
  function fitAt(r: Rig, now: number): Fit {
    const t = r.from && r.ms > 0 ? clamp01((now - r.start) / r.ms) : 1;
    return t >= 1 ? r.fit : blend(r.from!, r.fit, glide(t));
  }

  /** The camera: which way and how close comes from the walk, and what it looks at from the city that stands. */
  function poseAt(r: Rig, now: number): Pose {
    const point = cameraAt(calm ? walkOf(r.shot) : walk);
    const { target, distance } = fitAt(r, now);
    return { target, distance: distance * point.zoom, yaw: point.yaw + (calm ? 0 : idleYaw(held, orbit)), pitch: tilt(point.pitch) };
  }

  /** Puts a city under the camera. A new city is there at once, and a new framing of the same one glides in over `ms`. */
  function place(shot: HomeStageShot, ms: number) {
    cancelAnimationFrame(retry.frame);
    retry.frame = 0;
    const framing = HOME_FRAMING[shot.id as HomeShotId] as HomeFraming | undefined;
    const fit = framing ? frameShot(shot, framing) : null;
    // A city whose districts the renderer has not placed yet is framed again a frame later, never left to a preset that
    // may look out to sea.
    if (framing && !fit && shownFrame && retry.count < 45) {
      retry.count++;
      retry.frame = requestAnimationFrame(() => {
        retry.frame = 0;
        if (!disposed && presented === shot) place(shot, ms);
      });
      return;
    }
    retry.count = 0;
    if (!fit) {
      rig = null;
      fallbackFly(shot, calm ? 0 : ms || GLIDE_MS);
      return;
    }
    const now = performance.now();
    rig = { shot, fit, from: rig && ms > 0 && !calm ? fitAt(rig, now) : null, start: now, ms };
    aimed = null;
    aim(poseAt(rig, now));
    drawMarksSoon();
    wakeCamera();
  }

  /** The presets of the viewer, for a shot without a framing or a city without anchors. */
  function fallbackFly(shot: HomeStageShot, ms: number) {
    const camera = shot.camera;
    if ("seat" in camera) scene.focusSeat(camera.seat);
    else if (camera.preset === "overview" || camera.preset === "east" || camera.preset === "west") {
      const yaw = camera.preset === "overview" ? OVERVIEW.yaw : SIDE_YAW[camera.preset];
      const fit = shownFrame ? frameShot(shot, { focus: "city", yaw, pitch: OVERVIEW.pitch }) : null;
      if (fit && scene.directShot) {
        void scene.directShot({ ...fit, yawDeg: yaw, pitchDeg: tilt(OVERVIEW.pitch), durationMs: ms, ease: "glide" });
      } else scene.setCameraPreset("overview");
    } else scene.setCameraPreset(camera.preset satisfies ShowcaseCameraPreset);
  }

  function wakeCamera() {
    if (!cameraFrame && !disposed && !paused && !calm) {
      lastTick = 0;
      cameraFrame = requestAnimationFrame(tick);
    }
  }

  /** One frame: the camera along the walk, the settling of a new city, the night, and the emblems over the districts. */
  function tick(now: number) {
    cameraFrame = 0;
    if (disposed || paused) return;
    const dt = lastTick ? Math.min(0.1, (now - lastTick) / 1000) : 0;
    lastTick = now;
    // Judge a full second of settled frames, excluding uploads, background tabs and camera jumps.
    // Step down only once after 30 settled frames so scrolling cannot make the canvas oscillate between two resolutions.
    if (!lowered && ready && !foreground && settleStart === -1 && dt > 0 && !document.hidden && Math.abs(walkWanted - walk) < .01) {
      sampleSeconds += dt;
      if (++samples === 30) {
        if (sampleSeconds > 0.62) {
          lowered = true;
          patch({ graphics: { ...homeGraphics(true), resolution: "75" } });
        }
        samples = 0;
        sampleSeconds = 0;
      }
    }
    const follow = (seconds: number) => 1 - Math.exp(-dt / seconds);
    const step = (walkWanted - walk) * follow(SCROLL_LAG);
    walk += Math.min(FASTEST * dt, Math.max(-FASTEST * dt, step));
    nightShown += (nightWanted() - nightShown) * follow(NIGHT_LAG);
    nightSky?.set(nightShown);
    stepSettle(now);
    // Freeze idle camera sway/orbit while the ownership curtain wipe is active so both curtain targets stay cached.
    const wipeActive = Boolean(presented?.curtainLens && phaseShown === "wipe");
    if (!wipeActive) {
      held += dt;
      orbitSpeed += ((presented?.panoramicOrbit ? ORBIT : 0) - orbitSpeed) * follow(ORBIT_EASE);
      orbit += orbitSpeed * dt;
    }
    if (rig && presented === rig.shot) {
      const pose = poseAt(rig, now);
      const moved = wipeActive ? false : aim(pose);
      // The emblems step back while the camera turns fast, and come up again as it slows down.
      const speed = dt > 0 && moved ? Math.abs(pose.yaw - lastYaw) / dt : 0;
      if (moved) lastYaw = pose.yaw;
      const wanted = settleStart === WAITING ? 0 : 1 - 0.8 * smoothstep(24, 80, speed);
      marksShown += (wanted - marksShown) * follow(MARKS_LAG);
      showMarks();
      // Monuments of a big city can arrive a moment after its first picture. The whole city view takes them in.
      if (rig.shot.lens === "city" && now - wondersChecked > 1000) {
        wondersChecked = now;
        if (scene.getPlacedWonders().length !== framedWonders) place(rig.shot, GLIDE_MS);
      }
      if (moved) {
        drawMarksSoon();
      }
    }
    cameraFrame = requestAnimationFrame(tick);
  }

  // ---- Night -------------------------------------------------------------------------------------------------------
  /** How dark the 3D sky should be: none at golden hour, midnight from the last finding on, and a glowing dusk on the finale. */
  const nightWanted = () => (presented?.panoramicOrbit ? FINALE_NIGHT : smoothstep(0.45, 0.95, night));

  /** The renderer cross-fades its own skies, so the stage only picks evening or lanterns. The finale always has its lanterns lit. */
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

  // ---- Emblems of the agents ---------------------------------------------------------------------------------------
  function drawMarksSoon() {
    if (!markFrame && !disposed && !paused) markFrame = requestAnimationFrame(drawMarks);
  }

  /**
   * An emblem for each district in the picture, the picked agent first and then the richest, with room around each, and
   * clear of the caption on top and the pill below. The panorama of the finale is a picture, so it has none.
   */
  function choose(): Placed[] {
    if (!presented || !shownFrame || presented.panoramicOrbit) return [];
    const w = viewWidth;
    const h = viewHeight;
    const room = EMBLEM + EMBLEM_GAP;
    const placed: Placed[] = [];
    const orderKey = `${shownFrame.sourceId}|${shownFrame.day}|${focus ?? ""}`;
    if (orderKey !== sortedOrderKey) {
      sortedOrderKey = orderKey;
      sortedOrder = [...shownFrame.agents].sort(
        (a, b) => Number(b.seat === focus) - Number(a.seat === focus) || (wealth.get(b.seat) ?? 0) - (wealth.get(a.seat) ?? 0),
      );
    }
    const order = sortedOrder;
    for (const { seat } of order) {
      const at = scene.projectSeatToScreen(seat);
      if (!at?.visible || at.x < 16 || at.x > w - 16 || at.y < 58 || at.y > h - 66) continue;
      if (placed.some((o) => Math.abs(o.x - at.x) < room && Math.abs(o.y - at.y) < room)) continue;
      placed.push({ seat, x: at.x, y: at.y });
    }
    return placed;
  }

  function makeEmblem(seat: string): HTMLButtonElement {
    const agent = shownFrame?.agents.find((a) => a.seat === seat);
    const ident = identities.get(seat);
    const el = document.createElement("button");
    el.type = "button";
    el.className = "hs-emblem";
    // A pointer shortcut: Explore, behind the pill, is the way in for the keyboard.
    el.tabIndex = -1;
    el.dataset.seat = seat;
    el.style.setProperty("--c", ident?.baseHex ?? "#ffc66e");
    if (ident?.emblemPath) {
      const img = document.createElement("img");
      img.src = resolvePublicUrl(ident.emblemPath);
      img.alt = "";
      img.decoding = "async";
      img.draggable = false;
      el.append(img);
    } else {
      el.textContent = (ident?.nickname ?? agent?.displayName ?? "?").charAt(0).toUpperCase();
    }
    el.setAttribute("aria-pressed", String(seat === focus));
    el.toggleAttribute("data-faded", focus !== null && seat !== focus);
    return el;
  }

  /** Where each emblem stood when last drawn, for the name above it. */
  const placedAt = new Map<string, Placed>();

  function drawMarks() {
    markFrame = 0;
    if (disposed) return;
    if (aimed) {
      const marksKey = `${shownFrame?.sourceId ?? ""}|${shownFrame?.day ?? -1}|${focus ?? ""}|${viewWidth}x${viewHeight}|${aimed.yaw.toFixed(2)}|${aimed.pitch.toFixed(2)}|${aimed.distance.toFixed(1)}|${aimed.target[0].toFixed(1)}|${aimed.target[2].toFixed(1)}`;
      if (marksKey === lastMarksPoseKey && pool.size > 0) return;
      lastMarksPoseKey = marksKey;
    }
    const placed = choose();
    placedAt.clear();
    for (const p of placed) {
      placedAt.set(p.seat, p);
      let el = pool.get(p.seat);
      if (!el) {
        el = makeEmblem(p.seat);
        pool.set(p.seat, el);
        marks.append(el);
      }
      const nextTransform = `translate3d(${(p.x - EMBLEM / 2).toFixed(1)}px,${(p.y - EMBLEM / 2).toFixed(1)}px,0)`;
      if (el.style.transform !== nextTransform) el.style.transform = nextTransform;
    }
    for (const [key, el] of pool) {
      if (placedAt.has(key)) continue;
      el.remove();
      pool.delete(key);
    }
    if (hovered && !placedAt.has(hovered)) hideTip();
    else if (hovered) placeTip(hovered);
  }

  /** The name of an agent and its wealth, above its emblem. */
  function showTip(seat: string) {
    const agent = shownFrame?.agents.find((a) => a.seat === seat);
    if (!agent) return hideTip();
    hovered = seat;
    const ident = identities.get(seat);
    const name = document.createElement("span");
    name.textContent = ident ? `${agent.displayName} (${ident.nickname})` : agent.displayName;
    const stat = document.createElement("small");
    const value = document.createElement("b");
    value.textContent = compact(agent.wealth);
    stat.append(value, ` wealth${agent.specialization ? ` · ${agent.specialization}` : ""}`);
    const hint = document.createElement("small");
    hint.textContent = seat === focus ? "Click to show every agent" : "Click to show its district and connections";
    tip.replaceChildren(name, stat, hint);
    tip.toggleAttribute("data-show", true);
    placeTip(seat);
  }
  function placeTip(seat: string) {
    const at = placedAt.get(seat);
    if (!at) return;
    const width = tipWidth;
    const height = tipHeight;
    const x = Math.min(Math.max(at.x - width / 2, 8), Math.max(8, viewWidth - width - 8));
    const above = at.y - EMBLEM / 2 - 10 - height;
    const y = above < 8 ? at.y + EMBLEM / 2 + 10 : above;
    tip.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
  }
  function hideTip() {
    hovered = null;
    tip.removeAttribute("data-show");
  }

  const emblemOf = (e: Event): HTMLElement | null => ((e.target as Element | null)?.closest(".hs-emblem") as HTMLElement | null) ?? null;
  marks.addEventListener("pointerover", (e) => {
    const seat = emblemOf(e)?.dataset.seat;
    if (seat && seat !== hovered) showTip(seat);
  });
  marks.addEventListener("pointerout", (e) => {
    const from = emblemOf(e);
    if (from && !from.contains(e.relatedTarget as Node | null)) hideTip();
  });
  marks.addEventListener("click", (e) => {
    const seat = emblemOf(e)?.dataset.seat;
    if (!seat) return;
    e.stopPropagation();
    setFocus(toggleFocus(focus, seat));
  });
  reset.addEventListener("click", (e) => {
    e.stopPropagation();
    setFocus(null);
  });
  // A click anywhere else in the frame lets the picked agent go. The links and buttons of the frame keep their own.
  const frameEl = container.parentElement;
  const clickAway = (e: MouseEvent) => {
    if (!focus || (e.target as Element | null)?.closest?.("a, button")) return;
    setFocus(toggleFocus(focus, null));
  };
  frameEl?.addEventListener("click", clickAway);

  // ---- Warm cache --------------------------------------------------------------------------------------------------
  /** Warm ONLY the single nearest next baked snapshot, never recursing across all shots or falling back to multi-MB packs. */
  const WARM_AT_ONCE = 1;
  const WARM_GAP_MS = 220;
  let warmed = 0;

  function warmNext() {
    if (disposed || foreground || !presented || thrifty || constrained) return;
    warm.add(`${presented.runId}@${presented.day}`);
    const order = HOME_SHOT_ORDER.map((id) => HOME_SHOTS[id]);
    const at = Math.max(0, order.findIndex((s) => s.id === presented!.id));
    const nextShot = order[at + 1];
    if (!nextShot || !nextShot.snapshotPath) return;
    if (warm.has(`${nextShot.runId}@${nextShot.day}`) || warming >= WARM_AT_ONCE) return;
    warmShot(nextShot, warmed++ < 1 ? 0 : WARM_GAP_MS);
  }

  function warmShot(shot: HomeStageShot, wait: number) {
    if (!shot.snapshotPath) return;
    const key = frameKey(shot.runId, shot.day);
    warm.add(`${shot.runId}@${shot.day}`);
    warming++;
    const load = async () => {
      try {
        if (disposed) return;
        const frame = await readBakedDay(shot);
        if (!disposed && frame && !frames.get(key)) {
          frames.set(key, { ...frame, messages: frame.messages?.filter((m) => !m.byPolicy) });
        }
      } catch {
        // The slide asks for its day again when the visitor reaches it.
      } finally {
        warming--;
      }
    };
    if (wait) setTimeout(() => void load(), wait);
    else void load();
  }

  // ---- Size --------------------------------------------------------------------------------------------------------
  /** The renderer measures its canvas itself. A new shape only needs the camera to frame the same shot again. */
  function resize() {
    if (refit || disposed) return;
    refit = requestAnimationFrame(() => {
      refit = 0;
      // The last frame opens with the scroll, so the fit follows its shape at once, without a glide of its own.
      if (presented && !paused) place(presented, 0);
      // The golden line of the curtain stands at a share of the new width.
      curtainShown = -1;
      applyCurtain();
    });
  }
  const sized = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const { inlineSize, blockSize } = entry.borderBoxSize[0]!;
      if (entry.target === tip) {
        tipWidth = inlineSize;
        tipHeight = blockSize;
        if (hovered) placeTip(hovered);
      } else if (entry.target === container) {
        viewWidth = inlineSize;
        viewHeight = blockSize;
        resize();
      } else {
        badgeHalf = inlineSize / 2 + 12;
        resize();
      }
    }
  });
  sized.observe(container);
  sized.observe(tip);
  sized.observe(curtain.firstElementChild!);

  sync.show({ runId: initialShot.runId, day: initialShot.day, shot: initialShot });

  return {
    introDistrict(index) {
      if (presented?.id !== "intro") return null;
      const agent = shownFrame?.agents.find((a, i) => (a.index ?? i) === index);
      const at = agent && placedAt.get(agent.seat);
      return at ? { x: at.x - viewWidth / 2, y: at.y - viewHeight / 2 } : null;
    },
    show(shot) {
      if (disposed || shot === wanted) return;
      wanted = shot;
      sync.show({ runId: shot.runId, day: shot.day, shot });
    },
    setScrollProgress(slideId, progress) {
      if (disposed || !Number.isFinite(progress)) return;
      if (!HOME_SHOT_ORDER.includes(slideId as HomeShotId)) return;
      walkWanted = walkAt(slideId as HomeShotId, progress);
      // The camera starts where the visitor already is.
      if (!reported) walk = walkWanted;
      reported = true;
      wakeCamera();
    },
    setCurtain(share) {
      if (disposed || !Number.isFinite(share)) return;
      curtainWanted = clamp01(share);
      applyCurtain();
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
        // Off screen nothing animates, so a city that was settling stands at once.
        endSettle();
      } else {
        if (presented) place(presented, 0);
        drawMarksSoon();
        wakeCamera();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(cameraFrame);
      cancelAnimationFrame(markFrame);
      cancelAnimationFrame(refit);
      cancelAnimationFrame(retry.frame);
      cancelAnimationFrame(meltFrame);
      melting?.cancel();
      melting = null;
      sized.disconnect();
      titles.disconnect();
      sync.dispose();
      document.removeEventListener("keydown", shield);
      frameEl?.removeEventListener("click", clickAway);
      // Each of these wraps the one after it, so they let go in this order.
      picture?.dispose();
      clarity?.dispose();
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
