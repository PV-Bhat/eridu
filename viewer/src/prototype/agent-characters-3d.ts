/**
 * District governors. All dimensions are metres, +Z is the front of the figure.
 * The rig is shared by the plaza and the seated pose. Opaque, indexed parts
 * remain compatible with the scene's instancing and multi-draw actor batches.
 */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { getAgentColorIdentity, getAgentOutfit, type AgentOutfit } from "./agent-palette";
import { computeSleepProgress01, deriveAgentSeatState } from "./stage/agent-tokens";
import { SeatStateCode, type SeatTextureStore } from "./stage/seat-texture";
import type { AgentDistrictData, ResearchDayFrame, StageMode } from "./types";

export interface DistrictPlazaAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface AgentCharacters3DSystem {
  group: Group;
  sync(
    frame: ResearchDayFrame,
    plazaAnchors: ReadonlyMap<string, DistrictPlazaAnchor>,
    selectedSeat: string | null,
  ): void;
  setVisible(visible: boolean): void;
  setLodAltitude(altitude: number, renderDistMult?: number): void;
  setStageProminence(
    uStage: number,
    cameraDistance?: number,
    viewportHeightPx?: number,
    fovDeg?: number,
  ): void;
  setPresentationMode(mode: StageMode, machineEraActive?: boolean): void;
  syncSeatTexture(seatTexture: SeatTextureStore): void;
  animate(elapsedSec: number, dt: number, paused?: boolean): void;
  getPawnPositions(): Map<string, { x: number; y: number; z: number }>;
  dispose(): void;
}

const HEIGHT = 1.88;
const HIP = 0.96;
const DAIS = 0.08;
const TAU = 2 * Math.PI;
const SIDES = [-1, 1] as const;
type Point = [number, number, number];
type Ring = [y: number, xRadius: number, zRadius: number, zCenter?: number, foldDepth?: number];

function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function seatHash(seat: string) {
  let hash = 2166136261;
  for (let i = 0; i < seat.length; i++) hash = Math.imul(hash ^ seat.charCodeAt(i), 16777619);
  return hash >>> 0;
}

// Wrap the seam by index so normals are continuous around the head, limbs and folds.
function surface(columns: number, rows: number, point: (u: number, v: number) => Point, wrap = false) {
  const positions: number[] = [];
  const indices: number[] = [];
  const stride = wrap ? columns : columns + 1;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < stride; i++) {
      positions.push(...point(i / columns, j / rows));
      if (j === rows || i === columns) continue;
      const a = j * stride + i;
      const b = j * stride + (i + 1) % stride;
      indices.push(a, b, a + stride, b, b + stride, a + stride);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function form(rings: Ring[], segments = 12, folds = 7) {
  return surface(segments, rings.length - 1, (u, v) => {
    const [y, w, d, z = 0, depth = 0] = rings[Math.round(v * (rings.length - 1))]!;
    const a = u * TAU;
    const flute = depth * (Math.cos(a * folds + y * 1.6) + 0.32 * Math.sin(a * (folds - 2)));
    return [Math.sin(a) * (w + flute), y, z + Math.cos(a) * (d + flute)];
  }, true);
}

function oval(x: number, y: number, z: number, w: number, h: number, d: number, segments = 10) {
  return new SphereGeometry(1, segments, Math.max(4, Math.floor(segments * 0.65)))
    .scale(w, h, d).translate(x, y, z);
}

function block(x: number, y: number, z: number, w: number, h: number, d: number) {
  return new BoxGeometry(w, h, d).translate(x, y, z);
}

function rod(from: Point, to: Point, radius: number, tip = radius, sides = 8) {
  const a = new Vector3(...from);
  const axis = new Vector3(...to).sub(a);
  const middle = a.addScaledVector(axis, 0.5);
  return new CylinderGeometry(tip, radius, axis.length(), sides)
    .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize()))
    .translate(middle.x, middle.y, middle.z);
}

// Collapse fixed details of a single finish at build time. All inputs are owned
// temporaries. Only the resulting indexed position/normal meshes reach the GPU.
function join(...pieces: BufferGeometry[]) {
  for (const piece of pieces) piece.deleteAttribute("uv");
  const merged = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  if (!merged) throw new Error("Incompatible governor geometry");
  return merged;
}

// Draw each fold between a broad loop at the hip and the gathered shoulder.
// The narrow woven hem and the main cloth share the exact same edge samples.
function sashPoint(u: number, t: number, side: number, drop: number): Point {
  const belly = Math.sin(Math.PI * u);
  const x = -0.198 + 0.4 * u - 0.1 * t * u + 0.023 * (1 - t) * belly;
  const y = 0.086 + 0.411 * u + (0.238 - 0.175 * u) * t - belly * (drop + 0.086 * (1 - t));
  const gather = Math.cos(t * TAU * 3.6 + u * 2.45) * (0.008 + 0.005 * belly);
  const z = 0.076 + 0.094 * belly + 0.055 * u + 0.026 * (1 - t) * belly + gather
    + (side < 0 ? 0.036 * belly + 0.009 : 0);
  return [side * x, y, z];
}

function drape(start: number, end: number, side: number, drop: number) {
  const rows = start === 0 ? 3 : 12;
  return join(
    surface(24, rows, (u, v) => sashPoint(u, start + (end - start) * v, side, drop)),
    // Continue the very same folds over the clavicle and into the back.
    surface(10, rows, (u, v) => {
      const t = start + (end - start) * v;
      const [x, y, z] = sashPoint(1, t, side, drop);
      const a = u * Math.PI;
      const ridge = 0.643 - y + 0.007 * Math.cos(t * TAU * 3.6 + 2.45);
      return [x + side * 0.012 * Math.sin(a), y + ridge * Math.sin(a), z * Math.cos(a)];
    }),
  );
}

function togaLoop() {
  return surface(28, 12, (u, t) => {
    const a = (u - 0.5) * 2.91;
    const gather = Math.cos(t * TAU * 2.5 + u * 1.7);
    const depth = 0.208 + 0.024 * (1 - t) + 0.017 * gather;
    return [
      Math.sin(a) * (0.217 + 0.012 * gather),
      0.079 + 0.093 * t + 0.053 * Math.sin(a) - (0.404 - 0.228 * t) * Math.cos(a),
      depth * Math.cos(a) + 0.014,
    ];
  });
}

function cloak(start: number, end: number) {
  return surface(26, Math.max(1, Math.round(7 * (end - start))), (u, v) => {
    const t = start + (end - start) * (1 - v);
    const edge = 2 * u - 1;
    const flute = Math.cos(6 * TAU * u + 0.65 * t);
    return [
      edge * (0.203 + t * 0.114),
      -t * (1.14 - 0.083 * edge * edge + 0.013 * flute) - 0.025 * edge * edge,
      0.065 * edge * edge - 0.061 * Math.sin(t * Math.PI) - t * 0.194 + flute * (0.011 + 0.017 * t),
    ];
  });
}

function skirt(hem: number, height: number, seated: boolean, bottom: number, top: number) {
  // The seated tunic follows the front of the knees, then turns back across the lap.
  const rings: Ring[] = seated ? [
    [hem + 0.28, 0.239, 0.152, 0.417, 0.012],
    [hem + 0.31, 0.238, 0.152, 0.417, 0.012],
    [-0.044, 0.237, 0.182, 0.417, 0.012],
    [0.052, 0.235, 0.31, 0.287, 0.011],
    [0.108, 0.23, 0.336, 0.163, 0.008],
    [0.139, 0.196, 0.167, 0.011, 0.006],
    [height, 0.166, 0.127, 0, 0.004],
  ] : [
    [hem, 0.265, 0.254, 0, 0.018],
    [hem + 0.032, 0.264, 0.252, 0, 0.018],
    [hem + 0.068, 0.262, 0.246, 0, 0.017],
    [-0.172, 0.236, 0.195, 0, 0.012],
    [-0.051, 0.207, 0.157, 0, 0.009],
    [0.06, 0.192, 0.143, 0, 0.007],
    [height, 0.166, 0.127, 0, 0.004],
  ];
  const fabric = form(rings.slice(bottom, top + 1), 36, 9);
  if (!seated) {
    // Deeper forward pleats leave room for knee flexion at mid-stride.
    const vertices = fabric.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      const relief = ease((-vertices.getY(i) - 0.14) / 0.19);
      vertices.setZ(i, vertices.getZ(i) + Math.max(0, vertices.getZ(i)) * relief * 0.16);
    }
    fabric.computeVertexNormals();
  }
  return fabric;
}

function crownLeaves() {
  const leaves: BufferGeometry[] = [];
  for (const side of SIDES) {
    for (let i = 0; i < 10; i++) {
      const a = side * (0.095 + i * 0.303);
      const leaf = oval(0, 0, 0, 0.031, 0.011, 0.005, 6)
        .rotateZ(-side * (i % 2 ? 0.24 : 0.60)).rotateY(a);
      leaves.push(leaf.translate(0.107 * Math.sin(a), 0.204 + Math.cos(a) * 0.027, 0.119 * Math.cos(a) - 0.006));
    }
  }
  return join(...leaves);
}

function locks() {
  const curls: BufferGeometry[] = [];
  for (let i = 0; i < 19; i++) {
    const a = i * TAU / 19;
    const fore = Math.cos(a);
    const y = 0.157 + 0.066 * fore + 0.009 * Math.cos(5 * a);
    curls.push(oval(0, 0, 0, 0.024, 0.034, 0.015, 7)
      .rotateZ(0.46 + 0.23 * Math.cos(3 * a)).rotateY(a)
      .translate(0.094 * Math.sin(a), y, 0.102 * fore - 0.008));
  }
  return join(...curls);
}

function crest(inner: number, outer: number, width: number) {
  // A fan of horsehair swept along the helmet's sagittal ridge.
  return surface(22, 3, (u, v) => {
    const angle = -1.28 + 2.19 * u;
    const r = v === 0 || v === 1 ? inner : outer + 0.004 * Math.cos(11 * TAU * u);
    return [width * (v < 0.5 ? -1 : 1), 0.159 + r * Math.cos(angle), -0.02 + r * Math.sin(angle)];
  });
}

function mosaic() {
  const tesserae: BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    // Eight lozenges between two octagonal fillets, laid flush with the stone.
    tesserae.push(surface(1, 1, (u, v) => [
      (u + v - 1) * 0.082, 0.0806, 0.375 + (u - v) * 0.127,
    ]).rotateY(i * Math.PI / 4));
  }
  return join(...tesserae);
}

// At 10–42 projected pixels the same rig carries simpler silhouettes.
// These are separate static meshes: the scene batches by geometry identity.
const CANOPY_LIFT = 0.38;
function distantShapes() {
  const roof: BufferGeometry[] = [];
  const columns: BufferGeometry[] = [];
  for (const side of SIDES) {
    roof.push(block(0, 0, 0, 1.014, 0.081, 1.65).rotateZ(-side * 0.315).translate(side * 0.475, 2.1 + CANOPY_LIFT, 0));
    columns.push(block(0, 1.875 + CANOPY_LIFT, side * 0.61, 1.73, 0.137, 0.17));
    for (const z of [-0.61, 0.61]) {
      columns.push(rod([side * 0.73, 0, z], [side * 0.73, 1.826 + CANOPY_LIFT, z], 0.088, 0.071, 7));
    }
  }
  return {
    portico: join(...columns, block(0, 0.416, -0.162, 1.03, 0.086, 0.5),
      block(0, 0.606, -0.399, 0.96, 0.447, 0.114),
      ...SIDES.map(s => block(s * 0.321, 0.195, -0.154, 0.158, 0.39, 0.369))),
    gable: join(...roof),
    face: oval(0, 0.147, 0.002, 0.094, 0.121, 0.102, 8),
    crop: oval(0, 0.211, -0.008, 0.103, 0.067, 0.115, 8),
    shoe: oval(0, -0.058, 0.055, 0.073, 0.046, 0.152, 8),
    arm: rod([0, -0.354, 0], [0, 0.027, 0], 0.038, 0.056, 7),
    leg: rod([0, -0.462, 0], [0, 0.027, 0], 0.048, 0.072, 7),
    sleeveFar: rod([0, -0.205, 0], [0, 0.051, 0], 0.091, 0.082),
    chest: form([[0.08, 0.189, 0.134], [0.456, 0.229, 0.146], [0.55, 0.231, 0.126],
      [0.601, 0.092, 0.09]], 10),
    plate: form([[0.096, 0.201, 0.163], [0.475, 0.243, 0.189], [0.572, 0.195, 0.133]], 10),
    wrap: surface(8, 2, (u, t) => sashPoint(u, t, 1, 0.13)),
    shawl: surface(8, 2, (u, t) => sashPoint(u, t, -1, 0.064)),
    capeFar: surface(6, 3, (u, v) => [
      (u - 0.5) * (0.63 - 0.22 * v), (v - 1) * 1.14, (v - 1) * 0.188 - 0.055 * Math.sin(v * Math.PI),
    ]),
  };
}

function baldachin() {
  const stone: BufferGeometry[] = [];
  const mouldings: BufferGeometry[] = [];
  const tiles: BufferGeometry[] = [];
  const metal: BufferGeometry[] = [];
  const slope = Math.atan2(0.31, 0.95);
  for (const x of [-0.73, 0.73]) {
    for (const z of [-0.61, 0.61]) {
      stone.push(
        block(x, 0.072, z, 0.226, 0.144, 0.226),
        form([[0.16, 0.079, 0.079, 0, 0.005], [0.63, 0.076, 0.076, 0, 0.005],
          [1.71 + CANOPY_LIFT, 0.061, 0.061, 0, 0.005]], 24, 12).translate(x, 0, z),
        block(x, 1.797 + CANOPY_LIFT, z, 0.207, 0.058, 0.207),
      );
      mouldings.push(
        form([[0.134, 0.11, 0.11], [0.165, 0.099, 0.099], [0.19, 0.083, 0.083],
          [0.21, 0.081, 0.081]], 12).translate(x, 0, z),
        form([[1.667, 0.072, 0.072], [1.693, 0.081, 0.081], [1.71, 0.077, 0.077],
          [1.776, 0.107, 0.107]], 12).translate(x, CANOPY_LIFT, z),
      );
    }
    stone.push(block(x, 1.875 + CANOPY_LIFT, 0, 0.145, 0.105, 1.28));
  }
  for (const side of SIDES) {
    const z = side * 0.61;
    stone.push(block(0, 1.875 + CANOPY_LIFT, z, 1.66, 0.105, 0.16));
    mouldings.push(block(0, 1.926 + CANOPY_LIFT, z, 1.748, 0.042, 0.211));
    for (let i = -7; i <= 7; i++) {
      mouldings.push(block(i * 0.111, 1.894 + CANOPY_LIFT, z + side * 0.089, 0.05, 0.032, 0.04));
    }
    // Shallow pitched roof with three overlapping courses and curved cover tiles.
    for (let i = 0; i < 3; i++) {
      const x = (i + 0.5) * 0.316;
      tiles.push(block(0, 0, 0, 0.347, 0.055, 1.644).rotateZ(-side * slope)
        .translate(side * x, 2.252 - x * 0.326, 0));
    }
    for (let i = -6; i <= 6; i++) {
      tiles.push(rod([0, 2.282, i * 0.133], [side * 0.962, 1.968, i * 0.133], 0.021, 0.027, 7));
    }
    // The triangular tympanum closes the gap between the eaves and ridge.
    stone.push(surface(1, 1, (u, t) => [
      (u - 0.5) * 1.77 * (1 - t), 1.919 + CANOPY_LIFT + 0.298 * t, side * 0.676,
    ]));
    // Travertine exedra with a curved seat slab, two consoles and a low back.
    stone.push(block(side * 0.515, 0.631, 0.065, 0.082, 0.363, 0.038),
      block(side * 0.282, 0.417, 0.065, 0.55, 0.086, 0.043));
    mouldings.push(block(side * 0.523, 0.824, 0.065, 0.104, 0.045, 0.044));
    stone.push(block(side * 0.305, 0.209, -0.162, 0.121, 0.38, 0.361));
    mouldings.push(block(side * 0.305, 0.045, -0.162, 0.187, 0.09, 0.419));
    const x = side * 0.54;
    metal.push(rod([x, 1.71, 0.60], [x, 1.847, 0.60], 0.008),
      rod([x, 1.679, 0.60], [x, 1.729, 0.60], 0.074, 0.019),
      rod([x, 1.558, 0.60], [x, 1.585, 0.60], 0.044, 0.065));
  }
  tiles.push(rod([0, 2.274, -0.847], [0, 2.274, 0.847], 0.05, 0.05, 12));
  function arc(radius: number, inner: number, low: number, high: number) {
    return surface(18, 4, (u, v) => {
      const a = (u - 0.5) * Math.PI;
      const r = v === 0 || v >= 0.75 ? inner : radius;
      return [r * Math.sin(a), v >= 0.5 && v < 1 ? high : low, 0.065 - r * Math.cos(a)];
    });
  }
  stone.push(arc(0.558, 0.015, 0.376, 0.461), arc(0.556, 0.483, 0.45, 0.809));
  mouldings.push(arc(0.574, 0.472, 0.804, 0.848), arc(0.568, 0.021, 0.363, 0.394));
  return {
    travertine: join(...stone),
    cornice: join(...mouldings),
    roof: join(...tiles).translate(0, CANOPY_LIFT, 0),
    lamps: join(...metal).translate(0, CANOPY_LIFT, 0),
    glass: join(...SIDES.map(side => rod([side * 0.54, 1.584, 0.60], [side * 0.54, 1.68, 0.60], 0.043, 0.051))).translate(0, CANOPY_LIFT, 0),
  };
}

function breastplate() {
  // Continuous hammered relief: two pectorals, shallow linea alba and
  // paired abdominal planes. The ridges taper into the curved side panels.
  const plate = surface(36, 22, (u, t) => {
    const a = u * TAU;
    const chest = Math.exp(-(((t - 0.73) / 0.29) ** 2));
    const x = Math.sin(a) * (0.201 + 0.041 * chest - 0.014 * Math.sin(Math.PI * t));
    const y = 0.103 + 0.463 * t;
    const lateral = Math.abs(x);
    const pectoral = Math.exp(-(((lateral - 0.09) / 0.083) ** 2 + ((y - 0.442) / 0.061) ** 2));
    const abdomen = Math.exp(-(((lateral - 0.046) / 0.05) ** 2 + ((y - 0.297) / 0.112) ** 2));
    const relief = 0.044 * pectoral + 0.021 * abdomen * (1 + 0.26 * Math.cos(72 * (y - 0.271)));
    const z = Math.cos(a) * (0.158 + 0.009 * chest + (Math.cos(a) > 0 ? relief : 0));
    return [x, y, z];
  }, true);
  return join(plate, ...SIDES.map(s => oval(s * 0.217, 0.545, -0.002, 0.097, 0.057, 0.115)));
}

function sculptures() {
  const medallion = (r: number, y: number, z: number) =>
    rod([0, y, z], [0, y, z + 0.012], r, r * 0.94, 14);
  const goldGrain: BufferGeometry[] = [];
  for (const side of SIDES) {
    for (let i = 0; i < 4; i++) {
      goldGrain.push(oval(0, 0, 0, 0.006, 0.012, 0.005, 6)
        .rotateZ(-side * 0.6).translate(side * 0.007, 0.345 + i * 0.014, 0.157));
    }
  }
  const helmet = join(
    form([[0.16, 0.111, 0.127], [0.207, 0.111, 0.124], [0.249, 0.094, 0.106],
      [0.278, 0.058, 0.07], [0.291, 0.002, 0.003]], 18),
    oval(0, 0.169, -0.084, 0.118, 0.014, 0.094),
    ...SIDES.map(s => block(0, 0, 0, 0.017, 0.106, 0.069).rotateX(-0.31)
      .translate(s * 0.09, 0.107, 0.053)),
  );
  const sandalBands: BufferGeometry[] = [];
  for (const s of SIDES) {
    sandalBands.push(rod([s * 0.052, -0.498, 0.132], [-s * 0.043, -0.453, 0.032], 0.009, 0.011, 5),
      rod([s * 0.048, -0.419, 0.032], [-s * 0.043, -0.365, 0.047], 0.008, 0.008, 5));
  }
  const lappets: BufferGeometry[] = [];
  for (let i = 0; i < 18; i++) {
    lappets.push(block(0, -0.002, 0.208, 0.059, 0.253, 0.017)
      .rotateX(-0.19).rotateY(i * TAU / 18).scale(1.05, 1, 0.86));
  }
  const pleats = (hem: number, seated: boolean, band: boolean) =>
    skirt(hem, 0.174, seated, band ? 0 : 1, band ? 1 : 6);
  const shapes = {
    ...baldachin(),
    ...distantShapes(),
    steps: join(new CylinderGeometry(0.653, 0.68, 0.034, 8).translate(0, 0.017, 0),
      new CylinderGeometry(0.613, 0.634, 0.046, 8).translate(0, 0.057, 0)),
    edging: join(form([[0.033, 0.639, 0.639], [0.046, 0.634, 0.634]], 8),
      form([[0.0808, 0.537, 0.537], [0.0808, 0.561, 0.561]], 8),
      form([[0.0808, 0.208, 0.208], [0.0808, 0.219, 0.219]], 8)),
    mosaic: mosaic(),
    // Tailored neck, clavicle line, shoulder slope and belted waist.
    neck: form([[0.52, 0.126, 0.095], [0.595, 0.079, 0.081], [0.649, 0.065, 0.069],
      [0.7, 0.067, 0.066, 0.009]]),
    tunic: form([[0.079, 0.183, 0.148, 0, 0.009], [0.166, 0.165, 0.127, 0, 0.005],
      [0.20, 0.18, 0.141, 0, 0.01], [0.306, 0.184, 0.137, 0, 0.008],
      [0.454, 0.221, 0.145, 0, 0.006], [0.526, 0.239, 0.128, 0, 0.006],
      [0.567, 0.201, 0.112], [0.597, 0.091, 0.09]], 26),
    collar: form([[0.57, 0.194, 0.117], [0.581, 0.16, 0.113], [0.605, 0.071, 0.074]], 20),
    belt: form([[0.117, 0.196, 0.156], [0.165, 0.191, 0.151]], 18),
    buckle: block(0, 0.138, 0.157, 0.069, 0.036, 0.012),
    fibula: medallion(0.037, 0.521, 0.149).translate(0.147, 0, 0),
    pin: medallion(0.019, 0.521, 0.161).translate(0.147, 0, 0),
    toga: pleats(-0.705, false, false), togaBorder: pleats(-0.705, false, true),
    tunicSkirt: pleats(-0.432, false, false), tunicBorder: pleats(-0.432, false, true),
    lap: pleats(-0.662, true, false), lapBorder: pleats(-0.662, true, true),
    sinus: togaLoop(),
    fold: drape(0.18, 1, 1, 0.13), selvage: drape(0, 0.18, 1, 0.13),
    mantle: drape(0.18, 1, -1, 0.064), braid: drape(0, 0.18, -1, 0.064),
    brocade: join(...Array.from({ length: 11 }, (_, i) => {
      const [x, y, z] = sashPoint(0.074 + i * 0.077, 0.27, -1, 0.064);
      return block(0, 0, 0, 0.019, 0.019, 0.009).rotateZ(Math.PI / 4).translate(x, y, z + 0.006);
    })),
    clavi: join(...SIDES.map(s => surface(3, 10, (u, t) => {
      const y = 0.17 + t * 0.40;
      return [s * (0.068 + t * 0.059 + u * 0.024), y, 0.135 - 0.045 * t ** 5];
    }))),
    cape: cloak(0, 0.955), capeBorder: cloak(0.955, 1),
    cuirass: breastplate(),
    lappets: join(...lappets),
    gorget: join(form([[0.167, 0.204, 0.166], [0.188, 0.204, 0.166]], 18), medallion(0.03, 0.494, 0.181)),
    // Smooth brow, high cheekbones, recessed orbits, undercut jaw and chin.
    head: join(form([[0.028, 0.029, 0.036, 0.044], [0.04, 0.053, 0.064, 0.027],
      [0.069, 0.075, 0.077, 0.013], [0.103, 0.082, 0.092, 0.001],
      [0.129, 0.09, 0.098, -0.005], [0.152, 0.089, 0.095, -0.006],
      [0.167, 0.09, 0.103, -0.005], [0.201, 0.09, 0.102, -0.008],
      [0.237, 0.067, 0.076, -0.011], [0.255, 0.029, 0.042, -0.011],
      [0.26, 0.001, 0.001]], 18),
      form([[0.101, 0.013, 0.013, 0.098], [0.11, 0.018, 0.02, 0.103],
        [0.121, 0.012, 0.017, 0.102], [0.17, 0.009, 0.008, 0.091]], 9),
      ...SIDES.flatMap(s => [
        oval(s * 0.09, 0.124, -0.007, 0.016, 0.029, 0.019, 8),
        oval(s * 0.035, 0.161, 0.079, 0.035, 0.012, 0.014, 8),
      ])),
    hair: surface(20, 7, (u, v) => {
      const a = u * TAU;
      const t = (1 - v) * (1.66 - 0.71 * Math.cos(a));
      return [0.106 * Math.sin(t) * Math.sin(a), 0.157 + 0.118 * Math.cos(t),
        -0.01 + 0.121 * Math.sin(t) * Math.cos(a)];
    }, true),
    locks: locks(),
    lips: oval(0, 0.078, 0.091, 0.022, 0.0032, 0.004, 8),
    brows: join(...SIDES.map(s => oval(0, 0, 0, 0.026, 0.005, 0.005, 8)
      .rotateZ(-s * 0.12).rotateY(s * 0.38).translate(s * 0.036, 0.163, 0.09))),
    eyes: join(...SIDES.map(s => oval(0, 0, 0, 0.0065, 0.0061, 0.0048, 8)
      .rotateY(s * 0.38).translate(s * 0.035, 0, 0.087))),
    sclera: join(...SIDES.map(s => oval(0, 0, 0, 0.014, 0.005, 0.005, 8)
      .rotateY(s * 0.38).translate(s * 0.035, 0, 0.084))),
    lids: join(...SIDES.map(s => oval(0, 0, 0, 0.016, 0.002, 0.004, 8)
      .rotateY(s * 0.38).translate(s * 0.035, 0, 0.086))),
    beard: surface(18, 5, (u, t) => {
      const a = (u - 0.5) * 3.64;
      const jaw = Math.abs(Math.sin(a));
      const y = 0.024 + 0.028 * jaw ** 2 + t * (0.041 + 0.037 * jaw ** 4);
      return [(0.067 + t * 0.019) * Math.sin(a), y, (0.079 + t * 0.007) * Math.cos(a) + 0.011];
    }),
    leaves: crownLeaves(),
    grapes: join(...SIDES.flatMap(s => [0, 1, 2].map(i =>
      oval(s * (0.099 + 0.012 * (i % 2)), 0.2 - 0.014 * i, 0.038, 0.012, 0.013, 0.013, 6)))),
    helmet, crestBase: crest(0.123, 0.157, 0.017), plume: crest(0.15, 0.236, 0.026),
    browBand: join(form([[0.172, 0.115, 0.135], [0.19, 0.114, 0.13]], 18),
      medallion(0.018, 0.199, 0.124)),
    // The sandal sole is exactly 0.53 m below the knee. The ankle stays
    // inside the leather counter throughout the forward roll of the foot.
    thigh: form([[-0.483, 0.042, 0.049], [-0.431, 0.073, 0.073], [-0.31, 0.08, 0.089],
      [-0.12, 0.096, 0.101], [0.026, 0.083, 0.089]], 10),
    // Under an ankle-length toga only the lower shin is exposed.
    shin: form([[-0.47, 0.041, 0.042], [-0.359, 0.046, 0.05],
      [-0.186, 0.069, 0.076, -0.013], [-0.1, 0.069, 0.072, -0.008]], 10),
    calf: join(form([[-0.47, 0.041, 0.042], [-0.359, 0.046, 0.05],
      [-0.186, 0.069, 0.076, -0.013], [-0.119, 0.07, 0.074, -0.009],
      [-0.042, 0.06, 0.059], [0.012, 0.067, 0.069]], 10),

      oval(0, -0.006, 0.017, 0.069, 0.065, 0.065, 8)),
    foot: join(oval(0, -0.047, 0.041, 0.063, 0.05, 0.119),
      ...Array.from({ length: 5 }, (_, i) =>
        oval(-0.043 + 0.021 * i, -0.069, 0.179 - i * 0.004, 0.014, 0.016, 0.026, 6))),
    sandals: join(new CylinderGeometry(1, 1, 0.027, 12).scale(0.071, 1, 0.148).translate(0, -0.5165, 0.058),
      form([[-0.488, 0.056, 0.058], [-0.433, 0.055, 0.053], [-0.417, 0.057, 0.054]], 10),
      form([[-0.377, 0.052, 0.057], [-0.356, 0.053, 0.057]], 10),
      oval(0, -0.488, 0.145, 0.062, 0.029, 0.018, 8), ...sandalBands).translate(0, 0.43, 0),
    sleeve: form([[-0.203, 0.088, 0.091, 0, 0.005], [-0.148, 0.084, 0.087, 0, 0.005],
      [-0.09, 0.086, 0.094, 0, 0.004],
      [0.003, 0.081, 0.09], [0.043, 0.061, 0.065], [0.062, 0.001, 0.001]], 14, 5),
    cuff: form([[-0.218, 0.053, 0.053], [-0.218, 0.09, 0.092, 0, 0.005], [-0.201, 0.09, 0.093, 0, 0.005]], 14, 5),
    upperArm: form([[-0.339, 0.038, 0.037], [-0.293, 0.056, 0.059], [-0.176, 0.066, 0.071]], 10),
    forearm: join(form([[-0.276, 0.033, 0.036], [-0.225, 0.037, 0.042], [-0.103, 0.052, 0.057],
      [-0.064, 0.055, 0.059], [0.008, 0.05, 0.051]], 10), oval(0, 0, 0, 0.053, 0.054, 0.054, 8)),
    hand: join(oval(0, -0.295, 0, 0.044, 0.061, 0.042),
      ...Array.from({ length: 4 }, (_, i) =>
        oval(0, -0.276 - i * 0.018, 0.025, 0.041 - i * 0.002, 0.012, 0.024, 6))),
    restingHand: join(oval(0, -0.293, 0, 0.031, 0.055, 0.045),
      ...Array.from({ length: 4 }, (_, i) =>
        rod([0, -0.32, 0.03 - 0.019 * i], [0.009, -0.392 + 0.009 * Math.abs(i - 1), 0.033 - i * 0.021],
          0.011, 0.008, 6))),
    thumb: oval(0, -0.282, 0.024, 0.018, 0.035, 0.021, 7),
    // Hand props are modelled about the grip. Upright tools have a separate
    // wrist transform so the staff and the cup stay level through elbow flexion.
    scipio: join(rod([0, -0.919, 0], [0, 0.57, 0], 0.016, 0.022, 10),
      oval(0, 0.621, 0, 0.043, 0.062, 0.043)),
    finial: join(rod([0, 0.532, 0], [0, 0.58, 0], 0.03, 0.043),
      rod([0, -0.922, 0], [0, -0.856, 0], 0.018, 0.02), oval(0, 0.68, 0, 0.018, 0.019, 0.018)),
    roll: join(rod([0, -0.127, 0], [0, 0.238, 0], 0.034, 0.034, 14),
      rod([0.026, -0.12, 0.011], [0.026, 0.23, 0.011], 0.014, 0.014, 8),
      rod([0, 0.238, 0], [0, 0.242, 0], 0.023, 0.024)),
    ribbon: join(rod([0, 0.079, 0], [0, 0.112, 0], 0.041, 0.041, 12),
      medallion(0.032, 0.096, 0.034),
      block(0.008, 0.061, 0.039, 0.017, 0.063, 0.009).rotateZ(-0.2)),
    signet: medallion(0.016, 0.096, 0.046),
    diptych: join(...SIDES.map(s => block(s * 0.081, 0.057, 0, 0.158, 0.227, 0.018).rotateY(-s * 0.31)),
      rod([0, -0.049, 0], [0, 0.163, 0], 0.011)),
    wax: join(...SIDES.map(s => block(s * 0.081, 0.057, 0.011, 0.134, 0.198, 0.007).rotateY(-s * 0.31))),
    stylus: rod([0, -0.074, 0], [0, 0.153, 0], 0.002, 0.008),
    compass: join(...SIDES.map(s => rod([s * 0.113, -0.158, 0], [0, 0.095, 0], 0.004, 0.015)),
      medallion(0.026, 0.095, -0.006), rod([-0.067, -0.046, 0], [0.067, -0.046, 0], 0.007)),
    cup: form([[-0.064, 0.051, 0.051], [-0.051, 0.05, 0.05], [-0.041, 0.017, 0.017],
      [0.038, 0.017, 0.017], [0.055, 0.061, 0.061], [0.083, 0.081, 0.081],
      [0.119, 0.084, 0.084], [0.139, 0.077, 0.077], [0.14, 0.069, 0.069],
      [0.113, 0.069, 0.069]], 16),
    wine: new CylinderGeometry(0.07, 0.07, 0.006, 16).translate(0, 0.12, 0),
    astrolabe: join(new TorusGeometry(0.109, 0.011, 6, 24),
      new TorusGeometry(0.071, 0.005, 5, 18).translate(0.009, 0.027, 0),
      new TorusGeometry(0.023, 0.006, 5, 10).translate(0, 0.13, 0),
      rod([-0.097, -0.049, 0], [0.097, 0.049, 0], 0.007),
      rod([0, -0.103, 0], [0, 0.108, 0], 0.005), medallion(0.017, 0, -0.006)).translate(0, -0.131, 0),
    ledgerStaff: join(rod([0, -0.907, 0], [0, 0.478, 0], 0.018, 0.023),
      block(0, 0.385, 0, 0.133, 0.154, 0.041)),
    tally: join(...Array.from({ length: 5 }, (_, i) =>
      block(0, 0.337 + i * 0.023, 0.024, 0.093, 0.008, 0.006))),
    amulet: medallion(0.048, 0.366, 0.14),
    wheat: join(...goldGrain, rod([0, 0.316, 0.157], [0, 0.395, 0.157], 0.003)),
  };
  // Uniform attribute layouts let the renderer submit unlike shapes in one batch.
  for (const shape of Object.values(shapes)) shape.deleteAttribute("uv");
  return shapes;
}

type Shapes = ReturnType<typeof sculptures>;
type Shape = keyof Shapes;
const DISTANT: Partial<Record<Shape, Shape>> = {
  travertine: "portico", roof: "gable", head: "face", hair: "crop", sandals: "shoe",
  sleeve: "sleeveFar", forearm: "arm", calf: "leg", tunic: "chest", cuirass: "plate",
  fold: "wrap", mantle: "shawl", cape: "capeFar",
};
type Role = "Consul" | "Patron" | "Scholar" | "Architect" | "Vintner" | "Weaver" | "Admiral" | "Steward" | "Tribune";

// The palette's nine stable headgear IDs survive specialization and tier changes.
// The fourth seat commissions works, the seventh oversees navigation.
const OFFICES: Record<AgentOutfit["headgear"], Role> = {
  circlet: "Consul", merchant_hat: "Patron", scribe_cap: "Scholar", mason_cap: "Architect",
  olive_wreath: "Vintner", hood: "Weaver", beret: "Admiral", toque: "Steward", kettle_helm: "Tribune",
};

function node(parent: Object3D, name: string, x = 0, y = 0, z = 0) {
  const part = new Group();
  part.name = name;
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

function finishes() {
  const finish = (color: number, roughness = 0.86, metalness = 0) =>
    new MeshStandardMaterial({ color, roughness, metalness, side: DoubleSide });
  const bronze = (color: number) => finish(color, 0.38, 0.56);
  const lamp = finish(0xffcd85);
  lamp.emissive.setHex(0xff8b32);
  lamp.emissiveIntensity = 0.78;
  return {
    stone: finish(0xd1bb98, 0.78), marble: finish(0xe8dfd0, 0.78), tessera: finish(0x93553b, 0.78),
    clay: finish(0xc96c45), ivory: finish(0xf1dfba), linen: finish(0xede5d4),
    baldachinStone: finish(0xe4d7bc, 0.80), baldachinCornice: finish(0xdccca8, 0.80), baldachinRoof: finish(0xa84830, 0.82),
    bronze: bronze(0xa6723e), brass: bronze(0xd3a551), patina: bronze(0x786040), selected: bronze(0xe6b55e),
    leather: finish(0x623724), darkLeather: finish(0x3e261c), wine: finish(0x501e31), seal: finish(0xa22422),
    skin: finish(0xd29c76), tan: finish(0xc68e68), lips: finish(0x874c3b),
    umber: finish(0x39251d), chestnut: finish(0x58372a), ironGrey: finish(0x65594e), eyes: finish(0x301f1a),
    olive: finish(0x687433), crimson: finish(0x8e2222), ink: finish(0x263953), lamp,
  };
}

type Finishes = ReturnType<typeof finishes>;
type Part = Mesh<BufferGeometry, MeshStandardMaterial>;

function buildGovernor(parent: Group, shapes: Shapes, m: Finishes, agent: AgentDistrictData) {
  const outfit = getAgentOutfit(agent.seat, agent.specialization);
  const role = OFFICES[outfit.headgear];
  const hash = seatHash(agent.seat);
  const skin = hash % 2 ? m.skin : m.tan;
  const hair = [m.umber, m.chestnut, m.ironGrey][(hash >>> 4) % 3]!;
  // Only cloth and the tiny reflective stamp need individual colour updates.
  const dye = m.linen.clone();
  const wool = m.linen.clone();
  const stamp = m.brass.clone();
  const detail: Part[] = [];
  const distant: Part[] = [];
  function add(owner: Object3D, shape: Shape, material: MeshStandardMaterial, fine = false) {
    const mesh = new Mesh(shapes[shape], material);
    mesh.name = shape;
    mesh.castShadow = !fine;
    mesh.receiveShadow = true;
    owner.add(mesh);
    const alternate = DISTANT[shape];
    if (fine || alternate) detail.push(mesh);
    if (alternate) {
      const simple = new Mesh(shapes[alternate], material);
      simple.name = alternate;
      simple.castShadow = simple.receiveShadow = true;
      simple.visible = false;
      owner.add(simple);
      distant.push(simple);
    }
    return mesh;
  }

  const root = node(parent, `AgentChar_${agent.seat}`);
  const plaza = node(root, "OctagonalGuildPlinth");
  add(plaza, "steps", m.stone);
  add(plaza, "mosaic", m.tessera, true);
  const edging = add(plaza, "edging", m.patina);
  const patrol = node(root, "CitizenStrollAnchor");
  const shade = node(root, "Garden baldachin");
  add(shade, "travertine", m.baldachinStone);
  add(shade, "cornice", m.baldachinCornice, true);
  add(shade, "roof", m.baldachinRoof);
  add(shade, "lamps", m.bronze, true);
  const lamps = add(shade, "glass", m.lamp);
  lamps.visible = false;
  const seat = node(shade, "Marble exedra", 0, 0, -0.104);

  const hips = node(patrol, role, 0, HIP);
  const torso = node(hips, "Torso");
  const head = node(torso, "Head", 0, 0.645, 0.008);
  const officer = role === "Admiral" || role === "Tribune";
  const toga = role === "Consul" || role === "Scholar" || role === "Patron" || role === "Weaver";
  const carriesStaff = role === "Consul" || role === "Steward";
  add(torso, "tunic", role === "Tribune" ? m.crimson : m.linen);
  add(torso, "neck", skin);
  add(torso, "collar", officer ? m.brass : dye);
  add(torso, "belt", toga ? wool : m.leather);
  add(torso, "buckle", m.brass, true);
  const skirt = node(hips, "Standing pleats");
  add(skirt, toga ? "toga" : "tunicSkirt", role === "Tribune" ? m.crimson : m.linen);
  add(skirt, toga ? "togaBorder" : "tunicBorder", dye);
  const lap = node(hips, "Seated pleats");
  add(lap, "lap", role === "Tribune" ? m.crimson : m.linen);
  add(lap, "lapBorder", dye);

  add(head, "head", skin);
  add(head, "brows", hair, true);
  add(head, "lips", m.lips, true);
  const eyes = node(head, "Gaze", 0, 0.144);
  add(eyes, "eyes", m.eyes, true);
  add(eyes, "sclera", m.stone, true);
  const lids = add(head, "lids", m.umber, true);
  lids.position.y = 0.147;
  if (role === "Architect" || role === "Admiral" || role === "Scholar") add(head, "beard", hair, true);
  if (officer) {
    add(head, "helmet", m.bronze);
    add(head, "browBand", m.brass);
    add(head, "crestBase", m.brass);
    const plume = add(head, "plume", role === "Tribune" ? m.crimson : wool);
    if (role === "Admiral") {
      plume.scale.y = 0.77;
      plume.position.y = 0.041;
    }
  } else {
    add(head, "hair", hair);
    add(head, "locks", hair, true);
    if (role === "Consul" || role === "Vintner") {
      add(head, "leaves", role === "Consul" ? m.brass : m.olive, true);
      if (role === "Vintner") add(head, "grapes", m.wine, true);
    }
  }

  const cape = node(torso, "Cloak", 0, 0.573, -0.136);
  if (role !== "Vintner" && role !== "Steward") {
    add(cape, "cape", role === "Consul" ? m.linen : wool);
    add(cape, "capeBorder", role === "Tribune" ? m.crimson : dye, true);
    const broochX = role === "Patron" || role === "Admiral" || role === "Weaver" ? -0.294 : 0;
    const claspDepth = role === "Architect" ? -0.033 : role === "Tribune" ? -0.011 : 0.006;
    add(torso, "fibula", m.bronze, true).position.set(broochX, 0, claspDepth);
    add(torso, "pin", m.brass, true).position.set(broochX, 0, claspDepth);
  }
  if (role === "Consul" || role === "Scholar") {
    add(skirt, "sinus", role === "Consul" ? m.linen : m.ivory, true);
  }
  if (role === "Consul" || role === "Scholar" || role === "Weaver") {
    add(torso, "fold", role === "Weaver" ? dye : m.linen);
    add(torso, "selvage", role === "Weaver" ? m.ivory : dye);
  }
  if (role === "Patron" || role === "Weaver" || role === "Admiral") {
    add(torso, "mantle", role === "Weaver" ? wool : dye);
    add(torso, "braid", m.ivory);
    if (role === "Weaver") add(torso, "brocade", m.brass, true);
  }
  if (role === "Scholar" || role === "Vintner" || role === "Architect" || role === "Steward") {
    add(torso, "clavi", dye);
  }
  if (role === "Tribune") {
    add(torso, "cuirass", m.bronze);
    add(torso, "gorget", m.brass, true);
    add(skirt, "lappets", m.darkLeather);
  }
  if (role === "Steward") {
    add(torso, "amulet", m.bronze);
    add(torso, "wheat", m.brass, true);
  }

  function limbs(side: number) {
    const thigh = node(hips, "Hip", side * 0.101);
    const knee = node(thigh, "Knee", 0, -0.43);
    if (!toga) add(thigh, "thigh", m.linen);
    add(knee, toga ? "shin" : "calf", skin);
    const ankle = node(knee, "Ankle", 0, -0.43);
    add(ankle, "foot", skin, true);
    add(ankle, "sandals", m.leather);
    const arm = node(torso, "Shoulder", side * 0.227, 0.534);
    const elbow = node(arm, "Elbow", 0, -0.307);
    add(arm, "sleeve", officer ? wool : m.linen);
    add(arm, "cuff", dye);
    add(arm, "upperArm", skin);
    add(elbow, "forearm", skin);
    const grasp = add(elbow, "hand", skin, true);
    const palm = add(elbow, "restingHand", skin, true);
    palm.rotation.y = side < 0 ? 0 : Math.PI;
    add(elbow, "thumb", skin, true).position.x = -side * 0.031;
    const grip = node(elbow, "Grip", 0, -0.305, 0.016);
    return { thigh, knee, ankle, arm, elbow, grip, side, grasp, palm };
  }
  const left = limbs(-1);
  const right = limbs(1);
  const tool = node(left.grip, "Insignia");
  const writing = node(right.grip, "Drawing instrument");
  const charter = node(right.grip, "Charter");
  add(charter, "roll", m.ivory);
  add(charter, "ribbon", m.seal);
  add(charter, "signet", stamp, true);
  charter.rotation.z = -0.19;

  switch (role) {
    case "Consul":
      add(tool, "scipio", m.ivory);
      add(tool, "finial", m.brass);
      break;
    case "Patron":
      add(tool, "roll", m.ivory);
      add(tool, "ribbon", m.seal);
      add(tool, "signet", m.brass, true);
      tool.rotation.z = 0.82;
      break;
    case "Scholar":
      add(tool, "diptych", m.bronze);
      add(tool, "wax", m.darkLeather);
      tool.rotation.set(-0.49, -0.46, 0.1);
      add(writing, "stylus", m.brass);
      writing.rotation.z = 0.58;
      break;
    case "Architect":
      add(tool, "roll", m.linen);
      add(tool, "ribbon", m.ink);
      tool.rotation.z = 1.16;
      add(writing, "compass", m.brass);
      break;
    case "Vintner":
      add(tool, "cup", m.clay);
      add(tool, "wine", m.wine, true);
      break;
    case "Admiral":
      add(tool, "astrolabe", m.brass);
      tool.rotation.y = -0.36;
      break;
    case "Steward":
      add(tool, "ledgerStaff", m.leather);
      add(tool, "tally", m.brass, true);
      break;
  }

  return {
    root, plaza, edging, patrol, seat, shade, lamps, hips, torso, head, eyes, lids, skirt, lap, cape,
    left, right, arms: [left, right], charter, writing, tool, dye, wool, stamp, detail, distant, outfit, role,
    carriesStaff, toga, phase: (hash % 628) / 100, period: 16 + (hash >>> 9) % 5,
    active: true, selected: false, awake: agent.awake, seatId: agent.seat, sleepProgress: 0,
    posted: false, surveying: false, firing: false, confirmed: 0, state: deriveAgentSeatState(agent),
    focus: 0, scale: 1, detailed: true, headPosition: new Vector3(),
  };
}

type Governor = ReturnType<typeof buildGovernor>;

// Each stroll leaves the mosaic, rounds the end of a little oval, and
// returns to the centre. Both rest intervals and selection share that origin.
function pose(a: Governor, time: number) {
  const phase = a.phase;
  const cycle = ((time / a.period + phase / TAU) % 1 + 1) % 1 * 2;
  const side = cycle < 1 ? 1 : -1;
  const t = a.awake && !a.selected ? ease((cycle % 1 - 0.48) / 0.52) : 0;
  const angle = TAU * t;
  const x = side * 0.485 * (1 - Math.cos(angle));
  const z = 0.264 * Math.sin(angle);
  const ground = DAIS * (1 - ease((Math.hypot(x, z) - 0.423) / 0.32));
  const turn = Math.atan2(side * 0.485 * Math.sin(angle), 0.264 * Math.cos(angle));
  const along = ease(Math.min(t, 1 - t) * 8);
  a.patrol.position.set(x, ground, z);
  a.patrol.rotation.y = turn * along;

  const stride = angle * 3;
  const swing = Math.sin(stride) * along;
  const breath = Math.sin(time * (a.awake ? 1.88 : 1.27) + phase);
  const rest = a.awake ? 1 - along : 0;
  const shift = Math.sin(time * 0.77 + phase) * rest;
  const wave = Math.sin(time * 2.08 + phase);
  const charter = a.awake && a.firing;
  const decree = charter ? 0.46 + rest * (0.454 + 0.084 * wave) : 0;
  const speak = !charter && a.posted ? rest * (0.68 + 0.26 * wave) : 0;
  const survey = !charter && !a.posted && a.surveying ? rest : 0;
  const greeting = a.focus * rest;
  const hipY = a.awake ? HIP - 0.005 * along - 0.014 * swing * swing : 0.53;
  a.hips.position.set(0.014 * shift + 0.018 * Math.cos(stride) * along, hipY, 0);
  a.torso.rotation.set(
    a.awake ? 0.045 * along - 0.035 * survey + 0.01 * breath : 0.105 + 0.008 * breath,
    -0.096 * swing + 0.139 * survey * wave - 0.124 * decree, -shift * 0.024,
  );
  a.torso.scale.set(1 + 0.005 * breath, 1 + 0.004 * breath, 1 + 0.012 * breath);
  a.head.rotation.set(
    a.awake ? 0.029 * breath + 0.048 * decree + 0.074 * greeting * wave : 0.249 + 0.012 * breath,
    a.awake ? 0.24 * shift * (1 - greeting) + survey * 0.23 + 0.088 * speak : -0.096,
    a.awake ? 0.017 * wave : -0.079,
  );
  const blink = (time + phase) % (3.4 + phase * 0.33);
  const open = a.awake ? ease(Math.abs(blink - 0.085) / 0.071) : 0;
  a.eyes.visible = open > 0.13;
  a.eyes.scale.y = open;
  a.lids.position.y = 0.144 + 0.004 * open;
  a.cape.rotation.x = a.awake ? 0.046 + 0.025 * wave + 0.115 * along : 0.052;
  a.cape.scale.y = a.awake ? (a.toga ? 1.08 : 0.91) : 0.57;
  a.cape.scale.x = a.awake ? 1 : 0.82;
  a.skirt.rotation.x = -0.035 * along - Math.abs(swing) * 0.027;
  a.skirt.rotation.y = 0.07 * swing;

  for (const limb of a.arms) {
    const { side, arm, elbow, grip, thigh, knee, ankle } = limb;
    // Two equal 43 cm segments solve for the target ankle. Counterrotate
    // the foot to plant the sole on the paving, including in the seated pose.
    if (a.awake) {
      const advance = side * swing * 0.147;
      const lift = Math.max(0, side * Math.cos(stride)) * 0.038 * along;
      const height = hipY - 0.1 - lift;
      const flex = Math.acos(Math.min(1, Math.hypot(height, advance) / 0.86));
      thigh.rotation.x = -Math.atan2(advance, height) - flex;
      knee.rotation.x = flex * 2;
    } else {
      thigh.rotation.x = -Math.PI / 2;
      knee.rotation.x = Math.PI / 2;
    }
    ankle.rotation.x = -thigh.rotation.x - knee.rotation.x;

    let reach = 0.085 - 0.246 * swing * side;
    let bend = 0.24 + 0.07 * along;
    let spread = 0.096;
    if (!a.awake) {
      reach = 0.26;
      bend = 1.045;
      spread = -0.19;
    } else if (side > 0) {
      const gesture = Math.max(decree, speak * 0.77, greeting * 0.62, survey * 0.41);
      reach += 0.98 * gesture;
      bend += 1.03 * gesture + ((a.role === "Scholar" || a.role === "Architect") ? 0.37 * (1 - gesture) : 0);
      spread += 0.175 * gesture;
    } else if (a.carriesStaff) {
      reach = 0.21;
      bend = 0.645 + 0.04 * wave;
      spread = 0.14;
    } else {
      const free = a.role === "Tribune" || a.role === "Weaver";
      reach = (free ? reach : 0.152 + 0.054 * swing) + 0.244 * decree;
      bend = (free ? bend : 0.89) + 0.226 * speak + 0.33 * decree;
      spread += 0.25 * decree + 0.159 * speak;
    }
    const carrying = a.awake && (side < 0 ? a.tool.children.length > 0 : charter || a.writing.children.length > 0);
    limb.grasp.visible = carrying && a.detailed;
    limb.palm.visible = !carrying && a.detailed;
    arm.rotation.set(-reach, 0, side * spread, "ZXY");
    elbow.rotation.x = -bend;
    grip.quaternion.copy(arm.quaternion).multiply(elbow.quaternion).invert();
  }
  a.charter.visible = charter;
  a.writing.visible = a.awake && !charter;
  a.tool.visible = a.awake;
  if (charter) {
    // The seal catches the light as the wrist turns. Keep the parchment matte.
    a.charter.rotation.y = 0.24 * wave;
    a.stamp.color.setHex(0xc38338).multiplyScalar(1 + 0.43 * decree * (1 + wave));
  }
}

export function createAgentCharacters3D(): AgentCharacters3DSystem {
  const group = new Group();
  group.name = "ProgrammaticAgentCharacters3D";
  const actors = new Map<string, Governor>();
  const materials = finishes();
  let shapes: Shapes | undefined;
  let disposed = false;
  let visible = true;
  let inRange = true;
  let mode: StageMode = "city";
  let machineEra = false;
  let prominence = 0;
  let time = 0;
  let distance = 120;
  let viewport = 900;
  let fov = 42;
  let projected = Infinity;

  function updateVisibility() {
    group.visible = !disposed && visible && inRange && !(mode === "city" && machineEra);
  }

  function project(a: Governor) {
    // Selection only adds prominence in an analytical lens. The base, feet,
    // crown and head socket inherit exactly the same transform.
    const emphasis = mode === "city" || !a.awake ? 0 : prominence;
    a.scale = 1 + emphasis * (a.selected ? 0.12 : 0.08);
    a.root.scale.setScalar(a.scale);
    const pixels = projected * a.scale;
    a.patrol.visible = a.plaza.visible = a.awake && pixels >= 10;
    a.shade.visible = !a.awake && pixels >= 10;
    const detailed = pixels >= 42;
    if (a.detailed !== detailed) {
      a.detailed = detailed;
      for (const mesh of a.detail) mesh.visible = detailed;
      for (const mesh of a.distant) mesh.visible = !detailed;
      pose(a, time);
    }
  }

  function setPresentationMode(nextMode: StageMode, nextMachineEra = machineEra) {
    mode = nextMode;
    machineEra = nextMachineEra;
    updateVisibility();
    for (const a of actors.values()) if (a.active) project(a);
  }

  function setStageProminence(uStage: number, cameraDistance?: number, viewportHeightPx?: number, fovDeg?: number) {
    if (cameraDistance !== undefined && Number.isFinite(cameraDistance)) distance = Math.max(1, cameraDistance);
    if (viewportHeightPx !== undefined && Number.isFinite(viewportHeightPx)) viewport = Math.max(1, viewportHeightPx);
    if (fovDeg !== undefined && Number.isFinite(fovDeg)) fov = Math.max(15, Math.min(90, fovDeg));
    const pixels = HEIGHT * viewport / (2 * distance * Math.tan(fov * Math.PI / 360));
    const next = Number.isFinite(uStage) ? ease(uStage) : 0;
    if (next === prominence && pixels === projected) return;
    projected = pixels;
    prominence = next;
    for (const a of actors.values()) if (a.active) project(a);
  }

  function sync(frame: ResearchDayFrame, anchors: ReadonlyMap<string, DistrictPlazaAnchor>, selectedSeat: string | null) {
    if (disposed) return;
    for (const a of actors.values()) a.active = false;
    for (let i = 0; i < frame.agents.length; i++) {
      const agent = frame.agents[i]!;
      const anchor = anchors.get(agent.seat);
      if (!anchor) continue;
      let a = actors.get(agent.seat);
      if (!a) {
        shapes ??= sculptures();
        a = buildGovernor(group, shapes, materials, agent);
        actors.set(agent.seat, a);
      }
      a.active = true;
      a.selected = agent.seat === selectedSeat;
      a.awake = agent.awake;
      a.root.position.set(anchor.x, anchor.y, anchor.z);
      a.root.rotation.y = anchor.yaw;
      a.edging.material = a.selected ? materials.selected : materials.patina;
      const identity = getAgentColorIdentity(agent.seat, agent.index ?? i);
      a.dye.color.set(identity.baseHex);
      if (Number.isFinite(agent.colorHex)) a.dye.color.lerp(new Color(agent.colorHex), 0.52);
      a.dye.color.multiplyScalar(0.69).lerp(materials.leather.color, 0.11);
      a.wool.color.set(a.outfit.capeHex).lerp(a.dye.color, 0.56);
      a.firing = agent.firingsToday > 0;
      a.posted = Boolean(agent.boardPost?.updatedToday);
      a.surveying = (agent.pendingBuildsToday ?? 0) + (agent.pendingUpgradesToday ?? 0) > 0 ||
        !!agent.recentActions?.some(action => action.day === frame.day);
      a.state = deriveAgentSeatState(agent);
      a.confirmed = agent.policyFiredTodayCount ?? 0;
      a.sleepProgress = computeSleepProgress01(agent, frame.day);
      const parent = a.awake ? a.patrol : a.seat;
      if (a.hips.parent !== parent) parent.add(a.hips);
      a.skirt.visible = a.awake;
      a.lap.visible = !a.awake;
      project(a);
      pose(a, time);
    }
    for (const a of actors.values()) a.root.visible = a.active;
  }

  let cachedSunLight: DirectionalLight | null = null;

  function animate(elapsedSec: number, dt: number, paused = false) {
    if (disposed || !group.visible) return;
    if (!paused && Number.isFinite(elapsedSec)) time = elapsedSec;
    const blend = paused || dt <= 0 ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 6);
    // The scene owns the sun and atmosphere. Cache its key light reference instead of scanning parent.children every frame.
    let dusk = false;
    if (group.parent) {
      if (!cachedSunLight || cachedSunLight.parent !== group.parent || !cachedSunLight.castShadow) {
        cachedSunLight = null;
        for (const light of group.parent.children) {
          if (light instanceof DirectionalLight && light.castShadow) {
            cachedSunLight = light;
            break;
          }
        }
      }
      if (cachedSunLight) dusk = cachedSunLight.intensity < 2.65;
    }
    for (const a of actors.values()) {
      if (!a.active) continue;
      a.lamps.visible = dusk;
      if (!a.patrol.visible && !a.shade.visible) continue;
      a.focus += ((a.selected && a.awake ? 1 : 0) - a.focus) * blend;
      pose(a, time);
    }
  }

  function headSocket(a: Governor) {
    return a.head.localToWorld(a.headPosition.set(0, 0.275, 0));
  }

  function syncSeatTexture(texture: SeatTextureStore) {
    for (const a of actors.values()) {
      if (!a.active) continue;
      const index = texture.indexOf(a.seatId);
      if (index < 0) continue;
      const p = headSocket(a);
      texture.writeHead(index, p.x, p.y, p.z, a.scale);
      texture.writeState(index, machineEra ? SeatStateCode.MACHINE_ERA : a.state,
        a.sleepProgress, a.confirmed, a.selected ? 1 : 0);
    }
  }

  function getPawnPositions() {
    const positions = new Map<string, { x: number; y: number; z: number }>();
    for (const a of actors.values()) {
      if (!a.active) continue;
      const { x, y, z } = headSocket(a);
      positions.set(a.seatId, { x, y, z });
    }
    return positions;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const a of actors.values()) {
      a.dye.dispose();
      a.wool.dispose();
      a.stamp.dispose();
    }
    actors.clear();
    if (shapes) for (const geometry of Object.values(shapes)) geometry.dispose();
    shapes = undefined;
    for (const material of Object.values(materials)) material.dispose();
    group.clear();
    updateVisibility();
  }

  return {
    group,
    sync,
    setVisible(value) {
      visible = value;
      updateVisibility();
    },
    setLodAltitude(altitude, renderDistMult = 1) {
      inRange = altitude < 305 * Math.max(0.65, renderDistMult);
      updateVisibility();
    },
    setStageProminence,
    setPresentationMode,
    syncSeatTexture,
    animate,
    getPawnPositions,
    dispose,
  };
}
