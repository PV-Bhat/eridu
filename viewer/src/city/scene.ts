// The three.js scene of the city: a fixed-angle orthographic camera (pan and zoom only), every model loaded once
// and drawn with instanced meshes, flow particles in one Points object, and day-phase lighting. The scene draws
// what `frame.ts` and `flows.ts` give it and knows nothing about the game. It renders only when something changed.

import {
  AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, Color, DirectionalLight, DynamicDrawUsage, Group,
  IcosahedronGeometry, InstancedMesh, LoadingManager, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  OrthographicCamera, PlaneGeometry, Points, Quaternion, Scene, ShaderMaterial, Vector3, WebGLRenderer,
  type Material, type Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { daylight } from "./daylight";
import { particleAt, type DayFlows } from "./flows";
import type { CityFrame, Label } from "./frame";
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
interface ViewRect { r0: number; r1: number; u0: number; u1: number }
interface Xform { x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; tint: number }

const FAR_BELOW = 12; // pixels per world unit: below this the districts are drawn as blocks
const CROWDED_BELOW = 7.5; // below this the district labels drop their totals, so 50 labels do not collide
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
  private owned: { dispose(): void }[] = [];
  private solid = new MeshLambertMaterial();
  private ghost = new MeshLambertMaterial({ transparent: true, opacity: 0.42, depthWrite: false });
  private points: Points<BufferGeometry, ShaderMaterial>;
  private flows: DayFlows | null = null;
  private labelLayer = document.createElement("div");
  private labels = new Map<string, { el: HTMLDivElement; at: Vector3 }>();
  private focus = new Vector3();
  private zoom = 20;
  private width = 1;
  private height = 1;
  private bounds: Bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
  private mode: ZoomMode = "near";
  private clock = 0;
  private phaseCount = 1;
  private frame: CityFrame | null = null;
  private fitted = false;
  private raf = 0;
  private disposed = false;
  private resize: ResizeObserver;
  private cleanup: (() => void)[] = [];
  private missingModels = new Set<string>();
  private loaded = false;
  private toldMissing = false;
  private stats = { instances: 0, particles: 0, cpuMs: 0 };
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
    const material = new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { size: { value: 8 } },
      vertexShader: `attribute vec4 tint; uniform float size; varying vec4 vTint;
        void main() { vTint = tint; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = size; }`,
      fragmentShader: `varying vec4 vTint;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;
          gl_FragColor = vec4(mix(vTint.rgb, vec3(0.07, 0.07, 0.14), smoothstep(0.6, 0.78, r)), vTint.a); }`,
    });
    this.points = new Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.scene.add(this.points);
    this.owned.push(this.ground.geometry, this.ground.material, geometry, material, this.solid, this.ghost);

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
    if (this.frame) this.build(this.frame);
    this.invalidate();
  }

  // ---------------------------------------------------------------- data

  /** Draw a frame. The first frame, and any frame with `fit`, also frames the whole city. */
  setFrame(frame: CityFrame, cityBounds: Bounds, fit = false) {
    this.frame = frame;
    this.bounds = cityBounds;
    const b = cityBounds, margin = 16;
    this.ground.scale.set(b.maxX - b.minX + margin, b.maxZ - b.minZ + margin, 1);
    this.ground.position.set((b.minX + b.maxX) / 2, -0.02, (b.minZ + b.maxZ) / 2);
    this.syncLabels(frame.labels);
    if (this.loaded) this.build(frame);
    if (fit || !this.fitted) this.resetView();
    this.invalidate();
  }

  setFlows(flows: DayFlows | null) {
    this.flows = flows;
    const n = flows?.particles.length ?? 0;
    const g = this.points.geometry;
    if (!g.getAttribute("position") || g.getAttribute("position").count < n) {
      const size = Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));
      const position = new BufferAttribute(new Float32Array(size * 3), 3);
      const tint = new BufferAttribute(new Float32Array(size * 4), 4);
      position.setUsage(DynamicDrawUsage);
      tint.setUsage(DynamicDrawUsage);
      g.dispose(); // frees the old buffers; the geometry is filled again on the next draw
      g.setAttribute("position", position);
      g.setAttribute("tint", tint);
    }
    this.invalidate();
  }

  /** The time cursor inside the day: 0 to the number of phases. It sets the light and the particles. */
  setClock(clock: number, phaseCount: number) {
    this.clock = clock;
    this.phaseCount = Math.max(1, phaseCount);
    this.invalidate();
  }

  private build(frame: CityFrame) {
    // Only the near pieces in or close to the view go to the GPU: zoomed in on a large city, most are left out.
    const view = this.built = this.viewRect(1.2);
    const lists = new Map<string, { model: string; ghost: boolean; layer: Layer; items: Xform[] }>();
    const add = (model: string, ghost: boolean, layer: Layer, item: Xform) => {
      if (layer === "near") {
        const r = item.x * RIGHT.x + item.z * RIGHT.z, u = item.x * UP.x + item.z * UP.z;
        if (r < view.r0 || r > view.r1 || u < view.u0 || u > view.u1) return;
      }
      const key = `${model}|${ghost ? 1 : 0}|${layer}`;
      (lists.get(key) ?? lists.set(key, { model, ghost, layer, items: [] }).get(key)!).items.push(item);
    };
    for (const i of frame.instances) {
      add(i.model, i.ghost, i.layer, { x: i.x, y: i.y, z: i.z, rot: i.rot, sx: i.scale, sy: i.scale, sz: i.scale, tint: i.tint });
    }
    for (const b of frame.blocks) add("_block", false, "far", { x: b.x, y: 0, z: b.z, rot: 0, sx: b.size, sy: 0.8, sz: b.size, tint: b.tint });
    for (const s of frame.scaffolds) add("_scaffold", false, "near", { x: s.x, y: 0, z: s.z, rot: 0, sx: 1.9, sy: s.height, sz: 1.9, tint: 0xffffff });
    for (const p of frame.pips) add("_pip", false, "near", { x: p.x, y: p.y, z: p.z, rot: 0, sx: 1, sy: 1, sz: 1, tint: 0xffffff });

    const matrix = new Matrix4(), position = new Vector3(), scale = new Vector3(), turn = new Quaternion();
    const axis = new Vector3(0, 1, 0), color = new Color();
    let total = 0;
    for (const batch of this.batches.values()) for (const m of batch.meshes) m.count = 0;
    for (const [key, list] of lists) {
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
      list.items.forEach((it, i) => {
        matrix.compose(position.set(it.x, it.y, it.z), turn.setFromAxisAngle(axis, (it.rot * Math.PI) / 2), scale.set(it.sx, it.sy, it.sz));
        color.setHex(it.tint);
        for (const mesh of batch!.meshes) {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, color);
        }
      });
      for (const mesh of batch.meshes) {
        mesh.count = list.items.length;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      total += list.items.length;
    }
    this.stats.instances = total;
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
        entry = { el, at: new Vector3() };
        this.labels.set(l.key, entry);
      }
      entry.at.set(l.x, l.y, l.z);
      const [swatch, title, detail] = entry.el.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      entry.el.className = `city-label city-label-${l.kind}`;
      entry.el.dataset.key = l.key;
      swatch.style.background = l.color === null ? "transparent" : css(l.color);
      swatch.hidden = l.color === null;
      if (title.textContent !== l.title) title.textContent = l.title;
      if (detail.textContent !== l.detail) detail.textContent = l.detail;
    }
    for (const [key, entry] of this.labels) {
      if (keep.has(key)) continue;
      entry.el.remove();
      this.labels.delete(key);
    }
  }

  private placeLabels() {
    const v = new Vector3();
    for (const { el, at } of this.labels.values()) {
      v.copy(at).project(this.camera);
      const x = (v.x * 0.5 + 0.5) * this.width, y = (-v.y * 0.5 + 0.5) * this.height;
      const off = x < -80 || y < -30 || x > this.width + 80 || y > this.height + 30;
      el.style.display = off ? "none" : "";
      if (!off) el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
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
    on("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    on("pointermove", (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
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
    const up = (e: PointerEvent) => { pointers.delete(e.pointerId); };
    on("pointerup", up);
    on("pointercancel", up);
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
    if (!this.fitted && this.frame) this.resetView();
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
    const crowded = this.zoom < CROWDED_BELOW ? "1" : "0";
    if (this.host.dataset.crowded !== crowded) this.host.dataset.crowded = crowded;
    if (mode !== this.mode || this.host.dataset.zoom !== mode) {
      this.mode = mode;
      this.host.dataset.zoom = mode;
      this.options.onMode?.(mode);
    }
    if (mode === "near" && this.loaded && this.frame && !this.covered()) this.build(this.frame);
    this.groups.near.visible = mode === "near";
    this.groups.far.visible = mode === "far";

    const light = daylight(this.clock, this.phaseCount);
    this.renderer.setClearColor(light.sky);
    this.sun.color.setHex(light.sun);
    this.sun.intensity = light.sunPower;
    this.sun.position.copy(this.focus).add(new Vector3(...light.dir).multiplyScalar(100));
    this.sun.target.position.copy(this.focus);
    this.ambient.color.setHex(light.ambient);
    this.ambient.intensity = light.ambientPower;

    this.stats.particles = this.fillParticles();
    this.points.material.uniforms.size!.value = Math.max(6, Math.min(18, this.zoom * 0.5)) * this.renderer.getPixelRatio();
    this.renderer.render(this.scene, cam);
    this.placeLabels();
    this.stats.cpuMs = performance.now() - t0;
    return this.stats.cpuMs;
  }

  private fillParticles(): number {
    const g = this.points.geometry;
    const flows = this.flows;
    const position = g.getAttribute("position") as BufferAttribute | undefined;
    const tint = g.getAttribute("tint") as BufferAttribute | undefined;
    if (!flows || !position || !tint) {
      g.setDrawRange(0, 0);
      return 0;
    }
    const phase = Math.min(this.phaseCount - 1, Math.floor(this.clock));
    const u = this.clock - phase;
    const [first, end] = flows.ranges[phase] ?? [0, 0];
    const xyz = position.array as Float32Array, rgba = tint.array as Float32Array;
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
      n++;
    }
    position.needsUpdate = true;
    tint.needsUpdate = true;
    g.setDrawRange(0, n);
    return n;
  }

  /** What the last frame drew: for the readout under the city and for performance checks. */
  info() {
    const r = this.renderer.info.render;
    return { ...this.stats, calls: r.calls, triangles: r.triangles, zoom: this.zoom, mode: this.mode };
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
