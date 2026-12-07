/**
 * Project Eridu — Architecturally Integrated 3D Cyber-Sumer Citizens & Shaded Courtyard Pavilions
 *
 * Replaces abstract district cones with human-scaled, earthy satin-ceramic & hammered-bronze
 * 3D android citizens matching the Citizens Hub 1-to-1 (`getAgentColorIdentity` + `getAgentOutfit`):
 *   - Natural architectural hero-citizen scale (~2.20u standing, ~0.95× Guild Hall doorway height),
 *     glazed satin-ceramic finish softly harmonized toward warm alabaster/clay stone (`roughness 0.54`,
 *     zero plastic/neon sheen) while preserving instant Color Nickname recognition.
 *   - Subtle flush carved-limestone & aged-bronze courtyard medallion (discreet when unselected;
 *     burnished gold highlight ring ONLY when selected).
 *   - AWAKE: Fluid, organic courtyard stroll & pause cycle along a gentle ~2.2u portico arc with
 *     natural alternating leg stride, counter-swinging arms, weight shift, curious head glances,
 *     and craft-prop inspection gestures.
 *   - ASLEEP: Grounded Mesopotamian Shaded Courtyard Pavilion / Loggia neatly framing the edge of
 *     the Guild Hall portico (warm travertine dais, 4 weathered cedar pillars + lintels, draped
 *     unbleached cream-linen sun-canopy with a thin muted mineral-dye trim stripe, modest carved
 *     cedar daybed, bolster pillow, earthy woven wool blanket, dim amber standby visor, and tiny
 *     delicate warm-gold sleep wisps).
 *   - ZERO day-to-day jitter or animation reset: actors are pooled per seat across all days.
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
  medallionGroup: Group;
  medallionRingMat: MeshBasicMaterial;
  pavilionGroup: Group;
  characterRoot: Group;
  characterPivot: Group;
  headPivot: Group;
  leftArmPivot: Group;
  rightArmPivot: Group;
  leftLegPivot: Group;
  rightLegPivot: Group;
  eyeLeftMat: MeshBasicMaterial;
  eyeRightMat: MeshBasicMaterial;
  mouthMat: MeshBasicMaterial;
  lacquerMat: MeshStandardMaterial;
  clothMat: MeshStandardMaterial;
  trimMat: MeshStandardMaterial;
  blanketMat: MeshStandardMaterial;
  canopyTrimMat: MeshStandardMaterial;
  zzzGroup: Group;
  zzzSprites: { sprite: Sprite; mat: SpriteMaterial; offset: number }[];

  awake: boolean;
  selected: boolean;
  /** Smooth 0 (awake strolling) -> 1 (asleep resting in shaded pavilion) blend. */
  sleepBlend: number;
  awakeEyeHex: number;
  phase: number;
  cyclePeriod: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  anchorYaw: number;
  /** Live local offset inside `root` (tracks smooth stroll & pavilion transition for speech bubbles). */
  curLocalX: number;
  curLocalZ: number;
  curFacingYaw: number;
  active: boolean;
}

/** Natural architectural hero-citizen scale (`3.05 * 0.72 ≈ 2.20u` — ~0.95× doorway height!). */
const CITIZEN_SCALE = 0.72;
/** Offset shaded rest pavilion neatly to the side of the Guild Hall portico so it frames the square organically. */
const PAVILION_LOCAL_X = 1.85;
const PAVILION_LOCAL_Z = -0.55;

const WARM_ALABASTER_CLAY = new Color(0xcfc3b2);
const NATURAL_LINEN_CLAY = new Color(0xcbb89d);
const SELECTED_GOLD = new Color(0xe8be58);
const MUTED_BRONZE = new Color(0x9b825e);

function harmonizeCeramicColor(baseHex: string, target: Color): Color {
  // Soften raw neon lacquer ~25% toward warm alabaster/clay stone for earthy Cyber-Sumer cohesion
  return target.set(baseHex).lerp(WARM_ALABASTER_CLAY, 0.25);
}

function harmonizeWovenDyeColor(baseHex: string, target: Color): Color {
  // Blend textile blanket & canopy stripe 50% toward natural Mesopotamian linen/terracotta clay
  return target.set(baseHex).lerp(NATURAL_LINEN_CLAY, 0.50);
}

/** Tiny, delicate warm-gold italic sleep wisp (`z`) — zero cartoon outline or yellow glow ball! */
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
    // Gentle pitched ridge along Z with subtle natural cloth drape toward eaves
    const ridge = (1 - Math.abs(nx)) * 0.20;
    const swag = -0.06 * (1 - nx * nx) * Math.cos(nz * Math.PI * 0.5);
    const valance = Math.max(Math.abs(nx), Math.abs(nz)) > 0.92 ? -0.09 : 0;
    pos.setY(i, ridge + swag + valance);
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
 * Compute smooth organic courtyard stroll position (`lx, lz`), walking speed (`0..1`),
 * and target facing yaw along a natural ~2.2u curved portico arc with relaxed 4–7s pauses!
 */
function sampleCourtyardStroll(
  elapsedSec: number,
  phase: number,
  period: number,
): { lx: number; lz: number; walkSpeed: number; yaw: number; inspectBlend: number } {
  // Cycle breakdown:
  //   [0.00..0.36] Pause at Spot A (left portico) — inspect craft prop / survey plaza
  //   [0.36..0.52] Smooth stroll A -> B along gentle 2.2u arc
  //   [0.52..0.84] Pause at Spot B (right portico) — relax & glance around
  //   [0.84..1.00] Smooth stroll B -> A returning cleanly
  const u = (((elapsedSec + phase * 3.1) % period) + period) % period / period;
  const arcHalfW = 1.08; // total ~2.2u arc span
  const arcBowZ = 0.42;

  const evalArc = (s: number): [number, number] => {
    const lx = lerp(-arcHalfW, arcHalfW, s);
    const lz = Math.sin(s * Math.PI) * arcBowZ;
    return [lx, lz];
  };

  let s = 0;
  let walkSpeed = 0;
  let dir = 1;
  let inspectBlend = 0;

  if (u < 0.36) {
    s = 0;
    walkSpeed = 0;
    inspectBlend = Math.sin((u / 0.36) * Math.PI);
  } else if (u < 0.52) {
    const w = (u - 0.36) / 0.16;
    s = smoothstep01(w);
    walkSpeed = Math.sin(w * Math.PI);
    dir = 1;
  } else if (u < 0.84) {
    s = 1;
    walkSpeed = 0;
    inspectBlend = Math.sin(((u - 0.52) / 0.32) * Math.PI) * 0.75;
  } else {
    const w = (u - 0.84) / 0.16;
    s = 1 - smoothstep01(w);
    walkSpeed = Math.sin(w * Math.PI);
    dir = -1;
  }

  const [lx, lz] = evalArc(s);
  let yaw = s < 0.5 ? 0.24 : -0.24; // Face naturally outward into the plaza while paused
  if (walkSpeed > 0.04) {
    const sNext = Math.max(0, Math.min(1, s + dir * 0.04));
    const [nx, nz] = evalArc(sNext);
    const moveYaw = Math.atan2(nx - lx, nz - lz);
    yaw = yaw + wrapAngleDiff(moveYaw, yaw) * Math.min(1, walkSpeed * 1.45);
  }

  return { lx, lz, walkSpeed, yaw, inspectBlend };
}

export function createAgentCharacters3D(): AgentCharacters3DSystem {
  const group = new Group();
  group.name = "ProgrammaticAgentCharacters3D";

  // ---------------------------------------------------------------- Shared Reusable Geometries & Earthy Materials
  const sharedGeos: BufferGeometry[] = [];
  const trackGeo = <T extends BufferGeometry>(g: T): T => {
    sharedGeos.push(g);
    return g;
  };

  // Subtle flush carved travertine & inlaid aged-bronze courtyard medallion (replaces garish neon saucer!)
  const medallionStoneGeo = trackGeo(new CylinderGeometry(0.86, 0.92, 0.055, 22));
  const medallionRingGeo = trackGeo(new RingGeometry(0.72, 0.84, 26));
  medallionRingGeo.rotateX(-Math.PI * 0.5);

  // Sculpted humanoid robot body parts (local ~3.05u tall, scaled by CITIZEN_SCALE=0.72 -> ~2.20u natural hero scale!)
  const legGeo = trackGeo(new CapsuleGeometry(0.14, 0.64, 6, 12));
  const bootGeo = trackGeo(new BoxGeometry(0.30, 0.17, 0.42));
  const pelvisGeo = trackGeo(new CylinderGeometry(0.33, 0.27, 0.28, 14));
  const torsoGeo = trackGeo(new CylinderGeometry(0.41, 0.30, 0.86, 16));
  const shoulderCapGeo = trackGeo(new SphereGeometry(0.185, 10, 8));
  const neckGeo = trackGeo(new CylinderGeometry(0.125, 0.155, 0.20, 12));
  const armGeo = trackGeo(new CapsuleGeometry(0.11, 0.60, 6, 10));
  const handGeo = trackGeo(new SphereGeometry(0.115, 8, 8));
  const headGeo = trackGeo(new SphereGeometry(0.40, 18, 14));
  const visorGeo = trackGeo(
    new SphereGeometry(0.372, 16, 12, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.25, Math.PI * 0.46),
  );
  const eyeGeo = trackGeo(new BoxGeometry(0.135, 0.074, 0.044));
  const mouthGeo = trackGeo(new BoxGeometry(0.17, 0.036, 0.032));

  // Attire geometries
  const cloakGeo = trackGeo(new CylinderGeometry(0.37, 0.60, 1.34, 12, 1, true, Math.PI * 0.58, Math.PI * 0.84));
  const apronGeo = trackGeo(new BoxGeometry(0.60, 0.86, 0.11));
  const tabardGeo = trackGeo(new BoxGeometry(0.54, 1.02, 0.50));
  const sashGeo = trackGeo(new BoxGeometry(0.15, 0.94, 0.52));
  const stoleGeo = trackGeo(new BoxGeometry(0.14, 1.00, 0.50));
  const beltGeo = trackGeo(new CylinderGeometry(0.35, 0.35, 0.11, 14));

  // Headgear geometries
  const beretGeo = trackGeo(new CylinderGeometry(0.45, 0.33, 0.15, 14));
  const masonCapGeo = trackGeo(new CylinderGeometry(0.40, 0.42, 0.21, 14));
  const scribeCapGeo = trackGeo(new CylinderGeometry(0.32, 0.40, 0.40, 14));
  const merchantBrimGeo = trackGeo(new CylinderGeometry(0.64, 0.64, 0.065, 16));
  const merchantCrownGeo = trackGeo(new CylinderGeometry(0.33, 0.41, 0.27, 14));
  const helmDomeGeo = trackGeo(new SphereGeometry(0.44, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52));
  const helmBrimGeo = trackGeo(new CylinderGeometry(0.56, 0.60, 0.055, 16));
  const toqueGeo = trackGeo(new CylinderGeometry(0.42, 0.35, 0.42, 12));
  const circletGeo = trackGeo(new TorusGeometry(0.38, 0.042, 8, 20));
  circletGeo.rotateX(Math.PI * 0.5);
  const hoodGeo = trackGeo(new SphereGeometry(0.46, 14, 12, -Math.PI * 0.25, Math.PI * 1.5, 0, Math.PI * 0.72));

  // Craft prop geometries
  const handleGeo = trackGeo(new CylinderGeometry(0.036, 0.036, 0.60, 6));
  const hammerHeadGeo = trackGeo(new BoxGeometry(0.26, 0.13, 0.13));
  const sawBladeGeo = trackGeo(new BoxGeometry(0.13, 0.50, 0.028));
  const scrollGeo = trackGeo(new CylinderGeometry(0.07, 0.07, 0.46, 8));
  const satchelGeo = trackGeo(new BoxGeometry(0.30, 0.32, 0.17));
  const sheafGeo = trackGeo(new ConeGeometry(0.15, 0.60, 7));
  const gobletGeo = trackGeo(new CylinderGeometry(0.11, 0.048, 0.24, 8));

  // Grounded Mesopotamian Shaded Courtyard Pavilion / Loggia Geometries (world-scaled directly!)
  const daisGeo = trackGeo(new BoxGeometry(2.16, 0.14, 2.94));
  const daisStepGeo = trackGeo(new BoxGeometry(2.36, 0.06, 3.12));
  const pillarGeo = trackGeo(new CylinderGeometry(0.065, 0.078, 1.96, 7));
  const pillarBaseGeo = trackGeo(new BoxGeometry(0.22, 0.12, 0.22));
  const beamLongGeo = trackGeo(new BoxGeometry(0.11, 0.12, 2.86));
  const beamShortGeo = trackGeo(new BoxGeometry(2.08, 0.12, 0.11));
  const canopyClothGeo = trackGeo(buildDrapedCanopyGeo(2.30, 3.04));
  const canopyTrimLongGeo = trackGeo(new BoxGeometry(0.04, 0.075, 3.02));
  const canopyTrimShortGeo = trackGeo(new BoxGeometry(2.28, 0.075, 0.04));

  // Modest Human-Scaled Carved Cedar Daybed under the Pavilion Shade Cloth
  const daybedFrameGeo = trackGeo(new BoxGeometry(1.08, 0.18, 2.12));
  const daybedLegGeo = trackGeo(new BoxGeometry(0.11, 0.24, 0.11));
  const daybedHeadGeo = trackGeo(new BoxGeometry(1.14, 0.52, 0.10));
  const daybedFootGeo = trackGeo(new BoxGeometry(1.12, 0.32, 0.09));
  const mattressGeo = trackGeo(new BoxGeometry(0.98, 0.16, 1.98));
  const bolsterGeo = trackGeo(new CylinderGeometry(0.12, 0.12, 0.82, 10));
  bolsterGeo.rotateZ(Math.PI * 0.5);
  const blanketGeo = trackGeo(new BoxGeometry(1.04, 0.30, 1.24));
  const blanketFoldGeo = trackGeo(new BoxGeometry(1.06, 0.32, 0.17));

  // Earthy, architecturally integrated shared PBR materials (warm travertine, weathered cedar, satin bronze, unbleached linen)
  const travertineMat = new MeshStandardMaterial({
    color: 0xd6cbb8,
    roughness: 0.86,
    metalness: 0.02,
  });
  const travertineDarkMat = new MeshStandardMaterial({
    color: 0xbcb09b,
    roughness: 0.88,
    metalness: 0.02,
  });
  const bronzeJointMat = new MeshStandardMaterial({
    color: 0x625343,
    roughness: 0.48,
    metalness: 0.34,
  });
  const visorMat = new MeshStandardMaterial({
    color: 0x111722,
    emissive: new Color(0x162436),
    emissiveIntensity: 0.28,
    roughness: 0.14,
    metalness: 0.42,
  });
  const goldMat = new MeshStandardMaterial({
    color: 0xc99c46,
    roughness: 0.42,
    metalness: 0.58,
  });
  const leatherMat = new MeshStandardMaterial({
    color: 0x72492c,
    roughness: 0.80,
    metalness: 0.05,
  });
  const steelMat = new MeshStandardMaterial({
    color: 0x86919e,
    roughness: 0.42,
    metalness: 0.62,
  });
  const wheatMat = new MeshStandardMaterial({
    color: 0xcfaa50,
    roughness: 0.88,
    metalness: 0.0,
  });
  const weatheredCedarMat = new MeshStandardMaterial({
    color: 0x5c3b24,
    roughness: 0.84,
    metalness: 0.02,
  });
  const unbleachedLinenMat = new MeshStandardMaterial({
    color: 0xebe2d0,
    roughness: 0.92,
    metalness: 0.0,
    side: DoubleSide,
  });
  const warmIvoryMattressMat = new MeshStandardMaterial({
    color: 0xefe7d8,
    roughness: 0.92,
    metalness: 0.0,
  });

  const sharedMats: (MeshStandardMaterial | MeshBasicMaterial)[] = [
    travertineMat,
    travertineDarkMat,
    bronzeJointMat,
    visorMat,
    goldMat,
    leatherMat,
    steelMat,
    wheatMat,
    weatheredCedarMat,
    unbleachedLinenMat,
    warmIvoryMattressMat,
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
  ) {
    const g = new Group();
    g.name = "Headgear";
    switch (outfit.headgear) {
      case "beret": {
        const m = new Mesh(beretGeo, trimMat);
        m.position.set(0.05, 0.35, -0.02);
        m.rotation.z = -0.18;
        g.add(m);
        break;
      }
      case "mason_cap": {
        const m = new Mesh(masonCapGeo, clothMat);
        m.position.set(0, 0.34, 0);
        g.add(m);
        break;
      }
      case "scribe_cap": {
        const m = new Mesh(scribeCapGeo, trimMat);
        m.position.set(0, 0.43, -0.02);
        g.add(m);
        const band = new Mesh(circletGeo, goldMat);
        band.position.set(0, 0.26, 0);
        g.add(band);
        break;
      }
      case "merchant_hat": {
        const brim = new Mesh(merchantBrimGeo, trimMat);
        brim.position.set(0, 0.29, 0);
        const crown = new Mesh(merchantCrownGeo, trimMat);
        crown.position.set(0, 0.43, 0);
        g.add(brim, crown);
        break;
      }
      case "kettle_helm": {
        const dome = new Mesh(helmDomeGeo, steelMat);
        dome.position.set(0, 0.14, 0);
        const brim = new Mesh(helmBrimGeo, steelMat);
        brim.position.set(0, 0.18, 0);
        g.add(dome, brim);
        break;
      }
      case "toque": {
        const m = new Mesh(toqueGeo, clothMat);
        m.position.set(0, 0.44, 0);
        g.add(m);
        break;
      }
      case "circlet": {
        const c = new Mesh(circletGeo, goldMat);
        c.position.set(0, 0.22, 0);
        g.add(c);
        break;
      }
      case "hood":
      default: {
        const h = new Mesh(hoodGeo, trimMat);
        h.position.set(0, 0.04, -0.06);
        h.rotation.y = Math.PI;
        g.add(h);
        break;
      }
    }
    headPivot.add(g);
  }

  function addAttireMeshes(
    torsoGroup: Group,
    outfit: AgentOutfit,
    clothMat: MeshStandardMaterial,
    trimMat: MeshStandardMaterial,
  ) {
    const g = new Group();
    g.name = "Attire";
    const belt = new Mesh(beltGeo, leatherMat);
    belt.position.set(0, 1.30, 0);
    g.add(belt);

    if (outfit.attire === "cloak") {
      const cloak = new Mesh(cloakGeo, trimMat);
      cloak.position.set(0, 1.50, -0.08);
      g.add(cloak);
      const clasp = new Mesh(handGeo, goldMat);
      clasp.scale.setScalar(0.62);
      clasp.position.set(0, 2.06, 0.35);
      g.add(clasp);
    } else if (outfit.attire === "apron") {
      const apron = new Mesh(apronGeo, clothMat);
      apron.position.set(0, 1.44, 0.32);
      g.add(apron);
    } else if (outfit.attire === "tabard") {
      const tabard = new Mesh(tabardGeo, trimMat);
      tabard.position.set(0, 1.56, 0);
      g.add(tabard);
    } else if (outfit.attire === "sash") {
      const sash = new Mesh(sashGeo, trimMat);
      sash.position.set(0, 1.70, 0.02);
      sash.rotation.z = -0.44;
      g.add(sash);
    } else if (outfit.attire === "stole") {
      const leftS = new Mesh(stoleGeo, trimMat);
      leftS.position.set(-0.21, 1.65, 0.03);
      const rightS = new Mesh(stoleGeo, trimMat);
      rightS.position.set(0.21, 1.65, 0.03);
      g.add(leftS, rightS);
    } else {
      const tunic = new Mesh(tabardGeo, clothMat);
      tunic.position.set(0, 1.50, 0);
      tunic.scale.set(1.05, 0.88, 1.02);
      g.add(tunic);
    }
    torsoGroup.add(g);
  }

  function addPropMesh(rightArmPivot: Group, outfit: AgentOutfit, clothMat: MeshStandardMaterial) {
    const propGroup = new Group();
    propGroup.name = "CraftProp";
    propGroup.position.set(0.05, -0.80, 0.15);
    switch (outfit.prop) {
      case "hammer": {
        const h = new Mesh(handleGeo, weatheredCedarMat);
        h.rotation.x = Math.PI * 0.42;
        const head = new Mesh(hammerHeadGeo, steelMat);
        head.position.set(0, 0.06, 0.27);
        propGroup.add(h, head);
        break;
      }
      case "saw": {
        const blade = new Mesh(sawBladeGeo, steelMat);
        blade.rotation.x = Math.PI * 0.45;
        blade.position.set(0, 0, 0.23);
        propGroup.add(blade);
        break;
      }
      case "scroll": {
        const sc = new Mesh(scrollGeo, clothMat);
        sc.rotation.z = Math.PI * 0.35;
        propGroup.add(sc);
        break;
      }
      case "satchel": {
        const bag = new Mesh(satchelGeo, leatherMat);
        bag.position.set(0.05, -0.09, 0);
        propGroup.add(bag);
        break;
      }
      case "sheaf": {
        const sh = new Mesh(sheafGeo, wheatMat);
        sh.rotation.x = 0.35;
        sh.position.set(0, 0.13, 0.09);
        propGroup.add(sh);
        break;
      }
      case "trowel": {
        const h = new Mesh(handleGeo, weatheredCedarMat);
        h.scale.set(1, 0.6, 1);
        h.rotation.x = Math.PI * 0.48;
        const blade = new Mesh(sawBladeGeo, steelMat);
        blade.scale.set(1.2, 0.55, 1);
        blade.rotation.x = Math.PI * 0.48;
        blade.position.set(0, 0, 0.27);
        propGroup.add(h, blade);
        break;
      }
      case "goblet": {
        const cup = new Mesh(gobletGeo, goldMat);
        cup.position.set(0, 0.11, 0.08);
        propGroup.add(cup);
        break;
      }
      case "shuttle":
      default: {
        const sh = new Mesh(scrollGeo, weatheredCedarMat);
        sh.rotation.x = Math.PI * 0.5;
        sh.scale.set(0.9, 1.0, 0.9);
        propGroup.add(sh);
        break;
      }
    }
    rightArmPivot.add(propGroup);
  }

  function buildActor(agent: AgentDistrictData, idx: number): AgentActor {
    const id = getAgentColorIdentity(agent.seat, agent.index ?? idx);
    const outfit = getAgentOutfit(agent.seat, agent.specialization);
    const h = seatHash(agent.seat);

    const root = new Group();
    root.name = `AgentChar_${agent.seat}`;

    // Earthy satin-matte glazed ceramic lacquer & woven mineral-dyed textiles (ZERO neon plastic!)
    const lacquerMat = new MeshStandardMaterial({
      color: harmonizeCeramicColor(id.baseHex, new Color()),
      roughness: 0.54,
      metalness: 0.18,
    });
    const clothMat = new MeshStandardMaterial({
      color: new Color(outfit.clothHex).lerp(NATURAL_LINEN_CLAY, 0.18),
      roughness: 0.90,
      metalness: 0.01,
      side: DoubleSide,
    });
    const trimMat = new MeshStandardMaterial({
      color: new Color(outfit.trimHex).lerp(NATURAL_LINEN_CLAY, 0.22),
      roughness: 0.80,
      metalness: 0.06,
      side: DoubleSide,
    });
    const blanketMat = new MeshStandardMaterial({
      color: harmonizeWovenDyeColor(id.baseHex, new Color()),
      roughness: 0.92,
      metalness: 0.0,
    });
    const canopyTrimMat = new MeshStandardMaterial({
      color: harmonizeWovenDyeColor(id.baseHex, new Color()),
      roughness: 0.88,
      metalness: 0.02,
    });
    const medallionRingMat = new MeshBasicMaterial({
      color: MUTED_BRONZE.clone(),
      transparent: true,
      opacity: 0.22,
      side: DoubleSide,
      depthWrite: false,
    });

    const eyePalette = [0x6fd0f0, 0xebc668, 0x8adcf2] as const;
    const awakeEyeHex = eyePalette[h % eyePalette.length]!;
    const eyeLeftMat = new MeshBasicMaterial({ color: awakeEyeHex });
    const eyeRightMat = new MeshBasicMaterial({ color: awakeEyeHex });
    const mouthMat = new MeshBasicMaterial({ color: awakeEyeHex });

    // 1. Subtle Flush Carved Travertine & Inlaid Aged-Bronze Courtyard Medallion (tracks citizen gently; gold ONLY when selected!)
    const medallionGroup = new Group();
    medallionGroup.name = "CourtyardMedallion";
    const medallionStone = new Mesh(medallionStoneGeo, travertineDarkMat);
    medallionStone.position.y = 0.028;
    medallionStone.receiveShadow = true;
    medallionGroup.add(medallionStone);

    const medallionRing = new Mesh(medallionRingGeo, medallionRingMat);
    medallionRing.position.y = 0.062;
    medallionGroup.add(medallionRing);
    root.add(medallionGroup);

    // 2. Architecturally Grounded Mesopotamian Shaded Courtyard Pavilion / Loggia (offset neatly beside portico!)
    const pavilionGroup = new Group();
    pavilionGroup.name = "ShadedRestPavilion";
    pavilionGroup.position.set(PAVILION_LOCAL_X, 0, PAVILION_LOCAL_Z);
    pavilionGroup.visible = false;

    // Low warm travertine stepped limestone dais (flush with plaza stone, ZERO neon rings!)
    const daisStep = new Mesh(daisStepGeo, travertineDarkMat);
    daisStep.position.set(0, 0.03, 0);
    daisStep.receiveShadow = true;
    pavilionGroup.add(daisStep);

    const dais = new Mesh(daisGeo, travertineMat);
    dais.position.set(0, 0.07, 0);
    dais.castShadow = true;
    dais.receiveShadow = true;
    pavilionGroup.add(dais);

    // Four slender weathered dark-cedar corner pillars + limestone bases
    for (const [px, pz] of [[-0.96, -1.34], [0.96, -1.34], [-0.96, 1.34], [0.96, 1.34]] as const) {
      const pBase = new Mesh(pillarBaseGeo, travertineDarkMat);
      pBase.position.set(px, 0.20, pz);
      pavilionGroup.add(pBase);

      const pillar = new Mesh(pillarGeo, weatheredCedarMat);
      pillar.position.set(px, 1.14, pz);
      pillar.castShadow = true;
      pavilionGroup.add(pillar);
    }

    // Carved cedar perimeter lintels & cross-rafters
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

    // Softly draped warm unbleached cream-linen sun-canopy + thin tasteful mineral-dye eaves stripe!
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

    // Modest, human-scaled carved cedar daybed tucked naturally inside the shaded pavilion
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
    pavilionGroup.add(headBoard);

    const footBoard = new Mesh(daybedFootGeo, weatheredCedarMat);
    footBoard.position.set(0, 0.44, 1.03);
    pavilionGroup.add(footBoard);

    const mattress = new Mesh(mattressGeo, warmIvoryMattressMat);
    mattress.position.set(0, 0.49, 0);
    mattress.receiveShadow = true;
    pavilionGroup.add(mattress);

    const bolster = new Mesh(bolsterGeo, unbleachedLinenMat);
    bolster.position.set(0, 0.62, -0.74);
    pavilionGroup.add(bolster);

    // Muted earthy woven Mesopotamian wool blanket tucked over the resting citizen
    const blanket = new Mesh(blanketGeo, blanketMat);
    blanket.position.set(0, 0.68, 0.28);
    blanket.castShadow = true;
    pavilionGroup.add(blanket);

    const blanketFold = new Mesh(blanketFoldGeo, unbleachedLinenMat);
    blanketFold.position.set(0, 0.70, -0.32);
    pavilionGroup.add(blanketFold);

    root.add(pavilionGroup);

    // 3. Natural-Scaled Smooth Sculpted 3D Android Citizen (`CITIZEN_SCALE = 0.72` -> `~2.20u` standing!)
    const characterRoot = new Group();
    characterRoot.name = "CitizenStrollAnchor";
    const characterPivot = new Group();
    characterPivot.name = "AndroidBody";
    characterPivot.scale.setScalar(CITIZEN_SCALE);

    // Articulated smooth legs (for natural walking stride when strolling the courtyard!)
    const leftLegPivot = new Group();
    leftLegPivot.position.set(-0.19, 1.12, 0);
    const leftLeg = new Mesh(legGeo, lacquerMat);
    leftLeg.position.set(0, -0.46, 0);
    leftLeg.castShadow = true;
    const leftBoot = new Mesh(bootGeo, bronzeJointMat);
    leftBoot.position.set(0, -0.88, 0.04);
    leftBoot.castShadow = true;
    leftLegPivot.add(leftLeg, leftBoot);
    characterPivot.add(leftLegPivot);

    const rightLegPivot = new Group();
    rightLegPivot.position.set(0.19, 1.12, 0);
    const rightLeg = new Mesh(legGeo, lacquerMat);
    rightLeg.position.set(0, -0.46, 0);
    rightLeg.castShadow = true;
    const rightBoot = new Mesh(bootGeo, bronzeJointMat);
    rightBoot.position.set(0, -0.88, 0.04);
    rightBoot.castShadow = true;
    rightLegPivot.add(rightLeg, rightBoot);
    characterPivot.add(rightLegPivot);

    // Pelvis, torso & satin hammered-bronze neck collar
    const pelvis = new Mesh(pelvisGeo, bronzeJointMat);
    pelvis.position.set(0, 1.20, 0);
    characterPivot.add(pelvis);

    const torso = new Mesh(torsoGeo, lacquerMat);
    torso.position.set(0, 1.72, 0);
    torso.castShadow = true;
    characterPivot.add(torso);

    const neck = new Mesh(neckGeo, bronzeJointMat);
    neck.position.set(0, 2.22, 0);
    characterPivot.add(neck);

    // Miniature 3D guild clothing over the torso
    addAttireMeshes(characterPivot, outfit, clothMat, trimMat);

    // Articulated smooth arms
    const leftArmPivot = new Group();
    leftArmPivot.position.set(-0.52, 2.04, 0);
    const leftShoulder = new Mesh(shoulderCapGeo, lacquerMat);
    const leftArm = new Mesh(armGeo, lacquerMat);
    leftArm.position.set(0, -0.41, 0);
    leftArm.castShadow = true;
    const leftHand = new Mesh(handGeo, bronzeJointMat);
    leftHand.position.set(0, -0.80, 0);
    leftArmPivot.add(leftShoulder, leftArm, leftHand);
    characterPivot.add(leftArmPivot);

    const rightArmPivot = new Group();
    rightArmPivot.position.set(0.52, 2.04, 0);
    const rightShoulder = new Mesh(shoulderCapGeo, lacquerMat);
    const rightArm = new Mesh(armGeo, lacquerMat);
    rightArm.position.set(0, -0.41, 0);
    rightArm.castShadow = true;
    const rightHand = new Mesh(handGeo, bronzeJointMat);
    rightHand.position.set(0, -0.80, 0);
    rightArmPivot.add(rightShoulder, rightArm, rightHand);
    addPropMesh(rightArmPivot, outfit, clothMat);
    characterPivot.add(rightArmPivot);

    // Rounded satin-ceramic head + curved smoked-obsidian glass visor + subtle OLED eyes + headgear
    const headPivot = new Group();
    headPivot.position.set(0, 2.64, 0);

    const headShell = new Mesh(headGeo, lacquerMat);
    headShell.castShadow = true;
    headPivot.add(headShell);

    const visor = new Mesh(visorGeo, visorMat);
    visor.position.set(0, -0.02, 0.08);
    visor.rotation.y = Math.PI * 0.5;
    headPivot.add(visor);

    const eyeL = new Mesh(eyeGeo, eyeLeftMat);
    eyeL.position.set(-0.13, 0.03, 0.415);
    const eyeR = new Mesh(eyeGeo, eyeRightMat);
    eyeR.position.set(0.13, 0.03, 0.415);
    const mouth = new Mesh(mouthGeo, mouthMat);
    mouth.position.set(0, -0.095, 0.41);
    headPivot.add(eyeL, eyeR, mouth);

    addHeadgearMeshes(headPivot, outfit, clothMat, trimMat);
    characterPivot.add(headPivot);
    characterRoot.add(characterPivot);
    root.add(characterRoot);

    // 4. Tiny Delicate Warm-Gold Floating Sleep Wisps (positioned cleanly over the shaded pavilion pillow!)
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
      medallionGroup,
      medallionRingMat,
      pavilionGroup,
      characterRoot,
      characterPivot,
      headPivot,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      eyeLeftMat,
      eyeRightMat,
      mouthMat,
      lacquerMat,
      clothMat,
      trimMat,
      blanketMat,
      canopyTrimMat,
      zzzGroup,
      zzzSprites,
      awake: agent.awake,
      selected: false,
      sleepBlend: initSleep,
      awakeEyeHex,
      phase: (h % 628) * 0.01,
      cyclePeriod: 13.5 + ((h >>> 7) % 45) * 0.1, // Varied 13.5..18.0s organic stroll-pause rhythm per citizen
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
    a.medallionRingMat.dispose();
    a.eyeLeftMat.dispose();
    a.eyeRightMat.dispose();
    a.mouthMat.dispose();
    a.lacquerMat.dispose();
    a.clothMat.dispose();
    a.trimMat.dispose();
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

      // Harmonize exact Color Nickname lacquer & muted Mesopotamian woven textiles cleanly
      const id = getAgentColorIdentity(ag.seat, ag.index ?? i);
      harmonizeCeramicColor(id.baseHex, actor.lacquerMat.color);
      harmonizeWovenDyeColor(id.baseHex, actor.blanketMat.color);
      harmonizeWovenDyeColor(id.baseHex, actor.canopyTrimMat.color);
      actor.medallionRingMat.color.copy(actor.selected ? SELECTED_GOLD : MUTED_BRONZE);

      // Lock anchor directly without resetting animation phase or sleepBlend!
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

      // Smoothly position onto district plaza anchor (zero day-to-day snap!)
      const posStep = dt > 0 ? Math.min(1, dt * 10.0) : 1;
      a.root.position.x = lerp(a.root.position.x, a.anchorX, posStep);
      a.root.position.y = lerp(a.root.position.y, a.anchorY, posStep);
      a.root.position.z = lerp(a.root.position.z, a.anchorZ, posStep);
      a.root.rotation.y = a.anchorYaw;

      // Smoothly transition Awake (strolling portico) <-> Asleep (resting in shaded pavilion)
      const targetSleep = a.awake ? 0 : 1;
      if (blendRate > 0) {
        a.sleepBlend = lerp(a.sleepBlend, targetSleep, blendRate);
        if (Math.abs(a.sleepBlend - targetSleep) < 0.004) a.sleepBlend = targetSleep;
      } else {
        a.sleepBlend = targetSleep;
      }

      const s = a.sleepBlend;
      const awakeW = 1 - s;

      // Show shaded Mesopotamian courtyard pavilion cleanly when resting (or transitioning)
      a.pavilionGroup.visible = s > 0.04;
      if (a.pavilionGroup.visible) {
        const pop = smoothstep01(Math.min(1, s * 1.6));
        a.pavilionGroup.scale.set(pop, pop, pop);
      }

      // Discreet flush medallion when unselected (0.22 opacity), crisp burnished gold ONLY when selected!
      a.medallionGroup.visible = awakeW > 0.15 || a.selected;
      a.medallionRingMat.opacity = a.selected
        ? 0.84 + 0.10 * Math.sin(elapsedSec * 4.2)
        : 0.22 * awakeW;

      // OLED Visor Eye Color: crisp soft cyan/gold when awake, dim warm amber standby when asleep
      const eyeHex = s > 0.5 ? 0xb46918 : a.awakeEyeHex;
      a.eyeLeftMat.color.setHex(eyeHex);
      a.eyeRightMat.color.setHex(eyeHex);
      a.mouthMat.color.setHex(eyeHex);

      // ---- Fluid Lifelike Courtyard Stroll & Pause Cycle (when Awake!) ----
      const stroll = sampleCourtyardStroll(elapsedSec, a.phase, a.cyclePeriod);
      const activeWalk = stroll.walkSpeed * awakeW;

      // Blend horizontal position cleanly between portico stroll arc and shaded pavilion daybed
      const localX = lerp(stroll.lx, PAVILION_LOCAL_X, s);
      const localZ = lerp(stroll.lz, PAVILION_LOCAL_Z, s);
      a.curLocalX = localX;
      a.curLocalZ = localZ;

      const targetFacing = s > 0.5 ? 0 : stroll.yaw;
      a.curFacingYaw =
        dt > 0
          ? a.curFacingYaw + wrapAngleDiff(targetFacing, a.curFacingYaw) * Math.min(1, dt * 6.5)
          : targetFacing;

      // Subtle vertical heel-strike bounce while strolling + calm breathing while paused/sleeping
      const stridePhase = elapsedSec * 6.2 + a.phase * 2.0;
      const strideSin = Math.sin(stridePhase);
      const walkBounce = Math.abs(strideSin) * 0.042 * activeWalk;
      const breath = Math.sin(elapsedSec * 1.9 + a.phase);
      const standingY = 0.055 + walkBounce + breath * 0.014 * (1 - activeWalk);

      // Recline onto modest shaded cedar daybed (head local y=2.64 * 0.72 = 1.90 -> z = 1.16 - 1.90 = -0.74 right on bolster pillow!)
      const sleepingY = 0.67 + breath * 0.008;
      const sleepingZOffset = 1.16;

      a.characterRoot.position.set(
        localX,
        lerp(standingY, sleepingY, s),
        localZ + sleepingZOffset * s,
      );
      a.characterRoot.rotation.set(0, lerp(a.curFacingYaw, 0, s), 0);

      // Subtle forward walking lean (`+0.055`) when strolling, gentle weight-shift roll when paused, `-PI/2` when reclined!
      const weightShift = Math.sin(elapsedSec * 0.65 + a.phase) * 0.025 * awakeW * (1 - activeWalk);
      a.characterPivot.rotation.set(
        lerp(activeWalk * 0.06, -Math.PI * 0.5, s),
        0,
        weightShift,
      );

      // Smooth alternating leg stride when strolling; relaxed straight stance when paused or reclined
      const legSwing = strideSin * 0.42 * activeWalk;
      a.leftLegPivot.rotation.set(legSwing, 0, 0);
      a.rightLegPivot.rotation.set(-legSwing, 0, 0);

      // Natural counter-swinging arms while strolling; gentle prop-inspection & gesturing while paused
      const inspectLift = stroll.inspectBlend * (1 - activeWalk) * awakeW;
      const idleWave = Math.sin(elapsedSec * 2.2 + a.phase) * 0.14 * inspectLift;
      a.rightArmPivot.rotation.set(
        lerp(-0.18 * awakeW - 0.42 * inspectLift + idleWave, legSwing * 0.72, activeWalk),
        0,
        0.10 * awakeW,
      );
      a.leftArmPivot.rotation.set(
        lerp(0.08 * awakeW + idleWave * 0.35, -legSwing * 0.78, activeWalk),
        0,
        -0.09 * awakeW,
      );

      // Curious natural head glances while paused, looking ahead while strolling, resting peacefully when asleep
      const headLookY =
        (Math.sin(elapsedSec * 0.78 + a.phase) * 0.32 * (1 - activeWalk) +
          Math.sin(elapsedSec * 0.45 + a.phase) * 0.08 * activeWalk) *
        awakeW;
      const headTiltX =
        (Math.sin(elapsedSec * 1.15 + a.phase * 1.3) * 0.055 + 0.08 * inspectLift) * awakeW;
      a.headPivot.rotation.set(headTiltX, headLookY, 0);

      // Keep medallion gently centered under the active portico anchor (not sliding around with every step)
      a.medallionGroup.position.set(0, 0, 0.22);

      // Tiny delicate warm-gold sleep wisps drifting softly above the shaded pavilion pillow (0.42× scale!)
      const showZzz = s > 0.68;
      a.zzzGroup.visible = showZzz;
      if (showZzz) {
        const zVis = (s - 0.68) / 0.32;
        for (let zi = 0; zi < a.zzzSprites.length; zi++) {
          const item = a.zzzSprites[zi]!;
          const p = ((elapsedSec * 0.22 + item.offset + a.phase * 0.17) % 1 + 1) % 1;
          const driftX = Math.sin(p * Math.PI * 2 + a.phase) * 0.16;
          const riseY = 0.98 + p * 0.92; // stays delicately tucked beneath/around the shade canopy eaves!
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
