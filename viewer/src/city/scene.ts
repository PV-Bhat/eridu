// The three.js scene of the city: a fixed-angle orthographic camera (pan and zoom only), every model loaded once
// and drawn with instanced meshes, flow particles in one Points object, far-zoom ribbons in one mesh, and day-phase
// lighting. The scene draws what `frame.ts` and `flows.ts` give it and knows nothing about the game. It renders
// only when something changed. The pieces come in two sets: "fixed" (roads and ground, set once per layout) and
// "live" (buildings and the rest, set at every step of the day), so a step rebuilds only the live set.

import {
  AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, Group,
  IcosahedronGeometry, InstancedMesh, LoadingManager, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  OrthographicCamera, PlaneGeometry, Points, Quaternion, Scene, ShaderMaterial, Vector3, WebGLRenderer,
  type Material, type Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { daylight } from "./daylight";
import { particleAt, particleSize, ribbonWidth, SETTLE, type DayFlows } from "./flows";
import type { CityFrame, Instance, Label } from "./frame";
import type { Bounds } from "./layout";
import { css, ITEM_COLOR, MODELS, UNKNOWN_ITEM_COLOR } from "./looks";

// The vendored pack, by file name. Vite gives each file its served URL, in the dev server and in the build.
const packFiles = import.meta.glob("../../assets/kaykit-city-builder-bits/gltf/*.{gltf,bin,png}",
  { query: "?url&no-inline", import: "default", eager: true }) as Record<string, string>;
const PACK = new Map(Object.entries(packFiles).map(([path, url]) => [path.split("/").pop()!, url]));

export type ZoomMode = "far" | "near";
type Layer = "always" | "near" | "far";

export interface SceneOptions {
  onError: (message: string) => void;
  onMode?: (mode: ZoomMode) => void;
}

interface Part { geometry: BufferGeometry; material: Material }
interface Batch { meshes: InstancedMesh[]; capacity: number }
type SetName = "fixed" | "live";
interface Pieces { model: string; ghost: boolean; layer: Layer; items: Xform[] }
interface LabelEntry { el: HTMLDivElement; at: Vector3; kind: Label["kind"]; w: number; h: number; hot: boolean }
interface ViewRect { r0: number; r1: number; u0: number; u1: number }
interface Xform { x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; tint: number }

const FAR_BELOW = 12; // pixels per world unit: below this the districts are drawn as blocks
const ORDER_LABELS_FROM = 25; // from this zoom every commission has its label; below it, only on hover or click
const PICK_RADIUS = 24; // pixels around a label's anchor that count as pointing at it
const LABEL_RANK: Record<Label["kind"], number> = { plaza: 0, trader: 1, district: 2, order: 3, annex: 4 };
const MIN_ZOOM = 1.5, MAX_ZOOM = 110;
const VIEW = new Vector3(1, 1, 1).normalize(); // from the ground towards the camera: the fixed angle
const RIGHT = new Vector3(1, 0, -1).normalize(); // ground direction that is screen right
const UP = new Vector3(-1, 0, -1).normalize(); // ground direction that is screen up
const SIN_ELEVATION = VIEW.y;

export class CityScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 4000);
  private sun = new DirectionalLight(0xffffff, 2);
  private ambient = new AmbientLight(0xffffff, 1);
  private groups: Record<Layer, Group> = { always: new Group(), near: new Group(), far: new Group() };
  private ground: Mesh<PlaneGeometry, MeshLambertMaterial>;
  private models = new Map<string, Part[]>();
  private batches = new Map<string, Batch>();
  private sets: Record<SetName, Map<string, Pieces>> = { fixed: new Map(), live: new Map() };
  private ribbons: Mesh<BufferGeometry, MeshBasicMaterial>;
  private ribbonsOf: { flows: DayFlows | null; phase: number } = { flows: null, phase: -1 };
  private owned: { dispose(): void }[] = [];
  private solid = new MeshLambertMaterial();
  private ghost = new MeshLambertMaterial({ transparent: true, opacity: 0.42, depthWrite: false });
  private points: Points<BufferGeometry, ShaderMaterial>;
  private flows: DayFlows | null = null;
  private labelLayer = document.createElement("div");
  private labels = new Map<string, LabelEntry>();
  private labelsDirty = true; // labels are placed again only when the camera or the labels changed
  private viewKey = "";
  private hover: string | null = null;
  private selected: string | null = null;
  private focus = new Vector3();
  private zoom = 20;
  private width = 1;
  private height = 1;
  private bounds: Bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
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
    this.canvas = this.renderer.domElement;
    this.canvas.className = "city-canvas";
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", "The city. Drag to pan, scroll to zoom, arrow keys to pan, plus and minus to zoom, 0 to reset.");
    this.labelLayer.className = "city-labels";
    host.append(this.canvas, this.labelLayer);

    this.scene.add(this.sun, this.sun.target, this.ambient, this.groups.always, this.groups.near, this.groups.far);
    this.ground = new Mesh(new PlaneGeometry(1, 1), new MeshLambertMaterial({ color: 0x86ad6a }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.02;
    this.scene.add(this.ground);

    const geometry = new BufferGeometry();
    // `look`: x is the dot's size as a multiple of the base size, y is its shape (0 round, 1 diamond).
    const material = new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { size: { value: 8 } },
      vertexShader: `attribute vec4 tint; attribute vec2 look; uniform float size; varying vec4 vTint; varying float vShape;
        void main() { vTint = tint; vShape = look.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * look.x * (1.0 + 0.25 * look.y); }`,
      fragmentShader: `varying vec4 vTint; varying float vShape;
        void main() { vec2 p = (gl_PointCoord - 0.5) * 2.0; float r = vShape > 0.5 ? abs(p.x) + abs(p.y) : length(p);
          if (r > 1.0) discard;
          gl_FragColor = vec4(mix(vTint.rgb, vec3(0.07, 0.07, 0.14), smoothstep(0.6, 0.78, r)), vTint.a); }`,
    });
    this.points = new Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.ribbons = new Mesh(new BufferGeometry(),
      new MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: DoubleSide }));
    this.ribbons.frustumCulled = false;
    this.ribbons.renderOrder = 9;
    this.scene.add(this.points, this.ribbons);
    this.owned.push(this.ground.geometry, this.ground.material, geometry, material, this.solid, this.ghost,
      this.ribbons.geometry, this.ribbons.material);

    this.procedural();
    this.listen();
    this.resize = new ResizeObserver(() => this.measure());
    this.resize.observe(host);
    this.measure();
    void this.load();
  }

  // ---------------------------------------------------------------- models

  private procedural() {
    const block = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const pip = new IcosahedronGeometry(0.1, 0);
    const blockMaterial = new MeshLambertMaterial();
    const pipMaterial = new MeshBasicMaterial({ color: 0xfff6d8 });
    const wire = new MeshBasicMaterial({ color: 0xff9d2e, wireframe: true });
    this.models.set("_block", [{ geometry: block, material: blockMaterial }]);
    this.models.set("_pip", [{ geometry: pip, material: pipMaterial }]);
    this.models.set("_scaffold", [{ geometry: block, material: wire }]);
    this.owned.push(block, pip, blockMaterial, pipMaterial, wire);
  }

  private async load() {
    const manager = new LoadingManager();
    // A model names its buffer and its texture by file name: map each name to the URL Vite gave that file.
    manager.setURLModifier((url) => PACK.get(url.split(/[\\/]/).pop()!.split("?")[0]!) ?? url);
    const loader = new GLTFLoader(manager);
    let shared: Texture | null = null;
    const results = await Promise.allSettled(MODELS.map(async (name) => {
      const url = PACK.get(`${name}.gltf`);
      if (!url) throw new Error("not in the bundle");
      const gltf = await loader.loadAsync(url);
      gltf.scene.updateMatrixWorld(true);
      const parts: Part[] = [];
      gltf.scene.traverse((node) => {
        const mesh = node as Mesh;
        if (!mesh.isMesh) return;
        const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        mesh.geometry.dispose();
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const map = (m as MeshLambertMaterial).map;
          if (map && !shared) shared = map; // every piece uses the one atlas: keep the first copy
          else if (map && map !== shared) map.dispose();
          m.dispose();
        }
        parts.push({ geometry, material: this.solid });
        this.owned.push(geometry);
      });
      if (!parts.length) throw new Error("no mesh");
      this.models.set(name, parts);
    }));
    if (this.disposed) {
      (shared as Texture | null)?.dispose();
      return;
    }
    if (shared) {
      this.solid.map = shared;
      this.ghost.map = shared;
      this.solid.needsUpdate = this.ghost.needsUpdate = true;
      this.owned.push(shared);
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
      const key = `${name}|${model}|${ghost ? 1 : 0}|${layer}`;
      (set.get(key) ?? set.set(key, { model, ghost, layer, items: [] }).get(key)!).items.push(item);
    };
  }

  private addInstances(add: ReturnType<CityScene["collect"]>, instances: Instance[]) {
    for (const i of instances) add(i.model, i.ghost, i.layer, { x: i.x, y: i.y, z: i.z, rot: i.rot, sx: i.scale, sy: i.scale, sz: i.scale, tint: i.tint });
  }

  /** The pieces that stay while the layout stays: roads, ground, plaza. The first call, and any with `fit`, frames the city. */
  setStatic(instances: Instance[], cityBounds: Bounds, fit = false) {
    this.bounds = cityBounds;
    const b = cityBounds, margin = 16;
    this.ground.scale.set(b.maxX - b.minX + margin, b.maxZ - b.minZ + margin, 1);
    this.ground.position.set((b.minX + b.maxX) / 2, -0.02, (b.minZ + b.maxZ) / 2);
    this.addInstances(this.collect("fixed"), instances);
    this.hasCity = true;
    if (fit || !this.fitted) this.resetView();
    this.build("fixed");
    this.invalidate();
  }

  /** The pieces of one moment: buildings, crates, blocks, labels. */
  setFrame(frame: CityFrame) {
    const add = this.collect("live");
    this.addInstances(add, frame.instances);
    for (const b of frame.blocks) add("_block", false, "far", { x: b.x, y: 0, z: b.z, rot: 0, sx: b.size, sy: b.height, sz: b.size, tint: b.tint });
    for (const s of frame.scaffolds) add("_scaffold", false, "near", { x: s.x, y: 0, z: s.z, rot: 0, sx: 1.9, sy: s.height, sz: 1.9, tint: 0xffffff });
    for (const p of frame.pips) add("_pip", false, "near", { x: p.x, y: p.y, z: p.z, rot: 0, sx: 1, sy: 1, sz: 1, tint: 0xffffff });
    this.syncLabels(frame.labels);
    this.build("live");
    this.invalidate();
  }

  setFlows(flows: DayFlows | null) {
    this.flows = flows;
    const n = flows?.particles.length ?? 0;
    const g = this.points.geometry;
    if (!g.getAttribute("position") || g.getAttribute("position").count < n) {
      const size = Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));
      g.dispose(); // frees the old buffers; the geometry is filled again on the next draw
      for (const [name, width] of [["position", 3], ["tint", 4], ["look", 2]] as const) {
        const attribute = new BufferAttribute(new Float32Array(size * width), width);
        attribute.setUsage(DynamicDrawUsage);
        g.setAttribute(name, attribute);
      }
    }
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
          batch = { capacity, meshes: parts.map((p) => {
            const mesh = new InstancedMesh(p.geometry, list.ghost ? this.ghost : p.material, capacity);
            mesh.frustumCulled = false;
            if (list.ghost) mesh.renderOrder = 5;
            this.groups[list.layer].add(mesh);
            return mesh;
          }) };
          this.batches.set(key, batch);
        }
        let n = 0;
        for (const it of list.items) {
          if (list.layer === "near") {
            const r = it.x * RIGHT.x + it.z * RIGHT.z, u = it.x * UP.x + it.z * UP.z;
            if (r < view.r0 || r > view.r1 || u < view.u0 || u > view.u1) continue;
          }
          matrix.compose(position.set(it.x, it.y, it.z), turn.setFromAxisAngle(axis, (it.rot * Math.PI) / 2), scale.set(it.sx, it.sy, it.sz));
          color.setHex(it.tint);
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
        el.append(document.createElement("i"), document.createElement("b"), document.createElement("span"));
        this.labelLayer.append(el);
        entry = { el, at: new Vector3(), kind: l.kind, w: 0, h: 0, hot: false };
        this.labels.set(l.key, entry);
      }
      entry.at.set(l.x, l.y, l.z);
      const [swatch, title, detail] = entry.el.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      entry.el.className = `city-label city-label-${l.kind}${entry.hot ? " hot" : ""}`;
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
   * Put the labels on the screen. A commission's label shows only at close zoom, or when it is pointed at or
   * selected. Where two labels would overlap, the less important one is hidden.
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
      const show = !off && (hot || (e.kind === "order" ? this.zoom >= ORDER_LABELS_FROM : e.kind !== "annex" || this.mode === "near"));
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

  /** The label whose anchor is nearest to a point of the canvas, if one is close. Annexes and the plaza are not picked. */
  private pick(px: number, py: number): string | null {
    const v = new Vector3();
    let best: string | null = null, bestD = PICK_RADIUS;
    for (const [key, e] of this.labels) {
      if (e.kind === "annex" || e.kind === "plaza") continue;
      this.project(e.at, v);
      const d = Math.hypot(v.x - px, v.y - py);
      if (d < bestD) [best, bestD] = [key, d];
    }
    return best;
  }

  private point(which: "hover" | "selected", key: string | null) {
    if (this[which] === key) return;
    this[which] = key;
    this.labelsDirty = true;
    this.invalidate();
  }

  // ---------------------------------------------------------------- camera

  /** Frame the whole city. */
  resetView() {
    const b = this.bounds;
    let minR = Infinity, maxR = -Infinity, minU = Infinity, maxU = -Infinity;
    const p = new Vector3();
    for (const [x, z] of [[b.minX, b.minZ], [b.minX, b.maxZ], [b.maxX, b.minZ], [b.maxX, b.maxZ]] as const) {
      p.set(x, 0, z);
      minR = Math.min(minR, p.dot(RIGHT));
      maxR = Math.max(maxR, p.dot(RIGHT));
      minU = Math.min(minU, p.dot(UP));
      maxU = Math.max(maxU, p.dot(UP));
    }
    const wide = maxR - minR, tall = (maxU - minU) * SIN_ELEVATION + 4;
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, 0.92 * Math.min(this.width / wide, this.height / tall)));
    this.focus.set((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
    this.fitted = this.width > 1;
    this.invalidate();
  }

  private pan(dxPixels: number, dyPixels: number) {
    this.focus.addScaledVector(RIGHT, -dxPixels / this.zoom).addScaledVector(UP, dyPixels / (this.zoom * SIN_ELEVATION));
    const b = this.bounds;
    this.focus.x = Math.max(b.minX, Math.min(b.maxX, this.focus.x));
    this.focus.z = Math.max(b.minZ, Math.min(b.maxZ, this.focus.z));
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
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragged = 0;
    });
    on("pointermove", (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        this.point("hover", this.pick(...local(e)));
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
      if (pointers.delete(e.pointerId) && dragged < 4) this.point("selected", this.pick(...local(e)));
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
    if (!this.fitted && this.hasCity) this.resetView();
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
    this.groups.near.visible = this.points.visible = mode === "near";
    this.groups.far.visible = this.ribbons.visible = mode === "far";
    const viewKey = `${this.focus.x},${this.focus.z},${this.zoom},${this.width},${this.height},${mode}`;
    if (viewKey !== this.viewKey) {
      this.viewKey = viewKey;
      this.labelsDirty = true;
    }

    const light = daylight(this.clock, this.phaseCount);
    this.renderer.setClearColor(light.sky);
    this.sun.color.setHex(light.sun);
    this.sun.intensity = light.sunPower;
    this.sun.position.copy(this.focus).add(new Vector3(...light.dir).multiplyScalar(100));
    this.sun.target.position.copy(this.focus);
    this.ambient.color.setHex(light.ambient);
    this.ambient.intensity = light.ambientPower;

    const phase = Math.min(this.phaseCount - 1, Math.floor(this.clock));
    const u = this.clock - phase;
    if (mode === "near") {
      this.stats.particles = this.fillParticles(phase, u);
      this.points.material.uniforms.size!.value = Math.max(6, Math.min(18, this.zoom * 0.5)) * this.renderer.getPixelRatio();
    } else {
      this.fillRibbons(phase);
      this.ribbons.material.opacity = 0.85 * Math.min(1, (1 - u) / (1 - SETTLE)); // fades once the phase has settled
    }
    this.renderer.render(this.scene, cam);
    if (this.labelsDirty) {
      this.labelsDirty = false;
      this.placeLabels();
    }
    this.stats.cpuMs = performance.now() - t0;
    return this.stats.cpuMs;
  }

  private fillParticles(phase: number, u: number): number {
    const g = this.points.geometry;
    const flows = this.flows;
    const position = g.getAttribute("position") as BufferAttribute | undefined;
    const tint = g.getAttribute("tint") as BufferAttribute | undefined;
    const look = g.getAttribute("look") as BufferAttribute | undefined;
    if (!flows || !position || !tint || !look) {
      g.setDrawRange(0, 0);
      return 0;
    }
    const [first, end] = flows.ranges[phase] ?? [0, 0];
    const xyz = position.array as Float32Array, rgba = tint.array as Float32Array, looks = look.array as Float32Array;
    const at = { x: 0, y: 0, z: 0 };
    let n = 0;
    for (let i = first; i < end; i++) {
      const p = flows.particles[i]!;
      const alpha = particleAt(p, u, at);
      if (alpha <= 0) continue;
      const c = ITEM_COLOR[p.item] ?? UNKNOWN_ITEM_COLOR;
      xyz[n * 3] = at.x;
      xyz[n * 3 + 1] = at.y;
      xyz[n * 3 + 2] = at.z;
      rgba[n * 4] = ((c >> 16) & 255) / 255;
      rgba[n * 4 + 1] = ((c >> 8) & 255) / 255;
      rgba[n * 4 + 2] = (c & 255) / 255;
      rgba[n * 4 + 3] = alpha;
      looks[n * 2] = particleSize(p.qty);
      looks[n * 2 + 1] = p.kind === "auto_gift" ? 1 : 0;
      n++;
    }
    // Send only the particles in flight to the GPU, not the whole buffer.
    for (const [attribute, width] of [[position, 3], [tint, 4], [look, 2]] as const) {
      attribute.clearUpdateRanges();
      if (n) attribute.addUpdateRange(0, n * width);
      attribute.needsUpdate = n > 0;
    }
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
    const xyz = new Float32Array(list.length * 9), rgb = new Float32Array(list.length * 9);
    list.forEach((r, i) => {
      const dx = r.to[0] - r.from[0], dz = r.to[2] - r.from[2], length = Math.hypot(dx, dz) || 1;
      const nx = -dz / length, nz = dx / length;
      const w = ribbonWidth(r.value, this.flows!.ribbonMax);
      xyz.set([r.from[0] + nx * 0.15, 1, r.from[2] + nz * 0.15, r.from[0] + nx * (w + 0.15), 1, r.from[2] + nz * (w + 0.15),
        r.to[0] + nx * 0.15, 1, r.to[2] + nz * 0.15], i * 9);
      const c = ITEM_COLOR[r.item] ?? UNKNOWN_ITEM_COLOR;
      for (let k = 0; k < 3; k++) rgb.set([((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255], i * 9 + k * 3);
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
    this.batches.clear();
    this.owned.forEach((o) => o.dispose());
    this.renderer.dispose();
    this.canvas.remove();
    this.labelLayer.remove();
  }
}
