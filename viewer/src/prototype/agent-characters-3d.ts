/**
 * Project Eridu — Articulated 3D Cyber-Sumer Guildmasters, Expressive Telemetry Animations & Pavilions
 *
 * Renders every AI citizen as an articulated, earthy satin-ceramic & hammered-bronze 3D humanoid
 * matching the Citizens Hub 1-to-1 (`getAgentColorIdentity` + `getAgentOutfit`):
 *   - 9 genuinely distinct Mesopotamian-Mediterranean Guildmaster attires (Sovereign Mantle + Cape +
 *     Diadem, Pleated Brocade Merchant Coat + Sash + Turban, Scholar's Lapis Stole + Tablet, Master
 *     Mason's Embossed Bronze Pauldron + Stone Harness, Vintner's Wine Tunic + Olive Wreath, Weaver's
 *     Patterned Shawl + Cowl, Grand Architect's Cloak + Brass Compass, Provisioner's Woven Tunic,
 *     Artificer's Bronze Helm & Tabard) — zero identical brown-apron clones.
 *   - Sculpted warm carved-travertine & inlaid-bronze octagonal guild plinth (discreet limestone &
 *     antique bronze when unselected; glowing burnished gold ONLY when selected — zero flat white puck).
 *   - True hierarchical articulation: hip bob, counter-rotating torso twist, articulated elbows
 *     (upper/lower arm), articulated knees (thigh/shin), two-tier flowing back cape with dynamic wind
 *     & stride billow, periodic blinking & emotional visor eyes (crescent-happy, focused, dim amber
 *     sleep slits), and multi-part held guild tools.
 *   - Telemetry-driven animations from `frame` (`firingsToday`, `recentActions`, `boardPost.updatedToday`,
 *     `pendingBuildsToday`/`pendingUpgradesToday`, `awake`):
 *       1. Multi-waypoint plaza patrol with natural knee-bend, elbow swing & cape trail
 *       2. Policy-Orchestrating pose (raised brass stylus/tool + delicate pulsing golden rune halo)
 *       3. Broadcasting / Speaking gestures when posting to the Board
 *       4. Proud Building-Survey flourish on active construction/action days
 *       5. Smooth selected greeting turn & nod with crescent-happy eyes
 *       6. Serene chest-breathing reclined rest inside the shaded Mesopotamian cedar pavilion when asleep
 */

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
} from "three";
import {
  getAgentColorIdentity,
  getAgentOutfit,
  type AgentOutfit,
} from "./avatar-mannequin";
import type { AgentDistrictData, ResearchDayFrame } from "./types";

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
  animate(elapsedSec: number, dt: number, paused?: boolean): void;
  getPawnPositions(): Map<string, { x: number; y: number; z: number }>;
  dispose(): void;
}

interface AgentActor {
  seat: string;
  root: Group;
  plinthGroup: Group;
  plinthInlayMat: MeshBasicMaterial;
  plinthBandMat: MeshStandardMaterial;
  pavilionGroup: Group;
  characterRoot: Group;
  characterPivot: Group;
  hipGroup: Group;
  torsoPivot: Group;
  headPivot: Group;
  leftShoulderPivot: Group;
  leftElbowPivot: Group;
  rightShoulderPivot: Group;
  rightElbowPivot: Group;
  leftHipPivot: Group;
  leftKneePivot: Group;
  rightHipPivot: Group;
  rightKneePivot: Group;
  capePivot: Group | null;
  capeLowerPivot: Group | null;
  policyRuneMesh: Mesh;
  policyRuneMat: MeshBasicMaterial;
  eyeLeftMesh: Mesh;
  eyeRightMesh: Mesh;
  happyEyeLeftMesh: Mesh;
  happyEyeRightMesh: Mesh;
  mouthMesh: Mesh;
  eyeLeftMat: MeshBasicMaterial;
  eyeRightMat: MeshBasicMaterial;
  mouthMat: MeshBasicMaterial;
  lacquerMat: MeshStandardMaterial;
  clothMat: MeshStandardMaterial;
  trimMat: MeshStandardMaterial;
  capeMat: MeshStandardMaterial;
  blanketMat: MeshStandardMaterial;
  canopyTrimMat: MeshStandardMaterial;
  zzzGroup: Group;
  zzzSprites: { sprite: Sprite; mat: SpriteMaterial; offset: number }[];

  awake: boolean;
  selected: boolean;
  /** Live telemetry from `ResearchDayFrame` driving expressive plaza poses. */
  policiesFiredToday: number;
  actionsToday: number;
  postedToday: boolean;
  buildingToday: boolean;
  /** Smooth 0 (awake strolling) -> 1 (asleep resting in shaded pavilion) blend. */
  sleepBlend: number;
  /** Smooth 0..1 greeting blend when selected & awake. */
  selectBlend: number;
  awakeEyeHex: number;
  phase: number;
  cyclePeriod: number;
  blinkPeriod: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  anchorYaw: number;
  curLocalX: number;
  curLocalZ: number;
  curFacingYaw: number;
  active: boolean;
}

/** Natural architectural hero-citizen scale (`3.05 * 0.72 ≈ 2.20u` — ~0.95× Guild Hall doorway height). */
const CITIZEN_SCALE = 0.72;
/** Offset shaded rest pavilion neatly beside the Guild Hall portico. */
const PAVILION_LOCAL_X = 1.85;
const PAVILION_LOCAL_Z = -0.55;

const WARM_ALABASTER_CLAY = new Color(0xcfc3b2);
const NATURAL_LINEN_CLAY = new Color(0xcbb89d);
const SELECTED_GOLD = new Color(0xefc563);
const MUTED_BRONZE = new Color(0x8c704a);
const ANTIQUE_BRONZE_BAND = new Color(0x6c553b);

function harmonizeCeramicColor(baseHex: string, target: Color): Color {
  return target.set(baseHex).lerp(WARM_ALABASTER_CLAY, 0.24);
}

function harmonizeWovenDyeColor(baseHex: string, target: Color): Color {
  return target.set(baseHex).lerp(NATURAL_LINEN_CLAY, 0.44);
}

/** Delicate warm-gold italic sleep wisp (`z` / `zz`). */
function makeDelicateSleepWispTex(label: string): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 64, 64);

  ctx.font = "italic 600 32px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(217, 175, 92, 0.45)";
  ctx.shadowBlur = 5;
  ctx.fillStyle = "#f2dfa8";
  ctx.fillText(label, 32, 34);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Softly draped cream-linen courtyard pavilion sun-canopy with gentle catenary swag between beams. */
function buildDrapedCanopyGeo(w: number, d: number): BufferGeometry {
  const geo = new PlaneGeometry(w, d, 8, 8);
  geo.rotateX(-Math.PI * 0.5);
  const pos = geo.getAttribute("position") as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const nx = x / (w * 0.5);
    const nz = z / (d * 0.5);
    const ridge = (1 - Math.abs(nx)) * 0.20;
    const swag = -0.06 * (1 - nx * nx) * Math.cos(nz * Math.PI * 0.5);
    const valance = Math.max(Math.abs(nx), Math.abs(nz)) > 0.92 ? -0.09 : 0;
    pos.setY(i, ridge + swag + valance);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Gently curved flowing cape panel geometry that hangs downward from y = 0 to y = -height. */
function buildCapePanelGeo(topW: number, botW: number, height: number, curveDepth: number): BufferGeometry {
  const geo = new PlaneGeometry(1, height, 6, 4);
  const pos = geo.getAttribute("position") as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5; // 0..1 across width
    const v = 0.5 - pos.getY(i) / height; // 0 at top -> 1 at bottom
    const width = topW + (botW - topW) * v;
    const x = (u - 0.5) * width;
    const y = -v * height;
    const arch = Math.cos((u - 0.5) * Math.PI) * curveDepth * (0.5 + 0.5 * v);
    const flute = Math.sin(u * Math.PI * 3) * 0.025 * v;
    pos.setXYZ(i, x, y, -arch + flute);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function seatHash(seat: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seat.length; i++) {
    h ^= seat.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function wrapAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Multi-waypoint organic plaza patrol along 3 courtyard spots (left portico -> front plaza ->
 * right portico -> return) with natural expressive pause windows for telemetry gestures.
 */
function samplePlazaPatrol(
  elapsedSec: number,
  phase: number,
  period: number,
): {
  lx: number;
  lz: number;
  walkSpeed: number;
  yaw: number;
  pauseBlend: number;
  spotIndex: 0 | 1 | 2;
} {
  // 3 waypoints forming a graceful crescent across the Guild Hall courtyard
  const waypoints: readonly [number, number, number][] = [
    [-1.02, 0.06, 0.28],  // Spot 0: Left portico (angled slightly inward/outward)
    [0.04, 0.52, 0.0],    // Spot 1: Center-front plaza overlook (facing street)
    [1.04, 0.10, -0.28],  // Spot 2: Right portico
  ];
  const u = (((elapsedSec + phase * 3.7) % period) + period) % period / period;

  // Segments:
  // [0.00..0.24] Pause at Spot 0
  // [0.24..0.36] Stroll 0 -> 1
  // [0.36..0.58] Pause at Spot 1 (prime showcase spot!)
  // [0.58..0.70] Stroll 1 -> 2
  // [0.70..0.88] Pause at Spot 2
  // [0.88..1.00] Stroll 2 -> 0
  const evalSeg = (a: number, b: number, w: number) => {
    const wa = waypoints[a]!;
    const wb = waypoints[b]!;
    const s = smoothstep01(w);
    const lx = lerp(wa[0], wb[0], s);
    const lz = lerp(wa[1], wb[1], s) + Math.sin(s * Math.PI) * 0.14;
    const walkSpeed = Math.sin(w * Math.PI);
    const dx = wb[0] - wa[0];
    const dz = wb[1] - wa[1] + Math.cos(s * Math.PI) * Math.PI * 0.14;
    const moveYaw = Math.atan2(dx, dz);
    const baseYaw = lerp(wa[2], wb[2], s);
    const yaw = baseYaw + wrapAngleDiff(moveYaw, baseYaw) * Math.min(1, walkSpeed * 1.5);
    return { lx, lz, walkSpeed, yaw };
  };

  if (u < 0.24) {
    const w = u / 0.24;
    return { lx: waypoints[0]![0], lz: waypoints[0]![1], walkSpeed: 0, yaw: waypoints[0]![2], pauseBlend: Math.sin(w * Math.PI), spotIndex: 0 };
  }
  if (u < 0.36) {
    const r = evalSeg(0, 1, (u - 0.24) / 0.12);
    return { ...r, pauseBlend: 0, spotIndex: 0 };
  }
  if (u < 0.58) {
    const w = (u - 0.36) / 0.22;
    return { lx: waypoints[1]![0], lz: waypoints[1]![1], walkSpeed: 0, yaw: waypoints[1]![2], pauseBlend: Math.sin(w * Math.PI), spotIndex: 1 };
  }
  if (u < 0.70) {
    const r = evalSeg(1, 2, (u - 0.58) / 0.12);
    return { ...r, pauseBlend: 0, spotIndex: 1 };
  }
  if (u < 0.88) {
    const w = (u - 0.70) / 0.18;
    return { lx: waypoints[2]![0], lz: waypoints[2]![1], walkSpeed: 0, yaw: waypoints[2]![2], pauseBlend: Math.sin(w * Math.PI), spotIndex: 2 };
  }
  const r = evalSeg(2, 0, (u - 0.88) / 0.12);
  return { ...r, pauseBlend: 0, spotIndex: 2 };
}

export function createAgentCharacters3D(): AgentCharacters3DSystem {
  const group = new Group();
  group.name = "ProgrammaticAgentCharacters3D";

  // ---------------------------------------------------------------- Shared Reusable Geometries & Earthy PBR Materials
  const sharedGeos: BufferGeometry[] = [];
  const trackGeo = <T extends BufferGeometry>(g: T): T => {
    sharedGeos.push(g);
    return g;
  };

  // Sculpted warm carved-travertine & inlaid-bronze OCTAGONAL guild plinth (replaces flat white puck!)
  const plinthBaseGeo = trackGeo(new CylinderGeometry(0.86, 0.94, 0.055, 8));
  const plinthBandGeo = trackGeo(new CylinderGeometry(0.80, 0.84, 0.032, 8));
  const plinthTopGeo = trackGeo(new CylinderGeometry(0.74, 0.79, 0.042, 8));
  const plinthInlayGeo = trackGeo(new RingGeometry(0.62, 0.71, 8));
  plinthInlayGeo.rotateX(-Math.PI * 0.5);
  plinthInlayGeo.rotateY(Math.PI / 8);
  const plinthStudGeo = trackGeo(new CylinderGeometry(0.035, 0.042, 0.025, 6));

  // Articulated 3D humanoid robot body parts (local ~3.05u tall, scaled by CITIZEN_SCALE = 0.72 -> ~2.20u)
  const thighGeo = trackGeo(new CapsuleGeometry(0.145, 0.30, 6, 12));
  const shinGeo = trackGeo(new CapsuleGeometry(0.115, 0.28, 6, 12));
  const kneeJointGeo = trackGeo(new SphereGeometry(0.115, 8, 8));
  const bootGeo = trackGeo(new BoxGeometry(0.28, 0.17, 0.42));
  const bootCuffGeo = trackGeo(new CylinderGeometry(0.145, 0.135, 0.11, 10));
  const pelvisGeo = trackGeo(new CylinderGeometry(0.32, 0.26, 0.26, 14));
  const waistRingGeo = trackGeo(new CylinderGeometry(0.28, 0.28, 0.10, 14));
  const torsoGeo = trackGeo(new CylinderGeometry(0.42, 0.29, 0.84, 16));
  const shoulderCapGeo = trackGeo(new SphereGeometry(0.17, 10, 8));
  const neckGeo = trackGeo(new CylinderGeometry(0.125, 0.155, 0.20, 12));
  const upperArmGeo = trackGeo(new CapsuleGeometry(0.108, 0.22, 6, 10));
  const elbowJointGeo = trackGeo(new SphereGeometry(0.098, 8, 8));
  const lowerArmGeo = trackGeo(new CapsuleGeometry(0.092, 0.22, 6, 10));
  const bracerGeo = trackGeo(new CylinderGeometry(0.112, 0.102, 0.15, 10));
  const handGeo = trackGeo(new SphereGeometry(0.105, 8, 8));
  const headGeo = trackGeo(new SphereGeometry(0.40, 18, 14));
  const earPodGeo = trackGeo(new CylinderGeometry(0.08, 0.08, 0.08, 10));
  earPodGeo.rotateZ(Math.PI * 0.5);
  const visorGeo = trackGeo(
    new SphereGeometry(0.376, 16, 12, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.25, Math.PI * 0.46),
  );
  // Expressive eyes: pill optics + crescent-happy upward arcs + subtle mouth bar
  const eyeGeo = trackGeo(new CapsuleGeometry(0.044, 0.052, 4, 8));
  const happyEyeGeo = trackGeo(new TorusGeometry(0.068, 0.021, 6, 12, Math.PI));
  const mouthGeo = trackGeo(new CapsuleGeometry(0.018, 0.11, 4, 6));
  mouthGeo.rotateZ(Math.PI * 0.5);

  // Policy-Orchestrating glowing golden rune halo
  const policyRuneGeo = trackGeo(new TorusGeometry(0.26, 0.022, 6, 18));
  policyRuneGeo.rotateX(Math.PI * 0.5);

  // Flowing two-tier curved back cape geometries
  const capeUpperGeo = trackGeo(buildCapePanelGeo(0.74, 0.94, 0.70, 0.14));
  const capeLowerGeo = trackGeo(buildCapePanelGeo(0.94, 1.12, 0.68, 0.16));
  const capeTrimBarGeo = trackGeo(new BoxGeometry(1.06, 0.065, 0.04));

  // Rich Guildmaster attire geometries
  const tunicSkirtGeo = trackGeo(new CylinderGeometry(0.35, 0.50, 0.68, 14));
  const beltGeo = trackGeo(new CylinderGeometry(0.36, 0.36, 0.11, 14));
  const buckleGeo = trackGeo(new BoxGeometry(0.16, 0.13, 0.07));
  const shoulderDrapeGeo = trackGeo(new CylinderGeometry(0.47, 0.54, 0.26, 14, 1, false, 0, Math.PI * 2));
  const pauldronGeo = trackGeo(new SphereGeometry(0.24, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58));
  const lapelCoatGeo = trackGeo(new BoxGeometry(0.22, 1.14, 0.48));
  const apronGeo = trackGeo(new BoxGeometry(0.56, 0.88, 0.10));
  const tabardGeo = trackGeo(new BoxGeometry(0.48, 1.10, 0.48));
  const sashGeo = trackGeo(new BoxGeometry(0.15, 1.02, 0.52));
  const stoleGeo = trackGeo(new BoxGeometry(0.13, 1.08, 0.50));
  const shawlGeo = trackGeo(new CylinderGeometry(0.46, 0.52, 0.34, 14));
  const lappetGeo = trackGeo(new BoxGeometry(0.24, 0.62, 0.08));
  const broochGeo = trackGeo(new CylinderGeometry(0.085, 0.085, 0.045, 10));
  broochGeo.rotateX(Math.PI * 0.5);
  const harnessStrapGeo = trackGeo(new BoxGeometry(0.10, 0.94, 0.48));

  // Distinct Headgear geometries
  const beretGeo = trackGeo(new CylinderGeometry(0.46, 0.34, 0.16, 14));
  const quillGeo = trackGeo(new ConeGeometry(0.045, 0.34, 6));
  const masonCapGeo = trackGeo(new CylinderGeometry(0.38, 0.42, 0.22, 12));
  const scribeCapGeo = trackGeo(new CylinderGeometry(0.34, 0.41, 0.36, 14));
  const turbanBaseGeo = trackGeo(new TorusGeometry(0.36, 0.125, 10, 18));
  turbanBaseGeo.rotateX(Math.PI * 0.5);
  const turbanCrownGeo = trackGeo(new SphereGeometry(0.37, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56));
  const helmDomeGeo = trackGeo(new SphereGeometry(0.44, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
  const helmCrestGeo = trackGeo(new CylinderGeometry(0.09, 0.12, 0.10, 10));
  const helmCheekGeo = trackGeo(new BoxGeometry(0.06, 0.22, 0.16));
  const toqueGeo = trackGeo(new CylinderGeometry(0.42, 0.35, 0.38, 12));
  const circletGeo = trackGeo(new TorusGeometry(0.39, 0.042, 8, 22));
  circletGeo.rotateX(Math.PI * 0.5);
  const crownSpikeGeo = trackGeo(new ConeGeometry(0.045, 0.18, 5));
  const wreathLeafGeo = trackGeo(new SphereGeometry(0.07, 6, 5));
  const hoodGeo = trackGeo(new SphereGeometry(0.47, 14, 12, -Math.PI * 0.22, Math.PI * 1.44, 0, Math.PI * 0.74));

  // Finely crafted held guild tool geometries
  const handleGeo = trackGeo(new CylinderGeometry(0.036, 0.036, 0.62, 6));
  const hammerHeadGeo = trackGeo(new BoxGeometry(0.28, 0.14, 0.14));
  const sawBladeGeo = trackGeo(new BoxGeometry(0.13, 0.50, 0.026));
  const tabletGeo = trackGeo(new BoxGeometry(0.34, 0.44, 0.06));
  const stylusGeo = trackGeo(new CylinderGeometry(0.022, 0.015, 0.48, 6));
  const satchelGeo = trackGeo(new BoxGeometry(0.30, 0.32, 0.16));
  const sheafGeo = trackGeo(new ConeGeometry(0.15, 0.60, 7));
  const gobletCupGeo = trackGeo(new CylinderGeometry(0.125, 0.055, 0.20, 10));
  const gobletStemGeo = trackGeo(new CylinderGeometry(0.028, 0.075, 0.16, 8));
  const astrolabeOuterGeo = trackGeo(new TorusGeometry(0.22, 0.028, 8, 18));
  const astrolabeInnerGeo = trackGeo(new TorusGeometry(0.15, 0.020, 6, 14));
  const astrolabeOrbGeo = trackGeo(new SphereGeometry(0.068, 8, 8));
  const scaleBeamGeo = trackGeo(new BoxGeometry(0.52, 0.036, 0.036));
  const scaleCordGeo = trackGeo(new CylinderGeometry(0.012, 0.012, 0.24, 5));
  const scalePanGeo = trackGeo(new CylinderGeometry(0.11, 0.07, 0.055, 10));
  const compassLegGeo = trackGeo(new CylinderGeometry(0.024, 0.012, 0.50, 6));
  const masonSquareBarGeo = trackGeo(new BoxGeometry(0.32, 0.045, 0.025));
  const shuttleGeo = trackGeo(new CapsuleGeometry(0.062, 0.34, 5, 8));
  shuttleGeo.rotateZ(Math.PI * 0.5);

  // Grounded Mesopotamian Shaded Courtyard Pavilion / Loggia Geometries
  const daisGeo = trackGeo(new BoxGeometry(2.16, 0.14, 2.94));
  const daisStepGeo = trackGeo(new BoxGeometry(2.36, 0.06, 3.12));
  const pillarGeo = trackGeo(new CylinderGeometry(0.065, 0.078, 1.96, 7));
  const pillarBaseGeo = trackGeo(new BoxGeometry(0.22, 0.12, 0.22));
  const beamLongGeo = trackGeo(new BoxGeometry(0.11, 0.12, 2.86));
  const beamShortGeo = trackGeo(new BoxGeometry(2.08, 0.12, 0.11));
  const canopyClothGeo = trackGeo(buildDrapedCanopyGeo(2.30, 3.04));
  const canopyTrimLongGeo = trackGeo(new BoxGeometry(0.04, 0.075, 3.02));
  const canopyTrimShortGeo = trackGeo(new BoxGeometry(2.28, 0.075, 0.04));

  // Carved Cedar Daybed under Pavilion
  const daybedFrameGeo = trackGeo(new BoxGeometry(1.08, 0.18, 2.12));
  const daybedLegGeo = trackGeo(new BoxGeometry(0.11, 0.24, 0.11));
  const daybedHeadGeo = trackGeo(new BoxGeometry(1.14, 0.52, 0.10));
  const daybedFootGeo = trackGeo(new BoxGeometry(1.12, 0.32, 0.09));
  const mattressGeo = trackGeo(new BoxGeometry(0.98, 0.16, 1.98));
  const bolsterGeo = trackGeo(new CylinderGeometry(0.12, 0.12, 0.82, 10));
  bolsterGeo.rotateZ(Math.PI * 0.5);
  const blanketGeo = trackGeo(new BoxGeometry(1.04, 0.30, 1.24));
  const blanketFoldGeo = trackGeo(new BoxGeometry(1.06, 0.32, 0.17));

  // Earthy, architecturally integrated shared PBR materials
  const travertineMat = new MeshStandardMaterial({ color: 0xd2c3ab, roughness: 0.84, metalness: 0.03 });
  const travertineDarkMat = new MeshStandardMaterial({ color: 0xb7a488, roughness: 0.87, metalness: 0.03 });
  const bronzeJointMat = new MeshStandardMaterial({ color: 0x62503e, roughness: 0.46, metalness: 0.40 });
  const hammeredBronzeMat = new MeshStandardMaterial({ color: 0x9b6d3b, roughness: 0.38, metalness: 0.62 });
  const visorMat = new MeshStandardMaterial({
    color: 0x101622,
    emissive: new Color(0x162436),
    emissiveIntensity: 0.28,
    roughness: 0.14,
    metalness: 0.45,
  });
  const goldMat = new MeshStandardMaterial({ color: 0xd4a445, roughness: 0.38, metalness: 0.64 });
  const lapisMat = new MeshStandardMaterial({ color: 0x224c8c, roughness: 0.34, metalness: 0.28 });
  const oliveLeafMat = new MeshStandardMaterial({ color: 0x557a3c, roughness: 0.72, metalness: 0.04 });
  const terracottaClayMat = new MeshStandardMaterial({ color: 0xb97246, roughness: 0.84, metalness: 0.02 });
  const leatherMat = new MeshStandardMaterial({ color: 0x6d4528, roughness: 0.78, metalness: 0.06 });
  const steelMat = new MeshStandardMaterial({ color: 0x8b96a3, roughness: 0.38, metalness: 0.65 });
  const wheatMat = new MeshStandardMaterial({ color: 0xcfaa50, roughness: 0.86, metalness: 0.0 });
  const weatheredCedarMat = new MeshStandardMaterial({ color: 0x5c3b24, roughness: 0.84, metalness: 0.02 });
  const unbleachedLinenMat = new MeshStandardMaterial({
    color: 0xebe2d0,
    roughness: 0.92,
    metalness: 0.0,
    side: DoubleSide,
  });
  const warmIvoryMattressMat = new MeshStandardMaterial({ color: 0xefe7d8, roughness: 0.92, metalness: 0.0 });
  const stylusTipMat = new MeshBasicMaterial({ color: 0x7dd3fc });

  const sharedMats: (MeshStandardMaterial | MeshBasicMaterial)[] = [
    travertineMat,
    travertineDarkMat,
    bronzeJointMat,
    hammeredBronzeMat,
    visorMat,
    goldMat,
    lapisMat,
    oliveLeafMat,
    terracottaClayMat,
    leatherMat,
    steelMat,
    wheatMat,
    weatheredCedarMat,
    unbleachedLinenMat,
    warmIvoryMattressMat,
    stylusTipMat,
  ];

  const wispTexSmall = makeDelicateSleepWispTex("z");
  const wispTexPair = makeDelicateSleepWispTex("zz");

  const actors = new Map<string, AgentActor>();
  let visibleFlag = true;
  let lodVisible = true;
  let disposed = false;

  function addHeadgearMeshes(
    headPivot: Group,
    outfit: AgentOutfit,
    clothMat: MeshStandardMaterial,
    trimMat: MeshStandardMaterial,
    capeMat: MeshStandardMaterial,
  ) {
    const g = new Group();
    g.name = "Headgear";
    switch (outfit.headgear) {
      case "beret": {
        const m = new Mesh(beretGeo, capeMat);
        m.position.set(0.05, 0.34, -0.02);
        m.rotation.z = -0.18;
        const q = new Mesh(quillGeo, unbleachedLinenMat);
        q.position.set(0.32, 0.44, -0.02);
        q.rotation.z = -0.52;
        const pin = new Mesh(broochGeo, goldMat);
        pin.scale.setScalar(0.55);
        pin.position.set(0.24, 0.34, 0.14);
        g.add(m, q, pin);
        break;
      }
      case "mason_cap": {
        const m = new Mesh(masonCapGeo, clothMat);
        m.position.set(0, 0.33, 0);
        const band = new Mesh(circletGeo, hammeredBronzeMat);
        band.position.set(0, 0.24, 0);
        g.add(m, band);
        break;
      }
      case "scribe_cap": {
        const m = new Mesh(scribeCapGeo, capeMat);
        m.position.set(0, 0.40, -0.02);
        const band = new Mesh(circletGeo, goldMat);
        band.position.set(0, 0.24, 0);
        const gem = new Mesh(broochGeo, lapisMat);
        gem.scale.setScalar(0.75);
        gem.position.set(0, 0.32, 0.38);
        g.add(m, band, gem);
        break;
      }
      case "merchant_hat": {
        // Layered folded silk turban with jeweled plume
        const wrap = new Mesh(turbanBaseGeo, trimMat);
        wrap.position.set(0, 0.26, 0);
        const crown = new Mesh(turbanCrownGeo, trimMat);
        crown.position.set(0, 0.24, 0);
        const jewel = new Mesh(broochGeo, goldMat);
        jewel.scale.setScalar(0.75);
        jewel.position.set(0.14, 0.36, 0.36);
        const plume = new Mesh(quillGeo, unbleachedLinenMat);
        plume.position.set(0.18, 0.56, 0.26);
        plume.rotation.z = -0.26;
        g.add(wrap, crown, jewel, plume);
        break;
      }
      case "kettle_helm": {
        const dome = new Mesh(helmDomeGeo, hammeredBronzeMat);
        dome.position.set(0, 0.13, 0);
        const crest = new Mesh(helmCrestGeo, goldMat);
        crest.position.set(0, 0.58, 0);
        const rim = new Mesh(circletGeo, goldMat);
        rim.scale.setScalar(1.08);
        rim.position.set(0, 0.16, 0);
        const cheekL = new Mesh(helmCheekGeo, hammeredBronzeMat);
        cheekL.position.set(-0.40, 0.02, 0.06);
        const cheekR = new Mesh(helmCheekGeo, hammeredBronzeMat);
        cheekR.position.set(0.40, 0.02, 0.06);
        g.add(dome, crest, rim, cheekL, cheekR);
        break;
      }
      case "toque": {
        const m = new Mesh(toqueGeo, clothMat);
        m.position.set(0, 0.41, 0);
        const band = new Mesh(circletGeo, trimMat);
        band.position.set(0, 0.24, 0);
        g.add(m, band);
        break;
      }
      case "olive_wreath": {
        const band = new Mesh(circletGeo, oliveLeafMat);
        band.position.set(0, 0.22, 0);
        g.add(band);
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          const leaf = new Mesh(wreathLeafGeo, i % 2 === 0 ? oliveLeafMat : goldMat);
          leaf.scale.set(1.4, 0.65, 0.9);
          leaf.position.set(Math.cos(ang) * 0.40, 0.25, Math.sin(ang) * 0.40);
          leaf.rotation.y = -ang;
          g.add(leaf);
        }
        const clasp = new Mesh(broochGeo, goldMat);
        clasp.scale.setScalar(0.65);
        clasp.position.set(0, 0.24, 0.40);
        g.add(clasp);
        break;
      }
      case "circlet": {
        // Sovereign sunburst gold diadem + lapis centerpiece
        const c = new Mesh(circletGeo, goldMat);
        c.position.set(0, 0.23, 0);
        g.add(c);
        for (const sx of [-0.18, -0.09, 0, 0.09, 0.18] as const) {
          const sp = new Mesh(crownSpikeGeo, goldMat);
          sp.scale.setScalar(sx === 0 ? 1.2 : 0.85);
          sp.position.set(sx, 0.34, Math.sqrt(Math.max(0.02, 0.15 - sx * sx)));
          g.add(sp);
        }
        const gem = new Mesh(broochGeo, lapisMat);
        gem.scale.setScalar(0.68);
        gem.position.set(0, 0.25, 0.40);
        g.add(gem);
        break;
      }
      case "hood":
      default: {
        const h = new Mesh(hoodGeo, capeMat);
        h.position.set(0, 0.04, -0.05);
        h.rotation.y = Math.PI;
        const trim = new Mesh(circletGeo, goldMat);
        trim.scale.setScalar(1.04);
        trim.rotation.x = Math.PI * 0.42;
        trim.position.set(0, 0.16, 0.04);
        g.add(h, trim);
        break;
      }
    }
    headPivot.add(g);
  }

  /**
   * Build 3D Guildmaster attire mounted cleanly inside `torsoPivot` (local y = 0 at waist, y = 0.82 at shoulders).
   * Returns optional flowing 2-tier back cape pivots (`capePivot`, `capeLowerPivot`).
   */
  function addAttireMeshes(
    torsoPivot: Group,
    outfit: AgentOutfit,
    clothMat: MeshStandardMaterial,
    trimMat: MeshStandardMaterial,
    capeMat: MeshStandardMaterial,
  ): { capePivot: Group | null; capeLowerPivot: Group | null } {
    const g = new Group();
    g.name = "GuildAttire";

    // Pleated kaunakes lower wrap skirt below waist (gives rich silhouette on every guildmaster!)
    const skirt = new Mesh(tunicSkirtGeo, clothMat);
    skirt.position.set(0, -0.32, 0);
    skirt.castShadow = true;
    g.add(skirt);

    // Sculpted waist belt + hammered-gold buckle
    const belt = new Mesh(beltGeo, leatherMat);
    belt.position.set(0, 0.04, 0);
    const buckle = new Mesh(buckleGeo, goldMat);
    buckle.position.set(0, 0.04, 0.34);
    g.add(belt, buckle);

    // Embossed bronze shoulder pauldron when archetype calls for it (Mason, Architect, Artificer)
    if (outfit.hasPauldron) {
      const pauldron = new Mesh(pauldronGeo, hammeredBronzeMat);
      pauldron.position.set(0.47, 0.77, 0);
      pauldron.rotation.z = -0.35;
      pauldron.castShadow = true;
      g.add(pauldron);
    }

    // Archetype-specific volumetric chest & over-garment layers
    switch (outfit.attire) {
      case "sovereign_mantle": {
        const mantle = new Mesh(shoulderDrapeGeo, capeMat);
        mantle.position.set(0, 0.66, 0);
        const lappet = new Mesh(lappetGeo, capeMat);
        lappet.position.set(0, -0.28, 0.40);
        const seal = new Mesh(broochGeo, goldMat);
        seal.position.set(0, 0.62, 0.46);
        const claspL = new Mesh(broochGeo, goldMat);
        claspL.scale.setScalar(0.7);
        claspL.position.set(-0.28, 0.74, 0.34);
        const claspR = new Mesh(broochGeo, goldMat);
        claspR.scale.setScalar(0.7);
        claspR.position.set(0.28, 0.74, 0.34);
        g.add(mantle, lappet, seal, claspL, claspR);
        break;
      }
      case "brocade_coat": {
        const leftPanel = new Mesh(lapelCoatGeo, trimMat);
        leftPanel.position.set(-0.24, 0.22, 0.03);
        const rightPanel = new Mesh(lapelCoatGeo, trimMat);
        rightPanel.position.set(0.24, 0.22, 0.03);
        const sash = new Mesh(sashGeo, capeMat);
        sash.position.set(0, 0.44, 0.05);
        sash.rotation.z = -0.44;
        const seal = new Mesh(broochGeo, goldMat);
        seal.position.set(0.02, 0.42, 0.36);
        g.add(leftPanel, rightPanel, sash, seal);
        break;
      }
      case "mason_harness": {
        const strapA = new Mesh(harnessStrapGeo, leatherMat);
        strapA.position.set(0, 0.44, 0.02);
        strapA.rotation.z = 0.52;
        const strapB = new Mesh(harnessStrapGeo, leatherMat);
        strapB.position.set(0, 0.44, 0.02);
        strapB.rotation.z = -0.52;
        const emblem = new Mesh(broochGeo, hammeredBronzeMat);
        emblem.scale.setScalar(1.15);
        emblem.position.set(0, 0.46, 0.34);
        const sideL = new Mesh(lappetGeo, leatherMat);
        sideL.scale.set(0.65, 0.78, 1);
        sideL.position.set(-0.34, -0.26, 0.10);
        const sideR = new Mesh(lappetGeo, leatherMat);
        sideR.scale.set(0.65, 0.78, 1);
        sideR.position.set(0.34, -0.26, 0.10);
        g.add(strapA, strapB, emblem, sideL, sideR);
        break;
      }
      case "weaver_shawl": {
        const shawl = new Mesh(shawlGeo, trimMat);
        shawl.position.set(0, 0.58, 0);
        const tail = new Mesh(lappetGeo, trimMat);
        tail.position.set(-0.28, -0.16, 0.35);
        tail.rotation.z = 0.08;
        const pin = new Mesh(broochGeo, goldMat);
        pin.scale.setScalar(0.85);
        pin.position.set(0.24, 0.68, 0.38);
        g.add(shawl, tail, pin);
        break;
      }
      case "stole": {
        const leftS = new Mesh(stoleGeo, capeMat);
        leftS.position.set(-0.20, 0.32, 0.05);
        const rightS = new Mesh(stoleGeo, capeMat);
        rightS.position.set(0.20, 0.32, 0.05);
        const barL = new Mesh(broochGeo, goldMat);
        barL.scale.setScalar(0.6);
        barL.position.set(-0.20, 0.56, 0.32);
        const barR = new Mesh(broochGeo, goldMat);
        barR.scale.setScalar(0.6);
        barR.position.set(0.20, 0.56, 0.32);
        g.add(leftS, rightS, barL, barR);
        break;
      }
      case "tabard": {
        const tabard = new Mesh(tabardGeo, capeMat);
        tabard.position.set(0, 0.24, 0.02);
        const emblem = new Mesh(broochGeo, goldMat);
        emblem.scale.setScalar(1.1);
        emblem.position.set(0, 0.44, 0.31);
        g.add(tabard, emblem);
        break;
      }
      case "sash": {
        const sash = new Mesh(sashGeo, trimMat);
        sash.position.set(0, 0.44, 0.04);
        sash.rotation.z = -0.44;
        const seal = new Mesh(broochGeo, goldMat);
        seal.position.set(0, 0.44, 0.34);
        g.add(sash, seal);
        break;
      }
      case "apron": {
        const apron = new Mesh(apronGeo, clothMat);
        apron.position.set(0, 0.14, 0.32);
        g.add(apron);
        break;
      }
      case "cloak":
      case "tunic":
      default: {
        // Sculpted draped collar shoulder wrap + front ceremonial woven lappet
        const collar = new Mesh(shoulderDrapeGeo, trimMat);
        collar.scale.set(0.95, 0.72, 0.95);
        collar.position.set(0, 0.68, 0);
        const lappet = new Mesh(lappetGeo, trimMat);
        lappet.scale.set(0.85, 0.88, 1);
        lappet.position.set(0, -0.26, 0.39);
        const clasp = new Mesh(broochGeo, goldMat);
        clasp.scale.setScalar(0.8);
        clasp.position.set(0, 0.70, 0.42);
        g.add(collar, lappet, clasp);
        break;
      }
    }

    torsoPivot.add(g);

    // Two-tier flowing back cape/cloak for caped guildmasters (animates smoothly with wind & stride!)
    if (outfit.hasCape || outfit.attire === "cloak") {
      const capePivot = new Group();
      capePivot.name = "FlowingCapeUpper";
      capePivot.position.set(0, 0.80, -0.26);

      const capeUpper = new Mesh(capeUpperGeo, capeMat);
      capeUpper.castShadow = true;
      capePivot.add(capeUpper);

      const capeLowerPivot = new Group();
      capeLowerPivot.name = "FlowingCapeLower";
      capeLowerPivot.position.set(0, -0.68, -0.05);
      const capeLower = new Mesh(capeLowerGeo, capeMat);
      capeLower.castShadow = true;
      const capeHem = new Mesh(capeTrimBarGeo, goldMat);
      capeHem.position.set(0, -0.64, -0.10);
      capeLowerPivot.add(capeLower, capeHem);

      capePivot.add(capeLowerPivot);
      torsoPivot.add(capePivot);
      return { capePivot, capeLowerPivot };
    }

    return { capePivot: null, capeLowerPivot: null };
  }

  /** Finely crafted multi-part 3D guild tool attached to the articulated right forearm (`rightElbowPivot`). */
  function addPropMesh(rightElbowPivot: Group, outfit: AgentOutfit, trimMat: MeshStandardMaterial) {
    const propGroup = new Group();
    propGroup.name = "CraftProp";
    propGroup.position.set(0.04, -0.40, 0.14);

    switch (outfit.prop) {
      case "astrolabe": {
        const handle = new Mesh(handleGeo, goldMat);
        handle.scale.set(0.8, 0.42, 0.8);
        handle.position.set(0, 0.04, 0.06);
        const outer = new Mesh(astrolabeOuterGeo, goldMat);
        outer.position.set(0, 0.30, 0.12);
        const inner = new Mesh(astrolabeInnerGeo, hammeredBronzeMat);
        inner.position.set(0, 0.30, 0.12);
        inner.rotation.y = Math.PI * 0.35;
        const orb = new Mesh(astrolabeOrbGeo, lapisMat);
        orb.position.set(0, 0.30, 0.12);
        propGroup.add(handle, outer, inner, orb);
        break;
      }
      case "scales": {
        const stem = new Mesh(handleGeo, goldMat);
        stem.scale.set(0.75, 0.72, 0.75);
        stem.position.set(0, 0.16, 0.08);
        const beam = new Mesh(scaleBeamGeo, goldMat);
        beam.position.set(0, 0.38, 0.08);
        for (const sx of [-0.22, 0.22] as const) {
          const cord = new Mesh(scaleCordGeo, goldMat);
          cord.position.set(sx, 0.25, 0.08);
          const pan = new Mesh(scalePanGeo, hammeredBronzeMat);
          pan.position.set(sx, 0.12, 0.08);
          propGroup.add(cord, pan);
        }
        propGroup.add(stem, beam);
        break;
      }
      case "scroll": {
        // Scribe's beveled terracotta clay cuneiform tablet + glowing cyber-lapis stylus
        const tab = new Mesh(tabletGeo, terracottaClayMat);
        tab.position.set(0.08, 0.14, 0.14);
        tab.rotation.set(-0.22, -0.35, 0.1);
        const stylus = new Mesh(stylusGeo, steelMat);
        stylus.position.set(-0.08, 0.18, 0.16);
        stylus.rotation.z = 0.22;
        const tip = new Mesh(astrolabeOrbGeo, stylusTipMat);
        tip.scale.setScalar(0.58);
        tip.position.set(-0.13, 0.42, 0.16);
        propGroup.add(tab, stylus, tip);
        break;
      }
      case "trowel": {
        // Mason's brass right-angle square + beveled steel trowel
        const barA = new Mesh(masonSquareBarGeo, goldMat);
        barA.position.set(0.04, 0.18, 0.14);
        const barB = new Mesh(masonSquareBarGeo, goldMat);
        barB.rotation.z = Math.PI * 0.5;
        barB.position.set(-0.10, 0.04, 0.14);
        const h = new Mesh(handleGeo, weatheredCedarMat);
        h.scale.set(0.9, 0.52, 0.9);
        h.rotation.x = Math.PI * 0.44;
        const blade = new Mesh(sawBladeGeo, steelMat);
        blade.scale.set(1.25, 0.55, 1);
        blade.rotation.x = Math.PI * 0.44;
        blade.position.set(0, -0.02, 0.24);
        propGroup.add(barA, barB, h, blade);
        break;
      }
      case "goblet": {
        const cup = new Mesh(gobletCupGeo, goldMat);
        cup.position.set(0, 0.22, 0.09);
        const stem = new Mesh(gobletStemGeo, goldMat);
        stem.position.set(0, 0.06, 0.09);
        propGroup.add(cup, stem);
        break;
      }
      case "compass": {
        const legL = new Mesh(compassLegGeo, goldMat);
        legL.position.set(-0.07, 0.08, 0.12);
        legL.rotation.z = -0.24;
        const legR = new Mesh(compassLegGeo, goldMat);
        legR.position.set(0.07, 0.08, 0.12);
        legR.rotation.z = 0.24;
        const hinge = new Mesh(astrolabeOrbGeo, hammeredBronzeMat);
        hinge.position.set(0, 0.31, 0.12);
        propGroup.add(legL, legR, hinge);
        break;
      }
      case "hammer": {
        const h = new Mesh(handleGeo, weatheredCedarMat);
        h.rotation.x = Math.PI * 0.40;
        const head = new Mesh(hammerHeadGeo, hammeredBronzeMat);
        head.position.set(0, 0.08, 0.28);
        propGroup.add(h, head);
        break;
      }
      case "saw": {
        const blade = new Mesh(sawBladeGeo, steelMat);
        blade.rotation.x = Math.PI * 0.44;
        blade.position.set(0, 0.02, 0.24);
        propGroup.add(blade);
        break;
      }
      case "satchel": {
        const bag = new Mesh(satchelGeo, leatherMat);
        bag.position.set(0.05, -0.08, 0.02);
        const clasp = new Mesh(broochGeo, goldMat);
        clasp.scale.setScalar(0.55);
        clasp.position.set(0.05, -0.04, 0.11);
        propGroup.add(bag, clasp);
        break;
      }
      case "sheaf": {
        const sh = new Mesh(sheafGeo, wheatMat);
        sh.rotation.x = 0.32;
        sh.position.set(0, 0.16, 0.10);
        const tie = new Mesh(beltGeo, trimMat);
        tie.scale.set(0.32, 0.55, 0.32);
        tie.position.set(0, 0.06, 0.07);
        propGroup.add(sh, tie);
        break;
      }
      case "shuttle":
      default: {
        const sh = new Mesh(shuttleGeo, weatheredCedarMat);
        sh.position.set(0.02, 0.04, 0.12);
        sh.rotation.y = 0.35;
        const bobbin = new Mesh(astrolabeOrbGeo, trimMat);
        bobbin.scale.set(1.3, 0.65, 0.65);
        bobbin.position.set(0.02, 0.04, 0.12);
        propGroup.add(sh, bobbin);
        break;
      }
    }

    rightElbowPivot.add(propGroup);
  }

  function buildActor(agent: AgentDistrictData, idx: number): AgentActor {
    const id = getAgentColorIdentity(agent.seat, agent.index ?? idx);
    const outfit = getAgentOutfit(agent.seat, agent.specialization);
    const h = seatHash(agent.seat);

    const root = new Group();
    root.name = `AgentChar_${agent.seat}`;

    // Earthy satin-matte glazed ceramic lacquer & rich woven Mesopotamian textiles
    const lacquerMat = new MeshStandardMaterial({
      color: harmonizeCeramicColor(id.baseHex, new Color()),
      roughness: 0.48,
      metalness: 0.20,
    });
    const clothMat = new MeshStandardMaterial({
      color: new Color(outfit.clothHex).lerp(NATURAL_LINEN_CLAY, 0.14),
      roughness: 0.88,
      metalness: 0.01,
      side: DoubleSide,
    });
    const trimMat = new MeshStandardMaterial({
      color: new Color(outfit.trimHex).lerp(NATURAL_LINEN_CLAY, 0.16),
      roughness: 0.78,
      metalness: 0.06,
      side: DoubleSide,
    });
    const capeMat = new MeshStandardMaterial({
      color: new Color(outfit.capeHex).lerp(NATURAL_LINEN_CLAY, 0.12),
      roughness: 0.82,
      metalness: 0.04,
      side: DoubleSide,
    });
    const blanketMat = new MeshStandardMaterial({
      color: harmonizeWovenDyeColor(id.baseHex, new Color()),
      roughness: 0.90,
      metalness: 0.0,
    });
    const canopyTrimMat = new MeshStandardMaterial({
      color: harmonizeWovenDyeColor(id.baseHex, new Color()),
      roughness: 0.86,
      metalness: 0.02,
    });
    const plinthBandMat = new MeshStandardMaterial({
      color: ANTIQUE_BRONZE_BAND.clone(),
      roughness: 0.44,
      metalness: 0.56,
    });
    const plinthInlayMat = new MeshBasicMaterial({
      color: MUTED_BRONZE.clone(),
      transparent: true,
      opacity: 0.30,
      side: DoubleSide,
      depthWrite: false,
    });
    const policyRuneMat = new MeshBasicMaterial({
      color: 0xf6cf68,
      transparent: true,
      opacity: 0.0,
      side: DoubleSide,
      depthWrite: false,
    });

    const eyePalette = [0x6fd4f8, 0xf2cd6a, 0x8be4f5] as const;
    const awakeEyeHex = eyePalette[h % eyePalette.length]!;
    const eyeLeftMat = new MeshBasicMaterial({ color: awakeEyeHex });
    const eyeRightMat = new MeshBasicMaterial({ color: awakeEyeHex });
    const mouthMat = new MeshBasicMaterial({ color: awakeEyeHex });

    // 1. Sculpted Warm Carved-Travertine & Inlaid-Bronze Octagonal Guild Plinth (ZERO stark white flat puck!)
    const plinthGroup = new Group();
    plinthGroup.name = "OctagonalGuildPlinth";
    const plinthBase = new Mesh(plinthBaseGeo, travertineDarkMat);
    plinthBase.position.y = 0.028;
    plinthBase.receiveShadow = true;
    const plinthBand = new Mesh(plinthBandGeo, plinthBandMat);
    plinthBand.position.y = 0.068;
    const plinthTop = new Mesh(plinthTopGeo, travertineMat);
    plinthTop.position.y = 0.102;
    plinthTop.receiveShadow = true;
    const plinthInlay = new Mesh(plinthInlayGeo, plinthInlayMat);
    plinthInlay.position.y = 0.126;
    plinthGroup.add(plinthBase, plinthBand, plinthTop, plinthInlay);

    // Subtle inlaid antique-bronze corner studs on the octagonal rim
    for (let si = 0; si < 4; si++) {
      const ang = (si * Math.PI) / 2 + Math.PI / 4;
      const stud = new Mesh(plinthStudGeo, hammeredBronzeMat);
      stud.position.set(Math.cos(ang) * 0.72, 0.125, Math.sin(ang) * 0.72);
      plinthGroup.add(stud);
    }
    root.add(plinthGroup);

    // 2. Architecturally Grounded Mesopotamian Shaded Courtyard Pavilion / Loggia (for Asleep rest)
    const pavilionGroup = new Group();
    pavilionGroup.name = "ShadedRestPavilion";
    pavilionGroup.position.set(PAVILION_LOCAL_X, 0, PAVILION_LOCAL_Z);
    pavilionGroup.visible = false;

    const daisStep = new Mesh(daisStepGeo, travertineDarkMat);
    daisStep.position.set(0, 0.03, 0);
    daisStep.receiveShadow = true;
    const dais = new Mesh(daisGeo, travertineMat);
    dais.position.set(0, 0.07, 0);
    dais.castShadow = true;
    dais.receiveShadow = true;
    pavilionGroup.add(daisStep, dais);

    for (const [px, pz] of [[-0.96, -1.34], [0.96, -1.34], [-0.96, 1.34], [0.96, 1.34]] as const) {
      const pBase = new Mesh(pillarBaseGeo, travertineDarkMat);
      pBase.position.set(px, 0.20, pz);
      const pillar = new Mesh(pillarGeo, weatheredCedarMat);
      pillar.position.set(px, 1.14, pz);
      pillar.castShadow = true;
      pavilionGroup.add(pBase, pillar);
    }
    for (const bx of [-0.96, 0.96] as const) {
      const longBeam = new Mesh(beamLongGeo, weatheredCedarMat);
      longBeam.position.set(bx, 2.08, 0);
      longBeam.castShadow = true;
      pavilionGroup.add(longBeam);
    }
    for (const bz of [-1.34, 0.0, 1.34] as const) {
      const shortBeam = new Mesh(beamShortGeo, weatheredCedarMat);
      shortBeam.position.set(0, 2.11, bz);
      pavilionGroup.add(shortBeam);
    }

    const canopyCloth = new Mesh(canopyClothGeo, unbleachedLinenMat);
    canopyCloth.position.set(0, 2.18, 0);
    canopyCloth.castShadow = true;
    canopyCloth.receiveShadow = true;
    pavilionGroup.add(canopyCloth);

    for (const sx of [-1.14, 1.14] as const) {
      const trimLong = new Mesh(canopyTrimLongGeo, canopyTrimMat);
      trimLong.position.set(sx, 2.09, 0);
      pavilionGroup.add(trimLong);
    }
    for (const sz of [-1.51, 1.51] as const) {
      const trimShort = new Mesh(canopyTrimShortGeo, canopyTrimMat);
      trimShort.position.set(0, 2.09, sz);
      pavilionGroup.add(trimShort);
    }

    const daybedFrame = new Mesh(daybedFrameGeo, weatheredCedarMat);
    daybedFrame.position.set(0, 0.34, 0);
    daybedFrame.castShadow = true;
    daybedFrame.receiveShadow = true;
    pavilionGroup.add(daybedFrame);

    for (const [lx, lz] of [[-0.46, -0.96], [0.46, -0.96], [-0.46, 0.96], [0.46, 0.96]] as const) {
      const leg = new Mesh(daybedLegGeo, weatheredCedarMat);
      leg.position.set(lx, 0.22, lz);
      pavilionGroup.add(leg);
    }
    const headBoard = new Mesh(daybedHeadGeo, weatheredCedarMat);
    headBoard.position.set(0, 0.54, -1.03);
    headBoard.castShadow = true;
    const footBoard = new Mesh(daybedFootGeo, weatheredCedarMat);
    footBoard.position.set(0, 0.44, 1.03);
    const mattress = new Mesh(mattressGeo, warmIvoryMattressMat);
    mattress.position.set(0, 0.49, 0);
    mattress.receiveShadow = true;
    const bolster = new Mesh(bolsterGeo, unbleachedLinenMat);
    bolster.position.set(0, 0.62, -0.74);
    const blanket = new Mesh(blanketGeo, blanketMat);
    blanket.position.set(0, 0.68, 0.28);
    blanket.castShadow = true;
    const blanketFold = new Mesh(blanketFoldGeo, unbleachedLinenMat);
    blanketFold.position.set(0, 0.70, -0.32);
    pavilionGroup.add(headBoard, footBoard, mattress, bolster, blanket, blanketFold);
    root.add(pavilionGroup);

    // 3. Articulated Smooth Sculpted 3D Android Guildmaster (`CITIZEN_SCALE = 0.72` -> `~2.20u` standing)
    const characterRoot = new Group();
    characterRoot.name = "CitizenStrollAnchor";
    const characterPivot = new Group();
    characterPivot.name = "AndroidBody";
    characterPivot.scale.setScalar(CITIZEN_SCALE);

    const hipGroup = new Group();
    hipGroup.name = "HipRoot";
    characterPivot.add(hipGroup);

    // Articulated Left Leg (Hip -> Thigh -> Knee -> Shin + Sculpted Greave Boot)
    const leftHipPivot = new Group();
    leftHipPivot.position.set(-0.19, 1.12, 0);
    const leftThigh = new Mesh(thighGeo, lacquerMat);
    leftThigh.position.set(0, -0.26, 0);
    leftThigh.castShadow = true;
    const leftKneePivot = new Group();
    leftKneePivot.position.set(0, -0.52, 0);
    const leftKneeCap = new Mesh(kneeJointGeo, bronzeJointMat);
    const leftShin = new Mesh(shinGeo, lacquerMat);
    leftShin.position.set(0, -0.23, 0);
    leftShin.castShadow = true;
    const leftBootCuff = new Mesh(bootCuffGeo, trimMat);
    leftBootCuff.position.set(0, -0.36, 0);
    const leftBoot = new Mesh(bootGeo, leatherMat);
    leftBoot.position.set(0, -0.51, 0.04);
    leftBoot.castShadow = true;
    leftKneePivot.add(leftKneeCap, leftShin, leftBootCuff, leftBoot);
    leftHipPivot.add(leftThigh, leftKneePivot);
    hipGroup.add(leftHipPivot);

    // Articulated Right Leg (Hip -> Thigh -> Knee -> Shin + Sculpted Greave Boot)
    const rightHipPivot = new Group();
    rightHipPivot.position.set(0.19, 1.12, 0);
    const rightThigh = new Mesh(thighGeo, lacquerMat);
    rightThigh.position.set(0, -0.26, 0);
    rightThigh.castShadow = true;
    const rightKneePivot = new Group();
    rightKneePivot.position.set(0, -0.52, 0);
    const rightKneeCap = new Mesh(kneeJointGeo, bronzeJointMat);
    const rightShin = new Mesh(shinGeo, lacquerMat);
    rightShin.position.set(0, -0.23, 0);
    rightShin.castShadow = true;
    const rightBootCuff = new Mesh(bootCuffGeo, trimMat);
    rightBootCuff.position.set(0, -0.36, 0);
    const rightBoot = new Mesh(bootGeo, leatherMat);
    rightBoot.position.set(0, -0.51, 0.04);
    rightBoot.castShadow = true;
    rightKneePivot.add(rightKneeCap, rightShin, rightBootCuff, rightBoot);
    rightHipPivot.add(rightThigh, rightKneePivot);
    hipGroup.add(rightHipPivot);

    // Pelvis bridge
    const pelvis = new Mesh(pelvisGeo, bronzeJointMat);
    pelvis.position.set(0, 1.18, 0);
    hipGroup.add(pelvis);

    // Articulated Torso Pivot (drives torso twist, chest breathing, proud survey lean & cape attachment!)
    const torsoPivot = new Group();
    torsoPivot.name = "TorsoPivot";
    torsoPivot.position.set(0, 1.24, 0);
    hipGroup.add(torsoPivot);

    const waistRing = new Mesh(waistRingGeo, bronzeJointMat);
    waistRing.position.set(0, 0.04, 0);
    const torso = new Mesh(torsoGeo, lacquerMat);
    torso.position.set(0, 0.46, 0);
    torso.castShadow = true;
    const neck = new Mesh(neckGeo, bronzeJointMat);
    neck.position.set(0, 0.96, 0);
    torsoPivot.add(waistRing, torso, neck);

    // Distinct 3D Guildmaster clothing + flowing two-tier cape
    const { capePivot, capeLowerPivot } = addAttireMeshes(torsoPivot, outfit, clothMat, trimMat, capeMat);

    // Articulated Left Arm (Shoulder -> Upper Arm -> Elbow -> Lower Forearm + Hand)
    const leftShoulderPivot = new Group();
    leftShoulderPivot.position.set(-0.50, 0.80, 0);
    const leftShoulder = new Mesh(shoulderCapGeo, lacquerMat);
    const leftUpperArm = new Mesh(upperArmGeo, lacquerMat);
    leftUpperArm.position.set(0, -0.19, 0);
    leftUpperArm.castShadow = true;
    const leftElbowPivot = new Group();
    leftElbowPivot.position.set(0, -0.38, 0);
    const leftElbowCap = new Mesh(elbowJointGeo, bronzeJointMat);
    const leftLowerArm = new Mesh(lowerArmGeo, lacquerMat);
    leftLowerArm.position.set(0, -0.19, 0);
    leftLowerArm.castShadow = true;
    const leftHand = new Mesh(handGeo, bronzeJointMat);
    leftHand.position.set(0, -0.40, 0);
    leftElbowPivot.add(leftElbowCap, leftLowerArm, leftHand);
    leftShoulderPivot.add(leftShoulder, leftUpperArm, leftElbowPivot);
    torsoPivot.add(leftShoulderPivot);

    // Articulated Right Arm (Shoulder -> Upper Arm -> Elbow -> Lower Forearm + Bracer + Hand + Held Guild Tool)
    const rightShoulderPivot = new Group();
    rightShoulderPivot.position.set(0.50, 0.80, 0);
    const rightShoulder = new Mesh(shoulderCapGeo, lacquerMat);
    const rightUpperArm = new Mesh(upperArmGeo, lacquerMat);
    rightUpperArm.position.set(0, -0.19, 0);
    rightUpperArm.castShadow = true;
    const rightElbowPivot = new Group();
    rightElbowPivot.position.set(0, -0.38, 0);
    const rightElbowCap = new Mesh(elbowJointGeo, bronzeJointMat);
    const rightLowerArm = new Mesh(lowerArmGeo, lacquerMat);
    rightLowerArm.position.set(0, -0.19, 0);
    rightLowerArm.castShadow = true;
    const rightBracer = new Mesh(bracerGeo, goldMat);
    rightBracer.position.set(0, -0.28, 0);
    const rightHand = new Mesh(handGeo, bronzeJointMat);
    rightHand.position.set(0, -0.40, 0);
    rightElbowPivot.add(rightElbowCap, rightLowerArm, rightBracer, rightHand);
    addPropMesh(rightElbowPivot, outfit, trimMat);

    // Delicate golden policy-orchestration rune ring floating gently above the right hand when policies fire!
    const policyRuneMesh = new Mesh(policyRuneGeo, policyRuneMat);
    policyRuneMesh.position.set(0.05, -0.12, 0.24);
    policyRuneMesh.visible = false;
    rightElbowPivot.add(policyRuneMesh);

    rightShoulderPivot.add(rightShoulder, rightUpperArm, rightElbowPivot);
    torsoPivot.add(rightShoulderPivot);

    // Smooth Sculpted Ceramic Head + Recessed Obsidian Glass Visor + Expressive Blinking / Crescent Eyes + Headgear
    const headPivot = new Group();
    headPivot.position.set(0, 1.38, 0);

    const headShell = new Mesh(headGeo, lacquerMat);
    headShell.castShadow = true;
    const earL = new Mesh(earPodGeo, bronzeJointMat);
    earL.position.set(-0.39, 0.0, 0);
    const earR = new Mesh(earPodGeo, bronzeJointMat);
    earR.position.set(0.39, 0.0, 0);
    headPivot.add(headShell, earL, earR);

    const visor = new Mesh(visorGeo, visorMat);
    visor.position.set(0, -0.02, 0.08);
    visor.rotation.y = Math.PI * 0.5;
    headPivot.add(visor);

    // Normal pill optics (blink via scale.y, become thin calm amber slits when asleep)
    const eyeLeftMesh = new Mesh(eyeGeo, eyeLeftMat);
    eyeLeftMesh.position.set(-0.13, 0.035, 0.415);
    const eyeRightMesh = new Mesh(eyeGeo, eyeRightMat);
    eyeRightMesh.position.set(0.13, 0.035, 0.415);

    // Crescent-happy upward arcs (shown during celebratory / active / broadcasting / selected greeting moments!)
    const happyEyeLeftMesh = new Mesh(happyEyeGeo, eyeLeftMat);
    happyEyeLeftMesh.position.set(-0.13, 0.015, 0.422);
    happyEyeLeftMesh.visible = false;
    const happyEyeRightMesh = new Mesh(happyEyeGeo, eyeRightMat);
    happyEyeRightMesh.position.set(0.13, 0.015, 0.422);
    happyEyeRightMesh.visible = false;

    const mouthMesh = new Mesh(mouthGeo, mouthMat);
    mouthMesh.position.set(0, -0.095, 0.41);
    headPivot.add(eyeLeftMesh, eyeRightMesh, happyEyeLeftMesh, happyEyeRightMesh, mouthMesh);

    addHeadgearMeshes(headPivot, outfit, clothMat, trimMat, capeMat);
    torsoPivot.add(headPivot);
    characterRoot.add(characterPivot);
    root.add(characterRoot);

    // 4. Delicate Warm-Gold Floating Sleep Wisps above Shaded Pavilion Pillow
    const zzzGroup = new Group();
    zzzGroup.name = "SleepWisps";
    zzzGroup.position.set(PAVILION_LOCAL_X, 0, PAVILION_LOCAL_Z);
    zzzGroup.visible = false;
    const zzzSprites: { sprite: Sprite; mat: SpriteMaterial; offset: number }[] = [];
    for (let zi = 0; zi < 3; zi++) {
      const mat = new SpriteMaterial({
        map: (zi === 1 ? wispTexPair : wispTexSmall) ?? undefined,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const sp = new Sprite(mat);
      sp.renderOrder = 7;
      zzzGroup.add(sp);
      zzzSprites.push({ sprite: sp, mat, offset: zi / 3 });
    }
    root.add(zzzGroup);
    group.add(root);

    const initSleep = agent.awake ? 0 : 1;
    const actor: AgentActor = {
      seat: agent.seat,
      root,
      plinthGroup,
      plinthInlayMat,
      plinthBandMat,
      pavilionGroup,
      characterRoot,
      characterPivot,
      hipGroup,
      torsoPivot,
      headPivot,
      leftShoulderPivot,
      leftElbowPivot,
      rightShoulderPivot,
      rightElbowPivot,
      leftHipPivot,
      leftKneePivot,
      rightHipPivot,
      rightKneePivot,
      capePivot,
      capeLowerPivot,
      policyRuneMesh,
      policyRuneMat,
      eyeLeftMesh,
      eyeRightMesh,
      happyEyeLeftMesh,
      happyEyeRightMesh,
      mouthMesh,
      eyeLeftMat,
      eyeRightMat,
      mouthMat,
      lacquerMat,
      clothMat,
      trimMat,
      capeMat,
      blanketMat,
      canopyTrimMat,
      zzzGroup,
      zzzSprites,
      awake: agent.awake,
      selected: false,
      policiesFiredToday: agent.firingsToday ?? 0,
      actionsToday: 0,
      postedToday: Boolean(agent.boardPost?.updatedToday),
      buildingToday: (agent.pendingBuildsToday ?? 0) + (agent.pendingUpgradesToday ?? 0) > 0,
      sleepBlend: initSleep,
      selectBlend: 0,
      awakeEyeHex,
      phase: (h % 628) * 0.01,
      cyclePeriod: 16.0 + ((h >>> 7) % 50) * 0.1,
      blinkPeriod: 3.4 + ((h >>> 11) % 22) * 0.1,
      anchorX: 0,
      anchorY: 0,
      anchorZ: 0,
      anchorYaw: 0,
      curLocalX: initSleep > 0.5 ? PAVILION_LOCAL_X : 0,
      curLocalZ: initSleep > 0.5 ? PAVILION_LOCAL_Z : 0,
      curFacingYaw: 0,
      active: true,
    };
    return actor;
  }

  function disposeActorMaterials(a: AgentActor) {
    a.plinthInlayMat.dispose();
    a.plinthBandMat.dispose();
    a.policyRuneMat.dispose();
    a.eyeLeftMat.dispose();
    a.eyeRightMat.dispose();
    a.mouthMat.dispose();
    a.lacquerMat.dispose();
    a.clothMat.dispose();
    a.trimMat.dispose();
    a.capeMat.dispose();
    a.blanketMat.dispose();
    a.canopyTrimMat.dispose();
    for (const z of a.zzzSprites) z.mat.dispose();
  }

  function updateVisibility() {
    group.visible = visibleFlag && lodVisible;
  }

  function sync(
    frame: ResearchDayFrame,
    plazaAnchors: ReadonlyMap<string, DistrictPlazaAnchor>,
    selectedSeat: string | null,
  ) {
    if (disposed) return;

    for (const a of actors.values()) {
      a.active = false;
    }

    for (let i = 0; i < frame.agents.length; i++) {
      const ag = frame.agents[i]!;
      const anchor = plazaAnchors.get(ag.seat);
      if (!anchor) continue;

      let actor = actors.get(ag.seat);
      const isNew = !actor;
      if (!actor) {
        actor = buildActor(ag, i);
        actors.set(ag.seat, actor);
      }

      actor.active = true;
      actor.root.visible = true;
      actor.awake = ag.awake;
      actor.selected = selectedSeat === ag.seat;

      // Sync real telemetry driving expressive plaza animations
      const todayActions = (ag.recentActions ?? []).filter((item) => item.day === frame.day);
      const builtToday =
        (ag.pendingBuildsToday ?? 0) + (ag.pendingUpgradesToday ?? 0) > 0 ||
        todayActions.some((item) => item.kind === "built" || item.kind === "upgraded");
      actor.policiesFiredToday = ag.firingsToday ?? 0;
      actor.actionsToday = todayActions.length + (ag.pendingBuildsToday ?? 0) + (ag.pendingUpgradesToday ?? 0);
      actor.postedToday = Boolean(ag.boardPost?.updatedToday);
      actor.buildingToday = builtToday;

      // Harmonize exact Color Nickname lacquer & muted Mesopotamian woven textiles
      const id = getAgentColorIdentity(ag.seat, ag.index ?? i);
      harmonizeCeramicColor(id.baseHex, actor.lacquerMat.color);
      harmonizeWovenDyeColor(id.baseHex, actor.blanketMat.color);
      harmonizeWovenDyeColor(id.baseHex, actor.canopyTrimMat.color);
      actor.plinthInlayMat.color.copy(actor.selected ? SELECTED_GOLD : MUTED_BRONZE);
      actor.plinthBandMat.color.copy(actor.selected ? SELECTED_GOLD : ANTIQUE_BRONZE_BAND);

      // Lock anchor directly without resetting animation phase or sleepBlend
      actor.anchorX = anchor.x;
      actor.anchorY = anchor.y;
      actor.anchorZ = anchor.z;
      actor.anchorYaw = anchor.yaw;
      if (isNew) {
        actor.root.position.set(anchor.x, anchor.y, anchor.z);
        actor.root.rotation.y = anchor.yaw;
        actor.sleepBlend = ag.awake ? 0 : 1;
      }
    }

    for (const a of actors.values()) {
      if (!a.active) a.root.visible = false;
    }
  }

  function setVisible(visible: boolean) {
    visibleFlag = visible;
    updateVisibility();
  }

  function setLodAltitude(altitude: number, renderDistMult = 1.0) {
    lodVisible = altitude < 305 * Math.max(0.65, renderDistMult);
    updateVisibility();
  }

  function animate(elapsedSec: number, dtRaw: number, paused = false) {
    if (disposed || !group.visible) return;
    const dt = paused ? 0 : Math.min(0.08, Math.max(0, dtRaw));
    const blendRate = dt > 0 ? Math.min(1, dt * 3.8) : 0;

    for (const a of actors.values()) {
      if (!a.active) continue;

      // Smoothly track district plaza anchor
      const posStep = dt > 0 ? Math.min(1, dt * 10.0) : 1;
      a.root.position.x = lerp(a.root.position.x, a.anchorX, posStep);
      a.root.position.y = lerp(a.root.position.y, a.anchorY, posStep);
      a.root.position.z = lerp(a.root.position.z, a.anchorZ, posStep);
      a.root.rotation.y = a.anchorYaw;

      // Smooth Awake <-> Asleep transition
      const targetSleep = a.awake ? 0 : 1;
      if (blendRate > 0) {
        a.sleepBlend = lerp(a.sleepBlend, targetSleep, blendRate);
        if (Math.abs(a.sleepBlend - targetSleep) < 0.004) a.sleepBlend = targetSleep;
      } else {
        a.sleepBlend = targetSleep;
      }
      const s = a.sleepBlend;
      const awakeW = 1 - s;

      // Smooth Selected greeting blend
      const targetSelect = a.selected && a.awake ? 1 : 0;
      a.selectBlend = blendRate > 0 ? lerp(a.selectBlend, targetSelect, blendRate * 1.2) : targetSelect;
      const selW = a.selectBlend;

      // Shaded Mesopotamian pavilion visibility
      a.pavilionGroup.visible = s > 0.04;
      if (a.pavilionGroup.visible) {
        const pop = smoothstep01(Math.min(1, s * 1.6));
        a.pavilionGroup.scale.set(pop, pop, pop);
      }

      // Octagonal carved-travertine & inlaid-bronze plinth (glows subtle burnished gold ONLY when selected!)
      a.plinthGroup.visible = awakeW > 0.15 || a.selected;
      a.plinthGroup.position.set(0, 0, 0.24);
      a.plinthInlayMat.opacity = a.selected
        ? 0.86 + 0.12 * Math.sin(elapsedSec * 4.0)
        : 0.28 * awakeW;

      // ---- 1. Multi-Waypoint Plaza Patrol ----
      const patrol = samplePlazaPatrol(elapsedSec, a.phase, a.cyclePeriod);
      const activeWalk = patrol.walkSpeed * awakeW * (1 - selW * 0.85);
      const pauseW = (1 - activeWalk) * awakeW;
      const gestureGate = patrol.pauseBlend * pauseW * (1 - selW);

      // Select dominant telemetry-driven pause pose
      // Keep a firing readable during a short day even between patrol stops.
      const conducting = .5 + .5*Math.sin(elapsedSec*3.4+a.phase);
      const orchestrateW = a.policiesFiredToday > 0
        ? Math.max(gestureGate, awakeW * (.46 + .32*conducting)*(1-selW)) : 0;
      const broadcastW = a.postedToday && orchestrateW < 0.35 ? gestureGate : a.postedToday && patrol.spotIndex === 0 ? gestureGate : 0;
      const surveyW =
        orchestrateW < 0.25 && broadcastW < 0.25
          ? gestureGate * (a.buildingToday || a.actionsToday > 0 ? 1 : .62)
          : 0;
      const ambientInspectW = Math.max(0, gestureGate - Math.max(orchestrateW, broadcastW, surveyW));

      // Blend horizontal position cleanly between patrol & shaded pavilion daybed
      const localX = lerp(patrol.lx, PAVILION_LOCAL_X, s);
      const localZ = lerp(patrol.lz, PAVILION_LOCAL_Z, s);
      a.curLocalX = localX;
      a.curLocalZ = localZ;

      const targetFacing = s > 0.5 ? 0 : lerp(patrol.yaw, 0, selW);
      a.curFacingYaw =
        dt > 0
          ? a.curFacingYaw + wrapAngleDiff(targetFacing, a.curFacingYaw) * Math.min(1, dt * 6.5)
          : targetFacing;

      // ---- 2. Stride Mechanics, Hip Bob, Chest Breathing & Reclined Rest ----
      const stridePhase = elapsedSec * 6.4 + a.phase * 2.0;
      const strideSin = Math.sin(stridePhase);
      const walkBounce = Math.abs(strideSin) * 0.052 * activeWalk;
      const breath = Math.sin(elapsedSec * (s > 0.5 ? 1.45 : 2.0) + a.phase);
      const standingY = 0.095 + walkBounce + breath * 0.012 * pauseW;
      const sleepingY = 0.67 + breath * 0.010;
      const sleepingZOffset = 1.15;

      a.characterRoot.position.set(
        localX,
        lerp(standingY, sleepingY, s),
        localZ + sleepingZOffset * s,
      );
      a.characterRoot.rotation.set(0, lerp(a.curFacingYaw, 0, s), 0);

      // Subtle forward walking lean, relaxed weight shift when paused, `-PI/2` when reclined in pavilion
      const weightShift = Math.sin(elapsedSec * 0.7 + a.phase) * 0.028 * pauseW;
      a.characterPivot.rotation.set(
        lerp(activeWalk * 0.075, -Math.PI * 0.5, s),
        0,
        weightShift,
      );

      // Subtle hip lateral sway during walk
      a.hipGroup.position.set(strideSin * 0.03 * activeWalk, 0, 0);

      // Counter-rotating torso twist during walk + proud chest-lift during survey/broadcast + breathing expansion!
      const torsoTwist =
        -strideSin * 0.14 * activeWalk +
        Math.sin(elapsedSec * 1.4 + a.phase) * 0.14 * surveyW +
        Math.sin(elapsedSec * 2.4 + a.phase) * 0.08 * broadcastW;
      const torsoLeanX =
        -0.06 * surveyW +
        0.04 * orchestrateW +
        Math.sin(elapsedSec * 3.0 + a.phase) * 0.04 * selW;
      a.torsoPivot.rotation.set(torsoLeanX * awakeW, torsoTwist * awakeW, -weightShift * 0.6);

      // Serene chest-breathing scale expansion (especially calm and noticeable when reclined asleep!)
      const breathScale = 1 + breath * (s > 0.5 ? 0.032 : 0.014);
      a.torsoPivot.scale.set(1 + breath * 0.012, 1, breathScale);

      // ---- 3. Articulated Legs with Real Knee-Bend ----
      const leftHipX = strideSin * 0.44 * activeWalk + 0.10 * s;
      const rightHipX = -strideSin * 0.44 * activeWalk + 0.08 * s;
      // Swing leg bends backward at the knee cleanly during mid-stride; relaxed gentle knee bend when asleep
      const leftKneeBend = Math.max(0, Math.sin(stridePhase - 0.7)) * 0.68 * activeWalk + 0.18 * s;
      const rightKneeBend = Math.max(0, Math.sin(stridePhase + Math.PI - 0.7)) * 0.68 * activeWalk + 0.14 * s;
      a.leftHipPivot.rotation.set(leftHipX, 0, 0);
      a.rightHipPivot.rotation.set(rightHipX, 0, 0);
      a.leftKneePivot.rotation.set(leftKneeBend, 0, 0);
      a.rightKneePivot.rotation.set(rightKneeBend, 0, 0);

      // ---- 4. Articulated Shoulders & Elbows (Walk Swing + Telemetry Poses + Selected Greeting) ----
      const waveCycle = Math.sin(elapsedSec * 3.2 + a.phase);
      const conductCycle = Math.sin(elapsedSec * 2.5 + a.phase);
      const speakCycle = Math.sin(elapsedSec * 4.4 + a.phase);

      // Right arm (holds guild tool / stylus / astrolabe)
      const rWalkShX = -strideSin * 0.36;
      const rWalkElX = -0.22 - Math.max(0, -strideSin) * 0.34;
      const rPoseShX =
        -0.16 -
        0.64 * orchestrateW -
        (0.46 + 0.16 * speakCycle) * broadcastW -
        (0.32 + 0.14 * Math.sin(elapsedSec * 1.5 + a.phase)) * surveyW -
        0.34 * ambientInspectW -
        (0.68 + 0.14 * Math.sin(elapsedSec * 5.2)) * selW;
      const rPoseElX =
        -0.28 -
        (0.62 + 0.12 * conductCycle) * orchestrateW -
        (0.54 + 0.18 * speakCycle) * broadcastW -
        0.38 * surveyW -
        (0.48 + 0.10 * waveCycle) * ambientInspectW -
        (0.72 + 0.22 * Math.sin(elapsedSec * 5.2)) * selW;
      const rPoseShZ =
        0.10 +
        0.18 * surveyW +
        0.16 * broadcastW +
        0.24 * selW;

      a.rightShoulderPivot.rotation.set(
        lerp(lerp(rPoseShX, rWalkShX, activeWalk), -0.14, s),
        0,
        lerp(rPoseShZ, 0.08, s),
      );
      a.rightElbowPivot.rotation.set(
        lerp(lerp(rPoseElX, rWalkElX, activeWalk), -0.34, s),
        0,
        0,
      );

      // Left arm (counter-swing in walk, conducting arc in policy pose, emphatic gesture in broadcast, proud hip rest in survey)
      const lWalkShX = strideSin * 0.38;
      const lWalkElX = -0.18 - Math.max(0, strideSin) * 0.32;
      const lPoseShX =
        0.06 -
        (0.36 + 0.14 * conductCycle) * orchestrateW -
        (0.42 - 0.16 * speakCycle) * broadcastW +
        0.12 * surveyW;
      const lPoseElX =
        -0.18 -
        (0.56 - 0.16 * conductCycle) * orchestrateW -
        (0.52 - 0.16 * speakCycle) * broadcastW -
        0.62 * surveyW;
      const lPoseShZ =
        -0.09 -
        0.18 * broadcastW -
        0.22 * surveyW -
        0.10 * orchestrateW;

      a.leftShoulderPivot.rotation.set(
        lerp(lerp(lPoseShX, lWalkShX, activeWalk), -0.10, s),
        0,
        lerp(lPoseShZ, -0.06, s),
      );
      a.leftElbowPivot.rotation.set(
        lerp(lerp(lPoseElX, lWalkElX, activeWalk), -0.30, s),
        0,
        0,
      );

      // Delicate golden rune pulse above right hand during Policy-Orchestrating pose!
      const showRune = orchestrateW > 0.18 && awakeW > 0.5;
      a.policyRuneMesh.visible = showRune;
      if (showRune) {
        a.policyRuneMesh.rotation.z = elapsedSec * 1.4 + a.phase;
        const pulse = 0.85 + 0.18 * Math.sin(elapsedSec * 4.2 + a.phase);
        a.policyRuneMesh.scale.setScalar(pulse);
        a.policyRuneMat.opacity = Math.min(0.85, orchestrateW * 0.82);
      }

      // ---- 5. Flowing Two-Tier Cape / Cloak Billow ----
      if (a.capePivot && a.capeLowerPivot) {
        const breeze = Math.sin(elapsedSec * 1.9 + a.phase) * 0.055;
        const strideSweep = activeWalk * (0.24 + Math.abs(strideSin) * 0.10);
        const upperPitch = lerp(0.06 + breeze + strideSweep, 0.02, s);
        const lowerWave = Math.sin(elapsedSec * 2.4 + a.phase - 0.8) * 0.075 + activeWalk * 0.14;
        a.capePivot.rotation.set(upperPitch, 0, Math.sin(elapsedSec * 1.3 + a.phase) * 0.03 * awakeW);
        a.capeLowerPivot.rotation.set(lerp(lowerWave, 0.0, s), 0, 0);
      }

      // ---- 6. Expressive Head Movement, Blinking & Emotional Visor Eyes ----
      const headLookY =
        (Math.sin(elapsedSec * 0.82 + a.phase) * 0.28 * pauseW * (1 - selW) +
          Math.sin(elapsedSec * 1.9 + a.phase) * 0.16 * broadcastW +
          Math.sin(elapsedSec * 0.5 + a.phase) * 0.08 * activeWalk) *
        awakeW;
      const headTiltX =
        (Math.sin(elapsedSec * 1.15 + a.phase * 1.3) * 0.045 +
          0.11 * orchestrateW -
          0.06 * surveyW +
          Math.sin(elapsedSec * 4.2) * 0.09 * selW) *
        awakeW;
      a.headPivot.rotation.set(headTiltX, headLookY, Math.sin(elapsedSec * 0.9 + a.phase) * 0.03 * pauseW);

      // Periodic natural eye blinks + crescent-happy eyes when celebrating/broadcasting/selected + amber slits when asleep
      const isAsleep = s > 0.5;
      const isHappy = !isAsleep && (selW > 0.35 || broadcastW > 0.35 || surveyW > 0.45);
      const eyeHex = isAsleep ? 0xb46918 : isHappy ? 0xf5d470 : a.awakeEyeHex;
      a.eyeLeftMat.color.setHex(eyeHex);
      a.eyeRightMat.color.setHex(eyeHex);
      a.mouthMat.color.setHex(eyeHex);

      if (isHappy) {
        a.eyeLeftMesh.visible = false;
        a.eyeRightMesh.visible = false;
        a.happyEyeLeftMesh.visible = true;
        a.happyEyeRightMesh.visible = true;
        a.mouthMesh.scale.set(1.25, 1.15, 1);
      } else {
        a.eyeLeftMesh.visible = true;
        a.eyeRightMesh.visible = true;
        a.happyEyeLeftMesh.visible = false;
        a.happyEyeRightMesh.visible = false;
        const blinkT = ((elapsedSec + a.phase * 1.7) % a.blinkPeriod + a.blinkPeriod) % a.blinkPeriod;
        const blinkScaleY = !isAsleep && blinkT < 0.13 ? 0.12 : 1.0;
        const eyeScaleY = isAsleep ? 0.22 : blinkScaleY;
        const eyeScaleX = isAsleep ? 1.18 : 1.0;
        a.eyeLeftMesh.scale.set(eyeScaleX, eyeScaleY, 1);
        a.eyeRightMesh.scale.set(eyeScaleX, eyeScaleY, 1);
        a.mouthMesh.scale.set(isAsleep ? 0.52 : 0.92 + 0.16 * broadcastW, 1, 1);
      }

      // ---- 7. Delicate Warm-Gold Floating Sleep Wisps ----
      const showZzz = s > 0.68;
      a.zzzGroup.visible = showZzz;
      if (showZzz) {
        const zVis = (s - 0.68) / 0.32;
        for (let zi = 0; zi < a.zzzSprites.length; zi++) {
          const item = a.zzzSprites[zi]!;
          const p = ((elapsedSec * 0.22 + item.offset + a.phase * 0.17) % 1 + 1) % 1;
          const driftX = Math.sin(p * Math.PI * 2 + a.phase) * 0.16;
          const riseY = 0.98 + p * 0.92;
          const driftZ = -0.74 + Math.cos(p * Math.PI * 2) * 0.08;
          item.sprite.position.set(driftX, riseY, driftZ);
          const sc = 0.20 + p * 0.18;
          item.sprite.scale.set(sc, sc, 1);
          item.mat.opacity = Math.sin(p * Math.PI) * 0.62 * zVis;
        }
      }
    }
  }

  function getPawnPositions(): Map<string, { x: number; y: number; z: number }> {
    const out = new Map<string, { x: number; y: number; z: number }>();
    for (const a of actors.values()) {
      if (!a.active) continue;
      const c = Math.cos(a.anchorYaw);
      const s = Math.sin(a.anchorYaw);
      const wx = a.anchorX + a.curLocalX * c + a.curLocalZ * s;
      const wz = a.anchorZ - a.curLocalX * s + a.curLocalZ * c;
      out.set(a.seat, {
        x: wx,
        y: a.anchorY + (a.awake ? 2.45 : 2.38),
        z: wz,
      });
    }
    return out;
  }

  function dispose() {
    disposed = true;
    for (const a of actors.values()) {
      disposeActorMaterials(a);
    }
    actors.clear();
    for (const g of sharedGeos) g.dispose();
    for (const m of sharedMats) m.dispose();
    wispTexSmall?.dispose();
    wispTexPair?.dispose();
  }

  return {
    group,
    sync,
    setVisible,
    setLodAltitude,
    animate,
    getPawnPositions,
    dispose,
  };
}
