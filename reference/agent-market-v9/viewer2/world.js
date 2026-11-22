// world.js: the isometric town and the robots, all built from simple shapes and small canvas textures.
// The board lies on world x/z. The camera looks from (+x, +y, +z), so +x runs down-right on screen and +z down-left.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const TEAM_COLORS = ["#c4480c", "#1f62d1"];   // keep in step with --team-a / --team-b in index.html

// p: centre on the board. f: the way the front faces. d: how far in front the queue starts. top: height of its screen.
const D = Math.SQRT1_2;
export const PLACES = {
  market: { p: [3, 3], top: 5.8 },
  forge: { p: [-10, 12], f: [1, 0], d: 5.8, top: 9.4 },
  temple: { p: [12, -10], f: [0, 1], d: 6.6, top: 8.4 },
  mine: { p: [-25, 17], f: [1, 0], d: 6.4, top: 6.4 },
  dg0: { p: [-25, -10], f: [1, 0], d: 4.8, top: 5.8 },
  dg1: { p: [-25, 3.5], f: [1, 0], d: 4.8, top: 5.8 },
  dg2: { p: [-10, -25], f: [0, 1], d: 4.8, top: 5.8 },
  dg3: { p: [3.5, -25], f: [0, 1], d: 4.8, top: 5.8 },
  dg4: { p: [-23, -23], f: [D, D], d: 6, top: 8 },          // the boss dungeon, in the far corner
};
const CAMPS = [{ p: [7, 21], along: [1, 0], rot: 0 }, { p: [21, 7], along: [0, 1], rot: Math.PI / 2 }];
const RIVER = [[21, -32], [21, -15], [24, -10], [29, -8]];
const SPACING = 1.5;

// the light at each part of the day
const LIGHTS = {
  morning: { sky: "#f3dcc6", sun: "#ffc890", sunI: 2.0, pos: [44, 20, 6], hemi: 1.2, hemiSky: "#fff0dc", hemiGround: "#8a9a6a", night: 0 },
  afternoon: { sky: "#d9ecf2", sun: "#fffaf0", sunI: 2.2, pos: [14, 46, 30], hemi: 1.5, hemiSky: "#ffffff", hemiGround: "#8aa070", night: 0 },
  evening: { sky: "#1f2a4d", sun: "#93a8ff", sunI: 0.75, pos: [-18, 34, 30], hemi: 0.72, hemiSky: "#7f93d8", hemiGround: "#2b3550", night: 1 },
};

const V = (x, z, y = 0) => new THREE.Vector3(x, y, z);
// Materials are shared by colour, so that bake() can merge what uses them. Use live() for one that changes while running.
const mats = new Map();
const live = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });      // Lambert: cheap enough for laptop graphics
function mat(color, o = {}) {
  const key = color + JSON.stringify(o, (k, v) => (v?.isTexture ? v.uuid : v));
  if (!mats.has(key)) mats.set(key, live(color, o));
  return mats.get(key);
}
const glow = (color, k = 1.2) => mat(color, { emissive: color, emissiveIntensity: k });
// square boxes are plain; a radius above 0.05 asks for rounded edges
const box = (w, h, d, m, r = 0.05) => new THREE.Mesh(r > 0.05 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d), m);
const cyl = (rt, rb, h, m, seg = 14) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
const ball = (r, m) => new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), m);
const rock = (r, m, detail = 1) => new THREE.Mesh(new THREE.DodecahedronGeometry(r, detail), m);
const cone = (r, h, m, seg = 6) => new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), m);
function prism(w, h, d, m) {                         // a gable roof: a triangle w wide and h tall, d deep along z
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2);
  return new THREE.Mesh(g, m);
}
function add(parent, mesh, x = 0, y = 0, z = 0) {
  mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
// Merge a finished group's still meshes into one mesh per material, to cut draw calls. Anything that moves or changes
// (a group in `keep`, or a mesh whose material is not shared) is left as it is.
function bake(g, keep = []) {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert(), by = new Map(), shared = new Set(mats.values());
  g.traverse(m => {
    if (!m.isMesh || m.isInstancedMesh || !shared.has(m.material) || keep.some(k => { let p = m; while (p) { if (p === k) return true; p = p.parent; } })) return;
    const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(inv.clone().multiply(m.matrixWorld));
    for (const k of Object.keys(geo.attributes)) if (!["position", "normal", "uv"].includes(k)) geo.deleteAttribute(k);
    const key = m.material.uuid + (m.castShadow ? "s" : "");
    if (!by.has(key)) by.set(key, { m: m.material, cast: m.castShadow, geos: [], old: [] });
    by.get(key).geos.push(geo); by.get(key).old.push(m);
  });
  for (const { m, cast, geos, old } of by.values()) {
    old.forEach(o => o.parent.remove(o));
    const mesh = new THREE.Mesh(mergeGeometries(geos), m);
    mesh.castShadow = cast; mesh.receiveShadow = true; g.add(mesh);
  }
  return g;
}
// many copies of one shape in a single draw call. list: [{p: [x, y, z], s: scale or [sx, sy, sz], ry, c: colour}]
function instances(parent, geo, m, list) {
  const im = new THREE.InstancedMesh(geo, m, list.length), o = new THREE.Object3D(), col = new THREE.Color();
  list.forEach((it, k) => {
    o.position.set(...it.p); o.rotation.set(0, it.ry || 0, 0);
    Array.isArray(it.s) ? o.scale.set(...it.s) : o.scale.setScalar(it.s ?? 1);
    o.updateMatrix(); im.setMatrixAt(k, o.matrix);
    if (it.c) im.setColorAt(k, col.set(it.c));
  });
  im.castShadow = im.receiveShadow = true; parent.add(im); return im;
}
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// a small tiling ground texture: a base colour with specks, and optional tile lines
function ground(base, specks, repeat, tiles = 0) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d"); x.fillStyle = base; x.fillRect(0, 0, 128, 128);
  for (let k = 0; k < 420; k++) { x.fillStyle = specks[k % specks.length]; const s = 1 + rnd() * 3; x.fillRect(rnd() * 128, rnd() * 128, s, s); }
  if (tiles) { x.fillStyle = specks[0]; for (let k = 0; k < 128; k += 128 / tiles) { x.fillRect(k, 0, 2, 128); x.fillRect(0, k, 128, 2); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  return t;
}
const WOOD = mat("#7a5638"), DARKWOOD = mat("#553a26"), IRON = mat("#3d3f45"), STONE = mat("#8d8a86");
const LAMP = live("#ffd98a", { emissive: "#ffd98a" }), WINDOW = live("#ffcf70", { emissive: "#ffcf70" });     // these two brighten at night
const flags = [];                                                        // cloth that sways
const ROBOT_MATS = [];                                                   // robot bodies and shells, which glow a little at night to stay readable

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(LIGHTS.afternoon.sky);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -200, 400);
  const home = V(-8.6, -4), target = home.clone();
  const placeCamera = () => { camera.position.copy(target).add(V(60, 60, 60)); camera.lookAt(target); };
  placeCamera();

  const hemi = new THREE.HemisphereLight("#ffffff", "#8aa070", 1.5);
  const sun = new THREE.DirectionalLight("#fffaf0", 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 160 });
  sun.shadow.bias = -0.0005;
  scene.add(hemi, sun);

  // ---- terrain: grass, a rocky strip for the dungeons, gravel at the mine, a tiled plaza, dirt paths, a river ----
  const flat = (mesh, x, z, y = 0.02) => { add(scene, mesh, x, y, z).castShadow = false; return mesh; };
  add(scene, box(62, 2, 62, mat("#ffffff", { map: ground("#a5cc82", ["#98c274", "#b4d992", "#8fba6c"], 16) }), 0.6), -2, -1, -2);
  const strip = mat("#ffffff", { map: ground("#aaa08e", ["#8f8676", "#bcb2a0", "#7c7466"], 12) });
  flat(box(11.5, 0.1, 58, strip, 0.04), -26.2, -2); flat(box(58, 0.1, 11.5, strip, 0.04), -2, -26.2);
  flat(cyl(7, 7, 0.1, mat("#ffffff", { map: ground("#b3a58d", ["#8f836f", "#c9bca3", "#7a6f5e"], 5) }), 40), -23, 17.5, 0.03);
  flat(cyl(6.6, 6.6, 0.1, mat("#ffffff", { map: ground("#e4d6b8", ["#cbbb98", "#efe3c8", "#d6c7a6"], 4, 4) }), 48), 3, 3, 0.04);
  for (const [x, z, r] of [[14, 14, 5], [-4, -10, 6], [-12, -4, 4], [14, 22, 4], [-4, 22, 5], [24, 18, 4]])     // darker meadow patches
    flat(cyl(r, r, 0.04, mat("#86b663", { transparent: true, opacity: 0.4 }), 28), x, z, 0.01);
  const dirt = ground("#d9c08c", ["#c9ad76", "#e6d3a3", "#b89a66"], 1), paths = [];
  const path = (a, b, w = 1.8) => {
    const pa = V(...a), pb = V(...b), len = pa.distanceTo(pb), t = dirt.clone();
    t.needsUpdate = true; t.repeat.set(1, len / 3);
    const m = flat(new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, len), mat("#ffffff", { map: t })), 0, 0);
    m.position.copy(pa).add(pb).multiplyScalar(0.5).setY(0.03);
    m.lookAt(pb.x, 0.03, pb.z);
    paths.push([pa, pb]);
  };
  path([3, 3], [-4.5, 12]); path([3, 3], [12, -4.5]); path([3, 3], [7, 18.4]); path([3, 3], [18.4, 7]);
  path([3, 3], [-19.5, 3.5]); path([3, 3], [3.5, -19.5]); path([-19.5, -20], [-19.5, 17], 1.5); path([-20, -19.5], [18.8, -19.5], 1.5);
  path([23.2, -19.5], [27, -19.5], 1.5);

  const waterTex = ground("#4f9fd6", ["#6db6e6", "#3f8cc4", "#86c6ee"], 1);
  const water = live("#ffffff", { map: waterTex, emissive: "#1d5f96", emissiveIntensity: 0.25 }), bank = mat("#cdbb8e");
  RIVER.forEach((a, k) => {
    flat(cyl(2.3, 2.3, 0.06, bank, 20), a[0], a[1], 0.02); flat(cyl(1.7, 1.7, 0.06, water, 20), a[0], a[1], 0.05);
    const b = RIVER[k + 1]; if (!b) return;
    const pa = V(...a), pb = V(...b), len = pa.distanceTo(pb);
    for (const [w, m, y] of [[4.6, bank, 0.02], [3.4, water, 0.05]]) {
      const s = flat(new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, len), m), 0, 0);
      s.position.copy(pa).add(pb).multiplyScalar(0.5).setY(y); s.lookAt(pb.x, y, pb.z);
    }
  });
  flat(cyl(4.2, 4.2, 0.06, bank, 28), 21, -15, 0.02); flat(cyl(3.6, 3.6, 0.06, water, 28), 21, -15, 0.05);     // a pond at the bend
  const bridge = new THREE.Group(); bridge.position.set(21, 0, -19.5); scene.add(bridge);                    // the bridge on the east road
  add(bridge, box(5, 0.25, 2.2, WOOD, 0.05), 0, 0.3, 0);
  for (const z of [-1, 1]) {
    add(bridge, box(5, 0.14, 0.14, DARKWOOD), 0, 1.1, z);
    for (const x of [-2.3, 0, 2.3]) add(bridge, box(0.2, 1, 0.2, DARKWOOD), x, 0.7, z);
  }
  bake(bridge);

  // ---- the places ----
  const builders = { market: makeMarket, forge: makeForge, temple: makeTemple, mine: makeMine };
  const built = {};
  for (const [k, pl] of Object.entries(PLACES)) {
    const g = k.startsWith("dg") ? makeDungeon(k === "dg4") : builders[k]();
    g.position.copy(V(...pl.p));
    if (pl.f) g.rotation.y = Math.atan2(pl.f[0], pl.f[1]);
    scene.add(g); built[k] = g;
  }
  CAMPS.forEach((c, t) => { const g = makeCamp(TEAM_COLORS[t]); g.position.copy(V(...c.p)); g.rotation.y = c.rot; scene.add(g); });

  // where an agent stands at a place: two rows of five in front of it, one row per team
  function spot(place, agent) {
    const col = agent.i % 5 - 2;
    if (place === "home") {
      const c = CAMPS[agent.team];
      return V(c.p[0] + c.along[0] * col * 2, c.p[1] + c.along[1] * col * 2);
    }
    const { p, f, d } = PLACES[place];
    if (!f) { const a = (agent.i / 10) * Math.PI * 2 + 0.3; return V(p[0] + Math.cos(a) * 5, p[1] + Math.sin(a) * 5); }
    const q = d + agent.team * SPACING;
    return V(p[0] + f[0] * q - f[1] * col * SPACING, p[1] + f[1] * q + f[0] * col * SPACING);
  }
  const mouth = place => { const { p, f } = PLACES[place]; return V(p[0] + f[0] * 2, p[1] + f[1] * 2); };
  const anchors = {};
  for (const [k, pl] of Object.entries(PLACES)) anchors[k] = V(pl.p[0], pl.p[1], pl.top);

  // ---- decoration. Robots walk in straight lines between the places, so everything here keeps clear of those lines. ----
  const hubs = [...Object.entries(PLACES).map(([k, pl]) => V(pl.p[0] + (pl.f?.[0] || 0) * ((pl.d || 0) + 1), pl.p[1] + (pl.f?.[1] || 0) * ((pl.d || 0) + 1))), ...CAMPS.map(c => V(...c.p))];
  const lanes = []; hubs.forEach((a, i) => hubs.slice(i + 1).forEach(b => lanes.push([a, b])));
  const river = RIVER.slice(1).map((b, k) => [V(...RIVER[k]), V(...b)]);
  const seg = new THREE.Line3(), near = new THREE.Vector3();
  const off = (p, lines) => Math.min(...lines.map(([a, b]) => seg.set(a, b).closestPointToPoint(p, true, near).distanceTo(p)));
  const clear = (p, lane = 2.6) => !Object.values(PLACES).some(pl => V(...pl.p).distanceTo(p) < 7) && !hubs.some(h => h.distanceTo(p) < 6.5)
    && off(p, lanes) > lane && off(p, paths) > 1.8 && off(p, river) > 3.2 && V(21, -15).distanceTo(p) > 5;

  // a tree must not stand between the camera and a queue or a camp: not within 9 in front of one and 8 to either side (more for a camp)
  const hides = p => hubs.some((h, k) => { const camp = k >= hubs.length - 2, a = (p.x - h.x + p.z - h.z) * D, side = Math.abs(p.x - h.x - p.z + h.z) * D; return a > 0 && a < (camp ? 15 : 9) && side < (camp ? 11 : 8); });
  const trunks = [], crowns = [], tops = [], rocks = [], flowers = [], greens = ["#6fae5a", "#7fbe68", "#62a052", "#8cc474"];
  for (let c = 0; c < 110; c++) {                                          // trees in clusters
    const centre = V(-31 + rnd() * 59, -31 + rnd() * 59), n = 2 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) {
      const p = centre.clone().add(V((rnd() - 0.5) * 5, (rnd() - 0.5) * 5)), s = 0.9 + rnd() * 0.8;
      if (Math.abs(p.x + 2) > 30 || Math.abs(p.z + 2) > 30 || !clear(p) || hides(p)) continue;
      trunks.push({ p: [p.x, 0.45 * s, p.z], s });
      crowns.push({ p: [p.x, 1.35 * s, p.z], s, c: greens[Math.floor(rnd() * 4)] });
      tops.push({ p: [p.x + 0.25 * s, 1.95 * s, p.z + 0.1 * s], s: s * 0.66, c: greens[Math.floor(rnd() * 4)] });
    }
  }
  for (let k = 0; k < 120; k++) {                                         // loose rocks and flowers
    const p = V(-31 + rnd() * 59, -31 + rnd() * 59);
    if (!clear(p, 1.4)) continue;
    if (k % 3 === 0) rocks.push({ p: [p.x, 0.15, p.z], s: [0.5 + rnd() * 0.6, 0.3 + rnd() * 0.3, 0.5 + rnd() * 0.5], ry: rnd() * 3 });
    else for (let j = 0; j < 4; j++) flowers.push({ p: [p.x + rnd() * 1.4, 0.12, p.z + rnd() * 1.4], s: 0.8 + rnd() * 0.6, c: ["#f2e36b", "#f4f1e8", "#e88fb0", "#c9a2f2"][k % 4] });
  }
  for (let k = 0; k < 14; k++) rocks.push({ p: [-23 + (rnd() - 0.5) * 12, 0.2, 17.5 + (rnd() - 0.5) * 12], s: [0.5 + rnd(), 0.4 + rnd() * 0.5, 0.5 + rnd()], ry: rnd() * 3 });
  instances(scene, new THREE.CylinderGeometry(0.16, 0.22, 0.9, 8), WOOD, trunks);
  instances(scene, new THREE.SphereGeometry(0.8, 12, 10), mat("#ffffff"), crowns);
  instances(scene, new THREE.SphereGeometry(0.8, 12, 10), mat("#ffffff"), tops);
  instances(scene, new THREE.DodecahedronGeometry(0.6, 0), mat("#9a958c"), rocks.filter(r => clear(V(r.p[0], r.p[2]), 1.4)));
  instances(scene, new THREE.SphereGeometry(0.11, 6, 5), mat("#ffffff"), flowers).castShadow = false;

  // cliffs behind the dungeons, along the two far edges
  const cliffs = [];
  for (let k = 0; k < 30; k++) for (const far of [0, 1]) {
    const along = -32 + k * 2 + rnd(), h = 3.5 + rnd() * 4.5 + (k < 6 ? 3 : 0), back = -31.6 - rnd() * 1.2;
    cliffs.push({ p: far ? [along, h * 0.3, back] : [back, h * 0.3, along], s: [2 + rnd(), h, 2 + rnd()], ry: rnd() * 3, c: ["#7d7468", "#8a8073", "#6f675c"][k % 3] });
  }
  instances(scene, new THREE.DodecahedronGeometry(1, 0), mat("#ffffff", { flatShading: true }), cliffs);

  // lamp posts beside the paths, each with a pool of light for the night
  const lamps = [[0.5, 9.5], [8.5, -1], [-6, 5.4], [5.4, -6], [-12, 1.6], [1.6, -12], [8.4, 12], [12, 8.4], [-17.8, -9], [-9, -17.8], [-17.8, 10], [16, -17.8], [-1, 0], [7, 6.2]]
    .map(([x, z]) => V(x, z)).filter(p => off(p, lanes) > 1.1);
  instances(scene, new THREE.CylinderGeometry(0.07, 0.1, 3, 6), IRON, lamps.map(p => ({ p: [p.x, 1.5, p.z] })));
  instances(scene, new THREE.SphereGeometry(0.26, 10, 8), LAMP, lamps.map(p => ({ p: [p.x, 3.1, p.z] }))).castShadow = false;
  const poolM = new THREE.MeshBasicMaterial({ color: "#ffd98a", transparent: true, opacity: 0, depthWrite: false });
  const pools = instances(scene, new THREE.CircleGeometry(3.2, 24).rotateX(-Math.PI / 2), poolM, lamps.map(p => ({ p: [p.x, 0.09, p.z] })));
  pools.castShadow = pools.receiveShadow = false;

  // fences: a paddock across the bridge, and a rail along the east road
  const posts = [], rails = [];
  const fence = (a, b) => {
    const pa = V(...a), pb = V(...b), n = Math.round(pa.distanceTo(pb) / 1.6);
    for (let k = 0; k <= n; k++) { const p = pa.clone().lerp(pb, k / n); posts.push({ p: [p.x, 0.45, p.z] }); }
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    for (const y of [0.4, 0.75]) rails.push({ p: [mid.x, y, mid.z], s: [pa.distanceTo(pb), 1, 1], ry: -Math.atan2(pb.z - pa.z, pb.x - pa.x) });
  };
  fence([24, -22.5], [27.5, -22.5]); fence([27.5, -22.5], [27.5, -27.5]); fence([24, -27.5], [27.5, -27.5]); fence([24, -27.5], [24, -22.5]);
  fence([6, -21], [17, -21]);
  instances(scene, new THREE.BoxGeometry(0.18, 0.9, 0.18), WOOD, posts);
  instances(scene, new THREE.BoxGeometry(1, 0.1, 0.08), WOOD, rails);
  for (const [x, z] of [[25, -24], [26.3, -24.6], [25.2, -26], [26.4, -26.2]]) add(scene, cyl(0.55, 0.55, 0.7, mat("#e2c96a"), 12), x, 0.35, z).rotation.z = Math.PI / 2;   // hay bales

  // gift parcels that fly from giver to receiver, and the ring under the selected robot
  const parcels = [0, 1, 2, 3, 4, 5].map(() => {
    const g = new THREE.Group();
    add(g, box(0.55, 0.45, 0.55, mat("#f6f1e7"), 0.08));
    add(g, box(0.58, 0.47, 0.14, mat("#6941c6"), 0.03));
    add(g, box(0.14, 0.47, 0.58, mat("#6941c6"), 0.03));
    g.scale.setScalar(1.4); g.visible = false; scene.add(g); return g;
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.09, 8, 32), glow("#ffffff", 0.9));
  ring.rotation.x = Math.PI / 2; ring.visible = false; scene.add(ring);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const a = w / h, s = Math.max(44, 66 / a) / 2;      // fit the whole board at any shape
    Object.assign(camera, { left: -s * a, right: s * a, top: s, bottom: -s });
    camera.updateProjectionMatrix();
  }
  function pan(dx, dy) {          // drag in pixels
    const k = (camera.top - camera.bottom) / canvas.clientHeight / camera.zoom;
    target.addScaledVector(V(1, -1).normalize(), -dx * k).addScaledVector(V(-1, -1).normalize(), dy * k * Math.sqrt(3));
    placeCamera();
  }
  function zoom(f) {              // f > 1 zooms in; 0 resets the view
    if (!f) { target.copy(home); placeCamera(); }
    camera.zoom = f ? Math.max(0.7, Math.min(5, camera.zoom * f)) : 1;
    camera.updateProjectionMatrix();
  }

  // ---- light and moving parts. part: morning, afternoon or evening. rate: how fast the light follows (per second). ----
  const col = new THREE.Color(), pos = new THREE.Vector3();
  let night = -1, tick = 0;
  renderer.shadowMap.autoUpdate = false;                // shadows are redrawn every second frame, which halves their cost
  function animate(s, dt, { part, rate, forging, offering, dungeonGlow }) {
    const L = LIGHTS[part] || LIGHTS.afternoon, k = night < 0 ? 1 : 1 - Math.exp(-dt * rate);
    renderer.shadowMap.needsUpdate = tick++ % 2 === 0;
    night = night < 0 ? L.night : night + (L.night - night) * k;
    scene.background.lerp(col.set(L.sky), k);
    sun.color.lerp(col.set(L.sun), k); sun.intensity += (L.sunI - sun.intensity) * k;
    sun.position.lerp(pos.set(...L.pos), k);
    hemi.intensity += (L.hemi - hemi.intensity) * k; hemi.color.lerp(col.set(L.hemiSky), k); hemi.groundColor.lerp(col.set(L.hemiGround), k);
    LAMP.emissiveIntensity = 0.1 + night * 2.4; WINDOW.emissiveIntensity = 0.05 + night * 1.8; poolM.opacity = night * 0.3;
    waterTex.offset.y = -s * 0.12; water.emissiveIntensity = 0.2 + Math.sin(s * 1.7) * 0.08 + night * 0.25;
    flags.forEach((f, i) => { f.rotation.y = Math.sin(s * 2.2 + i) * 0.22; });
    ROBOT_MATS.forEach((m, i) => { m.emissiveIntensity = i % 2 ? night * 0.55 : 0.18 + night * 0.6; });     // even: team colour, odd: shell

    const fg = built.forge.userData, tp = built.temple.userData;
    fg.light.intensity = forging ? 9 + Math.sin(s * 23) * 3 : night * 4;
    fg.fire.emissiveIntensity = forging ? 1.7 + Math.sin(s * 19) * 0.5 : 0.5 + night * 0.6;
    fg.smoke.forEach((m, i) => {
      const u = (s * (forging ? 0.45 : 0.18) + i / fg.smoke.length) % 1;
      m.position.set(1.9 + Math.sin(u * 5 + i) * 0.3, 7.2 + u * 3.4, -1.9);
      m.scale.setScalar(0.5 + u * 0.9); m.material.opacity = 0.55 * (1 - u);
    });
    tp.orb.material.emissiveIntensity = offering ? 1.8 + Math.sin(s * 4) * 0.4 : 0.3 + night * 0.6;
    tp.flames.forEach((m, i) => { m.scale.set(1, 0.85 + Math.sin(s * 11 + i * 2) * 0.22, 1); });
    tp.light.intensity = night * 14;
    for (let i = 0; i < 5; i++) {
      const m = built["dg" + i].userData.glowM, g = dungeonGlow["dg" + i];
      m.emissive.set(g === "cat" ? "#ff2a1a" : "#6a3cff");
      m.emissiveIntensity = g ? 1.4 + Math.sin(s * 6) * 0.5 : 0.15 + night * 0.25;
    }
  }
  // show the mouth that suits a dungeon's tier
  const setDungeon = (place, tier) => {
    const st = built[place].userData.styles; if (!st) return;
    const want = tier <= 2 ? "low" : tier <= 5 ? "mid" : "high";
    for (const [k, g] of Object.entries(st)) g.visible = k === want;
  };
  resize();
  return { renderer, scene, camera, resize, pan, zoom, spot, mouth, anchors, built, parcels, ring, animate, setDungeon };
}

// ---- buildings (front faces +z) ---------------------------------------------------------------------------------

// a cloth that hangs from its top edge and sways
function banner(parent, w, h, m, x, y, z) {
  const pivot = new THREE.Group(); pivot.position.set(x, y, z); parent.add(pivot); flags.push(pivot);
  add(pivot, box(w, h, 0.06, m, 0.02), 0, -h / 2, 0);
  return pivot;
}

function makeForge() {
  const g = new THREE.Group(), roof = mat("#7a3f2b"), dark = mat("#4b4542");
  add(g, box(6.4, 3.2, 4.8, STONE, 0.2), 0, 1.6, -0.8);                                  // stone walls
  for (const x of [-3.1, 3.1]) for (const z of [-3.1, 1.5]) add(g, box(0.4, 3.5, 0.4, DARKWOOD), x, 1.75, z);   // corner posts
  add(g, box(6.7, 0.35, 0.4, DARKWOOD), 0, 3.3, 1.5);
  add(g, prism(7.6, 2.5, 5.8, roof), 0, 3.2, -0.8);                                      // gable roof, ridge front to back
  add(g, box(0.35, 0.35, 6, DARKWOOD), 0, 5.6, -0.8);
  add(g, box(1.3, 4.6, 1.3, dark, 0.1), 1.9, 4.6, -1.9);                                 // chimney
  add(g, box(1.6, 0.35, 1.6, STONE, 0.08), 1.9, 6.9, -1.9);
  const smoke = [0, 1, 2, 3].map(() => {
    const m = ball(0.5, new THREE.MeshLambertMaterial({ color: "#d8d4cc", transparent: true, opacity: 0.5 }));
    m.castShadow = false; g.add(m); return m;
  });
  add(g, box(2.8, 2.1, 0.3, mat("#1e1917")), -0.9, 1.05, 1.5);                           // the hearth opening and its fire
  const fire = live("#ff7a1a", { emissive: "#ff7a1a", emissiveIntensity: 0.5 });
  add(g, box(2.1, 1.1, 0.2, fire, 0.1), -0.9, 0.75, 1.62).castShadow = false;
  add(g, box(0.2, 1, 1.2, WINDOW), 3.16, 1.9, -0.8).castShadow = false;                  // a side window
  add(g, box(3.4, 0.14, 2.6, roof), 1.4, 2.95, 2.9).rotation.x = 0.22;                   // lean-to over the anvil
  for (const x of [-0.2, 3]) add(g, cyl(0.1, 0.1, 2.6, DARKWOOD, 8), x, 1.3, 4);
  add(g, cyl(0.45, 0.5, 0.6, WOOD), 1.5, 0.3, 3);                                        // anvil on a stump
  add(g, box(0.5, 0.25, 0.34, IRON), 1.5, 0.72, 3);
  add(g, box(1.1, 0.26, 0.44, IRON), 1.5, 0.96, 3);
  add(g, cone(0.16, 0.5, IRON, 8), 2.25, 0.96, 3).rotation.z = -Math.PI / 2;
  add(g, cyl(0.5, 0.42, 1, WOOD), -2.7, 0.5, 2.6);                                       // quench barrel
  for (const y of [0.25, 0.75]) add(g, new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.04, 6, 20), IRON), -2.7, y, 2.6).rotation.x = Math.PI / 2;
  add(g, cyl(0.42, 0.42, 0.04, mat("#4aa3d8")), -2.7, 1, 2.6);
  for (const [x, z, r] of [[3.9, 0.6, 0.45], [4.3, 1.2, 0.35], [3.7, 1.4, 0.3]]) add(g, rock(r, mat("#26221f"), 0), x, r * 0.6, z);   // coal
  for (const [x, z] of [[-4, -0.5], [-4.1, 0.5], [-4, 0]]) add(g, cyl(0.2, 0.2, 2.2, WOOD, 8), x, 0.2 + (z === 0 ? 0.36 : 0), z * 0.8 - 1).rotation.x = Math.PI / 2;   // logs
  const light = new THREE.PointLight("#ff8a2a", 0, 10);
  light.position.set(-0.9, 1.4, 3); g.add(light);
  g.userData = { light, fire, smoke };
  return bake(g);
}

function makeTemple() {
  const g = new THREE.Group(), white = mat("#f3efe6"), shade = mat("#ddd5c3"), gold = mat("#e2b440");
  [[8.4, 7.4], [7.6, 6.6], [6.8, 5.8]].forEach(([w, d], k) => add(g, box(w, 0.36, d, k ? white : shade, 0.06), 0, 0.18 + k * 0.36, -0.6));   // steps
  add(g, box(3.8, 2.9, 3, shade, 0.08), 0, 2.5, -1.2);                                   // the inner room
  add(g, box(1.2, 2.1, 0.2, WINDOW), 0, 2.1, 0.32).castShadow = false;
  const column = (x, z) => {
    add(g, box(0.72, 0.2, 0.72, white), x, 1.18, z);
    add(g, cyl(0.26, 0.3, 3.1, white, 12), x, 2.8, z);
    add(g, box(0.76, 0.22, 0.76, white), x, 4.44, z);
  };
  for (const x of [-2.7, -0.9, 0.9, 2.7]) { column(x, 1.7); column(x, -2.9); }
  for (const x of [-2.7, 2.7]) column(x, -0.6);
  add(g, box(6.8, 0.45, 5.9, white, 0.06), 0, 4.78, -0.6);
  add(g, prism(7.2, 1.7, 6.3, gold), 0, 5, -0.6);                                        // pediment, gable to the front
  add(g, ball(0.28, gold), 0, 6.9, 2.5);
  add(g, cyl(0.3, 0.4, 0.9, white, 10), 0, 1.5, 1.1);                                    // the offering orb on its stand
  const orb = add(g, ball(0.42, live("#ffe9a0", { emissive: "#ffcc44", emissiveIntensity: 0.3 })), 0, 2.3, 1.1);
  const flames = [-2.6, 2.6].map(x => {                                                  // two braziers at the foot of the steps
    add(g, cyl(0.1, 0.16, 1.1, IRON, 8), x, 0.55, 4.1);
    add(g, cyl(0.5, 0.22, 0.4, IRON, 12), x, 1.25, 4.1);
    const f = add(g, cone(0.3, 0.9, glow("#ff9a2a", 1.8), 8), x, 1.8, 4.1); f.castShadow = false; return f;
  });
  const light = new THREE.PointLight("#ffa040", 0, 12);
  light.position.set(0, 2.4, 4.4); g.add(light);
  g.userData = { orb, flames, light };
  return bake(g, flames);
}

function makeMarket() {
  const g = new THREE.Group(), cloth = ["#d9534a", "#2f8f6b", "#e9b949", "#5aa0e0"], cream = mat("#f6f1e7"), crate = mat("#b98a5a");
  cloth.forEach((c, k) => {
    const s = new THREE.Group(), a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    add(s, box(2.4, 0.9, 1.1, WOOD, 0.06), 0, 0.45, 0);                                  // counter
    for (const x of [-1.1, 1.1]) for (const z of [-0.5, 0.5]) add(s, cyl(0.06, 0.06, 2.4, DARKWOOD, 6), x, 1.2, z);
    const awn = new THREE.Group(); awn.position.set(0, 2.5, 0.1); awn.rotation.x = 0.3; s.add(awn);
    for (let i = 0; i < 6; i++) add(awn, box(0.44, 0.1, 1.7, i % 2 ? cream : mat(c), 0.03), -1.1 + i * 0.44, 0, 0);   // striped awning
    for (let i = 0; i < 3; i++) add(s, ball(0.17, mat(cloth[(k + i + 1) % 4])), -0.7 + i * 0.36, 1.02, 0.15);       // goods
    add(s, box(0.5, 0.4, 0.5, crate), 0.7, 1.1, -0.1);
    add(s, box(0.6, 0.6, 0.6, crate), 1.7, 0.3, 0.3).rotation.y = 0.4;                                             // a crate and a barrel beside it
    add(s, cyl(0.3, 0.26, 0.7, WOOD, 10), -1.7, 0.35, 0.2);
    add(s, ball(0.13, LAMP), 1.1, 2.2, 0.55).castShadow = false;                                                    // a lantern
    s.position.set(Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5);
    s.rotation.y = -a - Math.PI / 2;
    g.add(s);
  });
  add(g, cyl(0.9, 1, 0.7, STONE, 16), 0, 0.35, 0);                                        // the well in the middle
  add(g, cyl(0.7, 0.7, 0.06, mat("#4aa3d8"), 16), 0, 0.68, 0);
  for (const x of [-0.8, 0.8]) add(g, cyl(0.07, 0.07, 2.2, DARKWOOD, 6), x, 1.4, 0);
  add(g, prism(2.3, 0.8, 1.5, mat("#7a3f2b")), 0, 2.5, 0);
  add(g, ball(0.2, mat("#e9b949")), 0, 3.45, 0);
  return bake(g);
}

function makeMine() {
  const g = new THREE.Group(), stone = mat("#9b8f7d"), dark = mat("#1b1614");
  add(g, rock(3.4, stone), 0, 1, -1.2).scale.set(1.25, 0.85, 0.9);                        // the hill
  add(g, rock(2.1, mat("#8a7f6e")), -2.8, 0.5, -0.3).scale.set(1, 0.8, 0.9);
  add(g, rock(1.6, stone, 0), 2.9, 0.3, 0.2).scale.y = 0.7;
  add(g, box(2.1, 2.3, 0.4, dark), 0, 1.15, 1.7);                                         // the shaft, with its timber frame
  for (const x of [-1.2, 1.2]) add(g, box(0.34, 2.7, 0.4, WOOD), x, 1.35, 2);
  add(g, box(3.1, 0.34, 0.44, WOOD), 0, 2.75, 2);
  for (const s of [-1, 1]) add(g, box(0.2, 1.3, 0.2, DARKWOOD), s * 0.75, 2.2, 2.05).rotation.z = s * 0.9;
  for (const x of [-0.5, 0.5]) add(g, box(0.09, 0.07, 3.6, IRON, 0.02), x, 0.1, 3.6);     // rails and sleepers
  for (let k = 0; k < 6; k++) add(g, box(1.5, 0.06, 0.22, DARKWOOD, 0.02), 0, 0.04, 2.1 + k * 0.62);
  add(g, box(1.2, 0.65, 1.6, WOOD, 0.08), 0, 0.72, 3.9);                                  // the cart and its load
  for (const x of [-0.55, 0.55]) for (const z of [3.4, 4.4]) add(g, cyl(0.24, 0.24, 0.12, IRON, 12), x, 0.3, z).rotation.z = Math.PI / 2;
  for (const [x, z, c] of [[-0.25, 3.6, "#e8b923"], [0.25, 3.9, "#4f9d4f"], [-0.1, 4.25, "#7a5ac8"], [0.3, 4.3, "#c77b4a"]]) add(g, rock(0.3, mat(c), 0), x, 1.15, z);
  add(g, cyl(0.07, 0.07, 2.4, DARKWOOD, 6), 2.2, 1.2, 2.6);                               // a lantern post
  add(g, ball(0.2, LAMP), 2.2, 2.5, 2.6).castShadow = false;
  for (const [x, z, c] of [[-2.6, 2.6, "#8f9aa8"], [-3.1, 3.1, "#c77b4a"], [-2.4, 3.3, "#8f9aa8"]]) add(g, rock(0.4, mat(c), 0), x, 0.25, z);   // ore heaps
  const pick = new THREE.Group(); pick.position.set(-1.9, 0.9, 2.5); pick.rotation.z = 0.5; g.add(pick);
  add(pick, cyl(0.05, 0.05, 1.7, WOOD, 6)); add(pick, box(1, 0.12, 0.12, IRON, 0.03), 0, 0.8, 0);
  return bake(g);
}

// One dungeon entrance. The four normal ones carry three mouths (low, mid and high tier) and show the one that fits.
function makeDungeon(boss) {
  const g = new THREE.Group(), s = boss ? 1.35 : 1, stone = mat(boss ? "#5f4f63" : "#857a6d"), dark = mat("#140f12");
  add(g, rock(3 * s, stone), 0, 1.1 * s, -1.2).scale.set(1.15, 0.85, 0.9);
  add(g, rock(1.6 * s, stone, 0), -2.9 * s, 0.4, -0.2).scale.y = 0.7;
  add(g, cyl(1.15 * s, 1.15 * s, 0.8, dark, 24), 0, 0, 1.25 * s).rotation.x = Math.PI / 2;
  const glowM = live("#3a2a55", { emissive: "#6a3cff", emissiveIntensity: 0.15 });
  add(g, new THREE.Mesh(new THREE.CircleGeometry(0.98 * s, 24, 0, Math.PI), glowM), 0, 0.02, 1.67 * s).castShadow = false;
  const torch = (p, x, z) => {
    add(p, cyl(0.07, 0.07, 1.4, DARKWOOD, 6), x, 0.7, z);
    add(p, ball(0.17, glow("#ffb347", 1.5)), x, 1.5, z).castShadow = false;
  };
  if (boss) {
    for (const x of [-1, 1]) {
      add(g, cone(0.5, 2.6, mat("#e9e2d0"), 8), x * 2.2, 4.2, 0.6).rotation.z = -x * 0.7;                          // horns
      add(g, ball(0.28, glow("#ff3b2a", 1.8)), x * 0.75, 3.2, 1.75).castShadow = false;                           // eyes
      add(g, box(0.7, 3.6, 0.7, mat("#3b3140"), 0.06), x * 2.1, 1.8, 2.3);                                        // gate pillars
      add(g, cone(0.4, 0.8, mat("#3b3140"), 4), x * 2.1, 4, 2.3);
      banner(g, 0.5, 1.6, mat("#b3261e"), x * 2.1, 3.3, 2.7);
      torch(g, x * 3.2, 3);
    }
    for (let k = -2; k <= 2; k++) add(g, cone(0.16, 0.6, mat("#e9e2d0"), 6), k * 0.5, 2.25 - Math.abs(k) * 0.12, 1.95).rotation.x = Math.PI;   // teeth
    g.userData = { glowM };
    return bake(g, flags);
  }
  const low = new THREE.Group(), mid = new THREE.Group(), high = new THREE.Group();
  for (const x of [-1.25, 1.25]) {                                                        // low: a timber-framed cave
    add(low, box(0.3, 2.3, 0.3, WOOD), x, 1.15, 1.75);
    torch(low, x * 1.7, 2.2);
  }
  add(low, box(3, 0.3, 0.34, WOOD), 0, 2.4, 1.75);
  add(low, box(0.9, 0.5, 0.06, mat("#d9c9a0")), 0, 2.9, 1.8);
  for (const x of [-1.5, 1.5]) {                                                          // mid: a cut-stone gate with banners
    add(mid, box(0.8, 3.2, 0.8, mat("#a39a8c"), 0.06), x, 1.6, 1.9);
    add(mid, box(1, 0.3, 1, mat("#c9c0b0"), 0.05), x, 3.3, 1.9);
    banner(mid, 0.5, 1.4, mat("#0c6a78"), x, 2.9, 2.33);
    add(mid, cyl(0.4, 0.2, 0.3, IRON, 10), x * 1.7, 0.9, 2.6);
    add(mid, cyl(0.08, 0.12, 0.8, IRON, 8), x * 1.7, 0.4, 2.6);
    add(mid, cone(0.24, 0.6, glow("#ff9a2a", 1.8), 8), x * 1.7, 1.3, 2.6).castShadow = false;
  }
  add(mid, box(4, 0.5, 0.9, mat("#a39a8c"), 0.06), 0, 3.7, 1.9);
  add(mid, prism(4.4, 0.8, 1, mat("#857a6d")), 0, 3.95, 1.9);
  const crystal = glow("#7fe3ff", 0.9);                                                   // high: crystal spires and a lit ring
  for (const [x, z, h, tilt] of [[-1.9, 1.6, 3.2, 0.25], [1.9, 1.6, 3.6, -0.2], [-2.8, 0.6, 2.2, 0.4], [2.9, 0.4, 2.6, -0.4], [0.4, -0.6, 2.4, 0]])
    add(high, cone(0.5, h, crystal, 5), x, h / 2 + (z < 0 ? 2.6 : 0), z).rotation.z = tilt;
  add(high, new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.14, 8, 28, Math.PI), glow("#c08bff", 1.6)), 0, 0, 1.75).castShadow = false;
  for (const part of [low, mid, high]) bake(part, flags);
  bake(g, [low, mid, high]);
  g.add(low, mid, high); mid.visible = high.visible = false;
  g.userData = { glowM, styles: { low, mid, high } };
  return g;
}

// A team camp: five charging pads in a row along x on packed earth, a tent, a flag, and a gate with fences on the
// far side (local -z), where the path from the plaza comes in.
function makeCamp(color) {
  const g = new THREE.Group(), team = mat(color);
  add(g, box(12, 0.08, 3.6, mat("#ffffff", { map: ground("#e3d3ad", ["#d2c095", "#efe2c2", "#c4b184"], 3) }), 0.03), 0, 0.03, 0).castShadow = false;
  for (let k = -2; k <= 2; k++) {
    add(g, cyl(0.7, 0.75, 0.14, mat("#d8d2c4"), 24), k * 2, 0.1, 0);
    add(g, new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.06, 8, 28), team), k * 2, 0.18, 0).rotation.x = Math.PI / 2;
  }
  add(g, cyl(0.07, 0.07, 3.8, WOOD, 8), 6.6, 1.9, 0);                                     // flag
  banner(g, 1.5, 0.9, team, 7.35, 3.75, 0);
  add(g, box(2.2, 1.1, 2, mat("#f6f1e7"), 0.08), -7.4, 0.55, 0);                          // tent
  add(g, prism(2.6, 1.1, 2.3, team), -7.4, 1.1, 0);
  add(g, box(0.5, 0.5, 0.06, WINDOW), -7.4, 0.6, 1.02).castShadow = false;
  for (const x of [-1.5, 1.5]) add(g, box(0.36, 3.2, 0.36, DARKWOOD), x, 1.6, -2.6);      // gate
  add(g, box(3.8, 0.34, 0.4, DARKWOOD), 0, 3.1, -2.6);
  banner(g, 1.6, 0.9, team, 0, 2.9, -2.6);
  for (const s of [-1, 1]) {                                                              // fences either side of it
    for (let k = 0; k < 4; k++) add(g, box(0.18, 0.9, 0.18, WOOD), s * (2.4 + k * 1.2), 0.45, -2.6);
    for (const y of [0.4, 0.75]) add(g, box(3.8, 0.1, 0.08, WOOD), s * 4.2, y, -2.6);
    add(g, box(0.6, 0.6, 0.6, mat("#b98a5a")), s * 6.6, 0.3, -2.4);
  }
  return bake(g, flags);
}

// ---- robots: a round toy body in the team colour, a big head with a visor, and big mitten hands ---------------------

function badgeTexture(text, color) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d");
  x.fillStyle = "#fffdf8"; x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill();
  x.strokeStyle = color; x.lineWidth = 8; x.stroke();
  x.fillStyle = "#1c2230"; x.textAlign = "center"; x.textBaseline = "middle";
  x.font = "800 84px system-ui, sans-serif"; x.fillText(text, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function makeRobot(teamColor, badge) {
  const g = new THREE.Group(), team = mat(teamColor, { emissive: teamColor, emissiveIntensity: 0.18 });
  const shell = mat("#f4f5f7", { emissive: "#c9d2e6", emissiveIntensity: 0 }), dark = mat("#262b36"), joint = mat("#9aa1ad");
  for (const m of [team, shell]) if (!ROBOT_MATS.includes(m)) ROBOT_MATS.push(m);
  const hip = new THREE.Group(); g.add(hip);
  add(hip, new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 18), team), 0, 0.72, 0).scale.set(1, 0.92, 0.9);
  const plate = add(hip, new THREE.Mesh(new THREE.CircleGeometry(0.2, 24),
    new THREE.MeshLambertMaterial({ map: badgeTexture(badge, teamColor) })), 0, 0.76, 0.445);
  plate.castShadow = false; plate.rotation.x = -0.12;
  const head = new THREE.Group(); head.position.y = 1.42; hip.add(head);
  add(head, box(0.98, 0.7, 0.74, shell, 0.3), 0, 0, 0);
  add(head, box(0.76, 0.4, 0.1, dark, 0.07), 0, -0.01, 0.34);
  const eyeM = glow("#8ff3ff", 1.3);
  for (const x of [-0.17, 0.17]) add(head, ball(0.085, eyeM), x, 0.0, 0.39).scale.set(1, 1.35, 0.5);
  add(head, cyl(0.03, 0.03, 0.26, joint, 6), 0, 0.46, 0);
  add(head, ball(0.1, glow(teamColor, 0.9)), 0, 0.63, 0);
  for (const x of [-0.5, 0.5]) add(head, cyl(0.11, 0.11, 0.07, team), x, 0, 0).rotation.z = Math.PI / 2;
  const arm = side => {
    const p = new THREE.Group(); p.position.set(side * 0.55, 0.98, 0); hip.add(p);
    add(p, new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.2, 4, 8), joint), side * 0.03, -0.16, 0);
    add(p, ball(0.3, shell), side * 0.08, -0.5, 0.03).scale.set(0.95, 1.05, 0.82);        // the mitten
    add(p, ball(0.13, shell), -side * 0.14, -0.4, 0.17);                                   // its thumb
    add(p, new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 20), team), side * 0.06, -0.27, 0.02).rotation.x = Math.PI / 2;
    return p;
  };
  const leg = side => {
    const p = new THREE.Group(); p.position.set(side * 0.22, 0.36, 0); g.add(p);
    add(p, cyl(0.1, 0.11, 0.2, joint, 10), 0, -0.1, 0);
    add(p, box(0.3, 0.16, 0.42, dark, 0.07), 0, -0.27, 0.05);
    return p;
  };
  const r = { group: g, hip, head, armL: arm(-1), armR: arm(1), legL: leg(-1), legR: leg(1) };
  g.traverse(m => { if (m.isMesh) m.castShadow = m.geometry.type === "SphereGeometry" ? m.geometry.parameters.radius >= 0.3 : m.geometry.type === "RoundedBoxGeometry"; });
  g.scale.setScalar(1.15);
  return r;
}

// pose a robot. mode: walk, forge, mine, temple, market, cheer, sad or idle. s: time in seconds
export function poseRobot(r, mode, s, phase) {
  const w = Math.sin(s * 9 + phase);
  r.legL.rotation.x = r.legR.rotation.x = 0;
  r.armL.rotation.set(0, 0, 0); r.armR.rotation.set(0, 0, 0);
  r.hip.position.y = 0; r.hip.rotation.x = 0; r.head.rotation.set(0, 0, 0);
  if (mode === "walk") {
    r.legL.rotation.x = w * 0.6; r.legR.rotation.x = -w * 0.6;
    r.armL.rotation.x = -w * 0.7; r.armR.rotation.x = w * 0.7;
    r.hip.position.y = Math.abs(Math.cos(s * 9 + phase)) * 0.06;
  } else if (mode === "forge" || mode === "mine") {
    const hit = Math.max(0, Math.sin(s * 8 + phase)) * 1.3;
    r.armR.rotation.x = -1.7 + hit; r.armL.rotation.x = mode === "mine" ? -1.7 + hit : -0.6;
    r.head.rotation.x = 0.15;
  } else if (mode === "temple") {
    const k = 0.5 + 0.5 * Math.sin(s * 2 + phase);
    r.armL.rotation.z = -2.2 - k * 0.3; r.armR.rotation.z = 2.2 + k * 0.3;
    r.head.rotation.x = -0.25;
  } else if (mode === "market") {
    r.armR.rotation.z = 2.4 + Math.sin(s * 7 + phase) * 0.35;
    r.hip.position.y = Math.abs(Math.sin(s * 3 + phase)) * 0.03;
  } else if (mode === "cheer") {
    r.armL.rotation.z = -2.6; r.armR.rotation.z = 2.6;
    r.hip.position.y = Math.abs(Math.sin(s * 7 + phase)) * 0.3;
  } else if (mode === "sad") {
    r.hip.rotation.x = 0.22; r.head.rotation.x = 0.45;
    r.armL.rotation.x = r.armR.rotation.x = 0.25;
  } else {
    r.hip.position.y = Math.sin(s * 2 + phase) * 0.02;
    r.head.rotation.y = Math.sin(s * 0.7 + phase) * 0.3;
  }
}
