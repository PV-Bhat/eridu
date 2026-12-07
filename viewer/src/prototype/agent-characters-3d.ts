/**
 * Project Eridu — 3D Programmatic Humanoid Robot Agent Characters + Sleeping Cedar Beds
 *
 * Replaces abstract district cones with expressive 3D sculpted android characters matching the
 * Citizens Hub mannequins 1-to-1 (`getAgentColorIdentity` + `getAgentOutfit` from `avatar-mannequin.tsx`):
 *   - Smooth anodized-ceramic humanoid body colored in each agent's exact Color Nickname lacquer
 *     (`Cobalt`, `Vermilion`, `Sage`, `Amber`, `Plum`, `Teal`...), standing ~3.05u tall on a thin
 *     illuminated Cyber-Sumer bronze/lapis district floor ring.
 *   - Recessed curved smoked-obsidian glass visor with glowing OLED eyes (cyan/gold when awake,
 *     warm amber standby slits when asleep).
 *   - Miniature 3D-sculpted clothing (`cloak`, `apron`, `tabard`, `sash`, `stole`, `tunic`),
 *     headgear (`hood`, `beret`, `mason_cap`, `scribe_cap`, `merchant_hat`, `kettle_helm`, `toque`,
 *     `circlet`), and right-hand craft prop (`hammer`, `saw`, `scroll`, `satchel`, `sheaf`, `trowel`,
 *     `shuttle`, `goblet`).
 *   - ASLEEP State (`agent.awake === false`): renders a charming miniature 3D Mesopotamian cedar-wood
 *     & woven-linen bed right on the district plaza (carved headboard/footboard, mattress, pillow,
 *     blanket tinted in the agent's exact color) with the 3D robot character peacefully reclined
 *     tucked into the bed and gently rising luminous `Zzz` sprites floating overhead!
 *   - ZERO day-to-day jitter or animation reset: seat actors are pooled & reused smoothly across days!
 */

import {
  AdditiveBlending,
  BoxGeometry,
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
  RingGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  type BufferGeometry,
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
  plinthRingMat: MeshBasicMaterial;
  characterPivot: Group;
  headPivot: Group;
  leftArmPivot: Group;
  rightArmPivot: Group;
  eyeLeftMat: MeshBasicMaterial;
  eyeRightMat: MeshBasicMaterial;
  mouthMat: MeshBasicMaterial;
  lacquerMat: MeshStandardMaterial;
  clothMat: MeshStandardMaterial;
  trimMat: MeshStandardMaterial;
  blanketMat: MeshStandardMaterial;
  bedGroup: Group;
  zzzGroup: Group;
  zzzSprites: { sprite: Sprite; mat: SpriteMaterial; offset: number }[];

  awake: boolean;
  selected: boolean;
  /** Smooth 0 (awake standing) -> 1 (asleep tucked in bed) blend factor. */
  sleepBlend: number;
  awakeEyeHex: number;
  phase: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  anchorYaw: number;
  outfitKey: string;
  active: boolean;
}

function makeZzzSpriteTex(label: string): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 96, 96);

  // Soft warm golden-amber halo glow behind crisp floating "Z" / "Zz"
  const glow = ctx.createRadialGradient(48, 48, 4, 48, 48, 44);
  glow.addColorStop(0, "rgba(253, 224, 71, 0.55)");
  glow.addColorStop(0.55, "rgba(251, 191, 36, 0.18)");
  glow.addColorStop(1, "rgba(251, 191, 36, 0.0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(48, 48, 44, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = "800 44px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
  ctx.strokeText(label, 48, 50);
  ctx.fillStyle = "#fef08a";
  ctx.fillText(label, 48, 50);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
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

export function createAgentCharacters3D(): AgentCharacters3DSystem {
  const group = new Group();
  group.name = "ProgrammaticAgentCharacters3D";

  // ---------------------------------------------------------------- Shared Reusable Geometries & Base Materials
  const sharedGeos: BufferGeometry[] = [];
  const trackGeo = <T extends BufferGeometry>(g: T): T => {
    sharedGeos.push(g);
    return g;
  };

  // Plinth & Cyber-Sumer floor ring
  const plinthBaseGeo = trackGeo(new CylinderGeometry(1.16, 1.28, 0.14, 24));
  const plinthRingGeo = trackGeo(new RingGeometry(0.96, 1.14, 28));
  plinthRingGeo.rotateX(-Math.PI * 0.5);

  // Smooth sculpted humanoid robot parts (~3.05u standing height!)
  const legGeo = trackGeo(new CapsuleGeometry(0.145, 0.68, 6, 12));
  const bootGeo = trackGeo(new BoxGeometry(0.32, 0.18, 0.44));
  const pelvisGeo = trackGeo(new CylinderGeometry(0.34, 0.28, 0.28, 14));
  const torsoGeo = trackGeo(new CylinderGeometry(0.42, 0.31, 0.86, 16));
  const shoulderCapGeo = trackGeo(new SphereGeometry(0.19, 10, 8));
  const neckGeo = trackGeo(new CylinderGeometry(0.13, 0.16, 0.20, 12));
  const armGeo = trackGeo(new CapsuleGeometry(0.115, 0.62, 6, 10));
  const handGeo = trackGeo(new SphereGeometry(0.12, 8, 8));
  const headGeo = trackGeo(new SphereGeometry(0.41, 18, 14));
  const visorGeo = trackGeo(new SphereGeometry(0.375, 16, 12, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.26, Math.PI * 0.44));
  const eyeGeo = trackGeo(new BoxGeometry(0.125, 0.068, 0.04));
  const mouthGeo = trackGeo(new BoxGeometry(0.16, 0.032, 0.03));

  // Attire geometries
  const cloakGeo = trackGeo(new CylinderGeometry(0.38, 0.62, 1.38, 12, 1, true, Math.PI * 0.58, Math.PI * 0.84));
  const apronGeo = trackGeo(new BoxGeometry(0.62, 0.88, 0.12));
  const tabardGeo = trackGeo(new BoxGeometry(0.56, 1.05, 0.52));
  const sashGeo = trackGeo(new BoxGeometry(0.16, 0.96, 0.54));
  const stoleGeo = trackGeo(new BoxGeometry(0.15, 1.02, 0.52));
  const beltGeo = trackGeo(new CylinderGeometry(0.36, 0.36, 0.12, 14));

  // Headgear geometries
  const beretGeo = trackGeo(new CylinderGeometry(0.46, 0.34, 0.16, 14));
  const masonCapGeo = trackGeo(new CylinderGeometry(0.41, 0.43, 0.22, 14));
  const scribeCapGeo = trackGeo(new CylinderGeometry(0.33, 0.41, 0.42, 14));
  const merchantBrimGeo = trackGeo(new CylinderGeometry(0.66, 0.66, 0.07, 16));
  const merchantCrownGeo = trackGeo(new CylinderGeometry(0.34, 0.42, 0.28, 14));
  const helmDomeGeo = trackGeo(new SphereGeometry(0.45, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52));
  const helmBrimGeo = trackGeo(new CylinderGeometry(0.58, 0.62, 0.06, 16));
  const toqueGeo = trackGeo(new CylinderGeometry(0.44, 0.36, 0.44, 12));
  const circletGeo = trackGeo(new TorusGeometry(0.39, 0.045, 8, 20));
  circletGeo.rotateX(Math.PI * 0.5);
  const hoodGeo = trackGeo(new SphereGeometry(0.47, 14, 12, -Math.PI * 0.25, Math.PI * 1.5, 0, Math.PI * 0.72));

  // Craft prop geometries
  const handleGeo = trackGeo(new CylinderGeometry(0.038, 0.038, 0.62, 6));
  const hammerHeadGeo = trackGeo(new BoxGeometry(0.28, 0.14, 0.14));
  const sawBladeGeo = trackGeo(new BoxGeometry(0.14, 0.52, 0.03));
  const scrollGeo = trackGeo(new CylinderGeometry(0.075, 0.075, 0.48, 8));
  const satchelGeo = trackGeo(new BoxGeometry(0.32, 0.34, 0.18));
  const sheafGeo = trackGeo(new ConeGeometry(0.16, 0.64, 7));
  const gobletGeo = trackGeo(new CylinderGeometry(0.12, 0.05, 0.26, 8));

  // Charming Mesopotamian Cedar-Wood & Woven-Linen Bed Geometries
  const bedFrameGeo = trackGeo(new BoxGeometry(1.56, 0.26, 2.86));
  const bedLegGeo = trackGeo(new BoxGeometry(0.16, 0.34, 0.16));
  const headboardGeo = trackGeo(new BoxGeometry(1.64, 0.86, 0.16));
  const headboardTrimGeo = trackGeo(new BoxGeometry(1.52, 0.10, 0.18));
  const footboardGeo = trackGeo(new BoxGeometry(1.62, 0.52, 0.14));
  const mattressGeo = trackGeo(new BoxGeometry(1.42, 0.24, 2.66));
  const pillowGeo = trackGeo(new BoxGeometry(1.06, 0.20, 0.54));
  const blanketGeo = trackGeo(new BoxGeometry(1.48, 0.44, 1.76));
  const blanketFoldGeo = trackGeo(new BoxGeometry(1.50, 0.46, 0.24));

  // Shared non-tinted materials
  const plinthBaseMat = new MeshStandardMaterial({
    color: 0x1e2533,
    roughness: 0.42,
    metalness: 0.48,
  });
  const titaniumMat = new MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.34,
    metalness: 0.62,
  });
  const visorMat = new MeshStandardMaterial({
    color: 0x090f1c,
    roughness: 0.08,
    metalness: 0.58,
  });
  const goldMat = new MeshStandardMaterial({
    color: 0xe6a832,
    roughness: 0.30,
    metalness: 0.72,
  });
  const leatherMat = new MeshStandardMaterial({
    color: 0x7a4824,
    roughness: 0.74,
    metalness: 0.08,
  });
  const steelMat = new MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.30,
    metalness: 0.78,
  });
  const wheatMat = new MeshStandardMaterial({
    color: 0xeab308,
    roughness: 0.85,
    metalness: 0.0,
  });
  const cedarWoodMat = new MeshStandardMaterial({
    color: 0x6b3e22,
    roughness: 0.78,
    metalness: 0.04,
  });
  const linenMattressMat = new MeshStandardMaterial({
    color: 0xf4ede0,
    roughness: 0.90,
    metalness: 0.0,
  });
  const pillowMat = new MeshStandardMaterial({
    color: 0xfaf6ee,
    roughness: 0.88,
    metalness: 0.0,
  });

  const sharedMats: (MeshStandardMaterial | MeshBasicMaterial)[] = [
    plinthBaseMat,
    titaniumMat,
    visorMat,
    goldMat,
    leatherMat,
    steelMat,
    wheatMat,
    cedarWoodMat,
    linenMattressMat,
    pillowMat,
  ];

  const zzzTexSingle = makeZzzSpriteTex("Z");
  const zzzTexDouble = makeZzzSpriteTex("Zz");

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
        m.position.set(0.05, 0.36, -0.02);
        m.rotation.z = -0.18;
        g.add(m);
        break;
      }
      case "mason_cap": {
        const m = new Mesh(masonCapGeo, clothMat);
        m.position.set(0, 0.35, 0);
        g.add(m);
        break;
      }
      case "scribe_cap": {
        const m = new Mesh(scribeCapGeo, trimMat);
        m.position.set(0, 0.44, -0.02);
        g.add(m);
        const band = new Mesh(circletGeo, goldMat);
        band.position.set(0, 0.27, 0);
        g.add(band);
        break;
      }
      case "merchant_hat": {
        const brim = new Mesh(merchantBrimGeo, trimMat);
        brim.position.set(0, 0.30, 0);
        const crown = new Mesh(merchantCrownGeo, trimMat);
        crown.position.set(0, 0.44, 0);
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
        m.position.set(0, 0.45, 0);
        g.add(m);
        break;
      }
      case "circlet": {
        const c = new Mesh(circletGeo, goldMat);
        c.position.set(0, 0.23, 0);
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
    // Belt anchor on all guild attire
    const belt = new Mesh(beltGeo, leatherMat);
    belt.position.set(0, 1.30, 0);
    g.add(belt);

    if (outfit.attire === "cloak") {
      const cloak = new Mesh(cloakGeo, trimMat);
      cloak.position.set(0, 1.50, -0.08);
      cloak.material = trimMat;
      g.add(cloak);
      const clasp = new Mesh(handGeo, goldMat);
      clasp.scale.setScalar(0.65);
      clasp.position.set(0, 2.08, 0.36);
      g.add(clasp);
    } else if (outfit.attire === "apron") {
      const apron = new Mesh(apronGeo, clothMat);
      apron.position.set(0, 1.44, 0.33);
      g.add(apron);
    } else if (outfit.attire === "tabard") {
      const tabard = new Mesh(tabardGeo, trimMat);
      tabard.position.set(0, 1.56, 0);
      g.add(tabard);
    } else if (outfit.attire === "sash") {
      const sash = new Mesh(sashGeo, trimMat);
      sash.position.set(0, 1.72, 0.02);
      sash.rotation.z = -0.44;
      g.add(sash);
    } else if (outfit.attire === "stole") {
      const leftS = new Mesh(stoleGeo, trimMat);
      leftS.position.set(-0.22, 1.66, 0.03);
      const rightS = new Mesh(stoleGeo, trimMat);
      rightS.position.set(0.22, 1.66, 0.03);
      g.add(leftS, rightS);
    } else {
      // Draped kaunakes wrap tunic
      const tunic = new Mesh(tabardGeo, clothMat);
      tunic.position.set(0, 1.50, 0);
      tunic.scale.set(1.06, 0.88, 1.02);
      g.add(tunic);
    }
    torsoGroup.add(g);
  }

  function addPropMesh(rightArmPivot: Group, outfit: AgentOutfit, clothMat: MeshStandardMaterial) {
    const propGroup = new Group();
    propGroup.name = "CraftProp";
    // Mounted neatly in the robot's right hand (bottom of rightArmPivot)
    propGroup.position.set(0.06, -0.82, 0.16);
    switch (outfit.prop) {
      case "hammer": {
        const h = new Mesh(handleGeo, cedarWoodMat);
        h.rotation.x = Math.PI * 0.42;
        const head = new Mesh(hammerHeadGeo, steelMat);
        head.position.set(0, 0.06, 0.28);
        propGroup.add(h, head);
        break;
      }
      case "saw": {
        const blade = new Mesh(sawBladeGeo, steelMat);
        blade.rotation.x = Math.PI * 0.45;
        blade.position.set(0, 0, 0.24);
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
        bag.position.set(0.06, -0.10, 0);
        propGroup.add(bag);
        break;
      }
      case "sheaf": {
        const sh = new Mesh(sheafGeo, wheatMat);
        sh.rotation.x = 0.35;
        sh.position.set(0, 0.14, 0.10);
        propGroup.add(sh);
        break;
      }
      case "trowel": {
        const h = new Mesh(handleGeo, cedarWoodMat);
        h.scale.set(1, 0.6, 1);
        h.rotation.x = Math.PI * 0.48;
        const blade = new Mesh(sawBladeGeo, steelMat);
        blade.scale.set(1.2, 0.55, 1);
        blade.rotation.x = Math.PI * 0.48;
        blade.position.set(0, 0, 0.28);
        propGroup.add(h, blade);
        break;
      }
      case "goblet": {
        const cup = new Mesh(gobletGeo, goldMat);
        cup.position.set(0, 0.12, 0.08);
        propGroup.add(cup);
        break;
      }
      case "shuttle":
      default: {
        const sh = new Mesh(scrollGeo, cedarWoodMat);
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

    // Per-agent ceramic lacquer, clothing & blanket materials (matching Color Nickname 1:1!)
    const lacquerMat = new MeshStandardMaterial({
      color: new Color(id.baseHex),
      roughness: 0.28,
      metalness: 0.24,
    });
    const clothMat = new MeshStandardMaterial({
      color: new Color(outfit.clothHex),
      roughness: 0.86,
      metalness: 0.02,
      side: DoubleSide,
    });
    const trimMat = new MeshStandardMaterial({
      color: new Color(outfit.trimHex),
      roughness: 0.72,
      metalness: 0.08,
      side: DoubleSide,
    });
    const blanketMat = new MeshStandardMaterial({
      color: new Color(id.baseHex),
      roughness: 0.86,
      metalness: 0.02,
    });
    const plinthRingMat = new MeshBasicMaterial({
      color: new Color(id.lightHex),
      transparent: true,
      opacity: 0.85,
      side: DoubleSide,
    });

    const eyePalette = [0x38bdf8, 0xfbbf24, 0x7dd3fc] as const;
    const awakeEyeHex = eyePalette[h % eyePalette.length]!;
    const eyeLeftMat = new MeshBasicMaterial({ color: awakeEyeHex });
    const eyeRightMat = new MeshBasicMaterial({ color: awakeEyeHex });
    const mouthMat = new MeshBasicMaterial({ color: awakeEyeHex });

    // 1. Cyber-Sumer illuminated district floor plinth
    const plinthBase = new Mesh(plinthBaseGeo, plinthBaseMat);
    plinthBase.position.y = 0.07;
    plinthBase.receiveShadow = true;
    root.add(plinthBase);

    const plinthRing = new Mesh(plinthRingGeo, plinthRingMat);
    plinthRing.position.y = 0.148;
    root.add(plinthRing);

    // 2. Charming 3D Mesopotamian Cedar-Wood & Woven-Linen Bed (shown when agent.awake === false!)
    const bedGroup = new Group();
    bedGroup.name = "SleepingBed";
    bedGroup.visible = false;

    const frame = new Mesh(bedFrameGeo, cedarWoodMat);
    frame.position.set(0, 0.34, 0);
    frame.castShadow = true;
    frame.receiveShadow = true;
    bedGroup.add(frame);

    for (const [lx, lz] of [[-0.66, -1.28], [0.66, -1.28], [-0.66, 1.28], [0.66, 1.28]] as const) {
      const leg = new Mesh(bedLegGeo, cedarWoodMat);
      leg.position.set(lx, 0.17, lz);
      bedGroup.add(leg);
    }

    const headboard = new Mesh(headboardGeo, cedarWoodMat);
    headboard.position.set(0, 0.64, -1.38);
    headboard.castShadow = true;
    bedGroup.add(headboard);

    const headTrim = new Mesh(headboardTrimGeo, goldMat);
    headTrim.position.set(0, 0.94, -1.38);
    bedGroup.add(headTrim);

    const footboard = new Mesh(footboardGeo, cedarWoodMat);
    footboard.position.set(0, 0.48, 1.38);
    footboard.castShadow = true;
    bedGroup.add(footboard);

    const mattress = new Mesh(mattressGeo, linenMattressMat);
    mattress.position.set(0, 0.56, 0);
    mattress.receiveShadow = true;
    bedGroup.add(mattress);

    const pillow = new Mesh(pillowGeo, pillowMat);
    pillow.position.set(0, 0.74, -0.96);
    bedGroup.add(pillow);

    // Cozy blanket tinted in the agent's exact Color Nickname lacquer, tucked cleanly over the reclined torso/legs!
    const blanket = new Mesh(blanketGeo, blanketMat);
    blanket.position.set(0, 0.88, 0.40);
    blanket.castShadow = true;
    bedGroup.add(blanket);

    const blanketFold = new Mesh(blanketFoldGeo, clothMat);
    blanketFold.position.set(0, 0.90, -0.44);
    bedGroup.add(blanketFold);

    root.add(bedGroup);

    // 3. Smooth Sculpted 3D Android Robot Character (`~3.05u` tall when standing!)
    const characterPivot = new Group();
    characterPivot.name = "AndroidBody";

    // Legs & sculpted boots
    for (const side of [-1, 1] as const) {
      const leg = new Mesh(legGeo, lacquerMat);
      leg.position.set(side * 0.20, 0.66, 0);
      leg.castShadow = true;
      characterPivot.add(leg);

      const boot = new Mesh(bootGeo, titaniumMat);
      boot.position.set(side * 0.20, 0.23, 0.05);
      boot.castShadow = true;
      characterPivot.add(boot);
    }

    // Pelvis, torso, shoulders & titanium neck collar
    const pelvis = new Mesh(pelvisGeo, titaniumMat);
    pelvis.position.set(0, 1.20, 0);
    characterPivot.add(pelvis);

    const torso = new Mesh(torsoGeo, lacquerMat);
    torso.position.set(0, 1.72, 0);
    torso.castShadow = true;
    characterPivot.add(torso);

    const neck = new Mesh(neckGeo, titaniumMat);
    neck.position.set(0, 2.22, 0);
    characterPivot.add(neck);

    // Miniature 3D guild clothing over the torso
    addAttireMeshes(characterPivot, outfit, clothMat, trimMat);

    // Articulated smooth arms
    const leftArmPivot = new Group();
    leftArmPivot.position.set(-0.54, 2.04, 0);
    const leftShoulder = new Mesh(shoulderCapGeo, lacquerMat);
    const leftArm = new Mesh(armGeo, lacquerMat);
    leftArm.position.set(0, -0.42, 0);
    leftArm.castShadow = true;
    const leftHand = new Mesh(handGeo, titaniumMat);
    leftHand.position.set(0, -0.82, 0);
    leftArmPivot.add(leftShoulder, leftArm, leftHand);
    characterPivot.add(leftArmPivot);

    const rightArmPivot = new Group();
    rightArmPivot.position.set(0.54, 2.04, 0);
    const rightShoulder = new Mesh(shoulderCapGeo, lacquerMat);
    const rightArm = new Mesh(armGeo, lacquerMat);
    rightArm.position.set(0, -0.42, 0);
    rightArm.castShadow = true;
    const rightHand = new Mesh(handGeo, titaniumMat);
    rightHand.position.set(0, -0.82, 0);
    rightArmPivot.add(rightShoulder, rightArm, rightHand);
    addPropMesh(rightArmPivot, outfit, clothMat);
    characterPivot.add(rightArmPivot);

    // Rounded ceramic head + curved smoked-obsidian glass visor + glowing OLED eyes & expression + headgear
    const headPivot = new Group();
    headPivot.position.set(0, 2.66, 0);

    const headShell = new Mesh(headGeo, lacquerMat);
    headShell.castShadow = true;
    headPivot.add(headShell);

    const visor = new Mesh(visorGeo, visorMat);
    visor.position.set(0, -0.02, 0.08);
    visor.rotation.y = Math.PI * 0.5;
    headPivot.add(visor);

    const eyeL = new Mesh(eyeGeo, eyeLeftMat);
    eyeL.position.set(-0.135, 0.03, 0.425);
    const eyeR = new Mesh(eyeGeo, eyeRightMat);
    eyeR.position.set(0.135, 0.03, 0.425);
    const mouth = new Mesh(mouthGeo, mouthMat);
    mouth.position.set(0, -0.10, 0.42);
    headPivot.add(eyeL, eyeR, mouth);

    addHeadgearMeshes(headPivot, outfit, clothMat, trimMat);
    characterPivot.add(headPivot);
    root.add(characterPivot);

    // 4. Gently rising luminous `Zzz` sprites above sleeping beds
    const zzzGroup = new Group();
    zzzGroup.name = "SleepZzzSprites";
    zzzGroup.visible = false;
    const zzzSprites: { sprite: Sprite; mat: SpriteMaterial; offset: number }[] = [];
    for (let zi = 0; zi < 3; zi++) {
      const mat = new SpriteMaterial({
        map: (zi === 1 ? zzzTexDouble : zzzTexSingle) ?? undefined,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: AdditiveBlending,
      });
      const sp = new Sprite(mat);
      sp.renderOrder = 8;
      zzzGroup.add(sp);
      zzzSprites.push({ sprite: sp, mat, offset: zi / 3 });
    }
    root.add(zzzGroup);
    group.add(root);

    const initSleep = agent.awake ? 0 : 1;
    const actor: AgentActor = {
      seat: agent.seat,
      root,
      plinthRingMat,
      characterPivot,
      headPivot,
      leftArmPivot,
      rightArmPivot,
      eyeLeftMat,
      eyeRightMat,
      mouthMat,
      lacquerMat,
      clothMat,
      trimMat,
      blanketMat,
      bedGroup,
      zzzGroup,
      zzzSprites,
      awake: agent.awake,
      selected: false,
      sleepBlend: initSleep,
      awakeEyeHex,
      phase: (h % 628) * 0.01,
      anchorX: 0,
      anchorY: 0,
      anchorZ: 0,
      anchorYaw: 0,
      outfitKey: `${outfit.headgear}:${outfit.attire}:${outfit.prop}`,
      active: true,
    };
    return actor;
  }

  function disposeActorMaterials(a: AgentActor) {
    a.plinthRingMat.dispose();
    a.eyeLeftMat.dispose();
    a.eyeRightMat.dispose();
    a.mouthMat.dispose();
    a.lacquerMat.dispose();
    a.clothMat.dispose();
    a.trimMat.dispose();
    a.blanketMat.dispose();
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

    // Mark all existing actors inactive first; re-activate every seat present in `frame.agents`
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

      // Update exact Color Nickname lacquer cleanly if agent index ever changed
      const id = getAgentColorIdentity(ag.seat, ag.index ?? i);
      actor.lacquerMat.color.set(id.baseHex);
      actor.blanketMat.color.set(id.baseHex);
      actor.plinthRingMat.color.set(actor.selected ? "#fef08a" : id.lightHex);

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

    // Hide any actors belonging to a previous run with a different seat roster
    for (const a of actors.values()) {
      if (!a.active) a.root.visible = false;
    }
  }

  function setVisible(visible: boolean) {
    visibleFlag = visible;
    updateVisibility();
  }

  function setLodAltitude(altitude: number, renderDistMult = 1.0) {
    // Crisp across Street & District views; cleanly retires at far Region/Macro altitude
    lodVisible = altitude < 305 * Math.max(0.65, renderDistMult);
    updateVisibility();
  }

  function animate(elapsedSec: number, dtRaw: number, paused = false) {
    if (disposed || !group.visible) return;
    const dt = paused ? 0 : Math.min(0.08, Math.max(0, dtRaw));
    const blendRate = dt > 0 ? Math.min(1, dt * 4.5) : 0;

    for (const a of actors.values()) {
      if (!a.active) continue;

      // Smoothly position onto district plaza anchor (zero jump on minor adjustments!)
      const posStep = dt > 0 ? Math.min(1, dt * 10.0) : 1;
      a.root.position.x = lerp(a.root.position.x, a.anchorX, posStep);
      a.root.position.y = lerp(a.root.position.y, a.anchorY, posStep);
      a.root.position.z = lerp(a.root.position.z, a.anchorZ, posStep);
      a.root.rotation.y = a.anchorYaw;

      // Smoothly transition standing <-> sleeping in bed!
      const targetSleep = a.awake ? 0 : 1;
      if (blendRate > 0) {
        a.sleepBlend = lerp(a.sleepBlend, targetSleep, blendRate);
        if (Math.abs(a.sleepBlend - targetSleep) < 0.004) a.sleepBlend = targetSleep;
      } else {
        a.sleepBlend = targetSleep;
      }

      const s = a.sleepBlend;
      const awakeW = 1 - s;

      // Show charming 3D cedar bed + rising Zzz sprites when asleep (or mid-transition)
      a.bedGroup.visible = s > 0.05;
      if (a.bedGroup.visible) {
        const bedPop = Math.min(1, s * 1.45);
        a.bedGroup.scale.set(bedPop, bedPop, bedPop);
      }

      // Highlight selected agent's Cyber-Sumer floor ring softly
      a.plinthRingMat.opacity = a.selected
        ? 0.92 + 0.08 * Math.sin(elapsedSec * 5.0)
        : a.awake
          ? 0.78
          : 0.42;

      // OLED Visor Eye Color: bright cyan/gold when awake, dim warm amber standby when asleep
      const eyeHex = s > 0.5 ? 0xd97706 : a.awakeEyeHex;
      a.eyeLeftMat.color.setHex(eyeHex);
      a.eyeRightMat.color.setHex(eyeHex);
      a.mouthMat.color.setHex(eyeHex);

      // Character pose:
      //   - Standing (`s = 0`): upright at y = 0.0 + gentle breathing bob (`~3.05u` tall!)
      //   - Asleep (`s = 1`): reclined flat on mattress (`rotX = +PI/2`, head resting on pillow at z = -0.96, body tucked under blanket!)
      const breath = Math.sin(elapsedSec * 2.1 + a.phase);
      const standingY = 0.0 + breath * 0.032;
      const sleepingY = 0.94 + breath * 0.012;
      const sleepingZ = 1.66; // Maps head (y = 2.66) via -PI/2 X-rotation to z = 1.66 - 2.66 = -1.00 resting cleanly on the pillow!

      a.characterPivot.position.set(
        0,
        lerp(standingY, sleepingY, s),
        lerp(0, sleepingZ, s),
      );
      // Note: rotating X by -PI/2 maps local +Y (head) to -Z (headboard/pillow) and local +Z (visor face) to +Y (skyward!)
      a.characterPivot.rotation.set(lerp(0, -Math.PI * 0.5, s), 0, 0);

      // Lively awake gestures (curious head look-around + working right-arm rhythm + counter-sway)
      const headLookY = Math.sin(elapsedSec * 0.95 + a.phase) * 0.34 * awakeW;
      const headTiltX = Math.sin(elapsedSec * 1.45 + a.phase * 1.3) * 0.07 * awakeW;
      a.headPivot.rotation.set(headTiltX, headLookY, 0);

      const workSwing = Math.sin(elapsedSec * 3.1 + a.phase) * 0.30 * awakeW;
      a.rightArmPivot.rotation.set(-0.36 * awakeW + workSwing, 0, 0.14 * awakeW);
      a.leftArmPivot.rotation.set(0.14 * awakeW - workSwing * 0.55, 0, -0.12 * awakeW);

      // Gently rising luminous `Zzz` sprites above the sleeping bed!
      const showZzz = s > 0.65;
      a.zzzGroup.visible = showZzz;
      if (showZzz) {
        const zVis = (s - 0.65) / 0.35;
        for (let zi = 0; zi < a.zzzSprites.length; zi++) {
          const item = a.zzzSprites[zi]!;
          const p = ((elapsedSec * 0.34 + item.offset + a.phase * 0.17) % 1 + 1) % 1;
          const driftX = Math.sin(p * Math.PI * 2 + a.phase) * 0.32;
          const riseY = 1.25 + p * 2.15;
          const driftZ = -0.92 + Math.cos(p * Math.PI * 2) * 0.14;
          item.sprite.position.set(driftX, riseY, driftZ);
          const sc = 0.46 + p * 0.42;
          item.sprite.scale.set(sc, sc, 1);
          item.mat.opacity = Math.sin(p * Math.PI) * 0.88 * zVis;
        }
      }
    }
  }

  function getPawnPositions(): Map<string, { x: number; y: number; z: number }> {
    const out = new Map<string, { x: number; y: number; z: number }>();
    for (const a of actors.values()) {
      if (!a.active) continue;
      out.set(a.seat, {
        x: a.anchorX,
        y: a.anchorY + (a.awake ? 3.15 : 1.75),
        z: a.anchorZ,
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
    zzzTexSingle?.dispose();
    zzzTexDouble?.dispose();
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
