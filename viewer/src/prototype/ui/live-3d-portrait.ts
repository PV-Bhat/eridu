/**
 * Offscreen Three.js 3D Portrait Studio for Open Eridu's Caesar III character dialog.
 *
 * Lazily boots ONE tiny shared 224×224 WebGLRenderer, renders the ACTUAL 3D model
 * (walkers & 6 Monument Specialists from `street-life.ts`, convoys & chariot from
 * `assets/kit/convoys.ts`, and ships from `harbor-ships.ts`) at a crisp 3/4 studio
 * hero angle, caches `data:image/png` forever in memory, and disposes temp meshes
 * immediately. Zero runtime FPS cost, zero cartoon SVG smileys, SSR-safe.
 */

import {
  ACESFilmicToneMapping,
  Box3,
  type BufferGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { buildWalkerPortraitGeometry } from "../street-life";
import { buildClassicRomanConvoy, buildRomanChariot } from "../assets/kit/convoys";
import {
  buildBillowingSailGeo,
  buildContouredSailStripeGeo,
  buildCurvedMerchantHullGeo,
  SHIP_CLASSES,
  type ShipClassId,
} from "../harbor-ships";
import type { GoodId } from "../assets/icons";
import { buildRomanResourceProp, type ResourcePropKey } from "../assets/kit/resource-props";
import {
  monumentTheatre,
  wonderCircusMaximus,
  wonderColosseum,
  wonderGrandPortus,
  wonderImperialBaths,
  wonderPalatineForum,
} from "../assets/kit/wonders";
import { buildTriumphalArch, EXTRACTOR_AND_WORLD_BUILDERS } from "../assets/extractors";
import { buildSovereignCitadel } from "../assets/kit/citadel";
import { buildCivicBasilica } from "../assets/kit/guilds";
import { granary as buildGranary, warehouse as buildWarehouse } from "../assets/kit/storage-kit";
import { WORKSHOP_AND_CIVIC_BUILDERS } from "../assets/workshops";
import type { AssetBundle } from "../assets/types";
import type { HarborStageKey, WonderKey } from "./achievements/milestones";

const PORTRAIT_SIZE = 224;
const BUILDING_THUMB_SIZE = 120;
const MONUMENT_W = 640;
const MONUMENT_H = 480;
const cache = new Map<string, string | null>();
let rendererW = PORTRAIT_SIZE;
let rendererH = PORTRAIT_SIZE;

let sharedRenderer: WebGLRenderer | null = null;
let sharedUnavailable = false;

function getRenderer(): WebGLRenderer | null {
  if (sharedUnavailable) return null;
  if (sharedRenderer) return sharedRenderer;
  if (typeof document === "undefined" || typeof WebGLRenderingContext === "undefined") {
    sharedUnavailable = true;
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = PORTRAIT_SIZE;
    canvas.height = PORTRAIT_SIZE;
    const renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "low-power",
    });
    renderer.setPixelRatio(1);
    renderer.setSize(PORTRAIT_SIZE, PORTRAIT_SIZE, false);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);
    sharedRenderer = renderer;
    return renderer;
  } catch {
    sharedUnavailable = true;
    return null;
  }
}

export function normalizePortraitKey(role: string): string {
  const r = (role || "citizen").toLowerCase().trim();
  if (r.includes("flagship")) return "ship:imperial_flagship";
  if (r.includes("trade ship") || r.includes("wine galley") || r.includes("wine")) return "ship:wine_galley";
  if (r.includes("grain ship")) return "ship:grain_ship";
  if (r.includes("fishing") || r.includes("ship") || r.includes("boat") || r.includes("galley")) return "ship:fishing_boat";
  if (r.includes("chariot")) return "vehicle:chariot";
  if (r.includes("caravan")) return "vehicle:caravan";
  if (r.includes("convoy")) return "vehicle:convoy";
  if (r.includes("wagon")) return "vehicle:wagon";
  if (r.includes("ox")) return "vehicle:ox_cart";
  if (r.includes("handcart") || r.includes("cart")) return "vehicle:handcart";
  if (r.includes("gladiator")) return "walker:gladiator";
  if (r.includes("priest")) return "walker:priest";
  if (r.includes("actor")) return "walker:actor";
  if (r.includes("bath") || r.includes("attendant")) return "walker:bath_attendant";
  if (r.includes("senator")) return "walker:senator";
  if (r.includes("captain")) return "walker:sea_captain";
  if (r.includes("guard")) return "walker:guard";
  if (r.includes("courier") || r.includes("rider")) return "walker:courier";
  if (r.includes("patrician") || r.includes("politician")) return "walker:patrician";
  if (r.includes("merchant")) return "walker:merchant";
  if (r.includes("porter")) return "walker:porter";
  if (r.includes("artisan")) return "walker:artisan";
  if (r.includes("farmer")) return "walker:farmer";
  if (r.includes("caretaker")) return "walker:caretaker";
  return "walker:citizen";
}

function buildShipGroup(classId: ShipClassId): { root: Group; dispose: () => void } {
  const spec = SHIP_CLASSES[classId];
  const root = new Group();
  const geos: Array<{ dispose: () => void }> = [];
  const mats: Array<{ dispose: () => void }> = [];

  const hullGeo = buildCurvedMerchantHullGeo();
  const sailGeo = buildBillowingSailGeo();
  const stripeGeo = buildContouredSailStripeGeo();
  const mastGeo = new CylinderGeometry(0.055, 0.08, 2.75, 10);
  const yardGeo = new CylinderGeometry(0.036, 0.036, 2.55, 8).rotateZ(Math.PI / 2);
  geos.push(hullGeo, sailGeo, stripeGeo, mastGeo, yardGeo);

  const hullMat = new MeshStandardMaterial({ color: 0x6c4327, roughness: 0.78, metalness: 0.06, side: DoubleSide });
  const sailMat = new MeshStandardMaterial({ color: 0xf1e7d2, roughness: 0.88, metalness: 0.02, side: DoubleSide });
  const stripeMat = new MeshStandardMaterial({ color: spec.stripeHex, roughness: 0.84, metalness: 0.02, side: DoubleSide });
  const woodMat = new MeshStandardMaterial({ color: 0x5c3821, roughness: 0.82, metalness: 0.04 });
  const pennantMat = new MeshStandardMaterial({ color: spec.pennantHex, roughness: 0.76, metalness: 0.04, side: DoubleSide });
  mats.push(hullMat, sailMat, stripeMat, woodMat, pennantMat);

  const hull = new Mesh(hullGeo, hullMat);
  hull.scale.set(spec.hullScaleX, 1.0, spec.hullScaleZ);
  root.add(hull);

  const mast = new Mesh(mastGeo, woodMat);
  mast.position.set(0, 1.55 * spec.sailScaleY, 0.08);
  mast.scale.set(1, spec.sailScaleY, 1);
  root.add(mast);

  const yard = new Mesh(yardGeo, woodMat);
  yard.position.set(0, 2.58 * spec.sailScaleY, 0.14);
  yard.scale.set(spec.hullScaleX, 1, 1);
  root.add(yard);

  const sail = new Mesh(sailGeo, sailMat);
  sail.position.set(0, 1.62 * spec.sailScaleY, 0.18);
  sail.scale.set(spec.hullScaleX, spec.sailScaleY, 0.95);
  root.add(sail);

  const stripe = new Mesh(stripeGeo, stripeMat);
  stripe.position.set(0, 1.62 * spec.sailScaleY, 0.20);
  stripe.scale.set(spec.hullScaleX, spec.sailScaleY, 0.95);
  root.add(stripe);

  const penGeo = new CylinderGeometry(0.01, 0.22, 0.65, 3).rotateZ(-Math.PI / 2);
  geos.push(penGeo);
  const pennant = new Mesh(penGeo, pennantMat);
  pennant.position.set(0.32, 2.86 * spec.sailScaleY, 0.08);
  root.add(pennant);

  root.scale.setScalar(spec.scaleMult);

  return {
    root,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/** Every key that `normalizePortraitKey` can return: each walker, cart and ship that a visitor can click. */
export const PORTRAIT_KEYS: readonly string[] = [
  ...["citizen", "porter", "patrician", "merchant", "guard", "courier", "artisan", "farmer", "caretaker"].map((r) => `walker:${r}`),
  ...["priest", "actor", "gladiator", "bath_attendant", "senator", "sea_captain"].map((r) => `walker:${r}`),
  ...["handcart", "ox_cart", "wagon", "convoy", "caravan", "chariot"].map((v) => `vehicle:${v}`),
  ...["fishing_boat", "grain_ship", "wine_galley", "imperial_flagship"].map((s) => `ship:${s}`),
];

/**
 * Built meshes of walkers and carts, one per key, kept for the life of the page. A second portrait of a role (after a
 * theme change, or a cleared cache) never builds its model again. The materials are shared too.
 */
const subjectGeometry = new Map<string, readonly BufferGeometry[]>();
let sharedMaterials: { walker: MeshStandardMaterial; body: MeshStandardMaterial; metal: MeshStandardMaterial } | null = null;
function materials() {
  return (sharedMaterials ??= {
    walker: new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.06, side: DoubleSide }),
    body: new MeshStandardMaterial({ vertexColors: true, roughness: 0.80, metalness: 0.05, side: DoubleSide }),
    metal: new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.62, side: DoubleSide }),
  });
}

/** The cached model of a walker or cart key. Ships keep their own materials and are built for each portrait. */
export function portraitGeometry(key: string): readonly BufferGeometry[] {
  let geos = subjectGeometry.get(key);
  if (geos) return geos;
  if (key.startsWith("vehicle:")) {
    const sub = key.slice(8);
    const convoy = sub === "chariot"
      ? buildRomanChariot()
      : buildClassicRomanConvoy(sub === "caravan" ? 9 : sub === "convoy" ? 7 : sub === "wagon" ? 5 : sub === "ox_cart" ? 3 : 1);
    geos = [convoy.body, convoy.metal];
  } else {
    geos = [buildWalkerPortraitGeometry(key.slice(7))];
  }
  subjectGeometry.set(key, geos);
  return geos;
}

function buildPortraitSubject(key: string): { root: Group; yaw: number; elev: number; focusTop: boolean; dispose: () => void } {
  if (key.startsWith("ship:")) {
    const classId = key.slice(5) as ShipClassId;
    const ship = buildShipGroup(classId in SHIP_CLASSES ? classId : "fishing_boat");
    return { root: ship.root, yaw: 0.62, elev: 0.24, focusTop: false, dispose: ship.dispose };
  }

  const root = new Group();
  const mats = materials();
  if (key.startsWith("vehicle:")) {
    const [body, metal] = portraitGeometry(key) as [BufferGeometry, BufferGeometry];
    root.add(new Mesh(body, mats.body), new Mesh(metal, mats.metal));
    return { root, yaw: 0.88, elev: 0.24, focusTop: false, dispose: () => {} };
  }

  // Walker / Monument Specialist directly from `street-life.ts`
  root.add(new Mesh(portraitGeometry(key)[0]!, mats.walker));
  const isMounted = key === "walker:courier";
  return {
    root,
    yaw: isMounted ? 0.78 : 0.46,
    elev: isMounted ? 0.18 : 0.14,
    focusTop: !isMounted,
    dispose: () => {},
  };
}

function ensureRendererSize(renderer: WebGLRenderer, width: number, height: number): void {
  if (rendererW === width && rendererH === height) return;
  renderer.setSize(width, height, false);
  rendererW = width;
  rendererH = height;
}

/** One lit studio for every walker, cart and ship. Only the subject changes between portraits. */
let studio: Scene | null = null;
function portraitStudio(): Scene {
  if (studio) return studio;
  studio = new Scene();
  studio.add(new HemisphereLight(0xfff8eb, 0x9b8c76, 1.42));
  const keyLight = new DirectionalLight(0xfff0d4, 2.45);
  keyLight.position.set(3.2, 4.8, 3.8);
  const rimLight = new DirectionalLight(0xd9e6f6, 1.0);
  rimLight.position.set(-3.4, 2.6, -2.8);
  studio.add(keyLight, rimLight);
  return studio;
}

/** Decoded copies of the finished portraits, so an `<img>` paints them on its first frame. */
const decoded = new Map<string, HTMLImageElement>();
function predecode(url: string): void {
  if (decoded.has(url) || typeof Image === "undefined") return;
  const img = new Image();
  img.src = url;
  decoded.set(url, img);
  img.decode?.().catch(() => decoded.delete(url));
}

/** The finished portrait of a walker, cart or ship: a picture, null without WebGL, or undefined before its first render. */
export function peekLive3DPortrait(role: string): string | null | undefined {
  const cacheKey = `v2:${normalizePortraitKey(role)}`;
  return cache.has(cacheKey) ? (cache.get(cacheKey) ?? null) : undefined;
}

/**
 * Render and cache a crisp 224×224 PNG studio portrait of the actual 3D model
 * for `role`. Returns `null` when WebGL is unavailable (SSR / Node tests).
 */
export function renderLive3DPortrait(role: string): string | null {
  return renderPortraitKey(normalizePortraitKey(role));
}

function renderPortraitKey(key: string): string | null {
  const cacheKey = `v2:${key}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;

  const renderer = getRenderer();
  if (!renderer) {
    cache.set(cacheKey, null);
    return null;
  }
  ensureRendererSize(renderer, PORTRAIT_SIZE, PORTRAIT_SIZE);

  const scene = portraitStudio();
  const subject = buildPortraitSubject(key);
  scene.add(subject.root);

  try {
    const box = new Box3().setFromObject(subject.root);
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    const maxDim = Math.max(0.4, size.x, size.y, size.z);

    // Standing walkers frame as an iconic Caesar III upper-body 3/4 bust (clamping tall spears/staves
    // so helmets, faces, shields, amphorae, and togas fill the portrait with heroic presence).
    const humanH = Math.min(size.y, 1.66);
    const target = subject.focusTop
      ? new Vector3(center.x, box.min.y + humanH * 0.62, center.z)
      : center.clone();
    const fitDim = subject.focusTop
      ? Math.max(humanH * 0.62, Math.min(size.x, 1.05) * 1.08)
      : maxDim * 1.16;

    const camera = new PerspectiveCamera(30, 1, 0.05, 80);
    const fovRad = (camera.fov * Math.PI) / 180;
    const dist = (fitDim * 0.52) / Math.tan(fovRad * 0.5) * 1.12;
    const cx = Math.sin(subject.yaw) * Math.cos(subject.elev) * dist;
    const cy = Math.sin(subject.elev) * dist;
    const cz = Math.cos(subject.yaw) * Math.cos(subject.elev) * dist;
    camera.position.set(target.x + cx, target.y + cy, target.z + cz);
    camera.lookAt(target);
    camera.updateProjectionMatrix();

    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    cache.set(cacheKey, url);
    predecode(url);
    return url;
  } catch {
    cache.set(cacheKey, null);
    return null;
  } finally {
    scene.remove(subject.root);
    subject.dispose();
  }
}

let prewarm: { cancel: () => void } | null = null;

/**
 * Renders the portrait of every walker, cart and ship in the quiet moments after Explore starts, one per idle slot, so
 * the first click on any of them shows its picture at once. It reuses the one shared renderer and does nothing without
 * WebGL. Calling it again while it runs, or after it finished, does nothing.
 */
export function scheduleLive3DPortraitPrewarm(startAfterMs = 5000): void {
  if (prewarm || typeof window === "undefined" || typeof WebGLRenderingContext === "undefined") return;
  const queue = PORTRAIT_KEYS.filter((k) => !cache.has(`v2:${k}`));
  let timer = 0;
  let idle = 0;
  const later = (run: () => void) => {
    if (typeof requestIdleCallback === "function") idle = requestIdleCallback(run, { timeout: 4000 });
    else timer = window.setTimeout(run, 120);
  };
  const step = () => {
    const key = queue.shift();
    if (!key) return;
    renderPortraitKey(key);
    if (!sharedUnavailable) later(step);
  };
  timer = window.setTimeout(() => later(step), startAfterMs);
  prewarm = {
    cancel: () => {
      clearTimeout(timer);
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(idle);
      queue.length = 0;
    },
  };
}

export function clearLive3DPortraitCache(): void {
  cache.clear();
  decoded.clear();
}

/** Releases the one WebGL context of the portraits with everything kept for it. The next portrait starts over. */
export function disposeLive3DPortraitRenderer(): void {
  prewarm?.cancel();
  prewarm = null;
  for (const geos of subjectGeometry.values()) for (const g of geos) g.dispose();
  subjectGeometry.clear();
  if (sharedMaterials) for (const m of Object.values(sharedMaterials)) m.dispose();
  sharedMaterials = null;
  studio = null;
  if (sharedRenderer) {
    sharedRenderer.dispose();
    sharedRenderer.forceContextLoss();
    sharedRenderer = null;
    rendererW = PORTRAIT_SIZE;
    rendererH = PORTRAIT_SIZE;
  }
}

function buildWonderBundle(key: WonderKey): AssetBundle {
  switch (key) {
    case "bridgeheadArch":
      return buildTriumphalArch();
    case "monumentTemple":
      return EXTRACTOR_AND_WORLD_BUILDERS.monumentTemple();
    case "monumentTheatre":
      return monumentTheatre();
    case "wonderImperialBaths":
      return wonderImperialBaths();
    case "wonderColosseum":
      return wonderColosseum();
    case "wonderPalatineForum":
      return wonderPalatineForum();
    case "wonderGrandPortus":
      return wonderGrandPortus();
    case "wonderCircusMaximus":
      return wonderCircusMaximus();
  }
}

function monumentCameraAngles(key: WonderKey): { yaw: number; elev: number; pad: number } {
  switch (key) {
    case "wonderCircusMaximus":
      return { yaw: 0.48, elev: 0.44, pad: 1.06 };
    case "bridgeheadArch":
      return { yaw: 0.56, elev: 0.30, pad: 1.14 };
    case "monumentTemple":
      return { yaw: 0.62, elev: 0.34, pad: 1.14 };
    case "monumentTheatre":
      return { yaw: 0.72, elev: 0.44, pad: 1.12 };
    case "wonderColosseum":
      return { yaw: 0.64, elev: 0.38, pad: 1.12 };
    default:
      return { yaw: 0.68, elev: 0.42, pad: 1.12 };
  }
}

function isWonderKey(key: WonderKey | HarborStageKey): key is WonderKey {
  return !key.startsWith("harbor_");
}

function resolveGoodKey(good: GoodId | string): ResourcePropKey {
  const clean = String(good).toLowerCase().trim();
  if (clean === "wood") return "timber";
  if (clean === "brick") return "bricks";
  const valid: readonly ResourcePropKey[] = [
    "grain",
    "bread",
    "flax",
    "cloth",
    "timber",
    "furniture",
    "clay",
    "bricks",
    "wine",
    "coin",
  ];
  return (valid.includes(clean as ResourcePropKey) ? clean : "grain") as ResourcePropKey;
}

/** Synchronous cache probe for monument portraits (lets Achievements plates render cached PNGs immediately). */
export function getCachedMonumentPortrait(
  key: WonderKey | HarborStageKey,
  state: "built" | "locked",
  theme: "light" | "dark" = "light",
): string | null | undefined {
  if (!isWonderKey(key)) return null;
  const cacheKey = `monument:${key}:${state}:${theme}`;
  return cache.has(cacheKey) ? (cache.get(cacheKey) ?? null) : undefined;
}

/**
 * Render an offscreen 640×480 3D studio portrait of a Roman Wonder (`state === "built"`
 * sunlit full-color travertine/terracotta render, `state === "locked"` flat matte stone
 * architectural maquette). Harbor stages return `null` honestly (zero stand-in pictures).
 */
export function renderMonumentPortrait(
  key: WonderKey | HarborStageKey,
  state: "built" | "locked",
  theme: "light" | "dark" = "light",
): string | null {
  if (!isWonderKey(key)) return null;
  const cacheKey = `monument:${key}:${state}:${theme}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;

  const renderer = getRenderer();
  if (!renderer) {
    cache.set(cacheKey, null);
    return null;
  }

  ensureRendererSize(renderer, MONUMENT_W, MONUMENT_H);

  const scene = new Scene();
  if (state === "built") {
    const hemi = new HemisphereLight(0xfff8eb, 0x9b8d76, 1.48);
    scene.add(hemi);
    const keyLight = new DirectionalLight(0xfff1d4, 2.55);
    keyLight.position.set(18, 26, 16);
    scene.add(keyLight);
    const rimLight = new DirectionalLight(0xcbe0f7, 0.92);
    rimLight.position.set(-18, 12, -14);
    scene.add(rimLight);
  } else {
    const sky = theme === "dark" ? 0xb4bfd4 : 0xede9e1;
    const ground = theme === "dark" ? 0x4c566b : 0xa59e93;
    const hemi = new HemisphereLight(sky, ground, 1.72);
    scene.add(hemi);
    const softKey = new DirectionalLight(theme === "dark" ? 0xd8e1f0 : 0xffffff, 0.75);
    softKey.position.set(12, 22, 14);
    scene.add(softKey);
  }

  const bundle = buildWonderBundle(key);
  const root = new Group();
  const mats: MeshStandardMaterial[] = [];

  if (state === "built") {
    const bodyMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
      side: DoubleSide,
    });
    mats.push(bodyMat);
    if (bundle.body.getAttribute("position")?.count) {
      root.add(new Mesh(bundle.body, bodyMat));
    }
    if (bundle.roof && bundle.roof.getAttribute("position")?.count) {
      const roofMat = new MeshStandardMaterial({
        vertexColors: true,
        color: 0xe6d4be,
        roughness: 0.74,
        metalness: 0.03,
        side: DoubleSide,
      });
      mats.push(roofMat);
      root.add(new Mesh(bundle.roof, roofMat));
    }
  } else {
    const stoneMat = new MeshStandardMaterial({
      color: theme === "dark" ? 0x76849c : 0xbdb5a6,
      vertexColors: false,
      roughness: 0.95,
      metalness: 0.0,
      side: DoubleSide,
    });
    mats.push(stoneMat);
    if (bundle.body.getAttribute("position")?.count) {
      root.add(new Mesh(bundle.body, stoneMat));
    }
    if (bundle.roof && bundle.roof.getAttribute("position")?.count) {
      root.add(new Mesh(bundle.roof, stoneMat));
    }
  }

  scene.add(root);

  try {
    const box = new Box3().setFromObject(root);
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    const { yaw, elev, pad } = monumentCameraAngles(key);

    const aspect = MONUMENT_W / MONUMENT_H;
    const camera = new PerspectiveCamera(30, aspect, 0.1, 450);
    const vFov = (camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov * 0.5) * aspect);

    // Project bounding box extents onto camera right/up/forward axes for tight 4:3 framing
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosE = Math.cos(elev);
    const sinE = Math.sin(elev);
    const projW = Math.abs(cosY) * size.x + Math.abs(sinY) * size.z;
    const projD = Math.abs(sinY) * size.x + Math.abs(cosY) * size.z;
    const projH = cosE * size.y + sinE * projD;
    const depthHalf = (cosE * projD + sinE * size.y) * 0.5;

    const distW = (projW * 0.5 * pad) / Math.tan(hFov * 0.5);
    const distH = (projH * 0.5 * pad) / Math.tan(vFov * 0.5);
    const dist = Math.max(4, Math.max(distW, distH) + depthHalf * 0.85);

    const target = new Vector3(center.x, box.min.y + size.y * 0.46, center.z);
    camera.position.set(
      target.x + sinY * cosE * dist,
      target.y + sinE * dist,
      target.z + cosY * cosE * dist,
    );
    camera.lookAt(target);
    camera.updateProjectionMatrix();

    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    cache.set(cacheKey, url);
    return url;
  } catch {
    cache.set(cacheKey, null);
    return null;
  } finally {
    bundle.body.dispose();
    bundle.roof?.dispose();
    bundle.animated?.geometry.dispose();
    for (const m of mats) m.dispose();
  }
}

/**
 * Render an offscreen 224×224 3D studio portrait of a Roman resource prop via
 * `buildRomanResourceProp(good)` for the Shipment inspector hero (§III-B & §III-D).
 * Cached by good id; returns `null` when WebGL is unavailable (SSR / Node tests).
 */
export function renderGoodPortrait(good: GoodId): string | null {
  const propKey = resolveGoodKey(good);
  const cacheKey = `good:${propKey}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;

  const renderer = getRenderer();
  if (!renderer) {
    cache.set(cacheKey, null);
    return null;
  }

  ensureRendererSize(renderer, PORTRAIT_SIZE, PORTRAIT_SIZE);

  const scene = new Scene();
  const hemi = new HemisphereLight(0xfff9ee, 0x9b8c76, 1.42);
  scene.add(hemi);
  const keyLight = new DirectionalLight(0xfff0d2, 2.45);
  keyLight.position.set(2.8, 4.4, 3.4);
  scene.add(keyLight);
  const rimLight = new DirectionalLight(0xd9e8f8, 0.92);
  rimLight.position.set(-3.0, 2.2, -2.6);
  scene.add(rimLight);

  const prop = buildRomanResourceProp(propKey);
  const root = new Group();
  const bodyMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.06,
    side: DoubleSide,
  });
  const metalMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.30,
    metalness: 0.72,
    side: DoubleSide,
  });

  if (prop.body.getAttribute("position")?.count) {
    root.add(new Mesh(prop.body, bodyMat));
  }
  if (prop.metal.getAttribute("position")?.count) {
    root.add(new Mesh(prop.metal, metalMat));
  }
  scene.add(root);

  try {
    const box = new Box3().setFromObject(root);
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    const maxDim = Math.max(0.35, size.x, size.y, size.z);

    const camera = new PerspectiveCamera(30, 1, 0.05, 40);
    const fovRad = (camera.fov * Math.PI) / 180;
    const dist = ((maxDim * 0.56) / Math.tan(fovRad * 0.5)) * 1.18;
    const yaw = 0.58;
    const elev = 0.34;
    camera.position.set(
      center.x + Math.sin(yaw) * Math.cos(elev) * dist,
      center.y + Math.sin(elev) * dist,
      center.z + Math.cos(yaw) * Math.cos(elev) * dist,
    );
    camera.lookAt(center);
    camera.updateProjectionMatrix();

    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    cache.set(cacheKey, url);
    return url;
  } catch {
    cache.set(cacheKey, null);
    return null;
  } finally {
    prop.body.dispose();
    prop.metal.dispose();
    bodyMat.dispose();
    metalMat.dispose();
  }
}

const WONDER_ALIAS_TO_KEY: Readonly<Record<string, WonderKey>> = {
  bridgeheadarch: "bridgeheadArch",
  triumphalarch: "bridgeheadArch",
  arch: "bridgeheadArch",
  monumenttemple: "monumentTemple",
  marbletemple: "monumentTemple",
  temple: "monumentTemple",
  monumenttheatre: "monumentTheatre",
  romantheatre: "monumentTheatre",
  theatre: "monumentTheatre",
  theater: "monumentTheatre",
  wonderimperialbaths: "wonderImperialBaths",
  imperialbaths: "wonderImperialBaths",
  baths: "wonderImperialBaths",
  thermae: "wonderImperialBaths",
  wondercolosseum: "wonderColosseum",
  colosseum: "wonderColosseum",
  amphitheatre: "wonderColosseum",
  wonderpalatineforum: "wonderPalatineForum",
  palatineforum: "wonderPalatineForum",
  palatine: "wonderPalatineForum",
  wondergrandportus: "wonderGrandPortus",
  grandportus: "wonderGrandPortus",
  grandport: "wonderGrandPortus",
  wondercircusmaximus: "wonderCircusMaximus",
  circusmaximus: "wonderCircusMaximus",
  hippodrome: "wonderCircusMaximus",
};

function clampIntLevel(level: number | undefined, min: number, max: number): number {
  const n = typeof level === "number" && Number.isFinite(level) ? Math.round(level) : min;
  return Math.max(min, Math.min(max, n));
}

function normalizeBuildingKind(kind: string): string {
  return String(kind || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function buildBuildingThumbnailBundle(normKind: string, level: number): { bundle: AssetBundle; clampedLevel: number } | null {
  if (normKind === "castle" || normKind === "citadel" || normKind === "sovereigncitadel" || normKind === "capitol") {
    const lvl = clampIntLevel(level, 1, 12);
    return { bundle: buildSovereignCitadel(lvl), clampedLevel: lvl };
  }
  if (normKind === "guildhall" || normKind === "guild" || normKind === "civicbasilica" || normKind === "basilica") {
    const lvl = clampIntLevel(level, 1, 10);
    return { bundle: buildCivicBasilica(lvl), clampedLevel: lvl };
  }
  if (normKind === "greathouse" || normKind === "villa" || normKind === "mansion") {
    return { bundle: WORKSHOP_AND_CIVIC_BUILDERS.greatHouse(), clampedLevel: 1 };
  }
  if (normKind === "house" || normKind === "residence" || normKind === "insula") {
    const lvl = clampIntLevel(level, 1, 4) as 1 | 2 | 3 | 4;
    return { bundle: WORKSHOP_AND_CIVIC_BUILDERS[`houseL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "watchtower" || normKind === "monumentwatchtower" || normKind === "tower") {
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS.monumentWatchtower(), clampedLevel: 1 };
  }
  if (normKind === "warehouse" || normKind === "storehouse" || normKind === "horrea") {
    return { bundle: buildWarehouse(), clampedLevel: 1 };
  }
  if (normKind === "granary") {
    return { bundle: buildGranary(), clampedLevel: 1 };
  }
  if (normKind === "harbor" || normKind === "port" || normKind === "docks") {
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS.harbor(), clampedLevel: 1 };
  }
  if (normKind === "bakery") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: WORKSHOP_AND_CIVIC_BUILDERS[`bakeryL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "kiln" || normKind === "brickworks") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: WORKSHOP_AND_CIVIC_BUILDERS[`kilnL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "winery" || normKind === "vineyard") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: WORKSHOP_AND_CIVIC_BUILDERS[`wineryL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "weavery" || normKind === "loom") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: WORKSHOP_AND_CIVIC_BUILDERS[`weaveryL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "joinery" || normKind === "carpenter" || normKind === "workshop") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: WORKSHOP_AND_CIVIC_BUILDERS[`joineryL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "farm" || normKind === "grainfarm") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS[`farmL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "flax" || normKind === "flaxfield") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS[`flaxFieldL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "clay" || normKind === "claypit") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS[`clayPitL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "woodlot" || normKind === "timber" || normKind === "lumber") {
    const lvl = clampIntLevel(level, 1, 3) as 1 | 2 | 3;
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS[`woodlotL${lvl}`](), clampedLevel: lvl };
  }
  if (normKind === "market" || normKind === "monumentmarket") {
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS.monumentMarket(), clampedLevel: 1 };
  }
  if (normKind === "tavern" || normKind === "monumenttavern") {
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS.monumentTavern(), clampedLevel: 1 };
  }
  if (normKind === "townhall" || normKind === "monumenttownhall") {
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS.monumentTownHall(), clampedLevel: 1 };
  }
  if (normKind === "church" || normKind === "monumentchurch") {
    return { bundle: EXTRACTOR_AND_WORLD_BUILDERS.monumentChurch(), clampedLevel: 1 };
  }
  return null;
}

/** Synchronous cache lookup for 120×120 3D building thumbnails. */
export function getCachedBuildingPortrait(
  kind: string,
  level = 1,
  theme: "light" | "dark" = "light",
): string | null | undefined {
  const normKind = normalizeBuildingKind(kind);
  const wonderKey = WONDER_ALIAS_TO_KEY[normKind];
  if (wonderKey) return getCachedMonumentPortrait(wonderKey, "built", theme);
  const lvl = clampIntLevel(level, 1, 12);
  const cacheKey = `building:${normKind}:${lvl}:${theme}`;
  return cache.has(cacheKey) ? (cache.get(cacheKey) ?? null) : undefined;
}

/**
 * Render and cache a crisp 120×120 PNG studio thumbnail of an actual 3D building
 * (Citadel at exact `level` 1–12, Guild Hall basilica, Great House, Watchtower, Warehouse,
 * Granary, Harbor, workshops, extractors, or Wonders delegated to `renderMonumentPortrait`).
 * Returns `null` cleanly when WebGL is unavailable (SSR / Node tests).
 */
export function renderBuildingPortrait(
  kind: string,
  level = 1,
  theme: "light" | "dark" = "light",
): string | null {
  const normKind = normalizeBuildingKind(kind);
  if (!normKind) return null;

  const wonderKey = WONDER_ALIAS_TO_KEY[normKind];
  if (wonderKey) return renderMonumentPortrait(wonderKey, "built", theme);

  const reqLvl = clampIntLevel(level, 1, 12);
  const cacheKey = `building:${normKind}:${reqLvl}:${theme}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;

  const built = buildBuildingThumbnailBundle(normKind, reqLvl);
  if (!built) {
    cache.set(cacheKey, null);
    return null;
  }

  const renderer = getRenderer();
  if (!renderer) {
    built.bundle.body.dispose();
    built.bundle.roof?.dispose();
    built.bundle.animated?.geometry.dispose();
    cache.set(cacheKey, null);
    return null;
  }

  ensureRendererSize(renderer, BUILDING_THUMB_SIZE, BUILDING_THUMB_SIZE);

  const scene = new Scene();
  const hemi = new HemisphereLight(
    theme === "dark" ? 0xe8effc : 0xfff8eb,
    theme === "dark" ? 0x647088 : 0x9b8d76,
    theme === "dark" ? 1.52 : 1.48,
  );
  scene.add(hemi);
  const keyLight = new DirectionalLight(0xfff0d0, theme === "dark" ? 2.45 : 2.55);
  keyLight.position.set(16, 24, 15);
  scene.add(keyLight);
  const rimLight = new DirectionalLight(0xcbe0f7, theme === "dark" ? 1.05 : 0.90);
  rimLight.position.set(-16, 12, -14);
  scene.add(rimLight);

  const { bundle } = built;
  const root = new Group();
  const mats: MeshStandardMaterial[] = [];

  const bodyMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.05,
    side: DoubleSide,
  });
  mats.push(bodyMat);
  if (bundle.body.getAttribute("position")?.count) {
    root.add(new Mesh(bundle.body, bodyMat));
  }
  if (bundle.roof && bundle.roof.getAttribute("position")?.count) {
    const roofMat = new MeshStandardMaterial({
      vertexColors: true,
      color: 0xe6d4be,
      roughness: 0.74,
      metalness: 0.04,
      side: DoubleSide,
    });
    mats.push(roofMat);
    root.add(new Mesh(bundle.roof, roofMat));
  }
  scene.add(root);

  try {
    const box = new Box3().setFromObject(root);
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());

    const yaw = 0.64;
    const elev = 0.36;
    const pad = 1.14;
    const camera = new PerspectiveCamera(30, 1, 0.08, 420);
    const fov = (camera.fov * Math.PI) / 180;

    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosE = Math.cos(elev);
    const sinE = Math.sin(elev);
    const projW = Math.abs(cosY) * size.x + Math.abs(sinY) * size.z;
    const projD = Math.abs(sinY) * size.x + Math.abs(cosY) * size.z;
    const projH = cosE * size.y + sinE * projD;
    const depthHalf = (cosE * projD + sinE * size.y) * 0.5;

    const dist = Math.max(
      3.5,
      (Math.max(projW, projH) * 0.5 * pad) / Math.tan(fov * 0.5) + depthHalf * 0.85,
    );

    const target = new Vector3(center.x, box.min.y + size.y * 0.46, center.z);
    camera.position.set(
      target.x + sinY * cosE * dist,
      target.y + sinE * dist,
      target.z + cosY * cosE * dist,
    );
    camera.lookAt(target);
    camera.updateProjectionMatrix();

    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    cache.set(cacheKey, url);
    return url;
  } catch {
    cache.set(cacheKey, null);
    return null;
  } finally {
    bundle.body.dispose();
    bundle.roof?.dispose();
    bundle.animated?.geometry.dispose();
    for (const m of mats) m.dispose();
  }
}
