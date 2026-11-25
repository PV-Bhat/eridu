// The three.js scene of the city: a fixed-angle orthographic camera (pan and zoom only), every model loaded once
// and drawn with instanced meshes, flows as goods icons in one Points object (one texture atlas), far-zoom ribbons in
// one mesh, and daylight. The scene draws what `frame.ts` and `flows.ts` give it and knows nothing about the game. It renders
// only when something changed. The pieces come in two sets: "fixed" (the land, set once per layout) and
// "live" (buildings and the rest, set at every step of the day), so a step rebuilds only the live set.

import {
  AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, CylinderGeometry, DoubleSide,
  DynamicDrawUsage, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, LoadingManager, Matrix4, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera, PCFSoftShadowMap, Points, Quaternion, Scene,
  ShaderMaterial, Vector3, WebGLRenderer, type Material, type Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { daylight } from "./daylight";
import { particleAt, particleSize, ribbonWidth, SETTLE, showsIcon, type DayFlows } from "./flows";
import { GOOD_COLOR, iconUrl } from "../icons";
import type { Block, CityFrame, Instance, Label, ShipTrack } from "./frame";
import type { Bounds } from "./layout";
import { css, GOLD_IN_YARD, TREASURY_WAGON, GOLD_ON_CART, HORSE_SADDLE, HORSES, idHash, MODELS, NUGGET_MODEL, SACK_MODEL, SCAFFOLD_MODEL, SHIP_MODEL,
  WINE_CASK } from "./looks";

// The vendored packs, by file name: the hex land and its buildings, the resource piles, the forest and the board-game
// pieces. Vite gives each file its served URL, in the dev server and in the build. Each pack has one texture, so each
// has one material.
const cityFiles = {
  ...import.meta.glob("../../assets/kaykit-medieval-hexagon/gltf/**/*.{gltf,bin}", { query: "?url&no-inline", import: "default", eager: true }),
  ...import.meta.glob("../../assets/kaykit-medieval-hexagon/Textures/*.png", { query: "?url&no-inline", import: "default", eager: true }),
} as Record<string, string>;
const resourceFiles = import.meta.glob("../../assets/kaykit-resource-bits/gltf/*.{gltf,bin,png}",
  { query: "?url&no-inline", import: "default", eager: true }) as Record<string, string>;
const forestFiles = import.meta.glob("../../assets/kaykit-forest-nature/{gltf/*.{gltf,bin},Textures/*.png}",
  { query: "?url&no-inline", import: "default", eager: true }) as Record<string, string>;
const bitsFiles = import.meta.glob("../../assets/kaykit-board-game-bits/gltf/*.{gltf,bin,png}",
  { query: "?url&no-inline", import: "default", eager: true }) as Record<string, string>;
const halloweenFiles = import.meta.glob("../../assets/kaykit-halloween-bits/gltf/*.{gltf,bin,png}",
  { query: "?url&no-inline", import: "default", eager: true }) as Record<string, string>;
const byName = (files: Record<string, string>) => Object.entries(files).map(([path, url]) => [path.split("/").pop()!, url] as const);
const PACK = new Map([...byName(cityFiles), ...byName(resourceFiles), ...byName(forestFiles), ...byName(bitsFiles),
  ...byName(halloweenFiles)]);
const RESOURCE = new Set(byName(resourceFiles).map(([name]) => name));
const FOREST = new Set(byName(forestFiles).map(([name]) => name));
const BITS = new Set(byName(bitsFiles).map(([name]) => name));
const HALLOWEEN = new Set(byName(halloweenFiles).map(([name]) => name));

export type ZoomMode = "far" | "near";
type Layer = "always" | "near" | "detail" | "far";

export interface SceneOptions {
  onError: (message: string) => void;
  onMode?: (mode: ZoomMode) => void;
  /** A click chose a label's key ("district:S03", "order:o2", "trader:t1"), or nothing. */
  onSelect?: (key: string | null) => void;
}

// The goods icons, baked into one texture: a grid of cells, one per good, and a last one for a good with no icon.
const ATLAS_GOODS = [...Object.keys(GOOD_COLOR), "?"];
const ATLAS_GRID = 4, ATLAS_CELL = 128;
const ATLAS_INDEX = new Map(ATLAS_GOODS.map((g, i) => [g, i]));
const UNKNOWN_GOOD = "#8c8073";
const MOON = `<img src="${iconUrl("asleep")}" width="14" height="14" alt="asleep">`;

/** `asleep`: the part's material when it is a little see-through (an agent asleep). */
interface Part { geometry: BufferGeometry; material: Material; asleep?: Material }
interface Batch { meshes: InstancedMesh[]; capacity: number }
type SetName = "fixed" | "live";
/** `look`: 0 solid, 1 translucent (a ship on its way), 2 a little see-through (an agent asleep). */
interface Pieces { model: string; look: 0 | 1 | 2; layer: Layer; items: Xform[] }
interface LabelEntry { el: HTMLDivElement; at: Vector3; hit: Vector3; reach: number; kind: Label["kind"]; w: number; h: number; hot: boolean }
interface ViewRect { r0: number; r1: number; u0: number; u1: number }
interface Xform { x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; tint: number; lying?: boolean;
  gain?: readonly [number, number, number] }

const DETAIL_FROM = 13.5; // pixels per world unit: from here trees, fences and other dressing are drawn
const MAX_CARTS = 160; // carts drawn at once; flows past this count show as icons only
const MAX_SHIPS = 24; // trader ships drawn at once

/** The point a share `t` (0 to 1) of the way along a polyline of ground points, and the heading of its last leg. */
function alongWay(points: readonly (readonly [number, number])[], t: number): { x: number; z: number; yaw: number } {
  if (points.length < 2) return { x: points[0]?.[0] ?? 0, z: points[0]?.[1] ?? 0, yaw: 0 };
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  let left = t * total;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, leg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= leg || i === points.length - 1) {
      const f = leg > 0 ? Math.min(1, left / leg) : 1;
      return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
    }
    left -= leg;
  }
  const a = points[points.length - 2]!, b = points[points.length - 1]!;
  return { x: b[0], z: b[1], yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
}
const FAR_BELOW = 10; // pixels per world unit: below this the districts are drawn as blocks (a grown city still fits above it)
const STACK_ZOOM = 24; // pixels per world unit from which the count badges of hexes show
const PICK_RADIUS = 24; // pixels around a label's anchor that count as pointing at it
const LABEL_RANK: Record<Label["kind"], number> = { plaza: 0, trader: 1, district: 2, order: 3, annex: 4, stack: 9, building: 5, pile: 6, path: 7, pawn: 8, bubble: 1.5 };
/** Small things, picked only when zoomed in. */
const FINE: ReadonlySet<Label["kind"]> = new Set(["building", "pile", "pawn", "bubble"]);
/** Labels that show only while they are pointed at or selected. */
const QUIET: ReadonlySet<Label["kind"]> = new Set(["order", "building", "pile", "path", "pawn"]);
const MIN_ZOOM = 1.5, MAX_ZOOM = 110;
const FIT = 0.85; // the share of the stage the city takes when framed
const VIEW = new Vector3(1, 1, 1).normalize(); // from the ground towards the camera: the fixed angle
const RIGHT = new Vector3(1, 0, -1).normalize(); // ground direction that is screen right
const UP = new Vector3(-1, 0, -1).normalize(); // ground direction that is screen up
const SIN_ELEVATION = VIEW.y;

/**
 * A road tile's way, drawn in the atlas's warm earth. The pack's road is a shallow trough in the grass, the same green
 * as the grass (u 0.04 to 0.075, v 0.594 to 0.65, with sand only at its ends, u 0.40 to 0.46): in earth, with the
 * city's grass gain on the tile (`WEAR` in frame.ts), the verge still matches the grass round it and a street reads
 * as a street. The earth swatch spans u 0.75 to 0.874, v 0 to 0.026.
 */
function roadVerge(geometry: BufferGeometry) {
  const uv = geometry.getAttribute("uv");
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const trough = u > 0.04 && u < 0.075 && v > 0.594 && v < 0.65, sand = u > 0.4 && u < 0.46 && v > 0.58 && v < 0.68;
    if (trough || sand) uv.setXY(i, 0.81, 0.013);
  }
  uv.needsUpdate = true;
}

export class CityScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 4000);
  private sun = new DirectionalLight(0xffffff, 2);
  private ambient = new AmbientLight(0xffffff, 1);
  private hemi = new HemisphereLight(0xfff6e5, 0x7a6a55, 1);
  private groups: Record<Layer, Group> = { always: new Group(), near: new Group(), detail: new Group(), far: new Group() };
  private carts = new Map<string, InstancedMesh[]>(); // carts and horses on the paths: written every frame
  private ships: readonly ShipTrack[] = [];
  private shipMeshes = new Map<string, InstancedMesh[]>(); // trader ships, solid and see-through: written every frame
  private models = new Map<string, Part[]>();
  private batches = new Map<string, Batch>();
  private sets: Record<SetName, Map<string, Pieces>> = { fixed: new Map(), live: new Map() };
  private ribbons: Mesh<BufferGeometry, MeshBasicMaterial>;
  private ribbonsOf: { flows: DayFlows | null; phase: number } = { flows: null, phase: -1 };
  private owned: { dispose(): void }[] = [];
  private solid = new MeshLambertMaterial();
  private piles = new MeshLambertMaterial(); // the resource pack
  private forest = new MeshLambertMaterial(); // the forest nature pack
  private bits = new MeshLambertMaterial(); // the board-game pieces
  private halloween = new MeshLambertMaterial(); // the temple's shrines
  private bitsAsleep = new MeshLambertMaterial({ transparent: true, opacity: 0.72 });
  private badges: Points<BufferGeometry, ShaderMaterial>;
  private ghost = new MeshLambertMaterial({ transparent: true, opacity: 0.42, depthWrite: false });
  private asleep = new MeshLambertMaterial({ transparent: true, opacity: 0.6 });
  private points: Points<BufferGeometry, ShaderMaterial>;
  private flows: DayFlows | null = null;
  private labelLayer = document.createElement("div");
  private labels = new Map<string, LabelEntry>();
  private labelsDirty = true; // labels are placed again only when the camera or the labels changed
  private viewKey = "";
  private hover: string | null = null;
  /** The carts on the road in the last frame, by the index of their flow: what a pointer can pick. */
  private cartsNow: { index: number; x: number; z: number }[] = [];
  private cartLabel = document.createElement("div");
  private selected: string | null = null;
  private focus = new Vector3();
  private zoom = 20;
  private width = 1;
  private height = 1;
  private bounds: Bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
  private fit: readonly (readonly [number, number])[] = [];
  private blocks: Block[] = [];
  private touched = false; // the user moved the view: a resize keeps it
  private rings = false; // advanced: a lapis ring marks a policy gift
  private dark: MediaQueryList | null = null;
  private mode: ZoomMode = "near";
  private clock = 0;
  private phaseCount = 1;
  private hasCity = false;
  private fitted = false;
  private raf = 0;
  private disposed = false;
  private resize: ResizeObserver;
  private cleanup: (() => void)[] = [];
  private missingModels = new Set<string>();
  private loaded = false;
  private toldMissing = false;
  private stats = { particles: 0, cpuMs: 0 };
  /** The ground rectangle, in screen-right and screen-up coordinates, whose near pieces are in the buffers. */
  private built: ViewRect | null = null;
  readonly canvas: HTMLCanvasElement;

  /** Throws when the browser cannot give a WebGL context. */
  constructor(private host: HTMLElement, private options: SceneOptions) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.className = "city-canvas";
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", "The city. Drag to pan, scroll to zoom, arrow keys to pan, plus and minus to zoom, 0 to reset. Click a district for its card.");
    this.labelLayer.className = "city-labels";
    this.cartLabel.className = "city-label city-label-cart hot";
    this.cartLabel.style.display = "none";
    this.labelLayer.append(this.cartLabel);
    host.append(this.canvas, this.labelLayer);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 360;
    this.scene.add(this.sun, this.sun.target, this.ambient, this.hemi, this.groups.always, this.groups.near, this.groups.detail, this.groups.far);

    const geometry = new BufferGeometry();
    // One point per flow: a clay plate with the good's icon on it (lit from the top left, a warm rim, a soft shadow
    // to the bottom right). `look`: x is the size as a multiple of the base size, y is 1 for a ringed plate (lapis
    // rim), z is the icon's cell in the atlas, w is the opacity.
    const atlas = this.atlas();
    const material = new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { size: { value: 20 }, atlas: { value: atlas } },
      vertexShader: `attribute vec4 look; uniform float size; varying vec4 vLook;
        void main() { vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * look.x; }`,
      fragmentShader: `uniform sampler2D atlas; varying vec4 vLook;
        void main() { vec2 p = (gl_PointCoord - 0.5) * 2.0; float r = length(p); if (r > 1.0) discard;
          vec2 q = p / 0.68 * 0.5 + 0.5; vec2 cell = vec2(mod(vLook.z, ${ATLAS_GRID}.0), floor(vLook.z / ${ATLAS_GRID}.0));
          vec4 icon = max(abs(p.x), abs(p.y)) < 0.68 ? texture2D(atlas, vec2((cell.x + q.x) / ${ATLAS_GRID}.0, 1.0 - (cell.y + q.y) / ${ATLAS_GRID}.0)) : vec4(0.0);
          // clay: light parchment at the top left, warm terracotta at the bottom right, a soft highlight
          float g = clamp((p.x + p.y) * 0.32 + 0.5, 0.0, 1.0);
          vec3 clay = mix(vec3(0.957, 0.882, 0.745), vec3(0.792, 0.596, 0.427), g);
          clay = mix(clay, vec3(0.988, 0.937, 0.839), 0.35 * (1.0 - smoothstep(0.0, 0.6, length(p + vec2(0.35, 0.4)))));
          vec3 c = mix(clay, icon.rgb, icon.a);
          bool ring = vLook.y > 0.5;
          vec3 rim = ring ? vec3(0.176, 0.302, 0.549) : mix(vec3(0.659, 0.443, 0.278), vec3(0.478, 0.298, 0.173), g);
          c = mix(c, rim, smoothstep(ring ? 0.66 : 0.74, ring ? 0.70 : 0.78, r));
          float plate = 1.0 - smoothstep(0.84, 0.88, r);
          float shadow = 0.38 * (1.0 - smoothstep(0.72, 0.98, length(p - vec2(0.07, 0.1))));
          float a = plate + shadow * (1.0 - plate);
          vec3 col = (c * plate + vec3(0.29, 0.18, 0.1) * shadow * (1.0 - plate)) / max(a, 0.001);
          gl_FragColor = vec4(col, vLook.w * a); }`,
    });
    this.points = new Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.ribbons = new Mesh(new BufferGeometry(),
      new MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: DoubleSide }));
    this.ribbons.frustumCulled = false;
    this.ribbons.renderOrder = 9;
    // Icons that stand over a pile: the same plates as the flows, fixed in place.
    this.badges = new Points(new BufferGeometry(), material);
    this.badges.frustumCulled = false;
    this.badges.renderOrder = 8;
    this.scene.add(this.points, this.ribbons, this.badges);
    this.owned.push(geometry, material, atlas, this.solid, this.piles, this.forest, this.bits, this.bitsAsleep, this.halloween, this.ghost, this.asleep, this.ribbons.geometry, this.ribbons.material,
      this.badges.geometry);

    // Dark mode draws a warm evening. The app's theme can force light.
    this.dark = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
    const scheme = () => this.invalidate();
    this.dark?.addEventListener("change", scheme);
    this.cleanup.push(() => this.dark?.removeEventListener("change", scheme));

    this.procedural();
    this.listen();
    this.resize = new ResizeObserver(() => this.measure());
    this.resize.observe(host);
    this.measure();
    void this.load();
  }

  // ---------------------------------------------------------------- models

  /** Every goods icon in one texture. A plain disc stands in for an icon until its drawing has loaded. */
  private atlas(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = ATLAS_GRID * ATLAS_CELL;
    const ctx = canvas.getContext("2d")!;
    const texture = new CanvasTexture(canvas);
    ATLAS_GOODS.forEach((good, i) => {
      const x = (i % ATLAS_GRID) * ATLAS_CELL, y = Math.floor(i / ATLAS_GRID) * ATLAS_CELL, pad = 8;
      ctx.fillStyle = GOOD_COLOR[good] ?? UNKNOWN_GOOD;
      ctx.beginPath();
      ctx.arc(x + ATLAS_CELL / 2, y + ATLAS_CELL / 2, ATLAS_CELL * 0.3, 0, 2 * Math.PI);
      ctx.fill();
      const url = iconUrl(good);
      const img = new Image();
      img.onload = () => {
        if (this.disposed) return;
        ctx.clearRect(x, y, ATLAS_CELL, ATLAS_CELL);
        ctx.drawImage(img, x + pad, y + pad, ATLAS_CELL - 2 * pad, ATLAS_CELL - 2 * pad);
        texture.needsUpdate = true;
        this.invalidate();
      };
      // An SVG with no size of its own does not draw to a canvas in every browser: give the drawing one.
      if (url.startsWith("data:image/svg")) {
        const [head, body] = url.split(",", 2) as [string, string];
        img.src = `${head},${encodeURIComponent(decodeURIComponent(body).replace("<svg ", `<svg width="${ATLAS_CELL}" height="${ATLAS_CELL}" `))}`;
      } else img.src = url;                                   // the drawn icons: a PNG from viewer/assets/icons
    });
    return texture;
  }

  private procedural() {
    // A district at far zoom: a softly tapered six-sided plinth so its bevels catch the daylight cleanly.
    const block = new CylinderGeometry(0.95, 1, 1, 6).translate(0, 0.5, 0).rotateY(Math.PI / 6);
    const pip = new IcosahedronGeometry(0.1, 0);
    const blockMaterial = new MeshLambertMaterial();
    const pipMaterial = new MeshBasicMaterial({ color: 0x2b2219 });
    this.models.set("_block", [{ geometry: block, material: blockMaterial }]);
    this.models.set("_pip", [{ geometry: pip, material: pipMaterial }]);
    // A flat ring on the ground, under an agent's pawn.
    const ring = new CylinderGeometry(0.5, 0.5, 0.05, 20).translate(0, 0.025, 0);
    const ringMaterial = new MeshBasicMaterial();
    this.models.set("_ring", [{ geometry: ring, material: ringMaterial }]);
    this.owned.push(ring, ringMaterial);
    this.owned.push(block, pip, blockMaterial, pipMaterial);
  }

  private async load() {
    const manager = new LoadingManager();
    // A model names its buffer and its texture by file name: map each name to the URL Vite gave that file.
    manager.setURLModifier((url) => PACK.get(url.split(/[\\/]/).pop()!.split("?")[0]!) ?? url);
    const loader = new GLTFLoader(manager);
    const shared: Record<"city" | "piles" | "forest" | "bits" | "halloween", Texture | null> = { city: null, piles: null, forest: null,
      bits: null, halloween: null };
    const material = { city: this.solid, piles: this.piles, forest: this.forest, bits: this.bits, halloween: this.halloween };
    const results = await Promise.allSettled(MODELS.map(async (name) => {
      const url = PACK.get(`${name}.gltf`);
      if (!url) throw new Error("not in the bundle");
      const file = `${name}.gltf`;
      const pack = RESOURCE.has(file) ? "piles" : FOREST.has(file) ? "forest" : BITS.has(file) ? "bits" : HALLOWEEN.has(file) ? "halloween" : "city";
      const gltf = await loader.loadAsync(url);
      gltf.scene.updateMatrixWorld(true);
      const parts: Part[] = [];
      gltf.scene.traverse((node) => {
        const mesh = node as Mesh;
        if (!mesh.isMesh) return;
        const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        mesh.geometry.dispose();
        if (name.startsWith("hex_road_")) roadVerge(geometry);
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const map = (m as MeshLambertMaterial).map;
          if (map && !shared[pack]) shared[pack] = map; // every piece of a pack uses its one atlas: keep the first copy
          else if (map && map !== shared[pack]) map.dispose();
          m.dispose();
        }
        parts.push({ geometry, material: material[pack], ...(pack === "bits" ? { asleep: this.bitsAsleep } : {}) });
        this.owned.push(geometry);
      });
      if (!parts.length) throw new Error("no mesh");
      this.models.set(name, parts);
    }));
    if (this.disposed) {
      shared.city?.dispose();
      shared.piles?.dispose();
      shared.forest?.dispose();
      shared.bits?.dispose();
      shared.halloween?.dispose();
      return;
    }
    if (shared.city) {
      this.solid.map = shared.city;
      this.ghost.map = this.asleep.map = shared.city;
      this.solid.needsUpdate = this.ghost.needsUpdate = this.asleep.needsUpdate = true;
      this.owned.push(shared.city);
    }
    if (shared.piles) {
      this.piles.map = shared.piles;
      this.piles.needsUpdate = true;
      this.owned.push(shared.piles);
    }
    if (shared.forest) {
      this.forest.map = shared.forest;
      this.forest.needsUpdate = true;
      this.owned.push(shared.forest);
    }
    if (shared.bits) {
      this.bits.map = this.bitsAsleep.map = shared.bits;
      this.bits.needsUpdate = this.bitsAsleep.needsUpdate = true;
      this.owned.push(shared.bits);
    }
    if (shared.halloween) {
      this.halloween.map = shared.halloween;
      this.halloween.needsUpdate = true;
      this.owned.push(shared.halloween);
    }
    results.forEach((r, i) => { if (r.status === "rejected") this.missingModels.add(MODELS[i]!); });
    this.loaded = true;
    this.build();
    this.invalidate();
  }

  // ---------------------------------------------------------------- data

  private collect(name: SetName) {
    const set = this.sets[name] = new Map<string, Pieces>();
    return (model: string, ghost: boolean, layer: Layer, item: Xform) => {
      const look = item.lying ? 2 : ghost ? 1 : 0;
      const key = `${name}|${model}|${look}|${layer}`;
      (set.get(key) ?? set.set(key, { model, look, layer, items: [] }).get(key)!).items.push(item);
    };
  }

  private addInstances(add: ReturnType<CityScene["collect"]>, instances: Instance[]) {
    for (const i of instances) add(i.model, i.ghost, i.layer, { x: i.x, y: i.y, z: i.z, rot: i.rot, sx: i.scale, sy: i.scale, sz: i.scale, tint: i.tint, gain: i.gain, lying: i.lying });
  }

  /**
   * The pieces that stay while the layout stays: roads, plots, plaza. `fit` holds the ground points the camera
   * frames. The first call, and any with `refit`, frames the city.
   */
  setStatic(instances: Instance[], cityBounds: Bounds, fit: readonly (readonly [number, number])[], refit = false) {
    this.bounds = cityBounds;
    this.fit = fit;
    this.addInstances(this.collect("fixed"), instances);
    this.hasCity = true;
    if (refit || !this.fitted) this.resetView();
    this.build("fixed");
    this.invalidate();
  }

  /** The pieces of one moment: buildings, crates, blocks, labels. */
  setFrame(frame: CityFrame) {
    this.blocks = frame.blocks;
    const add = this.collect("live");
    this.addInstances(add, frame.instances);
    for (const b of frame.blocks) add("_block", false, "far", { x: b.x, y: 0, z: b.z, rot: 0, sx: b.size, sy: b.height, sz: b.size, tint: b.tint });
    for (const s of frame.scaffolds) add(SCAFFOLD_MODEL, false, "near", { x: s.x, y: 0, z: s.z, rot: 0, sx: 0.92, sy: Math.max(0.92, s.height / 1.3), sz: 0.92, tint: 0xffffff });
    for (const p of frame.pips) add("_pip", false, "near", { x: p.x, y: p.y, z: p.z, rot: 0, sx: 1, sy: 1, sz: 1, tint: 0xffffff });
    const g = this.badges.geometry, n = frame.badges.length;
    const xyz = new Float32Array(n * 3), looks = new Float32Array(n * 4);
    frame.badges.forEach((b, i) => {
      xyz.set([b.x, b.y, b.z], i * 3);
      looks.set([0.8, 0, ATLAS_INDEX.get(b.item) ?? ATLAS_GOODS.length - 1, 1], i * 4);
    });
    g.dispose();
    g.setAttribute("position", new BufferAttribute(xyz, 3));
    g.setAttribute("look", new BufferAttribute(looks, 4));
    this.syncLabels(frame.labels);
    this.build("live");
    this.invalidate();
  }

  /** Advanced view: a policy gift's plate has a lapis ring. */
  setRings(on: boolean) {
    this.rings = on;
    this.invalidate();
  }

  setFlows(flows: DayFlows | null) {
    this.flows = flows;
    const n = flows?.particles.length ?? 0;
    const g = this.points.geometry;
    if (!g.getAttribute("position") || g.getAttribute("position").count < n) {
      const size = Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));
      g.dispose(); // frees the old buffers; the geometry is filled again on the next draw
      for (const [name, width] of [["position", 3], ["look", 4]] as const) {
        const attribute = new BufferAttribute(new Float32Array(size * width), width);
        attribute.setUsage(DynamicDrawUsage);
        g.setAttribute(name, attribute);
      }
    }
    this.invalidate();
  }

  /** The trader ships of the day. They move with the day clock: still when the day is paused. */
  setShips(ships: readonly ShipTrack[]) {
    this.ships = ships;
    this.invalidate();
  }

  /** The time cursor inside the day: 0 to the number of phases. It sets the light and the particles. */
  setClock(clock: number, phaseCount: number) {
    this.clock = clock;
    this.phaseCount = Math.max(1, phaseCount);
    this.invalidate();
  }

  /**
   * Write one set of pieces, or both, into the instanced meshes. Only the near pieces in or close to the view are
   * written: zoomed in on a large city, most are left out. A mesh has room for every piece of its kind, so moving
   * the view never allocates.
   */
  private build(only?: SetName) {
    if (!this.loaded) return;
    if (!only || !this.built) {
      this.built = this.viewRect(1.2);
      only = undefined;
    }
    const view = this.built;
    const matrix = new Matrix4(), position = new Vector3(), scale = new Vector3(), turn = new Quaternion();
    const axis = new Vector3(0, 1, 0), color = new Color();
    const tip = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2); // on its back: its top to -z
    for (const name of only ? [only] : (["fixed", "live"] as const)) {
      const set = this.sets[name];
      for (const [key, batch] of this.batches) if (key.startsWith(name) && !set.has(key)) for (const m of batch.meshes) m.count = 0;
      for (const [key, list] of set) {
        const parts = this.models.get(list.model);
        if (!parts) continue;
        let batch = this.batches.get(key);
        if (!batch || batch.capacity < list.items.length) {
          batch?.meshes.forEach((m) => { m.removeFromParent(); m.dispose(); });
          const capacity = Math.max(16, 2 ** Math.ceil(Math.log2(list.items.length)));
          const flatGround = list.model.startsWith("hex_") || list.model === "building_dirt" || list.model === "building_grain" || list.model === "_ring";
          batch = { capacity, meshes: parts.map((p) => {
            const mesh = new InstancedMesh(p.geometry, list.look === 2 ? p.asleep ?? this.asleep : list.look ? this.ghost : p.material, capacity);
            mesh.frustumCulled = false;
            mesh.receiveShadow = list.look === 0 && list.model !== "_ring";
            mesh.castShadow = !flatGround && list.look === 0 && list.layer !== "far";
            if (list.look) mesh.renderOrder = 5;
            this.groups[list.layer].add(mesh);
            return mesh;
          }) };
          this.batches.set(key, batch);
        }
        let n = 0;
        for (const it of list.items) {
          if (list.layer === "near" || list.layer === "detail") {
            const r = it.x * RIGHT.x + it.z * RIGHT.z, u = it.x * UP.x + it.z * UP.z;
            if (r < view.r0 || r > view.r1 || u < view.u0 || u > view.u1) continue;
          }
          turn.setFromAxisAngle(axis, (it.rot * Math.PI) / 2);
          if (it.lying) turn.multiply(tip);
          matrix.compose(position.set(it.x, it.y, it.z), turn, scale.set(it.sx, it.sy, it.sz));
          color.setHex(it.tint);
          if (it.gain) color.setRGB(color.r * it.gain[0], color.g * it.gain[1], color.b * it.gain[2]);
          for (const mesh of batch.meshes) {
            mesh.setMatrixAt(n, matrix);
            mesh.setColorAt(n, color);
          }
          n++;
        }
        for (const mesh of batch.meshes) {
          mesh.count = n;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
    }
    if (this.missingModels.size && !this.toldMissing) {
      this.toldMissing = true;
      this.options.onError(`Some models could not be loaded (${[...this.missingModels].join(", ")}): the pieces that use them are not drawn.`);
    }
  }

  private viewRect(grow: number): ViewRect {
    const r = this.focus.dot(RIGHT), u = this.focus.dot(UP);
    const halfR = (this.width / 2 / this.zoom) * grow + 2;
    const halfU = (this.height / 2 / this.zoom / SIN_ELEVATION) * grow + 8; // tall pieces below the view still show
    return { r0: r - halfR, r1: r + halfR, u0: u - halfU, u1: u + halfU };
  }

  /** Whether the buffers hold the pieces of the current view, without holding far more than it. */
  private covered(): boolean {
    const b = this.built, v = this.viewRect(1);
    return !!b && v.r0 >= b.r0 && v.r1 <= b.r1 && v.u0 >= b.u0 && v.u1 <= b.u1 && b.r1 - b.r0 < 2.5 * (v.r1 - v.r0);
  }

  // ---------------------------------------------------------------- labels

  private syncLabels(labels: Label[]) {
    const keep = new Set<string>();
    for (const l of labels) {
      keep.add(l.key);
      let entry = this.labels.get(l.key);
      if (!entry) {
        const el = document.createElement("div");
        const moon = document.createElement("em");
        moon.innerHTML = MOON;
        el.append(document.createElement("i"), document.createElement("b"), moon, document.createElement("span"));
        this.labelLayer.append(el);
        entry = { el, at: new Vector3(), hit: new Vector3(), reach: 0, kind: l.kind, w: 0, h: 0, hot: false };
        this.labels.set(l.key, entry);
      }
      entry.at.set(l.x, l.y, l.z);
      if (l.hit) entry.hit.set(l.hit[0], l.hit[1], l.hit[2]);
      else entry.hit.copy(entry.at);
      entry.reach = l.reach ?? 0;
      const [swatch, title, moon, detail] = entry.el.children as unknown as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
      if (moon.hidden === !!l.asleep) entry.w = 0; // measure again
      moon.hidden = !l.asleep;
      moon.title = l.asleep ? "asleep" : "";
      entry.el.className = `city-label city-label-${l.kind}${l.policy ? " policy" : ""}${entry.hot ? " hot" : ""}`;
      entry.el.dataset.key = l.key;
      swatch.style.background = l.color === null ? "transparent" : css(l.color);
      swatch.hidden = l.color === null;
      if (title.textContent !== l.title || detail.textContent !== l.detail) {
        title.textContent = l.title;
        detail.textContent = l.detail;
        entry.w = 0; // measure again
      }
    }
    for (const [key, entry] of this.labels) {
      if (keep.has(key)) continue;
      entry.el.remove();
      this.labels.delete(key);
    }
    this.labelsDirty = true;
  }

  private project(at: Vector3, out: Vector3) {
    out.copy(at).project(this.camera);
    out.set((out.x * 0.5 + 0.5) * this.width, (-out.y * 0.5 + 0.5) * this.height, 0);
  }

  /**
   * Put the labels on the screen. A commission's label shows only when it is pointed at or selected. Where two labels would overlap, the less important one is hidden.
   */
  private placeLabels() {
    const v = new Vector3();
    const shown: { e: LabelEntry; x: number; y: number; rank: number }[] = [];
    for (const [key, e] of this.labels) {
      const hot = key === this.hover || key === this.selected;
      if (hot !== e.hot) {
        e.hot = hot;
        e.el.classList.toggle("hot", hot);
        e.w = 0;
      }
      this.project(e.at, v);
      const off = v.x < -80 || v.y < -30 || v.x > this.width + 80 || v.y > this.height + 30;
      // A satellite district's name is secondary: it shows zoomed well in, or while its agent's district is pointed at.
      const annexHot = e.kind === "annex" && [this.hover, this.selected].includes(`district:${key.split(":")[1]}`);
      // A hex's count badge shows zoomed in, where it can be read against its building.
      const show = !off && (hot || (!QUIET.has(e.kind) && (e.kind === "annex" ? annexHot : e.kind === "stack" ? this.zoom >= STACK_ZOOM
        : e.kind !== "bubble" || this.mode === "near")));
      e.el.style.display = show ? "" : "none";
      if (show) shown.push({ e, x: v.x, y: v.y, rank: hot ? -1 : LABEL_RANK[e.kind] });
    }
    for (const { e } of shown) {
      if (e.w) continue;
      e.w = e.el.offsetWidth;
      e.h = e.el.offsetHeight;
    }
    shown.sort((a, b) => a.rank - b.rank);
    const kept: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const { e, x, y, rank } of shown) {
      const box = { x0: x - e.w / 2, y0: y - e.h / 2, x1: x + e.w / 2, y1: y + e.h / 2 };
      if (rank >= 0 && kept.some((k) => box.x0 < k.x1 && box.x1 > k.x0 && box.y0 < k.y1 && box.y1 > k.y0)) {
        e.el.style.display = "none";
        continue;
      }
      kept.push(box);
      e.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  /**
   * What a point of the canvas is on: the label whose anchor is nearest, if one is close (annexes and the plaza are
   * not picked), or else the district whose ground is under the point.
   */
  private pick(px: number, py: number): string | null {
    const v = new Vector3();
    // A cart on the road comes first: it is small, it moves, and it is what the eye follows.
    if (this.mode === "near") {
      const reach = Math.max(14, 1.1 * this.zoom);
      let cart = -1, near = reach;
      for (const c of this.cartsNow) {
        this.project(v.set(c.x, 0.4, c.z), v);
        const d = Math.hypot(v.x - px, v.y - py);
        if (d < near) [cart, near] = [c.index, d];
      }
      if (cart >= 0) return `flow:${cart}`;
    }
    let best: string | null = null, bestD = 1;
    for (const [key, e] of this.labels) {
      if (e.kind === "annex" || e.kind === "stack" || (FINE.has(e.kind) && this.mode === "far")) continue;
      this.project(e.hit, v);
      // The distance to the label's pick point, as a share of its reach: a ship or a path hex is wide, a pawn small.
      const d = Math.hypot(v.x - px, v.y - py) / Math.max(e.reach ? 10 : PICK_RADIUS, e.reach * this.zoom);
      if (d < bestD) [best, bestD] = [key, d];
    }
    if (best) return best;
    const g = v.copy(this.focus).addScaledVector(RIGHT, (px - this.width / 2) / this.zoom)
      .addScaledVector(UP, (this.height / 2 - py) / (this.zoom * SIN_ELEVATION));
    let on: Block | null = null, near = Infinity;
    for (const b of this.blocks) {
      const d = Math.hypot(g.x - b.x, g.z - b.z);
      if (d <= b.size * 0.9 && d < near) [on, near] = [b, d];
    }
    return on ? `district:${on.seat}` : null;
  }

  /** Select a label from outside (a card closed, or a district chosen by keyboard). Brings it into the view. */
  select(key: string | null) {
    this.point("selected", key);
    const e = key ? this.labels.get(key) : undefined;
    if (!e) return;
    const v = new Vector3();
    this.project(e.at, v);
    if (v.x < 20 || v.y < 20 || v.x > this.width - 20 || v.y > this.height - 20) {
      this.focus.set(e.at.x, 0, e.at.z);
      this.invalidate();
    }
  }

  /** The label of the cart under the pointer, or of the selected one: it rides with the cart while the cart is on the road. */
  private placeCartLabel(mode: ZoomMode) {
    const key = this.hover?.startsWith("flow:") ? this.hover : this.selected?.startsWith("flow:") ? this.selected : null;
    const index = key ? Number(key.slice(5)) : -1;
    const cart = mode === "near" ? this.cartsNow.find((c) => c.index === index) : undefined;
    const text = cart ? this.flows?.particles[index]?.told?.text : undefined;
    if (!cart || !text) {
      this.cartLabel.style.display = "none";
      return;
    }
    const v = new Vector3(cart.x, 1.5, cart.z);
    this.project(v, v);
    if (this.cartLabel.textContent !== text) this.cartLabel.textContent = text;
    this.cartLabel.style.display = "";
    this.cartLabel.style.transform = `translate(${v.x.toFixed(1)}px, ${v.y.toFixed(1)}px) translate(-50%, -100%)`;
  }

  private point(which: "hover" | "selected", key: string | null) {
    if (this[which] === key) return;
    this[which] = key;
    this.labelsDirty = true;
    this.invalidate();
  }

  // ---------------------------------------------------------------- camera

  /** Frame the whole city: its districts take about 85% of the stage. */
  resetView() {
    const b = this.bounds;
    const fit = this.fit.length ? this.fit : [[b.minX, b.minZ], [b.minX, b.maxZ], [b.maxX, b.minZ], [b.maxX, b.maxZ]] as const;
    let minR = Infinity, maxR = -Infinity, minU = Infinity, maxU = -Infinity;
    for (const [x, z] of fit) {
      const r = x * RIGHT.x + z * RIGHT.z, u = x * UP.x + z * UP.z;
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
    }
    const wide = maxR - minR, tall = (maxU - minU) * SIN_ELEVATION + 3; // 3: the buildings stand above the ground
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, FIT * Math.min(this.width / wide, this.height / tall)));
    this.focus.set(0, 0, 0).addScaledVector(RIGHT, (minR + maxR) / 2).addScaledVector(UP, (minU + maxU) / 2 + 1 / SIN_ELEVATION);
    this.fitted = this.width > 1;
    this.touched = false;
    this.invalidate();
  }

  private pan(dxPixels: number, dyPixels: number) {
    this.focus.addScaledVector(RIGHT, -dxPixels / this.zoom).addScaledVector(UP, dyPixels / (this.zoom * SIN_ELEVATION));
    const b = this.bounds;
    this.focus.x = Math.max(b.minX, Math.min(b.maxX, this.focus.x));
    this.focus.z = Math.max(b.minZ, Math.min(b.maxZ, this.focus.z));
    this.touched = true;
    this.invalidate();
  }

  /** Zoom by a factor, keeping the ground point under (px, py) in place. */
  private zoomAt(factor: number, px: number, py: number) {
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    const cx = px - this.width / 2, cy = this.height / 2 - py;
    const k = 1 / this.zoom - 1 / next;
    this.focus.addScaledVector(RIGHT, cx * k).addScaledVector(UP, (cy * k) / SIN_ELEVATION);
    this.zoom = next;
    this.pan(0, 0);
  }

  private listen() {
    const c = this.canvas;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      c.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => c.removeEventListener(type, fn as EventListener, opts));
    };
    const pointers = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const local = (e: PointerEvent) => {
      const rect = c.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top] as const;
    };
    let dragged = 0;
    on("pointerdown", (e) => {
      try { c.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks: the drag still works */ }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragged = 0;
    });
    on("pointermove", (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        const over = this.pick(...local(e));
        c.style.cursor = over ? "pointer" : "";
        this.point("hover", over);
        return;
      }
      dragged += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y);
      const before = spread();
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 1) this.pan(dx, dy);
      else if (before > 0) {
        const rect = c.getBoundingClientRect();
        const [a, b] = [...pointers.values()];
        this.pan(dx / 2, dy / 2);
        this.zoomAt(spread() / before, (a!.x + b!.x) / 2 - rect.left, (a!.y + b!.y) / 2 - rect.top);
      }
    });
    on("pointerup", (e) => {
      // A click without a drag selects the label under the pointer, or clears the selection.
      if (pointers.delete(e.pointerId) && dragged < 4) {
        const key = this.pick(...local(e));
        this.point("selected", key);
        this.options.onSelect?.(key);
      }
    });
    on("pointercancel", (e) => { pointers.delete(e.pointerId); });
    on("pointerleave", () => this.point("hover", null));
    on("wheel", (e) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      this.zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
    on("keydown", (e) => {
      const step = 60;
      const moves: Record<string, () => void> = {
        ArrowLeft: () => this.pan(step, 0), ArrowRight: () => this.pan(-step, 0), ArrowUp: () => this.pan(0, step),
        ArrowDown: () => this.pan(0, -step), "+": () => this.zoomAt(1.25, this.width / 2, this.height / 2),
        "=": () => this.zoomAt(1.25, this.width / 2, this.height / 2), "-": () => this.zoomAt(0.8, this.width / 2, this.height / 2),
        "0": () => this.resetView(),
      };
      const move = moves[e.key];
      if (!move) return;
      e.preventDefault();
      move();
    });
    const lost = (e: Event) => {
      e.preventDefault();
      this.options.onError("The browser lost the WebGL context, so the city cannot be drawn. Reload the page to try again.");
    };
    c.addEventListener("webglcontextlost", lost);
    this.cleanup.push(() => c.removeEventListener("webglcontextlost", lost));
  }

  private measure() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    if (this.hasCity && (!this.fitted || !this.touched)) this.resetView(); // a view the user moved is kept
    this.invalidate();
  }

  // ---------------------------------------------------------------- drawing

  invalidate() {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  /** Draw now. Returns the time the call took on the CPU, in milliseconds. */
  render(): number {
    if (this.disposed) return 0;
    const t0 = performance.now();
    const cam = this.camera;
    cam.left = -this.width / 2;
    cam.right = this.width / 2;
    cam.top = this.height / 2;
    cam.bottom = -this.height / 2;
    cam.zoom = this.zoom;
    cam.position.copy(this.focus).addScaledVector(VIEW, 1500);
    cam.lookAt(this.focus);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const mode: ZoomMode = this.zoom < FAR_BELOW ? "far" : "near";
    if (mode !== this.mode || this.host.dataset.zoom !== mode) {
      this.mode = mode;
      this.host.dataset.zoom = mode;
      for (const e of this.labels.values()) e.w = 0; // the label styles differ by zoom: measure again
      this.options.onMode?.(mode);
    }
    if (mode === "near" && !this.covered()) this.build();
    this.groups.near.visible = this.points.visible = this.badges.visible = mode === "near";
    this.groups.detail.visible = this.zoom >= DETAIL_FROM;
    this.groups.far.visible = this.ribbons.visible = mode === "far";
    const viewKey = `${this.focus.x},${this.focus.z},${this.zoom},${this.width},${this.height},${mode}`;
    if (viewKey !== this.viewKey) {
      this.viewKey = viewKey;
      this.labelsDirty = true;
    }

    const light = daylight(this.clock, this.phaseCount, !!this.dark?.matches && document.documentElement.dataset.theme !== "light");
    this.renderer.setClearColor(light.sky);
    this.sun.color.setHex(light.sun);
    this.sun.intensity = light.sunPower;
    this.sun.position.copy(this.focus).add(new Vector3(...light.dir).multiplyScalar(110));
    this.sun.target.position.copy(this.focus);
    // Crisp shadows in near zoom (tracking the visible ground span); disabled in far zoom so N = 50 stays smooth.
    const shadows = mode === "near";
    this.sun.castShadow = shadows;
    if (shadows) {
      const span = Math.min(72, Math.max(24, Math.max(this.width, this.height / SIN_ELEVATION) / this.zoom * 0.65));
      const sc = this.sun.shadow.camera;
      if (Math.abs(sc.right - span) > 2) {
        sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span;
        sc.updateProjectionMatrix();
      }
    }
    this.ambient.color.setHex(light.ambient);
    this.ambient.intensity = light.ambientPower;
    this.hemi.color.setHex(light.hemiSky);
    this.hemi.groundColor.setHex(light.hemiGround);
    this.hemi.intensity = light.hemiPower;

    const phase = Math.min(this.phaseCount - 1, Math.floor(this.clock));
    const u = this.clock - phase;
    if (mode === "near") {
      this.stats.particles = this.fillParticles(phase, u);
      this.points.material.uniforms.size!.value = Math.max(20, Math.min(32, this.zoom)) * this.renderer.getPixelRatio();
    } else {
      this.fillRibbons(phase);
      this.ribbons.material.opacity = 0.85 * Math.min(1, (1 - u) / (1 - SETTLE)); // fades once the phase has settled
    }
    this.fillShips();
    this.renderer.render(this.scene, cam);
    this.placeCartLabel(mode);
    if (this.labelsDirty) {
      this.labelsDirty = false;
      this.placeLabels();
    }
    this.stats.cpuMs = performance.now() - t0;
    return this.stats.cpuMs;
  }

  /** Put one more cart or horse on the ground this frame. Its meshes are made the first time the model is used. */
  private cart(model: string, x: number, z: number, yaw: number, size: number, y = 0.05) {
    let meshes = this.carts.get(model);
    if (!meshes) {
      const parts = this.models.get(model);
      if (!parts) return;
      meshes = parts.map((p) => {
        const mesh = new InstancedMesh(p.geometry, p.material, MAX_CARTS);
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.count = 0;
        this.groups.near.add(mesh);
        return mesh;
      });
      this.carts.set(model, meshes);
    }
    const n = meshes[0]!.count;
    if (n >= MAX_CARTS) return;
    this.cartMatrix.compose(this.cartAt.set(x, y, z), this.cartTurn.setFromAxisAngle(this.cartUp, yaw), this.cartSize.set(size, size, size));
    for (const m of meshes) {
      m.setMatrixAt(n, this.cartMatrix);
      m.count = n + 1;
    }
  }
  /** Every trader ship at this moment of the day: sailing along its way, or rocking where it lies. */
  private fillShips() {
    for (const meshes of this.shipMeshes.values()) for (const m of meshes) m.count = 0;
    for (const t of this.ships) {
      const span = t.to - t.from;
      const raw = span > 0 ? (this.clock - t.from) / span : 1;
      if (t.vanish && raw >= 1) continue;
      const k = Math.max(0, Math.min(1, raw)), e = k * k * (3 - 2 * k);
      const at = alongWay(t.points, e), ahead = alongWay(t.points, Math.min(1, e + 0.02));
      let yaw = Math.hypot(ahead.x - at.x, ahead.z - at.z) > 1e-4 ? Math.atan2(ahead.x - at.x, ahead.z - at.z) : at.yaw;
      if (t.yaw !== null) {
        const w = t.points.length < 2 ? 1 : Math.max(0, Math.min(1, (e - 0.8) / 0.2)), d = Math.atan2(Math.sin(t.yaw - yaw), Math.cos(t.yaw - yaw));
        yaw += d * w * w * (3 - 2 * w); // turn alongside the pier as it comes in
      }
      const moving = span > 0 && raw > 0 && raw < 1, seedA = (idHash(t.id) % 97) / 15;
      const bob = 0.035 * Math.sin(this.clock * 5.2 + seedA), roll = (moving ? 0.02 : 0.05) * Math.sin(this.clock * 3.4 + seedA);
      const size = t.size[0] + (t.size[1] - t.size[0]) * e;
      this.ship(t.ghost, at.x, -0.2 + bob, at.z, yaw, roll, size);
    }
    for (const meshes of this.shipMeshes.values()) for (const m of meshes) m.instanceMatrix.needsUpdate = true;
  }

  private ship(ghost: boolean, x: number, y: number, z: number, yaw: number, roll: number, size: number) {
    const key = ghost ? "ghost" : "solid";
    let meshes = this.shipMeshes.get(key);
    if (!meshes) {
      const parts = this.models.get(SHIP_MODEL);
      if (!parts) return;
      meshes = parts.map((p) => {
        const mesh = new InstancedMesh(p.geometry, ghost ? this.ghost : p.material, MAX_SHIPS);
        mesh.frustumCulled = false;
        mesh.castShadow = !ghost;
        mesh.receiveShadow = true;
        mesh.count = 0;
        this.groups.always.add(mesh);
        return mesh;
      });
      this.shipMeshes.set(key, meshes);
    }
    const n = meshes[0]!.count;
    if (n >= MAX_SHIPS) return;
    this.cartTurn.setFromAxisAngle(this.cartUp, yaw).multiply(this.shipRoll.setFromAxisAngle(this.shipAxis, roll));
    this.cartMatrix.compose(this.cartAt.set(x, y, z), this.cartTurn, this.cartSize.set(size, size, size));
    for (const m of meshes) {
      m.setMatrixAt(n, this.cartMatrix);
      m.count = n + 1;
    }
  }
  private shipRoll = new Quaternion();
  private shipAxis = new Vector3(0, 0, 1);

  private cartMatrix = new Matrix4();
  private cartAt = new Vector3();
  private cartTurn = new Quaternion();
  private cartUp = new Vector3(0, 1, 0);
  private cartSize = new Vector3();

  private fillParticles(phase: number, u: number): number {
    const g = this.points.geometry;
    const flows = this.flows;
    const position = g.getAttribute("position") as BufferAttribute | undefined;
    const look = g.getAttribute("look") as BufferAttribute | undefined;
    if (!flows || !position || !look) {
      g.setDrawRange(0, 0);
      return 0;
    }
    const [first, end] = flows.ranges[phase] ?? [0, 0];
    const xyz = position.array as Float32Array, looks = look.array as Float32Array;
    const at: { x: number; y: number; z: number; yaw?: number; s?: number } = { x: 0, y: 0, z: 0 };
    const unknown = ATLAS_GOODS.length - 1;
    let n = 0, carts = 0;
    this.cartsNow.length = 0;
    for (const meshes of this.carts.values()) for (const m of meshes) m.count = 0;
    for (let i = first; i < end; i++) {
      const p = flows.particles[i]!;
      at.yaw = undefined;
      // Gold a treasury wagon has left in a yard stays there until the phase settles and the yard's own pile shows it.
      const gone = (u - p.start) / p.span;
      if (p.way?.drops && !p.carried && gone > 0 && u < SETTLE)
        for (const d of p.way.drops) if (d.at <= gone) this.cart(d.model, d.point[0], d.point[2], 0.6, GOLD_IN_YARD[d.model] ?? 0.55, 0.03);
      const alpha = particleAt(p, u, at);
      if (alpha <= 0) continue;
      if (p.way && at.yaw !== undefined) {
        if (carts < MAX_CARTS) {
          // A horse and the cart behind it, facing the way they go. The cart's size steps with the quantity.
          const size = 1.05 + 0.12 * Math.log10(Math.max(1, p.qty)), sin = Math.sin(at.yaw), cos = Math.cos(at.yaw);
          const w = p.way, s = at.s ?? 0;
          if (w.rider) {
            // Coin by rider: the horse in the sender's colour with a saddle, the sender's meeple astride it, facing the
            // way the horse goes, and a sack behind the saddle with the gold on top of it.
            const r = 1.15, bx = at.x - sin * 0.3 * r, bz = at.z - cos * 0.3 * r;
            this.cart(w.rider, at.x, at.z, at.yaw, r);
            this.cart(HORSE_SADDLE, at.x, at.z, at.yaw, r);
            if (w.pawn) this.cart(w.pawn, at.x - sin * 0.05 * r, at.z - cos * 0.05 * r, at.yaw, 0.3 * r, 0.05 + 0.3 * r);
            this.cart(SACK_MODEL, bx, bz, at.yaw, 2.4 * r, 0.05 + 0.38 * r);
            this.cart(NUGGET_MODEL, bx, bz, at.yaw, 1.9 * r, 0.05 + 0.66 * r);
            this.cartsNow.push({ index: i, x: at.x, z: at.z });
            carts++;
            continue;
          }
          const cx = at.x - sin * 0.35 * size, cz = at.z - cos * 0.35 * size;
          this.cart(w.cart, cx, cz, at.yaw, size);
          this.cart(HORSES[w.horse % HORSES.length]!, at.x + sin * 0.75 * size, at.z + cos * 0.75 * size, at.yaw, size);
          // Gold on the cart: a sale's proceeds on the way back, an order's payout on the wagon until its last stop. The
          // pack's carts are covered, so the gold rides on top of the cover, where the camera sees it.
          let load = "";
          for (const l of w.loads ?? []) if (s >= l.from) load = l.model;
          if (load) this.cart(load, cx - sin * 0.16 * size, cz - cos * 0.16 * size, at.yaw, (GOLD_ON_CART[load] ?? 0.3) * size,
            0.05 + (w.cart === TREASURY_WAGON ? 1.02 : 0.74) * size);
          else if (p.item === "wine") this.cart(WINE_CASK, cx - sin * 0.16 * size, cz - cos * 0.16 * size, at.yaw, 1.5 * size, 0.05 + 0.74 * size);
          this.cartsNow.push({ index: i, x: at.x, z: at.z });
          carts++;
          if (!showsIcon(p)) continue; // the cart alone: what it carries shows when it is pointed at
        } else at.y = 1.6; // no cart to carry it: the icon floats
      }
      xyz[n * 3] = at.x;
      xyz[n * 3 + 1] = at.y;
      xyz[n * 3 + 2] = at.z;
      looks[n * 4] = particleSize(p.qty);
      looks[n * 4 + 1] = this.rings && p.kind === "auto_gift" ? 1 : 0;
      looks[n * 4 + 2] = ATLAS_INDEX.get(p.item) ?? unknown;
      looks[n * 4 + 3] = alpha;
      n++;
    }
    // Send only the particles in flight to the GPU, not the whole buffer.
    for (const [attribute, width] of [[position, 3], [look, 4]] as const) {
      attribute.clearUpdateRanges();
      if (n) attribute.addUpdateRange(0, n * width);
      attribute.needsUpdate = n > 0;
    }
    for (const meshes of this.carts.values()) for (const m of meshes) m.instanceMatrix.needsUpdate = true;
    g.setDrawRange(0, n);
    return n;
  }

  /**
   * Far zoom: one wedge per pair of places that moved goods in this phase. It is wide at the sender and comes to a
   * point at the receiver, and sits to one side of the line so the two directions do not cover each other.
   */
  private fillRibbons(phase: number) {
    if (this.ribbonsOf.flows === this.flows && this.ribbonsOf.phase === phase) return;
    this.ribbonsOf = { flows: this.flows, phase };
    const list = this.flows?.ribbons[phase] ?? [];
    const xyz = new Float32Array(list.length * 9), rgb = new Float32Array(list.length * 9), color = new Color();
    list.forEach((r, i) => {
      const dx = r.to[0] - r.from[0], dz = r.to[2] - r.from[2], length = Math.hypot(dx, dz) || 1;
      const nx = -dz / length, nz = dx / length;
      const w = ribbonWidth(r.value, this.flows!.ribbonMax);
      xyz.set([r.from[0] + nx * 0.15, 1, r.from[2] + nz * 0.15, r.from[0] + nx * (w + 0.15), 1, r.from[2] + nz * (w + 0.15),
        r.to[0] + nx * 0.15, 1, r.to[2] + nz * 0.15], i * 9);
      color.set(GOOD_COLOR[r.item] ?? UNKNOWN_GOOD); // the goods colour, in the renderer's working colour space
      for (let k = 0; k < 3; k++) rgb.set([color.r, color.g, color.b], i * 9 + k * 3);
    });
    const g = this.ribbons.geometry;
    g.dispose();
    g.setAttribute("position", new BufferAttribute(xyz, 3));
    g.setAttribute("color", new BufferAttribute(rgb, 3));
  }

  /** What the last frame drew: for the readout under the city and for performance checks. */
  info() {
    const r = this.renderer.info.render;
    let instances = 0;
    for (const batch of this.batches.values()) instances += batch.meshes[0]?.count ?? 0;
    return { ...this.stats, instances, labels: this.labels.size, calls: r.calls, triangles: r.triangles, zoom: this.zoom, mode: this.mode };
  }

  /** Free every GPU resource and take the canvas out of the page. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resize.disconnect();
    this.cleanup.forEach((fn) => fn());
    for (const batch of this.batches.values()) for (const m of batch.meshes) { m.removeFromParent(); m.dispose(); }
    for (const meshes of this.carts.values()) for (const m of meshes) { m.removeFromParent(); m.dispose(); }
    for (const meshes of this.shipMeshes.values()) for (const m of meshes) { m.removeFromParent(); m.dispose(); }
    this.batches.clear();
    this.owned.forEach((o) => o.dispose());
    this.renderer.dispose();
    this.canvas.remove();
    this.labelLayer.remove();
  }
}
