// The three.js scene of the city: a fixed-angle orthographic camera (pan and zoom only), every model loaded once
// and drawn with instanced meshes, flows as goods icons in one Points object (one texture atlas), far-zoom ribbons in
// one mesh, and daylight. The scene draws what `frame.ts` and `flows.ts` give it and knows nothing about the game. It renders
// only when something changed. The pieces come in two sets: "fixed" (the land, set once per layout) and
// "live" (buildings and the rest, set at every step of the day), so a step rebuilds only the live set.

import {
  AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, CylinderGeometry, DoubleSide,
  DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, LoadingManager,
  Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera, PCFSoftShadowMap, Points, Quaternion, RingGeometry, Scene,
  ShaderMaterial, Vector3, WebGLRenderer, type Material, type Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { cartCargoForGood, registerCraftedModels } from "./craft";
import { daylight } from "./daylight";
import { particleAt, particleSize, ribbonWidth, SETTLE, showsIcon, type DayFlows, type SignalBeamKind } from "./flows";
import { GOOD_COLOR, iconUrl } from "../icons";
import type { Block, CityFrame, Emitter, Instance, Label, ShipTrack } from "./frame";
import { hexAt, hexDistance, hexPosition, type Bounds } from "./layout";
import { css, GOLD_IN_YARD, TREASURY_WAGON, GOLD_ON_CART, HORSE_SADDLE, HORSES, idHash, MODELS, NUGGET_MODEL, SACK_MODEL, SCAFFOLD_MODEL, SHIP_MODEL } from "./looks";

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

export interface CameraState {
  x: number;
  z: number;
  zoom: number;
  /** The scene's fitted default zoom (useful for computing relative zoom ratios in Split View Lock Camera). */
  defaultZoom?: number;
}

export interface SceneOptions {
  onError: (message: string) => void;
  onMode?: (mode: ZoomMode) => void;
  /** A click chose a label's key ("district:S03", "order:o2", "trader:t1"), or nothing. */
  onSelect?: (key: string | null) => void;
  /** Fired whenever the user pans, zooms, or resets the camera (not during programmatic `setCameraState`). */
  onCameraChange?: (state: CameraState) => void;
}

// The goods icons, baked into one texture: a grid of cells, one per good, and a last one for a good with no icon.
const ATLAS_GOODS = [...Object.keys(GOOD_COLOR), "?"];
const ATLAS_GRID = 4, ATLAS_CELL = 128;
const ATLAS_INDEX = new Map(ATLAS_GOODS.map((g, i) => [g, i]));
const UNKNOWN_GOOD = "#8c8073";
const MOON = `<img src="${iconUrl("asleep")}" width="14" height="14" alt="asleep">`;

/** `asleep`: the part's material when it is a little see-through (an agent asleep). `glow`: self-lit accent part. */
interface Part { geometry: BufferGeometry; material: Material; asleep?: Material; glow?: boolean }
interface Batch { meshes: InstancedMesh[]; capacity: number }
type SetName = "fixed" | "live";
/** `look`: 0 solid, 1 translucent (a ship on its way), 2 a little see-through (an agent asleep). */
interface Pieces { model: string; look: 0 | 1 | 2; layer: Layer; items: Xform[] }
interface LabelEntry { el: HTMLDivElement; at: Vector3; hit: Vector3; reach: number; kind: Label["kind"];
  w: number; h: number; hotW: number; hotH: number; hot: boolean; shown: boolean; transform: string }
interface ViewRect { r0: number; r1: number; u0: number; u1: number }
interface Xform { x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; tint: number; lying?: boolean;
  gain?: readonly [number, number, number]; animate?: Instance["animate"] }
interface AnimatedSlot { key: string; index: number; item: Xform; seed: number }

const FLAT_BUILDINGS: ReadonlySet<string> = new Set(["building_dirt", "building_grain"]);
const LOW_CRAFT: ReadonlySet<string> = new Set(["craft_wildflowers", "craft_hedgerow", "craft_milestone", "craft_stone_plinth"]);

/**
 * Whether a model casts directional shadows into the shadow map.
 * Restricted to tall structures, castle/monuments, signal towers, large trees, hills/mountains, and moving
 * vehicles/meeples so grass tufts, rocks, fences, crates, roads, and stockpiles skip shadow rasterization.
 */
export function castsShadow(model: string): boolean {
  if (model.startsWith("building_")) return !FLAT_BUILDINGS.has(model);
  if (model.startsWith("craft_")) return !LOW_CRAFT.has(model);
  if (model.startsWith("wall_") || model === "crypt" || model === "shrine_candles" || model === "tent") return true;
  if (model.startsWith("tree_") || model.startsWith("trees_") || model.startsWith("Tree_")) return true;
  if (model.startsWith("hill_") || model.startsWith("hills_") || model.startsWith("mountain_")) return true;
  if (model.startsWith("meeple_") || model.startsWith("cart_") || model.startsWith("horse") || model === "ship") return true;
  return false;
}

/** Pick priority tier for non-cart targets sharing a hex (lower wins). */
export const HEX_PICK_TIER: Readonly<Record<Label["kind"], number>> = {
  beacon: 1,
  receiver: 1,
  pawn: 2,
  building: 3,
  plaza: 3,
  trader: 3,
  order: 3,
  bubble: 4,
  pile: 5,
  district: 6,
  path: 7,
  annex: 99,
  stack: 99,
};

const DETAIL_FROM = 8.5; // pixels per world unit: from here trees, fences and other dressing are drawn
const MAX_CARTS = 160; // carts drawn at once; flows past this count show as icons only
const MAX_SHIPS = 24; // trader ships drawn at once
const SHADOW_REFRESH_MS = 55; // ~18 Hz dynamic shadow refresh cap during active playback (0 Hz when paused)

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
const FAR_BELOW = 4.2; // pixels per world unit: keeps N=5..N=10 (including half-width Split View panes) in crisp near zoom
const STACK_ZOOM = 24; // pixels per world unit from which the count badges of hexes show
const PICK_RADIUS = 24; // pixels around a label's anchor that count as pointing at it
const LABEL_RANK: Record<Label["kind"], number> = { plaza: 0, trader: 1, district: 2, order: 3, annex: 4, beacon: 4.5, receiver: 4.6, stack: 9, building: 5, pile: 6, path: 7, pawn: 8, bubble: 1.5 };
/** Small things, picked only when zoomed in. */
const FINE: ReadonlySet<Label["kind"]> = new Set(["building", "pile", "pawn", "bubble", "beacon", "receiver"]);
/** Labels that show only while they are pointed at or selected. */
const QUIET: ReadonlySet<Label["kind"]> = new Set(["order", "building", "pile", "path", "pawn", "beacon", "receiver"]);
const MIN_ZOOM = 1.5, MAX_ZOOM = 110;
const FIT = 0.92; // the share of the stage the city takes when framed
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
  private beamLines: LineSegments<BufferGeometry, LineBasicMaterial>;
  private beamBeads: Points<BufferGeometry, ShaderMaterial>;
  private shimmer: Points<BufferGeometry, ShaderMaterial>;
  private shimmerSpots: { x: number; z: number; phase: number; shore: boolean }[] = [];
  private smoke: Points<BufferGeometry, ShaderMaterial>;
  private emitters: readonly Emitter[] = [];
  private wakes: Points<BufferGeometry, ShaderMaterial>;
  private hoverRing: Mesh<BufferGeometry, MeshBasicMaterial>;
  private selectRing: Mesh<BufferGeometry, MeshBasicMaterial>;
  private fog = new Fog(0xe8d9be, 1465, 1840);
  private animated: AnimatedSlot[] = [];
  private shadowKey = "";
  private lastShadowClock = -1;
  private lastShadowMs = 0;
  private shadowStale = false;
  private dpr = 1;
  private flows: DayFlows | null = null;
  private labelLayer = document.createElement("div");
  private labels = new Map<string, LabelEntry>();
  private hexIndex = new Map<string, string[]>();
  private signalLabels: [string, LabelEntry][] = [];
  private pawnLabels: [string, LabelEntry][] = [];
  private elevatedLabels: [string, LabelEntry][] = [];
  private districtLabels: [string, LabelEntry][] = [];
  private labelsDirty = true; // labels are placed again only when the camera or the labels changed
  private viewKey = "";
  private hover: string | null = null;
  /** The carts on the road in the last frame, by the index of their flow: what a pointer can pick. */
  private cartsNow: { index: number; x: number; z: number }[] = [];
  private cartLabel = document.createElement("div");
  private cartLabelW = 0;
  private cartLabelH = 0;
  private cartLabelShown = false;
  private cartLabelTransform = "";
  private selected: string | null = null;
  private focus = new Vector3();
  private zoom = 20;
  private defaultZoom = 20;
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
  // Reusable per-frame scratch state (eliminates hot-loop GC pressure at 60fps on N=20 cities).
  private _v0 = new Vector3();
  private _v1 = new Vector3();
  private _sunDir = new Vector3();
  private _ground = new Vector3();
  private _viewRect: ViewRect = { r0: 0, r1: 0, u0: 0, u1: 0 };
  private _touchedMeshes = new Set<InstancedMesh>();
  private _shownLabels: { e: LabelEntry; x: number; y: number; rank: number; hot: boolean }[] = [];
  private _keptBoxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  private _wakePos: number[] = [];
  private _wakeCol: number[] = [];
  private _wakeSize: number[] = [];
  private _smokePos: number[] = [];
  private _smokeCol: number[] = [];
  private _smokeSize: number[] = [];
  private _beamLinePos: number[] = [];
  private _beamLineCol: number[] = [];
  private _beamBeadPos: number[] = [];
  private _beamBeadCol: number[] = [];
  private _beamBeadSize: number[] = [];
  readonly canvas: HTMLCanvasElement;

  /** Throws when the browser cannot give a WebGL context. */
  constructor(private host: HTMLElement, private options: SceneOptions) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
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
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.04;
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

    // Signal activation light beams: parabolic luminous arcs + glowing traveling light beads / wake halos / red sparks.
    const beamLineGeom = new BufferGeometry();
    const beamLineMat = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false });
    this.beamLines = new LineSegments(beamLineGeom, beamLineMat);
    this.beamLines.frustumCulled = false;
    this.beamLines.renderOrder = 11;

    const beadMat = new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
      uniforms: { dpr: { value: Math.min(2, window.devicePixelRatio || 1) } },
      vertexShader: `attribute vec4 color; attribute float size; uniform float dpr; varying vec4 vColor;
        void main() { vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * dpr; }`,
      fragmentShader: `varying vec4 vColor;
        void main() { vec2 p = (gl_PointCoord - 0.5) * 2.0; float r = length(p); if (r > 1.0) discard;
          float core = exp(-r * r * 5.0); float halo = (1.0 - smoothstep(0.25, 1.0, r)) * 0.65;
          gl_FragColor = vec4(vColor.rgb * (0.8 + core * 0.9), vColor.a * (core + halo)); }`,
    });
    this.beamBeads = new Points(new BufferGeometry(), beadMat);
    this.beamBeads.frustumCulled = false;
    this.beamBeads.renderOrder = 12;

    // Subtle deterministic shoreline foam & river sunlight shimmer glints.
    const shimmerMat = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { dpr: { value: Math.min(2, window.devicePixelRatio || 1) } },
      vertexShader: `attribute float alpha; attribute float size; uniform float dpr; varying float vAlpha;
        void main() { vAlpha = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * dpr; }`,
      fragmentShader: `varying float vAlpha;
        void main() { vec2 p = (gl_PointCoord - 0.5) * 2.0; float r = length(p); if (r > 1.0) discard;
          float g = (1.0 - r * r) * vAlpha; gl_FragColor = vec4(0.94, 0.99, 1.0, g * 0.45); }`,
    });
    this.shimmer = new Points(new BufferGeometry(), shimmerMat);
    this.shimmer.frustumCulled = false;
    this.shimmer.renderOrder = 4;

    // Gentle rising hearth smoke wisps & warm kiln sparks over active (non-idle, non-starved) workshops.
    const smokeMat = new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { dpr: { value: Math.min(2, window.devicePixelRatio || 1) } },
      vertexShader: `attribute vec4 color; attribute float size; uniform float dpr; varying vec4 vColor;
        void main() { vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * dpr; }`,
      fragmentShader: `varying vec4 vColor;
        void main() { vec2 p = (gl_PointCoord - 0.5) * 2.0; float r = length(p); if (r > 1.0) discard;
          float soft = (1.0 - smoothstep(0.1, 1.0, r)); gl_FragColor = vec4(vColor.rgb, vColor.a * soft); }`,
    });
    this.smoke = new Points(new BufferGeometry(), smokeMat);
    this.smoke.frustumCulled = false;
    this.smoke.renderOrder = 7;

    // Subtle white-foam water wakes trailing behind actively sailing trader ships.
    this.wakes = new Points(new BufferGeometry(), smokeMat);
    this.wakes.frustumCulled = false;
    this.wakes.renderOrder = 5;

    // Tactile 3D hexagonal ground highlight rings under hovered and selected hexes/districts/signal towers.
    const ringGeom = new RingGeometry(0.84, 1.0, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6);
    const hoverMat = new MeshBasicMaterial({ color: 0xf4c85b, transparent: true, opacity: 0.65, depthWrite: false, side: DoubleSide });
    const selectMat = new MeshBasicMaterial({ color: 0x5cc8f4, transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide });
    this.hoverRing = new Mesh(ringGeom, hoverMat);
    this.selectRing = new Mesh(ringGeom, selectMat);
    this.hoverRing.visible = this.selectRing.visible = false;
    this.hoverRing.renderOrder = 6;
    this.selectRing.renderOrder = 6;

    this.scene.fog = this.fog;
    this.scene.add(this.points, this.ribbons, this.badges, this.beamLines, this.beamBeads, this.shimmer,
      this.smoke, this.wakes, this.hoverRing, this.selectRing);
    this.owned.push(geometry, material, atlas, this.solid, this.piles, this.forest, this.bits, this.bitsAsleep, this.halloween, this.ghost, this.asleep, this.ribbons.geometry, this.ribbons.material,
      this.badges.geometry, beamLineGeom, beamLineMat, this.beamBeads.geometry, beadMat, this.shimmer.geometry, shimmerMat,
      this.smoke.geometry, smokeMat, this.wakes.geometry, ringGeom, hoverMat, selectMat);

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
    // Register all procedural KayKit-style buildings, outer-ring Signal Towers, level add-ons, beacons/receivers & stepped `_block`.
    // Passing `{ solid: this.solid, asleep: this.asleep }` binds procedural buildings to the EXACT real KayKit atlas texture!
    registerCraftedModels(this.models, this.owned, { solid: this.solid, asleep: this.asleep });
    const pip = new IcosahedronGeometry(0.1, 0);
    const pipMaterial = new MeshBasicMaterial({ color: 0x2b2219 });
    this.models.set("_pip", [{ geometry: pip, material: pipMaterial }]);
    // A flat ring on the ground, under an agent's pawn.
    const ring = new CylinderGeometry(0.5, 0.5, 0.05, 20).translate(0, 0.025, 0);
    const ringMaterial = new MeshBasicMaterial();
    this.models.set("_ring", [{ geometry: ring, material: ringMaterial }]);
    this.owned.push(ring, ringMaterial, pip, pipMaterial);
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
    for (const i of instances) add(i.model, i.ghost, i.layer, {
      x: i.x, y: i.y, z: i.z, rot: i.rot, sx: i.scale, sy: i.scale, sz: i.scale,
      tint: i.tint, gain: i.gain, lying: i.lying, animate: i.animate,
    });
  }

  /**
   * The pieces that stay while the layout stays: roads, plots, plaza. `fit` holds the ground points the camera
   * frames. The first call, and any with `refit`, frames the city.
   */
  setStatic(instances: Instance[], cityBounds: Bounds, fit: readonly (readonly [number, number])[], refit = false) {
    this.bounds = cityBounds;
    this.fit = fit;
    this.addInstances(this.collect("fixed"), instances);
    // Sample deterministic water, river, and shoreline foam shimmer glints (capped for cheap 1-draw-call rendering).
    const spots: { x: number; z: number; phase: number; shore: boolean }[] = [];
    for (let idx = 0; idx < instances.length && spots.length < 240; idx++) {
      const i = instances[idx]!;
      const isShore = i.model.startsWith("hex_coast_");
      if (!isShore && i.model !== "hex_water" && !i.model.startsWith("hex_river_")) continue;
      if (!isShore && (Math.abs(Math.round(i.x * 7 + i.z * 13)) % 3) !== 0) continue;
      spots.push({ x: i.x, z: i.z, phase: (Math.abs(i.x * 0.73 + i.z * 1.19) % (Math.PI * 2)), shore: isShore });
    }
    this.shimmerSpots = spots;
    const sg = this.shimmer.geometry;
    sg.dispose();
    const sPos = new Float32Array(spots.length * 3);
    const sAlpha = new Float32Array(spots.length);
    const sSize = new Float32Array(spots.length);
    spots.forEach((s, i) => {
      sPos.set([s.x, s.shore ? -0.02 : -0.05, s.z], i * 3);
      sAlpha[i] = 0.5;
      sSize[i] = s.shore ? 9.5 : 6.8;
    });
    sg.setAttribute("position", new BufferAttribute(sPos, 3));
    const aAttr = new BufferAttribute(sAlpha, 1);
    aAttr.setUsage(DynamicDrawUsage);
    sg.setAttribute("alpha", aAttr);
    sg.setAttribute("size", new BufferAttribute(sSize, 1));
    this.hasCity = true;
    this.updateDpr();
    if (refit || !this.fitted) this.resetView(true);
    this.build("fixed");
    this.invalidate();
  }

  /** The pieces of one moment: buildings, crates, blocks, labels. */
  setFrame(frame: CityFrame) {
    this.blocks = frame.blocks;
    this.emitters = frame.emitters ?? [];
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
    this.updateDpr();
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
    if (!only || only === "live") this.animated = [];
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
          const shadowCaster = list.look === 0 && list.layer !== "far" && castsShadow(list.model);
          batch = { capacity, meshes: parts.map((p) => {
            const mesh = new InstancedMesh(p.geometry, list.look === 2 ? p.asleep ?? this.asleep : list.look ? this.ghost : p.material, capacity);
            mesh.frustumCulled = false;
            mesh.receiveShadow = list.look === 0 && list.model !== "_ring" && !p.glow;
            mesh.castShadow = shadowCaster && !p.glow;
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
          if (name === "live" && it.animate) {
            this.animated.push({ key, index: n, item: it, seed: Math.abs(it.x * 1.7 + it.z * 2.3) });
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
    this.renderer.shadowMap.needsUpdate = true;
    this.shadowStale = false;
    if (this.missingModels.size && !this.toldMissing) {
      this.toldMissing = true;
      this.options.onError(`Some models could not be loaded (${[...this.missingModels].join(", ")}): the pieces that use them are not drawn.`);
    }
  }

  private fillViewRect(grow: number, out: ViewRect): ViewRect {
    const r = this.focus.dot(RIGHT), u = this.focus.dot(UP);
    const halfR = (this.width / 2 / this.zoom) * grow + 2;
    const halfU = (this.height / 2 / this.zoom / SIN_ELEVATION) * grow + 8; // tall pieces below the view still show
    out.r0 = r - halfR;
    out.r1 = r + halfR;
    out.u0 = u - halfU;
    out.u1 = u + halfU;
    return out;
  }

  private viewRect(grow: number): ViewRect {
    return this.fillViewRect(grow, { r0: 0, r1: 0, u0: 0, u1: 0 });
  }

  private inView(x: number, z: number, v: ViewRect): boolean {
    const r = x * RIGHT.x + z * RIGHT.z, u = x * UP.x + z * UP.z;
    return r >= v.r0 && r <= v.r1 && u >= v.u0 && u <= v.u1;
  }

  /** Whether the buffers hold the pieces of the current view, without holding far more than it. */
  private covered(): boolean {
    const b = this.built, v = this.fillViewRect(1, this._viewRect);
    return !!b && v.r0 >= b.r0 && v.r1 <= b.r1 && v.u0 >= b.u0 && v.u1 <= b.u1 && b.r1 - b.r0 < 2.5 * (v.r1 - v.r0);
  }

  /** Write dynamic point/line attributes into reusable power-of-2 GPU buffers (zero per-frame allocations). */
  private uploadDynamic(
    geometry: BufferGeometry,
    vertexCount: number,
    attrs: readonly { name: string; width: number; data: readonly number[] }[],
  ) {
    if (vertexCount <= 0) {
      geometry.setDrawRange(0, 0);
      return;
    }
    const first = geometry.getAttribute(attrs[0]!.name);
    if (!first || first.count < vertexCount) {
      const capacity = Math.max(64, 2 ** Math.ceil(Math.log2(vertexCount)));
      geometry.dispose();
      for (const a of attrs) {
        const attr = new BufferAttribute(new Float32Array(capacity * a.width), a.width);
        attr.setUsage(DynamicDrawUsage);
        geometry.setAttribute(a.name, attr);
      }
    }
    for (const a of attrs) {
      const attr = geometry.getAttribute(a.name) as BufferAttribute;
      const dst = attr.array as Float32Array;
      const len = vertexCount * a.width;
      const src = a.data;
      for (let i = 0; i < len; i++) dst[i] = src[i]!;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, len);
      attr.needsUpdate = true;
    }
    geometry.setDrawRange(0, vertexCount);
  }

  // ---------------------------------------------------------------- labels

  private syncLabels(labels: Label[]) {
    const keep = new Set<string>();
    this.hexIndex.clear();
    this.signalLabels.length = 0;
    this.pawnLabels.length = 0;
    this.elevatedLabels.length = 0;
    this.districtLabels.length = 0;

    for (const l of labels) {
      keep.add(l.key);
      let entry = this.labels.get(l.key);
      if (!entry) {
        const el = document.createElement("div");
        const moon = document.createElement("em");
        moon.innerHTML = MOON;
        el.append(document.createElement("i"), document.createElement("b"), moon, document.createElement("span"));
        el.style.display = "none";
        this.labelLayer.append(el);
        entry = { el, at: new Vector3(), hit: new Vector3(), reach: 0, kind: l.kind, w: 0, h: 0, hotW: 0, hotH: 0,
          hot: false, shown: false, transform: "" };
        this.labels.set(l.key, entry);
      }
      entry.kind = l.kind;
      entry.at.set(l.x, l.y, l.z);
      if (l.hit) entry.hit.set(l.hit[0], l.hit[1], l.hit[2]);
      else entry.hit.copy(entry.at);
      entry.reach = l.reach ?? 0;
      const [swatch, title, moon, detail] = entry.el.children as unknown as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
      if (moon.hidden === !!l.asleep) { entry.w = 0; entry.hotW = 0; }
      moon.hidden = !l.asleep;
      moon.title = l.asleep ? "asleep" : "";
      entry.el.className = `city-label city-label-${l.kind}${l.policy ? " policy" : ""}${entry.hot ? " hot" : ""}`;
      entry.el.dataset.key = l.key;
      swatch.style.background = l.color === null ? "transparent" : css(l.color);
      swatch.hidden = l.color === null;
      if (title.textContent !== l.title || detail.textContent !== l.detail) {
        title.textContent = l.title;
        detail.textContent = l.detail;
        entry.w = 0;
        entry.hotW = 0;
      }

      // Populate O(1) axial-hex index & fast tier lists for instant ray-to-ground picking.
      if (l.kind !== "annex" && l.kind !== "stack") {
        const [hq, hr] = hexAt(entry.hit.x, entry.hit.z);
        const hKey = `${hq},${hr}`;
        let bucket = this.hexIndex.get(hKey);
        if (!bucket) { bucket = []; this.hexIndex.set(hKey, bucket); }
        bucket.push(l.key);
        if (l.kind === "beacon" || l.kind === "receiver") this.signalLabels.push([l.key, entry]);
        else if (l.kind === "pawn") this.pawnLabels.push([l.key, entry]);
        else if (l.kind === "trader" || l.kind === "order" || l.kind === "bubble") this.elevatedLabels.push([l.key, entry]);
        else if (l.kind === "district") this.districtLabels.push([l.key, entry]);
      }
    }
    for (const [key, entry] of this.labels) {
      if (keep.has(key)) continue;
      entry.el.remove();
      this.labels.delete(key);
    }
    for (const bucket of this.hexIndex.values()) {
      if (bucket.length > 1) {
        bucket.sort((a, b) => (HEX_PICK_TIER[this.labels.get(a)!.kind] ?? 99) - (HEX_PICK_TIER[this.labels.get(b)!.kind] ?? 99));
      }
    }
    this.labelsDirty = true;
  }

  private project(at: Vector3, out: Vector3) {
    out.copy(at).project(this.camera);
    out.set((out.x * 0.5 + 0.5) * this.width, (-out.y * 0.5 + 0.5) * this.height, 0);
  }

  /** Exact orthographic ray-to-ground intersection onto `y = 0`. */
  private screenToGround(px: number, py: number, out: Vector3): Vector3 {
    return out.copy(this.focus)
      .addScaledVector(RIGHT, (px - this.width / 2) / this.zoom)
      .addScaledVector(UP, (this.height / 2 - py) / (this.zoom * SIN_ELEVATION));
  }

  /**
   * Put the labels on the screen. Cached normal/hot sizes avoid forced layout reflows on hover changes, and
   * unchanged/hidden labels perform zero DOM writes. Hovered/selected tooltips clamp cleanly inside the viewport.
   */
  private placeLabels() {
    const v = this._v0;
    const shown = this._shownLabels;
    shown.length = 0;
    for (const [key, e] of this.labels) {
      const hot = key === this.hover || key === this.selected;
      if (hot !== e.hot) {
        e.hot = hot;
        e.el.classList.toggle("hot", hot);
      }
      const annexHot = e.kind === "annex" && (this.hover === `district:${key.split(":")[1]}` || this.selected === `district:${key.split(":")[1]}`);
      const eligible = hot || (!QUIET.has(e.kind) && (e.kind === "annex" ? annexHot : e.kind === "stack" ? this.zoom >= STACK_ZOOM
        : e.kind !== "bubble" || this.mode === "near"));
      if (!eligible) {
        if (e.shown) { e.el.style.display = "none"; e.shown = false; }
        continue;
      }
      this.project(e.at, v);
      const off = !hot && (v.x < -80 || v.y < -30 || v.x > this.width + 80 || v.y > this.height + 30);
      if (off) {
        if (e.shown) { e.el.style.display = "none"; e.shown = false; }
        continue;
      }
      if (!e.shown) { e.el.style.display = ""; e.shown = true; }
      shown.push({ e, x: v.x, y: v.y, rank: hot ? -1 : LABEL_RANK[e.kind], hot });
    }
    // Batch any first-time dimension measurements before writing transforms (zero interleaved read/write thrashing).
    for (const item of shown) {
      const e = item.e;
      if (item.hot) {
        if (!e.hotW) { e.hotW = e.el.offsetWidth; e.hotH = e.el.offsetHeight; }
      } else if (!e.w) {
        e.w = e.el.offsetWidth; e.h = e.el.offsetHeight;
      }
    }
    shown.sort((a, b) => a.rank - b.rank);
    const kept = this._keptBoxes;
    kept.length = 0;
    const pad = 8;
    for (const item of shown) {
      const e = item.e;
      const cw = (item.hot ? e.hotW : e.w) || 60;
      const ch = (item.hot ? e.hotH : e.h) || 20;
      let x = item.x, y = item.y;
      if (item.hot) {
        y -= 8;
        const minX = pad + cw / 2, maxX = Math.max(minX, this.width - pad - cw / 2);
        const minY = pad + ch / 2, maxY = Math.max(minY, this.height - pad - ch / 2);
        x = Math.max(minX, Math.min(maxX, x));
        y = Math.max(minY, Math.min(maxY, y));
      }
      const x0 = x - cw / 2, y0 = y - ch / 2, x1 = x + cw / 2, y1 = y + ch / 2;
      if (item.rank >= 0) {
        let overlap = false;
        for (let k = 0; k < kept.length; k++) {
          const b = kept[k]!;
          if (x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0) { overlap = true; break; }
        }
        if (overlap) {
          if (e.shown) { e.el.style.display = "none"; e.shown = false; }
          continue;
        }
      }
      kept.push({ x0, y0, x1, y1 });
      const nextTransform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      if (nextTransform !== e.transform) {
        e.transform = nextTransform;
        e.el.style.transform = nextTransform;
      }
    }
  }

  /**
   * Exact orthographic ray-to-ground hex picking with a strict 5-tier priority hierarchy:
   * 1. Moving carts/wagons/riders within 22px (near mode)
   * 2. Outer-ring Beacons & Receivers within 26px or on the hovered signal tower hex (near mode)
   * 3. Agent meeples / pawns within 24px or on the hovered post hex (near mode)
   * 4. Exact hovered hex `(q, r)` Buildings / Monuments / Castle / Ships / Orders (O(1) hex lookup)
   * 5. Stockpile / Yard / Road path / District fallback
   */
  private pick(px: number, py: number): string | null {
    const v = this._v0;
    const near = this.mode === "near";

    // Tier 1: moving cart/wagon/rider on the road
    if (near) {
      const reach = Math.min(22, Math.max(14, 1.05 * this.zoom));
      let cart = -1, bestD = reach;
      for (let i = 0; i < this.cartsNow.length; i++) {
        const c = this.cartsNow[i]!;
        this.project(v.set(c.x, 0.4, c.z), v);
        const d = Math.hypot(v.x - px, v.y - py);
        if (d < bestD) { cart = c.index; bestD = d; }
      }
      if (cart >= 0) return `flow:${cart}`;
    }

    const g = this.screenToGround(px, py, this._ground);
    const [hq, hr] = hexAt(g.x, g.z);
    const atHex = this.hexIndex.get(`${hq},${hr}`);

    // Tier 2: outer-ring Beacon or Receiver tower
    if (near) {
      let bestSig: string | null = null, bestSigD = 26;
      for (let i = 0; i < this.signalLabels.length; i++) {
        const [key, e] = this.signalLabels[i]!;
        this.project(e.hit, v);
        const d = Math.hypot(v.x - px, v.y - py);
        if (d < bestSigD) { bestSig = key; bestSigD = d; }
      }
      if (bestSig) return bestSig;
      if (atHex) {
        let hexSig: string | null = null, hexSigD = Infinity;
        for (const key of atHex) {
          const e = this.labels.get(key);
          if (!e || (e.kind !== "beacon" && e.kind !== "receiver")) continue;
          this.project(e.hit, v);
          const d = Math.hypot(v.x - px, v.y - py);
          if (d < hexSigD) { hexSig = key; hexSigD = d; }
        }
        if (hexSig) return hexSig;
      }

      // Tier 3: agent meeple / pawn
      let bestPawn: string | null = null, bestPawnD = 24;
      for (let i = 0; i < this.pawnLabels.length; i++) {
        const [key, e] = this.pawnLabels[i]!;
        this.project(e.hit, v);
        const d = Math.hypot(v.x - px, v.y - py);
        if (d < bestPawnD) { bestPawn = key; bestPawnD = d; }
      }
      if (bestPawn) return bestPawn;
      if (atHex) {
        for (const key of atHex) if (this.labels.get(key)?.kind === "pawn") return key;
      }
    }

    // Tier 4a: elevated/wide traders, courtyard orders, and speech bubbles
    let bestElev: string | null = null, bestElevD = 1;
    for (let i = 0; i < this.elevatedLabels.length; i++) {
      const [key, e] = this.elevatedLabels[i]!;
      if (!near && FINE.has(e.kind)) continue;
      this.project(e.hit, v);
      const rad = Math.max(e.reach ? 10 : PICK_RADIUS, e.reach * this.zoom);
      const d = Math.hypot(v.x - px, v.y - py) / rad;
      if (d < bestElevD) { bestElev = key; bestElevD = d; }
    }
    if (bestElev) return bestElev;

    // Tier 4b: exact hovered hex Building / Monument / Castle plaza
    if (near && atHex) {
      for (const key of atHex) {
        const k = this.labels.get(key)?.kind;
        if (k === "building" || k === "plaza") return key;
      }
    }
    if (hexDistance(0, 0, hq, hr) <= 2 && this.labels.has("plaza")) return "plaza";
    // Tall roofs in the 2 hexes directly below/in front of the cursor hex project slightly upward onto `(hq, hr)`:
    // check them only when `(hq, hr)` has no building so hovering a spire roof works without stealing a neighbor's ground!
    if (near) {
      const roofReach = Math.min(22, Math.max(12, 0.72 * this.zoom));
      let bestRoof: string | null = null, bestRoofD = roofReach;
      for (const [nq, nr] of [[hq + 1, hr], [hq, hr + 1]] as const) {
        const nb = this.hexIndex.get(`${nq},${nr}`);
        if (!nb) continue;
        for (const key of nb) {
          const e = this.labels.get(key);
          if (!e || e.kind !== "building") continue;
          this.project(e.hit, v);
          const d = Math.hypot(v.x - px, v.y - py);
          if (d < bestRoofD) { bestRoof = key; bestRoofD = d; }
        }
      }
      if (bestRoof) return bestRoof;
    }

    // Tier 5: Stockpile / Yard / Road path / District fallback
    if (near && atHex) {
      let bestPile: string | null = null, bestPileD = Infinity;
      for (const key of atHex) {
        const e = this.labels.get(key);
        if (!e || e.kind !== "pile") continue;
        this.project(e.hit, v);
        const d = Math.hypot(v.x - px, v.y - py);
        if (d < bestPileD) { bestPile = key; bestPileD = d; }
      }
      if (bestPile) return bestPile;
      for (const key of atHex) {
        const k = this.labels.get(key)?.kind;
        if (k === "district" || k === "path") return key;
      }
    }

    let bestDist: string | null = null, bestDistD = PICK_RADIUS;
    for (let i = 0; i < this.districtLabels.length; i++) {
      const [key, e] = this.districtLabels[i]!;
      this.project(e.hit, v);
      const d = Math.hypot(v.x - px, v.y - py);
      if (d < bestDistD) { bestDist = key; bestDistD = d; }
    }
    if (bestDist) return bestDist;

    let on: Block | null = null, nearBlock = Infinity;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i]!;
      const d = Math.hypot(g.x - b.x, g.z - b.z);
      if (d <= b.size * 0.9 && d < nearBlock) { on = b; nearBlock = d; }
    }
    return on ? `district:${on.seat}` : null;
  }

  /** Select a label from outside (a card closed, or a district chosen by keyboard). Brings it into the view. */
  select(key: string | null) {
    this.point("selected", key);
    const e = key ? this.labels.get(key) : undefined;
    if (!e) return;
    this.project(e.at, this._v0);
    if (this._v0.x < 20 || this._v0.y < 20 || this._v0.x > this.width - 20 || this._v0.y > this.height - 20) {
      this.focus.set(e.at.x, 0, e.at.z);
      this.invalidate();
    }
  }

  /** The label of the cart under the pointer, or of the selected one: rides cleanly inside viewport bounds. */
  private placeCartLabel(mode: ZoomMode) {
    const key = this.hover?.startsWith("flow:") ? this.hover : this.selected?.startsWith("flow:") ? this.selected : null;
    const index = key ? Number(key.slice(5)) : -1;
    const cart = mode === "near" ? this.cartsNow.find((c) => c.index === index) : undefined;
    const text = cart ? this.flows?.particles[index]?.told?.text : undefined;
    if (!cart || !text) {
      if (this.cartLabelShown) {
        this.cartLabel.style.display = "none";
        this.cartLabelShown = false;
      }
      return;
    }
    this.project(this._v0.set(cart.x, 1.5, cart.z), this._v0);
    if (this.cartLabel.textContent !== text) {
      this.cartLabel.textContent = text;
      this.cartLabelW = 0;
    }
    if (!this.cartLabelShown) {
      this.cartLabel.style.display = "";
      this.cartLabelShown = true;
    }
    if (!this.cartLabelW) {
      this.cartLabelW = this.cartLabel.offsetWidth || 80;
      this.cartLabelH = this.cartLabel.offsetHeight || 22;
    }
    const pad = 8;
    const minX = pad + this.cartLabelW / 2, maxX = Math.max(minX, this.width - pad - this.cartLabelW / 2);
    const minY = pad + this.cartLabelH + 4, maxY = Math.max(minY, this.height - pad);
    const cx = Math.max(minX, Math.min(maxX, this._v0.x));
    const cy = Math.max(minY, Math.min(maxY, this._v0.y - 6));
    const nextTransform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px) translate(-50%, -100%)`;
    if (nextTransform !== this.cartLabelTransform) {
      this.cartLabelTransform = nextTransform;
      this.cartLabel.style.transform = nextTransform;
    }
  }

  private point(which: "hover" | "selected", key: string | null) {
    if (this[which] === key) return;
    this[which] = key;
    this.labelsDirty = true;
    this.invalidate();
  }

  // ---------------------------------------------------------------- camera

  /** Current ground focus and zoom level (for Split Viewer Lock Camera sync). */
  getCameraState(): CameraState {
    return { x: this.focus.x, z: this.focus.z, zoom: this.zoom, defaultZoom: this.defaultZoom };
  }

  /** Programmatically sync camera state without triggering `onCameraChange` (prevents feedback loops). */
  setCameraState(state: CameraState) {
    const b = this.bounds;
    const x = Math.max(b.minX, Math.min(b.maxX, state.x));
    const z = Math.max(b.minZ, Math.min(b.maxZ, state.z));
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, state.zoom));
    if (Math.abs(x - this.focus.x) < 1e-4 && Math.abs(z - this.focus.z) < 1e-4 && Math.abs(zoom - this.zoom) < 1e-4) return;
    this.focus.set(x, 0, z);
    this.zoom = zoom;
    this.touched = true;
    this.labelsDirty = true;
    // Update camera projection & world matrices immediately so synchronous projections stay crisp.
    this.camera.zoom = this.zoom;
    this.camera.position.copy(this.focus).addScaledVector(VIEW, 1500);
    this.camera.lookAt(this.focus);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.invalidate();
  }

  /** Apply a relative pan delta and zoom multiplier silently (ideal for different-N Split View Camera Lock). */
  applyCameraDelta(dx: number, dz: number, zoomRatio = 1) {
    this.setCameraState({ x: this.focus.x + dx, z: this.focus.z + dz, zoom: this.zoom * zoomRatio });
  }

  /** Frame the whole city: its districts take about 92% of the stage. Pass `silent = true` on internal auto-fits so Split Lock doesn't echo. */
  resetView(silent = false) {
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
    this.defaultZoom = this.zoom;
    this.focus.set(0, 0, 0).addScaledVector(RIGHT, (minR + maxR) / 2).addScaledVector(UP, (minU + maxU) / 2 + 1 / SIN_ELEVATION);
    this.fitted = this.width > 1;
    this.touched = false;
    this.labelsDirty = true;
    if (!silent) this.options.onCameraChange?.(this.getCameraState());
    this.invalidate();
  }

  private pan(dxPixels: number, dyPixels: number) {
    this.focus.addScaledVector(RIGHT, -dxPixels / this.zoom).addScaledVector(UP, dyPixels / (this.zoom * SIN_ELEVATION));
    const b = this.bounds;
    this.focus.x = Math.max(b.minX, Math.min(b.maxX, this.focus.x));
    this.focus.z = Math.max(b.minZ, Math.min(b.maxZ, this.focus.z));
    this.touched = true;
    this.options.onCameraChange?.(this.getCameraState());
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
    let hoverRaf = 0;
    let hoverX = 0, hoverY = 0;
    const cancelHover = () => {
      if (hoverRaf) {
        cancelAnimationFrame(hoverRaf);
        hoverRaf = 0;
      }
    };
    this.cleanup.push(cancelHover);

    on("pointerdown", (e) => {
      cancelHover();
      try { c.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks: the drag still works */ }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragged = 0;
      c.style.cursor = "grabbing";
      this.point("hover", null);
    });
    on("pointermove", (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        if (pointers.size > 0) return;
        const [lx, ly] = local(e);
        hoverX = lx;
        hoverY = ly;
        if (!hoverRaf) {
          hoverRaf = requestAnimationFrame(() => {
            hoverRaf = 0;
            if (pointers.size > 0 || this.disposed) return;
            const over = this.pick(hoverX, hoverY);
            c.style.cursor = over ? "pointer" : "";
            this.point("hover", over);
          });
        }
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
      const had = pointers.delete(e.pointerId);
      if (pointers.size === 0) c.style.cursor = "";
      if (had && dragged < 4) {
        const key = this.pick(...local(e));
        c.style.cursor = key ? "pointer" : "";
        this.point("selected", key);
        this.options.onSelect?.(key);
      }
    });
    on("pointercancel", (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) c.style.cursor = "";
    });
    on("pointerleave", () => {
      cancelHover();
      if (pointers.size === 0) c.style.cursor = "";
      this.point("hover", null);
    });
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

  /** Adaptive DPR cap: 1.5x on heavy N=15..N=20 cities or very large viewports, 2x otherwise. */
  private updateDpr(forceResize = false) {
    let total = 0;
    for (const s of [this.sets.fixed, this.sets.live]) for (const list of s.values()) total += list.items.length;
    const heavy = total > 2400 || this.width * this.height > 1_600_000;
    const next = Math.min(heavy ? 1.5 : 2, window.devicePixelRatio || 1);
    if (next !== this.dpr || forceResize) {
      this.dpr = next;
      this.renderer.setPixelRatio(next);
      this.beamBeads.material.uniforms.dpr!.value = next;
      this.shimmer.material.uniforms.dpr!.value = next;
      this.smoke.material.uniforms.dpr!.value = next;
      this.renderer.setSize(this.width, this.height, false);
    }
  }

  private measure() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.updateDpr(true);
    if (this.hasCity && (!this.fitted || !this.touched)) this.resetView(true); // a view the user moved is kept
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
      for (const e of this.labels.values()) { e.w = 0; e.hotW = 0; } // the label styles differ by zoom: measure again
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
    this.fog.color.setHex(light.fog);
    this.sun.color.setHex(light.sun);
    this.sun.intensity = light.sunPower;
    this.sun.position.copy(this.focus).add(this._sunDir.set(light.dir[0], light.dir[1], light.dir[2]).multiplyScalar(110));
    this.sun.target.position.copy(this.focus);
    // Viewport-fitted 1024x1024 shadow frustum in near zoom; disabled in far zoom so N=20..50 stays 60fps.
    // Dirty-flagged + ~18 Hz dynamic throttle during playback (0 Hz when paused, immediate on static/focus/sun shift).
    const shadows = mode === "near";
    this.sun.castShadow = shadows;
    if (shadows) {
      const halfW = (this.width / 2 / this.zoom) * 1.08;
      const halfH = (this.height / 2 / this.zoom / SIN_ELEVATION) * 1.08;
      const span = Math.min(54, Math.max(12, Math.hypot(halfW, halfH) * 0.85));
      const sc = this.sun.shadow.camera;
      if (Math.abs(sc.right - span) > 1.5) {
        sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span;
        sc.updateProjectionMatrix();
        this.renderer.shadowMap.needsUpdate = true;
      }
      const nextShadowKey = `${Math.round(this.focus.x * 0.6)},${Math.round(this.focus.z * 0.6)},${Math.round(light.dir[0] * 35)},${Math.round(light.dir[1] * 35)},${Math.round(light.dir[2] * 35)}`;
      if (nextShadowKey !== this.shadowKey) {
        this.shadowKey = nextShadowKey;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    this.ambient.color.setHex(light.ambient);
    this.ambient.intensity = light.ambientPower;
    this.hemi.color.setHex(light.hemiSky);
    this.hemi.groundColor.setHex(light.hemiGround);
    this.hemi.intensity = light.hemiPower;

    const phase = Math.min(this.phaseCount - 1, Math.floor(this.clock));
    const u = this.clock - phase;
    this.shimmer.visible = mode === "near" && this.shimmerSpots.length > 0;
    this.smoke.visible = mode === "near" && this.emitters.length > 0;
    if (mode === "near") {
      const view = this.fillViewRect(1.12, this._viewRect);
      this.stats.particles = this.fillParticles(phase, u, view);
      this.points.material.uniforms.size!.value = Math.max(20, Math.min(32, this.zoom)) * this.dpr;
      this.animateInstances(u, view);
      this.animateShimmer(view);
      this.animateSmoke(view);
    } else {
      this.fillRibbons(phase);
      this.ribbons.material.opacity = 0.85 * Math.min(1, (1 - u) / (1 - SETTLE)); // fades once the phase has settled
    }
    this.fillBeams(phase, u);
    this.fillShips();
    this.updateGroundRings();
    // Throttle dynamic moving-cart/ship shadow map refreshes to ~18 Hz during playback (0 Hz when paused).
    if (shadows && this.clock !== this.lastShadowClock) {
      this.lastShadowClock = this.clock;
      if (this.cartsNow.length > 0 || this.ships.length > 0 || this.animated.length > 0) this.shadowStale = true;
    }
    if (shadows && this.shadowStale && t0 - this.lastShadowMs >= SHADOW_REFRESH_MS) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.renderer.shadowMap.needsUpdate) {
      this.lastShadowMs = t0;
      this.shadowStale = false;
    }
    this.renderer.render(this.scene, cam);
    this.placeCartLabel(mode);
    if (this.labelsDirty) {
      this.labelsDirty = false;
      this.placeLabels();
    }
    this.stats.cpuMs = performance.now() - t0;
    return this.stats.cpuMs;
  }

  /** Put one more cart, horse, rider, or cargo prop on the ground this frame. Real directional shadows are cast cleanly! */
  private cart(model: string, x: number, z: number, yaw: number, size: number, y = 0.05) {
    let meshes = this.carts.get(model);
    if (!meshes) {
      const parts = this.models.get(model);
      if (!parts) return;
      meshes = parts.map((p) => {
        const mesh = new InstancedMesh(p.geometry, p.material, MAX_CARTS * 2);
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
    if (n >= MAX_CARTS * 2) return;
    this.cartMatrix.compose(this.cartAt.set(x, y, z), this.cartTurn.setFromAxisAngle(this.cartUp, yaw), this.cartSize.set(size, size, size));
    for (const m of meshes) {
      m.setMatrixAt(n, this.cartMatrix);
      m.count = n + 1;
    }
  }
  /** Every trader ship at this moment of the day: sailing along its way (leaving subtle foam wakes), or rocking where it lies. */
  private fillShips() {
    for (const meshes of this.shipMeshes.values()) for (const m of meshes) m.count = 0;
    const wakePos = this._wakePos, wakeCol = this._wakeCol, wakeSize = this._wakeSize;
    wakePos.length = wakeCol.length = wakeSize.length = 0;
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
      const bob = 0.04 * Math.sin(this.clock * 5.2 + seedA), roll = (moving ? 0.025 : 0.055) * Math.sin(this.clock * 3.4 + seedA);
      const size = t.size[0] + (t.size[1] - t.size[0]) * e;
      this.ship(t.ghost, at.x, -0.2 + bob, at.z, yaw, roll, size);
      // Emit V-shaped white-foam water wake behind actively sailing ships
      if (moving && !t.ghost) {
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        const rx = fz, rz = -fx;
        for (let wi = 1; wi <= 5; wi++) {
          const back = 0.55 + wi * 0.38;
          const spread = 0.14 + wi * 0.12;
          const fade = (1 - wi / 6) * 0.55;
          for (const side of [-1, 1]) {
            wakePos.push(at.x - fx * back + rx * side * spread, -0.02, at.z - fz * back + rz * side * spread);
            wakeCol.push(0.95, 0.98, 1.0, fade);
            wakeSize.push(5.5 + wi * 1.4);
          }
        }
      }
    }
    const wakeCount = wakeSize.length;
    this.uploadDynamic(this.wakes.geometry, wakeCount, [
      { name: "position", width: 3, data: wakePos },
      { name: "color", width: 4, data: wakeCol },
      { name: "size", width: 1, data: wakeSize },
    ]);
    this.wakes.visible = wakeCount > 0;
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

  private fillParticles(phase: number, u: number, view: ViewRect): number {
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
      if (p.way?.drops && !p.carried && gone > 0 && u < SETTLE) {
        for (const d of p.way.drops) {
          if (d.at <= gone && this.inView(d.point[0], d.point[2], view)) {
            this.cart(d.model, d.point[0], d.point[2], 0.6, GOLD_IN_YARD[d.model] ?? 0.55, 0.03);
          }
        }
      }
      const alpha = particleAt(p, u, at);
      if (alpha <= 0 || !this.inView(at.x, at.z, view)) continue;
      if (p.way && at.yaw !== undefined) {
        if (carts < MAX_CARTS) {
          // A horse and the cart behind it, facing the way they go. The cart's size steps with the quantity.
          const size = 1.05 + 0.12 * Math.log10(Math.max(1, p.qty)), sin = Math.sin(at.yaw), cos = Math.cos(at.yaw);
          const w = p.way, s = at.s ?? 0;
          if (w.rider) {
            // Coin by rider: the horse in the sender's colour with a saddle, the sender's meeple astride it, facing the
            // way the horse goes, and a sack behind the saddle with the gold on top of it, casting real directional shadows.
            const r = 1.15, bx = at.x - sin * 0.3 * r, bz = at.z - cos * 0.3 * r;
            const gallop = 0.03 * Math.abs(Math.sin(this.clock * 16 + w.horse));
            this.cart(w.rider, at.x, at.z, at.yaw, r, 0.05 + gallop);
            this.cart(HORSE_SADDLE, at.x, at.z, at.yaw, r, 0.05 + gallop);
            if (w.pawn) this.cart(w.pawn, at.x - sin * 0.05 * r, at.z - cos * 0.05 * r, at.yaw, 0.3 * r, 0.05 + gallop + 0.3 * r);
            this.cart(SACK_MODEL, bx, bz, at.yaw, 2.4 * r, 0.05 + gallop + 0.38 * r);
            this.cart(NUGGET_MODEL, bx, bz, at.yaw, 1.9 * r, 0.05 + gallop + 0.66 * r);
            this.cartsNow.push({ index: i, x: at.x, z: at.z });
            carts++;
            continue;
          }
          const bounce = 0.018 * Math.abs(Math.sin(this.clock * 14 + w.horse));
          const cx = at.x - sin * 0.35 * size, cz = at.z - cos * 0.35 * size;
          const hx = at.x + sin * 0.75 * size, hz = at.z + cos * 0.75 * size;
          // Use the real sleek KayKit cart chassis (`cart_*_accent` or `cart_merchant`) + real KayKit cargo props inside the bed!
          this.cart(w.cart, cx, cz, at.yaw, size, 0.05 + bounce);
          this.cart(HORSES[w.horse % HORSES.length]!, hx, hz, at.yaw, size, 0.05 + bounce * 1.4);
          // On return sale legs or treasury payouts (`load` present), mount ONLY gold cleanly inside the bed (or atop the covered
          // merchant wagon) — never stack gold bars on top of wine barrels or other cargo!
          let load = "";
          for (const l of w.loads ?? []) if (s >= l.from) load = l.model;
          if (load) {
            const isCovered = w.cart === TREASURY_WAGON;
            this.cart(load, cx - sin * 0.12 * size, cz - cos * 0.12 * size, at.yaw, (GOLD_ON_CART[load] ?? 0.3) * size,
              0.05 + bounce + (isCovered ? 1.00 : 0.31) * size);
          } else if (w.cart !== TREASURY_WAGON) {
            const cargo = cartCargoForGood(p.item);
            if (cargo) {
              // Mount real KayKit cargo props (`barrel`, `resource_lumber`, `resource_stone`, `sack`, `crate_*`) cleanly inside the open bed.
              const rx = cos, rz = -sin;
              for (const [sideOff, fwdOff, yLift, rotOff] of cargo.placements) {
                const px = cx + rx * sideOff * size + sin * fwdOff * size;
                const pz = cz + rz * sideOff * size + cos * fwdOff * size;
                this.cart(cargo.model, px, pz, at.yaw + rotOff, cargo.scale * size, 0.05 + bounce + yLift * size);
              }
            }
          }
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

  /** Subtle deterministic playback animations for beacons, braziers, chimes, and newly constructed buildings (frustum-culled). */
  private animateInstances(u: number, view: ViewRect) {
    if (!this.animated.length) return;
    const touched = this._touchedMeshes;
    touched.clear();
    for (let i = 0; i < this.animated.length; i++) {
      const slot = this.animated[i]!;
      const it = slot.item;
      if (!this.inView(it.x, it.z, view)) continue;
      const batch = this.batches.get(slot.key);
      if (!batch) continue;
      let dy = 0, rot = (it.rot * Math.PI) / 2, sx = it.sx, sy = it.sy, sz = it.sz;
      if (it.animate === "beacon") {
        dy = 0.045 * Math.sin(this.clock * 4.5 + slot.seed);
        rot += this.clock * 1.4 + slot.seed;
      } else if (it.animate === "brazier") {
        const flicker = 1 + 0.055 * Math.sin(this.clock * 12 + slot.seed);
        sy *= flicker;
        sx *= 1 + 0.025 * Math.cos(this.clock * 9 + slot.seed);
        sz *= 1 + 0.025 * Math.cos(this.clock * 9 + slot.seed);
      } else if (it.animate === "pulse") {
        const ring = 1 + 0.08 * Math.max(0, Math.sin(this.clock * 6.5 + slot.seed));
        sx *= ring; sy *= ring; sz *= ring;
      } else if (it.animate === "banner") {
        // Subtle deterministic wind flutter on castle banners & district flags
        rot += 0.10 * Math.sin(this.clock * 6.8 + slot.seed);
      } else if (it.animate === "windmill") {
        // Active bakery rhythmic motion (idle/starved bakeries stay visibly still)
        rot += 0.045 * Math.sin(this.clock * 4.4 + slot.seed);
        const breathe = 1 + 0.015 * Math.sin(this.clock * 8.8 + slot.seed);
        sy *= breathe;
      } else if (it.animate === "pop") {
        const t = Math.min(1, u / 0.35);
        const ease = t < 1 ? 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2 : 1;
        const k = 0.3 + 0.7 * Math.max(0, ease);
        sx *= k; sy *= k; sz *= k;
      }
      this.cartTurn.setFromAxisAngle(this.cartUp, rot);
      this.cartMatrix.compose(this.cartAt.set(it.x, it.y + dy, it.z), this.cartTurn, this.cartSize.set(sx, sy, sz));
      for (const mesh of batch.meshes) {
        if (slot.index < mesh.count) {
          mesh.setMatrixAt(slot.index, this.cartMatrix);
          touched.add(mesh);
        }
      }
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
  }

  /** Rising hearth smoke wisps & warm kiln sparks over active bakeries and kilns (frustum-culled, zero per-frame allocs). */
  private animateSmoke(view: ViewRect) {
    if (!this.emitters.length) return;
    const pos = this._smokePos, col = this._smokeCol, size = this._smokeSize;
    pos.length = col.length = size.length = 0;
    for (let ei = 0; ei < this.emitters.length; ei++) {
      const em = this.emitters[ei]!;
      if (!this.inView(em.x, em.z, view)) continue;
      const puffs = em.kind === "spark" ? 3 : 4;
      for (let p = 0; p < puffs; p++) {
        const life = ((this.clock * (em.kind === "spark" ? 1.8 : 0.85) + ei * 0.37 + p / puffs) % 1 + 1) % 1;
        const driftX = Math.sin(life * 5 + ei + p) * 0.18 * life;
        const driftZ = Math.cos(life * 4 + ei * 2 + p) * 0.14 * life;
        pos.push(em.x + driftX, em.y + life * (em.kind === "spark" ? 1.1 : 1.5), em.z + driftZ);
        const fade = Math.sin(life * Math.PI);
        if (em.kind === "spark") {
          col.push(1.0, 0.76 - life * 0.35, 0.25, fade * 0.9);
          size.push(4.5 * (1 - life * 0.45));
        } else {
          col.push(0.92, 0.89, 0.84, fade * 0.38);
          size.push(6.0 + life * 9.0);
        }
      }
    }
    const count = size.length;
    this.uploadDynamic(this.smoke.geometry, count, [
      { name: "position", width: 3, data: pos },
      { name: "color", width: 4, data: col },
      { name: "size", width: 1, data: size },
    ]);
    this.smoke.visible = count > 0;
  }

  /** Tactile 3D hexagonal ground highlight ring snapped cleanly to hovered/selected hexes, districts, towers, or moving carts. */
  private updateGroundRings() {
    const placeRing = (mesh: Mesh<BufferGeometry, MeshBasicMaterial>, key: string | null, pulse: number) => {
      if (!key) { mesh.visible = false; return; }
      if (key.startsWith("flow:")) {
        const idx = Number(key.slice(5));
        const cart = this.mode === "near" ? this.cartsNow.find((c) => c.index === idx) : undefined;
        if (!cart) { mesh.visible = false; return; }
        mesh.visible = true;
        mesh.position.set(cart.x, 0.08, cart.z);
        mesh.scale.set(0.68 * pulse, 1, 0.68 * pulse);
        return;
      }
      if (key.startsWith("district:")) {
        const seat = key.slice(9);
        const block = this.blocks.find((b) => b.seat === seat);
        if (block) {
          mesh.visible = true;
          mesh.position.set(block.x, 0.08, block.z);
          const s = (this.mode === "far" ? block.size * 1.05 : 1.45) * pulse;
          mesh.scale.set(s, 1, s);
          return;
        }
      }
      const entry = this.labels.get(key);
      if (!entry) { mesh.visible = false; return; }
      mesh.visible = true;
      if (entry.kind === "pile" || entry.kind === "order" || entry.kind === "trader") {
        mesh.position.set(entry.hit.x, 0.08, entry.hit.z);
        const radius = entry.kind === "trader" ? 1.35 : 0.56;
        mesh.scale.set(radius * pulse, 1, radius * pulse);
        return;
      }
      // Snap hex-aligned targets (buildings, monuments, signal towers, pawns, paths, plaza) squarely onto their axial hex center.
      const [hq, hr] = hexAt(entry.hit.x, entry.hit.z);
      const center = hexPosition(hq, hr);
      mesh.position.set(entry.kind === "plaza" ? 0 : center.x, 0.08, entry.kind === "plaza" ? 0 : center.z);
      const radius = entry.kind === "plaza" ? 2.45 : 1.06;
      mesh.scale.set(radius * pulse, 1, radius * pulse);
    };
    const hoverKey = this.hover && this.hover !== this.selected ? this.hover : null;
    placeRing(this.hoverRing, hoverKey, 1.0);
    placeRing(this.selectRing, this.selected, 1 + 0.04 * Math.sin(this.clock * 6));
  }

  /** Subtle sunlight glints shimmering across visible coastal shallows and river bends (frustum-culled). */
  private animateShimmer(view: ViewRect) {
    if (!this.shimmerSpots.length) return;
    const attr = this.shimmer.geometry.getAttribute("alpha") as BufferAttribute | undefined;
    if (!attr) return;
    const arr = attr.array as Float32Array;
    let changed = false;
    for (let i = 0; i < this.shimmerSpots.length; i++) {
      const s = this.shimmerSpots[i]!;
      if (!this.inView(s.x, s.z, view)) {
        if (arr[i] !== 0) { arr[i] = 0; changed = true; }
        continue;
      }
      arr[i] = Math.max(0, Math.sin(this.clock * 4.2 + s.phase) * 0.85 - 0.15);
      changed = true;
    }
    if (changed) attr.needsUpdate = true;
  }

  /**
   * Signal activation light beams & idle hover sightlines (zero per-frame GPU buffer allocations):
   * - Dramatic 3-stage leap: bright sender beacon flare -> arched energy stream with glowing comet head & fading tail
   *   leaping across the sky -> expanding impact ring flash at the receiver horn!
   * - Warm gold = applied policy trigger; Cyan = staggered multi-hop causal chain;
   *   White-gold bolt + rising double halo = woke a sleeping agent; Red spark burst = broken/refused.
   */
  private fillBeams(phase: number, u: number) {
    const flows = this.flows;
    const beams = flows?.beams ?? [];
    const links = flows?.signalLinks ?? [];
    const hoverKey = this.hover ?? this.selected;
    const focusSeat = hoverKey?.startsWith("district:") ? hoverKey.slice(9)
      : hoverKey?.startsWith("beacon:") ? hoverKey.slice(7)
      : hoverKey?.startsWith("receiver:") ? hoverKey.slice(9)
      : hoverKey?.startsWith("pawn:") ? hoverKey.slice(5) : null;

    const linePos = this._beamLinePos, lineCol = this._beamLineCol;
    const beadPos = this._beamBeadPos, beadCol = this._beamBeadCol, beadSize = this._beamBeadSize;
    linePos.length = lineCol.length = beadPos.length = beadCol.length = beadSize.length = 0;

    const beamRgb = (kind: SignalBeamKind): readonly [number, number, number] =>
      kind === "chain" ? [0.22, 0.94, 1.0]
      : kind === "wake" ? [1.0, 0.97, 0.82]
      : kind === "broken" ? [0.95, 0.25, 0.22]
      : [1.0, 0.84, 0.32]; // applied = warm gold

    const SEGMENTS = 24;
    const pushArcSeg = (from: readonly [number, number, number], to: readonly [number, number, number], lift: number, t0: number, t1: number) => {
      linePos.push(
        from[0] + (to[0] - from[0]) * t0, from[1] + (to[1] - from[1]) * t0 + lift * 4 * t0 * (1 - t0), from[2] + (to[2] - from[2]) * t0,
        from[0] + (to[0] - from[0]) * t1, from[1] + (to[1] - from[1]) * t1 + lift * 4 * t1 * (1 - t1), from[2] + (to[2] - from[2]) * t1,
      );
    };
    const pushArcBead = (from: readonly [number, number, number], to: readonly [number, number, number], lift: number, t: number) => {
      beadPos.push(
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t + lift * 4 * t * (1 - t),
        from[2] + (to[2] - from[2]) * t,
      );
    };
    const pushRing = (cx: number, cy: number, cz: number, radius: number, r: number, g: number, b: number, intensity: number, segs = 14) => {
      for (let k = 0; k < segs; k++) {
        const a0 = (k * Math.PI * 2) / segs, a1 = ((k + 1) * Math.PI * 2) / segs;
        linePos.push(cx + Math.cos(a0) * radius, cy, cz + Math.sin(a0) * radius,
          cx + Math.cos(a1) * radius, cy, cz + Math.sin(a1) * radius);
        lineCol.push(r * intensity, g * intensity, b * intensity, r * intensity, g * intensity, b * intensity);
      }
    };

    // 1. Quiet hover sightlines when pointing at/selecting a district, beacon, or receiver.
    if (focusSeat && links.length) {
      for (const l of links) {
        if (!l.from || !l.to || (l.fromSeat !== focusSeat && l.toSeat !== focusSeat)) continue;
        const dist = Math.hypot(l.to[0] - l.from[0], l.to[2] - l.from[2]);
        const lift = 1.8 + 0.14 * dist;
        const [r, g, b] = l.fromSeat === focusSeat ? [0.42, 0.85, 0.98] : [0.98, 0.82, 0.42];
        for (let s = 0; s < SEGMENTS; s += 2) {
          pushArcSeg(l.from, l.to, lift, s / SEGMENTS, (s + 1) / SEGMENTS);
          lineCol.push(r * 0.58, g * 0.58, b * 0.58, r * 0.58, g * 0.58, b * 0.58);
        }
      }
    }

    // 2. Active jumping parabolic luminous streams during the beam's phase.
    for (const bm of beams) {
      if (bm.phase !== phase || !bm.from || !bm.to) continue;
      const s = (u - bm.start) / bm.span;
      if (!(s > 0 && s < 1)) continue;
      const [r, g, b] = beamRgb(bm.kind);

      if (bm.kind === "broken") {
        // Short crackling red spark burst right at the receiver horn
        const fade = Math.min(1, s * 6, (1 - s) * 4);
        const rx = bm.to[0], ry = bm.to[1] + 0.35 + s * 0.35, rz = bm.to[2];
        for (let k = 0; k < 5; k++) {
          const a = k * 1.256 + s * 10;
          const rad = 0.22 + s * 0.48;
          linePos.push(rx, ry, rz, rx + Math.cos(a) * rad, ry + 0.3 * (1 - s), rz + Math.sin(a) * rad);
          lineCol.push(r * fade, g * fade, b * fade, r * fade * 0.3, g * fade * 0.1, b * fade * 0.1);
        }
        pushRing(rx, bm.to[1] + 0.25, rz, 0.2 + s * 0.65, r, g, b, fade * 0.8, 10);
        beadPos.push(rx, ry, rz);
        beadCol.push(1.0, 0.45, 0.38, fade);
        beadSize.push(20 * (1 - s * 0.35));
        continue;
      }

      const dist = Math.hypot(bm.to[0] - bm.from[0], bm.to[2] - bm.from[2]);
      const lift = (bm.kind === "wake" ? 3.8 : 2.6) + 0.19 * dist;

      // Stage A: Sender beacon ignition flare (s in 0.00..0.34)
      if (s < 0.34) {
        const f = s / 0.34;
        const flareAlpha = Math.sin(f * Math.PI);
        const fx = bm.from[0], fy = bm.from[1] + 0.2, fz = bm.from[2];
        pushRing(fx, fy, fz, 0.18 + f * 0.72, r, g, b, flareAlpha * 0.95, 12);
        // Radial ignition spikes
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + f * 1.2;
          const len = 0.28 + flareAlpha * 0.35;
          linePos.push(fx, fy, fz, fx + Math.cos(a) * len, fy + 0.22 * flareAlpha, fz + Math.sin(a) * len);
          lineCol.push(1, 0.98, 0.9, flareAlpha, r * flareAlpha, g * flareAlpha, b * flareAlpha);
        }
        beadPos.push(fx, fy, fz);
        beadCol.push(1.0, 0.98, 0.88, flareAlpha);
        beadSize.push(22 + flareAlpha * 14);
      }

      // Stage B: Jumping luminous energy stream with comet head + fading tail (s in 0.06..0.86)
      const travel = Math.max(0, Math.min(1, (s - 0.06) / 0.68));
      const streamFade = Math.min(1, (s - 0.04) * 8, (1 - s) * 4.5);
      if (s > 0.05 && streamFade > 0) {
        // Ease-in-out leap across the sky
        const head = travel < 1 ? travel * travel * (3 - 2 * travel) : 1;
        const tail = Math.max(0, head - 0.48 - Math.max(0, s - 0.74) * 1.4);
        // Dual-strand energy arc (main luminous core + slightly lifted outer glow strand)
        for (let k = 0; k < SEGMENTS; k++) {
          const t0 = k / SEGMENTS, t1 = (k + 1) / SEGMENTS;
          if (t1 < tail || t0 > head) continue;
          const segFrac = Math.max(0, Math.min(1, (t1 - tail) / Math.max(0.05, head - tail)));
          const glow = streamFade * (0.2 + 0.8 * segFrac * segFrac);
          pushArcSeg(bm.from, bm.to, lift, t0, t1);
          lineCol.push(r * glow, g * glow, b * glow, r * glow, g * glow, b * glow);
          // Outer companion shimmer strand
          pushArcSeg(bm.from, bm.to, lift + 0.28, t0, t1);
          lineCol.push(r * glow * 0.55, g * glow * 0.55, b * glow * 0.55, r * glow * 0.55, g * glow * 0.55, b * glow * 0.55);
        }

        // Glowing comet head + 6-bead graduated fading tail racing along the arc
        if (travel < 1) {
          pushArcBead(bm.from, bm.to, lift, head);
          beadCol.push(1.0, 0.99, 0.92, streamFade); // white-hot comet core
          beadSize.push(bm.kind === "wake" ? 32 : 26);

          for (let bi = 1; bi <= 6; bi++) {
            const bt = head - bi * 0.055;
            if (bt < 0) break;
            pushArcBead(bm.from, bm.to, lift, bt);
            const falloff = (1 - bi / 7) ** 1.4;
            beadCol.push(r, g, b, streamFade * falloff);
            beadSize.push((bm.kind === "wake" ? 24 : 19) * falloff + 5);
          }
        }
      }

      // Stage C: Expanding impact ring flash at the receiver horn (s in 0.66..1.00)
      if (s > 0.66) {
        const w = (s - 0.66) / 0.34;
        const impactFade = (1 - w) ** 0.85;
        const rx = bm.to[0], ry = bm.to[1] + 0.28, rz = bm.to[2];
        pushRing(rx, ry, rz, 0.22 + w * 1.05, r, g, b, impactFade, 16);
        beadPos.push(rx, ry, rz);
        beadCol.push(1.0, 0.98, 0.88, impactFade);
        beadSize.push(28 * impactFade + 6);

        // Wake bolt adds a tall rising double white-gold halo column at the woken receiver
        if (bm.kind === "wake") {
          pushRing(rx, ry + w * 1.9, rz, 0.36 + w * 1.15, 1.0, 0.97, 0.82, impactFade * 0.95, 16);
          pushRing(rx, ry + w * 1.1, rz, 0.26 + w * 0.75, 1.0, 0.92, 0.65, impactFade * 0.75, 14);
        }
      }
    }

    const lineVerts = linePos.length / 3;
    this.uploadDynamic(this.beamLines.geometry, lineVerts, [
      { name: "position", width: 3, data: linePos },
      { name: "color", width: 3, data: lineCol },
    ]);
    this.beamLines.visible = lineVerts > 0;

    const beadVerts = beadSize.length;
    this.uploadDynamic(this.beamBeads.geometry, beadVerts, [
      { name: "position", width: 3, data: beadPos },
      { name: "color", width: 4, data: beadCol },
      { name: "size", width: 1, data: beadSize },
    ]);
    this.beamBeads.visible = beadVerts > 0;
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
