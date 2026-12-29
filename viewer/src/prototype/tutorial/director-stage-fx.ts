/**
 * Project ERiDU — 3D Animated Director Stage FX & Cutscene Props Layer
 *
 * Adds rich, stylized 3D visual storytelling elements that do NOT exist in the raw simulation:
 *   1. Animated 3D Resource Flow Ribbons & Flying 3D Resource Tokens (wheat sheaves, bread loaves,
 *      terracotta bricks, timber logs, glinting gold coins, worker meeples) snapping onto real
 *      Farm -> Bakery -> House -> Kiln/Woodlot -> Citadel & Harbor buildings!
 *   2. Floating World-Space 3D Callout Badges anchored by slender brass stems.
 *   3. Brain-Off / Autopilot Theatre Props: rising "Zzz" markers above sleeping governor villas
 *      paired with spinning golden brass clockwork gear rings above autonomous hubs.
 *   4. Dramatic Volumetric Spotlight Beams & Day-43 "8 Turned Away" Red Bounce Rings.
 *   5. Rising 3D Hologram Comparison Pillars (1 AI vs 20 AIs & 11M -> 851.7M twin overtake).
 *
 * Strictly zero overhead when inactive (`isActive() === false`). Fully disposable.
 */

import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LinearFilter,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  QuadraticBezierCurve3,
  RingGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import type { EconomicBuildingAnchor, ResearchDayFrame } from "../types";

export type DirectorStageFxPreset =
  | "none"
  | "governor_pins"
  | "chain_food"
  | "chain_houses"
  | "chain_industry"
  | "scaling_bars"
  | "autopilot_sleep"
  | "traffic_jam_d43"
  | "spotlight_seat"
  | "overtake_pillars";

export interface DirectorStageFxSpec {
  preset: DirectorStageFxPreset;
  seat?: string | null;
  monument?: string | null;
  badgeText?: string | null;
  badgeSubtext?: string | null;
  accentHex?: number;
  /** Optional 0..1 progress override for animated comparison pillars (e.g. Act II overtake). */
  progress01?: number;
  /** Optional dynamic twin-pillar labels (driven live by Mystery 03 scrubber). */
  winnerLabel?: string | null;
  winnerSublabel?: string | null;
  twinLabel?: string | null;
  twinSublabel?: string | null;
}

export interface DirectorStageFxContext {
  getFrame: () => ResearchDayFrame | null;
  getEconomicBuildingAnchors: () => readonly EconomicBuildingAnchor[];
  getSeatAnchor: (seat: string) => { pos: [number, number, number]; radius: number } | null;
  getCastleAnchor: () => { pos: [number, number, number]; radius: number } | null;
  getMonumentAnchor: (name: string) => { pos: [number, number, number]; radius: number } | null;
  getHarborAnchor: () => { pos: [number, number, number]; radius: number } | null;
  resolveSeatInFrame: (seat: string) => string;
}

export interface DirectorStageFxController {
  readonly group: Group;
  setSpec(spec: DirectorStageFxSpec | null): void;
  rebuild(): void;
  animate(timeSec: number): void;
  isActive(): boolean;
  dispose(): void;
}

type TokenKind = "grain" | "bread" | "coin" | "bricks" | "timber" | "worker";

interface FlyingTokenAnim {
  obj: Object3D;
  curve: QuadraticBezierCurve3;
  phase: number;
  speed: number;
  spinSpeed: number;
  bobAmp: number;
}

interface SpinAnim {
  obj: Object3D;
  speedY: number;
  bobAmp: number;
  baseY: number;
  phase: number;
}

interface FloatZzzAnim {
  sprite: Sprite;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  driftHeight: number;
}

interface PulseRingAnim {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  baseRadius: number;
  maxScale: number;
  phase: number;
  speed: number;
}

interface BurstParticleAnim {
  obj: Object3D;
  basePos: Vector3;
  dir: Vector3;
  phase: number;
  speed: number;
  peakHeight: number;
}

interface PillarRiseAnim {
  mesh: Mesh;
  capGroup: Object3D;
  targetHeight: number;
  delaySec: number;
  baseY: number;
}

const GOOD_COLORS: Record<TokenKind, number> = {
  grain: 0xc99c3c,
  bread: 0xc87435,
  coin: 0xd4a442,
  bricks: 0xb44f32,
  timber: 0x855832,
  worker: 0x2f537a,
};

function muteMineralColor(hex: number): number {
  switch (hex) {
    case 0x3b82f6:
    case 0x60a5fa:
      return 0x2f537a;
    case 0xf08a45:
    case 0xe68b3c:
      return 0xb65c29;
    case 0xf4c44e:
    case 0xffd24a:
    case 0xffc857:
      return 0xb68635;
    case 0xef4444:
      return 0x994226;
    default:
      return hex;
  }
}

function formatEditorialTitle(raw: string): string {
  const letters = raw.replace(/[^A-Za-z]/g, "");
  if (!letters || letters !== letters.toUpperCase()) return raw;
  return raw
    .split(" ")
    .map((word) => {
      if (!word) return word;
      if (/^(AI|20-AI|1\.0X|20X|851\.7M|519\.5M|D\d+)$/i.test(word)) {
        return word.replace(/x$/i, "x");
      }
      if (/^[0-9]+([.,][0-9]+)?[MKX]?$/i.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

function makeBadgeTexture(title: string, subtitle: string, accentCss: string): CanvasTexture {
  const w = 1024;
  const h = subtitle ? 248 : 164;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    const displayTitle = formatEditorialTitle(title);
    const titleFont = '600 68px "Newsreader", Georgia, "Times New Roman", serif';
    const subFont = '500 42px "Inter", system-ui, -apple-system, sans-serif';

    ctx.font = titleFont;
    const titleW = ctx.measureText(displayTitle).width;
    let subW = 0;
    if (subtitle) {
      ctx.font = subFont;
      subW = ctx.measureText(subtitle).width;
    }

    const padX = 56;
    const minW = 360;
    const maxW = w - 40;
    const rw = Math.max(minW, Math.min(maxW, Math.ceil(Math.max(titleW, subW)) + padX * 2));
    const rh = h - 32;
    const rx = Math.round((w - rw) / 2);
    const ry = 12;
    const radius = 10;

    ctx.save();
    // Soft grounded shadow — zero neon glow
    ctx.shadowColor = "rgba(22, 17, 12, 0.28)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    // Matte archival parchment below bloom threshold so UnrealBloom never washes out text
    ctx.fillStyle = "#efe7d8";
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, radius);
    ctx.fill();
    ctx.restore();

    ctx.save();
    // Crisp 1px-equivalent iron-gall hairline frame
    ctx.strokeStyle = "rgba(30, 25, 20, 0.30)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, radius);
    ctx.stroke();

    // Subtle mineral top rule inset cleanly inside the plaque
    ctx.fillStyle = accentCss;
    ctx.globalAlpha = 0.88;
    ctx.fillRect(rx + 2, ry + 2, rw - 4, 5);
    ctx.globalAlpha = 1;

    // Editorial serif title + sepia subtitle, centered like a museum plate
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#18130e";
    ctx.font = titleFont;
    ctx.fillText(displayTitle, w / 2, subtitle ? ry + 80 : ry + rh / 2 + 2, rw - padX * 1.3);

    if (subtitle) {
      ctx.fillStyle = "#483f34";
      ctx.font = subFont;
      ctx.fillText(subtitle, w / 2, ry + 154, rw - padX * 1.3);
    }
    ctx.restore();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeZzzTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 192, 192);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(18, 22, 34, 0.55)";
    ctx.lineWidth = 5;
    ctx.font = 'italic 500 66px "Newsreader", Georgia, serif';
    ctx.strokeText("z z z", 96, 98);
    ctx.fillStyle = "#e6dfd1";
    ctx.fillText("z z z", 96, 98);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function hexToCss(hex: number): string {
  return "#" + hex.toString(16).padStart(6, "0");
}

function createTokenMesh(
  kind: TokenKind,
  trackGeo: (g: BufferGeometry) => BufferGeometry,
  trackMat: (m: Material) => Material,
): Group {
  const g = new Group();
  const col = GOOD_COLORS[kind];

  if (kind === "grain") {
    const sheafMat = trackMat(
      new MeshStandardMaterial({ color: 0xf4c44e, emissive: 0x7c5310, emissiveIntensity: 0.45, roughness: 0.45 }),
    );
    const bandMat = trackMat(new MeshStandardMaterial({ color: 0x9b4d1d, roughness: 0.6 }));
    const body = new Mesh(trackGeo(new CylinderGeometry(0.45, 0.34, 1.35, 8)), sheafMat);
    const crown = new Mesh(trackGeo(new ConeGeometry(0.62, 0.55, 8)), sheafMat);
    crown.position.y = 0.78;
    const band = new Mesh(trackGeo(new CylinderGeometry(0.44, 0.44, 0.16, 8)), bandMat);
    g.add(body, crown, band);
    g.scale.setScalar(1.35);
    return g;
  }

  if (kind === "bread") {
    const crustMat = trackMat(
      new MeshStandardMaterial({ color: 0xe28a37, emissive: 0x6b3208, emissiveIntensity: 0.45, roughness: 0.5 }),
    );
    const scoreMat = trackMat(new MeshStandardMaterial({ color: 0xfbe0a4, roughness: 0.6 }));
    const loaf = new Mesh(trackGeo(new SphereGeometry(0.68, 12, 10)), crustMat);
    loaf.scale.set(1.45, 0.72, 0.92);
    const stripe = new Mesh(trackGeo(new BoxGeometry(0.8, 0.16, 0.2)), scoreMat);
    stripe.position.y = 0.45;
    g.add(loaf, stripe);
    g.scale.setScalar(1.35);
    return g;
  }

  if (kind === "coin") {
    const goldMat = trackMat(
      new MeshStandardMaterial({
        color: 0xffd54f,
        emissive: 0x996500,
        emissiveIntensity: 0.55,
        metalness: 0.7,
        roughness: 0.25,
      }),
    );
    const disc = new Mesh(trackGeo(new CylinderGeometry(0.75, 0.75, 0.18, 16)), goldMat);
    disc.rotation.x = Math.PI / 2;
    g.add(disc);
    g.scale.setScalar(1.3);
    return g;
  }

  if (kind === "bricks") {
    const brickMat = trackMat(
      new MeshStandardMaterial({ color: 0xd05334, emissive: 0x611c0c, emissiveIntensity: 0.4, roughness: 0.65 }),
    );
    const b1 = new Mesh(trackGeo(new BoxGeometry(1.15, 0.46, 0.58)), brickMat);
    b1.position.set(0, -0.22, 0.24);
    const b2 = new Mesh(trackGeo(new BoxGeometry(1.15, 0.46, 0.58)), brickMat);
    b2.position.set(0, -0.22, -0.38);
    const b3 = new Mesh(trackGeo(new BoxGeometry(1.15, 0.46, 0.58)), brickMat);
    b3.position.set(0, 0.28, -0.06);
    b3.rotation.y = 0.28;
    g.add(b1, b2, b3);
    g.scale.setScalar(1.3);
    return g;
  }

  if (kind === "timber") {
    const barkMat = trackMat(
      new MeshStandardMaterial({ color: 0x9c6638, emissive: 0x45260d, emissiveIntensity: 0.35, roughness: 0.7 }),
    );
    const offsets: Array<[number, number]> = [
      [-0.24, -0.18],
      [0.24, -0.18],
      [0, 0.22],
    ];
    for (const [oy, oz] of offsets) {
      const log = new Mesh(trackGeo(new CylinderGeometry(0.24, 0.24, 1.55, 8)), barkMat);
      log.rotation.z = Math.PI / 2;
      log.position.set(0, oy, oz);
      g.add(log);
    }
    g.scale.setScalar(1.3);
    return g;
  }

  // worker meeple
  const robeMat = trackMat(
    new MeshStandardMaterial({ color: col, emissive: 0x1e3a8a, emissiveIntensity: 0.5, roughness: 0.4 }),
  );
  const headMat = trackMat(new MeshStandardMaterial({ color: 0xfbf2de, roughness: 0.45 }));
  const body = new Mesh(trackGeo(new ConeGeometry(0.5, 1.15, 10)), robeMat);
  const head = new Mesh(trackGeo(new SphereGeometry(0.34, 10, 10)), headMat);
  head.position.y = 0.78;
  g.add(body, head);
  g.scale.setScalar(1.35);
  return g;
}

function createClockworkGear(
  radius: number,
  colorHex: number,
  trackGeo: (g: BufferGeometry) => BufferGeometry,
  trackMat: (m: Material) => Material,
): Group {
  const gear = new Group();
  const mat = trackMat(
    new MeshStandardMaterial({
      color: colorHex,
      emissive: new Color(colorHex).multiplyScalar(0.45),
      emissiveIntensity: 0.8,
      metalness: 0.65,
      roughness: 0.28,
    }),
  );
  const rim = new Mesh(trackGeo(new TorusGeometry(radius, radius * 0.14, 10, 24)), mat);
  rim.rotation.x = Math.PI / 2;
  gear.add(rim);

  const hub = new Mesh(trackGeo(new CylinderGeometry(radius * 0.26, radius * 0.26, radius * 0.22, 12)), mat);
  gear.add(hub);

  const spokeGeo = trackGeo(new BoxGeometry(radius * 1.9, radius * 0.12, radius * 0.16));
  const s1 = new Mesh(spokeGeo, mat);
  const s2 = new Mesh(spokeGeo, mat);
  s2.rotation.y = Math.PI / 2;
  gear.add(s1, s2);

  const toothCount = 10;
  const toothGeo = trackGeo(new BoxGeometry(radius * 0.22, radius * 0.2, radius * 0.34));
  for (let i = 0; i < toothCount; i++) {
    const a = (i / toothCount) * Math.PI * 2;
    const tooth = new Mesh(toothGeo, mat);
    tooth.position.set(Math.cos(a) * (radius * 1.14), 0, Math.sin(a) * (radius * 1.14));
    tooth.rotation.y = -a + Math.PI / 2;
    gear.add(tooth);
  }
  return gear;
}

export function createDirectorStageFx(ctx: DirectorStageFxContext): DirectorStageFxController {
  const group = new Group();
  group.name = "DirectorStageFx";
  group.renderOrder = 32;

  let currentSpec: DirectorStageFxSpec | null = null;
  let buildStartSec = -1;
  let lastAnimSec = 0;

  const geos: BufferGeometry[] = [];
  const mats: Material[] = [];
  const textures: CanvasTexture[] = [];

  const flyingTokens: FlyingTokenAnim[] = [];
  const spinners: SpinAnim[] = [];
  const zzzSprites: FloatZzzAnim[] = [];
  const pulseRings: PulseRingAnim[] = [];
  const burstParticles: BurstParticleAnim[] = [];
  const pillars: PillarRiseAnim[] = [];

  const trackGeo = <T extends BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const trackTex = (t: CanvasTexture): CanvasTexture => {
    textures.push(t);
    return t;
  };

  function clearSceneObjects() {
    group.clear();
    flyingTokens.length = 0;
    spinners.length = 0;
    zzzSprites.length = 0;
    pulseRings.length = 0;
    burstParticles.length = 0;
    pillars.length = 0;
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of textures) t.dispose();
    geos.length = 0;
    mats.length = 0;
    textures.length = 0;
  }

  function addBadge(
    pos: Vector3,
    title: string,
    subtitle: string,
    accentHex: number,
    heightAbove = 11,
    scaleW = 18,
  ) {
    const mineral = muteMineralColor(accentHex);
    const tex = trackTex(makeBadgeTexture(title, subtitle, hexToCss(mineral)));
    const mat = trackMat(
      new SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    const sprite = new Sprite(mat);
    const aspect = subtitle ? 248 / 1024 : 164 / 1024;
    const tunedW = scaleW * 0.9;
    const tunedH = tunedW * aspect;
    sprite.scale.set(tunedW, tunedH, 1);
    sprite.position.set(pos.x, pos.y + heightAbove, pos.z);
    sprite.renderOrder = 999;
    group.add(sprite);

    // Hairline antique-bronze survey stem rising cleanly from rooftop to plaque underside
    const stemBase = pos.y + 2.8;
    const stemTop = pos.y + heightAbove - tunedH * 0.46;
    const stemH = Math.max(1.2, stemTop - stemBase);
    const stem = new Mesh(
      trackGeo(new CylinderGeometry(0.05, 0.05, stemH, 6)),
      trackMat(new MeshBasicMaterial({ color: 0x7b664a, transparent: true, opacity: 0.58, fog: false })),
    );
    stem.position.set(pos.x, stemBase + stemH * 0.5, pos.z);
    group.add(stem);

    // Subtle thin architectural ground ring occluded naturally by buildings
    const ring = new Mesh(
      trackGeo(new RingGeometry(2.55, 2.78, 48).rotateX(-Math.PI / 2)),
      trackMat(
        new MeshBasicMaterial({
          color: mineral,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          fog: false,
        }),
      ),
    );
    ring.position.set(pos.x, pos.y + 0.16, pos.z);
    ring.renderOrder = 33;
    group.add(ring);
  }

  function addFlowArc(from: Vector3, to: Vector3, tokenKind: TokenKind, arcLift = 12, tokenCount = 4) {
    const mid = from.clone().add(to).multiplyScalar(0.5);
    const dist = from.distanceTo(to);
    mid.y = Math.max(from.y, to.y) + Math.max(arcLift, Math.min(28, dist * 0.26));

    const start = new Vector3(from.x, from.y + 3.2, from.z);
    const end = new Vector3(to.x, to.y + 3.2, to.z);
    const curve = new QuadraticBezierCurve3(start, mid, end);
    const color = GOOD_COLORS[tokenKind];

    // Single understated cartographic flow curve (matte alpha, zero additive neon glow)
    const ribbonGeo = trackGeo(new TubeGeometry(curve, 40, 0.15, 8, false));
    const ribbonMat = trackMat(
      new MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        fog: false,
      }),
    );
    const ribbon = new Mesh(ribbonGeo, ribbonMat);
    ribbon.renderOrder = 34;
    group.add(ribbon);

    for (let i = 0; i < tokenCount; i++) {
      const token = createTokenMesh(tokenKind, trackGeo, trackMat);
      token.renderOrder = 36;
      group.add(token);
      flyingTokens.push({
        obj: token,
        curve,
        phase: i / tokenCount,
        speed: 0.28 + (tokenKind === "coin" ? 0.08 : 0),
        spinSpeed: 2.1,
        bobAmp: 0.45,
      });
    }
  }

  function addSpotlightBeam(pos: Vector3, colorHex: number, radius = 8.5, height = 56) {
    const mineral = muteMineralColor(colorHex);
    const beamGeo = trackGeo(new CylinderGeometry(radius * 0.35, radius, height, 28, 1, true));
    const beamMat = trackMat(
      new MeshBasicMaterial({
        color: mineral,
        transparent: true,
        opacity: 0.08,
        side: DoubleSide,
        blending: AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    const beam = new Mesh(beamGeo, beamMat);
    beam.position.set(pos.x, pos.y + height * 0.5 + 0.5, pos.z);
    beam.renderOrder = 33;
    group.add(beam);

    // Subtle ground survey ring
    const ringMat = trackMat(
      new MeshBasicMaterial({
        color: mineral,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        fog: false,
      }),
    );
    const ring = new Mesh(trackGeo(new RingGeometry(radius * 0.9, radius, 48).rotateX(-Math.PI / 2)), ringMat);
    ring.position.set(pos.x, pos.y + 0.2, pos.z);
    ring.renderOrder = 35;
    group.add(ring);
    pulseRings.push({ mesh: ring, mat: ringMat, baseRadius: 1, maxScale: 1.14, phase: 0, speed: 0.9 });
  }

  function findBestBuilding(
    anchors: readonly EconomicBuildingAnchor[],
    roles: readonly string[],
    preferredSeat: string | null,
    near?: Vector3,
  ): Vector3 | null {
    const roleSet = new Set(roles);
    const candidates = anchors.filter((a) => a.role && roleSet.has(a.role));
    if (candidates.length === 0) return null;

    let best: EconomicBuildingAnchor | null = null;
    let bestScore = Infinity;
    for (const c of candidates) {
      let score = 0;
      if (preferredSeat && c.seat !== preferredSeat) score += 260;
      if (c.working <= 0) score += 45;
      if (near) score += Math.hypot(c.x - near.x, c.z - near.z);
      else score += Math.hypot(c.x, c.z) * 0.25;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best ? new Vector3(best.x, 1.2, best.z) : null;
  }

  function addComparisonPillar(
    pos: Vector3,
    targetHeight: number,
    width: number,
    colorHex: number,
    label: string,
    sublabel: string,
    ghostWireframe: boolean,
    delaySec: number,
  ) {
    const geo = trackGeo(new BoxGeometry(width, 1, width));
    geo.translate(0, 0.5, 0);

    let mesh: Mesh;
    if (ghostWireframe) {
      const fillMat = trackMat(
        new MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          fog: false,
        }),
      );
      mesh = new Mesh(geo, fillMat);
      const edges = new LineSegments(
        trackGeo(new EdgesGeometry(geo)),
        trackMat(new LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85, fog: false })),
      );
      mesh.add(edges);
    } else {
      const mat = trackMat(
        new MeshStandardMaterial({
          color: colorHex,
          emissive: new Color(colorHex).multiplyScalar(0.55),
          emissiveIntensity: 0.9,
          transparent: true,
          opacity: 0.88,
          roughness: 0.25,
          metalness: 0.2,
          fog: false,
        }),
      );
      mesh = new Mesh(geo, mat);
    }

    mesh.position.set(pos.x, pos.y + 0.5, pos.z);
    mesh.scale.set(1, 0.5, 1);
    mesh.renderOrder = 35;
    group.add(mesh);

    // Glowing plinth ring
    const plinth = new Mesh(
      trackGeo(new RingGeometry(width * 0.65, width * 0.88, 32).rotateX(-Math.PI / 2)),
      trackMat(
        new MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.85,
          depthTest: false,
          depthWrite: false,
          fog: false,
          toneMapped: false,
        }),
      ),
    );
    plinth.position.set(pos.x, pos.y + 0.4, pos.z);
    group.add(plinth);

    // Floating top cap label — cleanly above pillar cap so it never sinks into the geometry
    const capGroup = new Group();
    const tex = trackTex(makeBadgeTexture(label, sublabel, hexToCss(muteMineralColor(colorHex))));
    const spriteMat = trackMat(
      new SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    const sprite = new Sprite(spriteMat);
    sprite.scale.set(20, 20 * (248 / 1024), 1);
    sprite.position.set(0, 5.2, 0);
    sprite.renderOrder = 42;
    capGroup.add(sprite);
    capGroup.position.set(pos.x, pos.y + 1, pos.z);
    group.add(capGroup);

    pillars.push({ mesh, capGroup, targetHeight, delaySec, baseY: pos.y + 0.5 });
  }

  function rebuild() {
    clearSceneObjects();
    if (!currentSpec || currentSpec.preset === "none") return;

    const frame = ctx.getFrame();
    const anchors = ctx.getEconomicBuildingAnchors();
    const castleAnchor = ctx.getCastleAnchor();
    const castlePos = castleAnchor ? new Vector3(...castleAnchor.pos) : new Vector3(0, 1, 0);
    const harborAnchor = ctx.getHarborAnchor();
    const harborPos = harborAnchor
      ? new Vector3(...harborAnchor.pos)
      : new Vector3(castlePos.x - 16, 1, castlePos.z + 92);

    const rawSeat = currentSpec.seat ?? "Agent-15";
    const resolvedSeat = ctx.resolveSeatInFrame(rawSeat);
    const seatAnchor = ctx.getSeatAnchor(resolvedSeat);
    const seatPos = seatAnchor ? new Vector3(...seatAnchor.pos) : castlePos.clone().add(new Vector3(26, 0, 14));

    buildStartSec = lastAnimSec;

    switch (currentSpec.preset) {
      case "governor_pins": {
        const agents = frame?.agents ?? [];
        const step = Math.max(1, Math.floor(agents.length / 10));
        for (let i = 0; i < agents.length; i += step) {
          const ag = agents[i]!;
          const a = ctx.getSeatAnchor(ag.seat);
          if (!a) continue;
          const pin = new Group();
          const pinMat = trackMat(
            new MeshStandardMaterial({
              color: 0xf08a45,
              emissive: 0xb44c12,
              emissiveIntensity: 0.75,
              roughness: 0.3,
              metalness: 0.4,
            }),
          );
          const diamond = new Mesh(trackGeo(new ConeGeometry(1.8, 3.6, 4)), pinMat);
          diamond.rotation.x = Math.PI;
          const top = new Mesh(trackGeo(new ConeGeometry(1.8, 2.2, 4)), pinMat);
          top.position.y = 2.9;
          pin.add(diamond, top);
          pin.position.set(a.pos[0], a.pos[1] + 13, a.pos[2]);
          group.add(pin);
          spinners.push({ obj: pin, speedY: 1.4, bobAmp: 1.5, baseY: a.pos[1] + 13, phase: i * 0.7 });
        }
        addBadge(
          castlePos.clone().add(new Vector3(4, 2, 0)),
          currentSpec.badgeText ?? "20 AI GOVERNORS",
          currentSpec.badgeSubtext ?? "One goal: build the richest city",
          currentSpec.accentHex ?? 0xf08a45,
          17,
          21,
        );
        break;
      }

      case "chain_food": {
        const bakeryPos =
          findBestBuilding(anchors, ["bakery"], resolvedSeat, seatPos) ??
          seatPos.clone().add(new Vector3(8, 0, -6));
        const farmPos =
          findBestBuilding(anchors, ["farm"], resolvedSeat, bakeryPos) ??
          bakeryPos.clone().add(new Vector3(-22, 0, 12));
        const housePos =
          findBestBuilding(anchors, ["house", "great house"], resolvedSeat, bakeryPos) ??
          bakeryPos.clone().add(new Vector3(18, 0, 10));

        addFlowArc(farmPos, bakeryPos, "grain", 8, 4);
        addFlowArc(bakeryPos, housePos, "bread", 7, 3);
        addBadge(farmPos, "FARM", "Grows grain", 0xf4c44e, 8.2, 11.5);
        addBadge(bakeryPos, "BAKERY", "Grain → Bread", 0xe68b3c, 10.4, 13);
        addBadge(housePos, "HOUSE", "Needs bread daily", 0x3b82f6, 7.6, 12.5);
        break;
      }

      case "chain_houses": {
        const housePos =
          findBestBuilding(anchors, ["house", "great house"], resolvedSeat, seatPos) ??
          seatPos.clone().add(new Vector3(6, 0, 6));
        const bakeryPos =
          findBestBuilding(anchors, ["bakery"], resolvedSeat, housePos) ??
          housePos.clone().add(new Vector3(-18, 0, -8));

        addFlowArc(bakeryPos, housePos, "bread", 8, 4);
        addSpotlightBeam(housePos, 0xffd24a, 6.5, 34);
        addBadge(bakeryPos, "BAKERY", "Fresh bread", 0xe68b3c, 7.8, 11);
        addBadge(housePos, "FED HOUSES", "Workers + tax coin", 0xffd24a, 11.2, 14.5);

        // Bursting gold coins & worker meeples rising out of the fed houses!
        for (let i = 0; i < 6; i++) {
          const kind: TokenKind = i % 2 === 0 ? "coin" : "worker";
          const token = createTokenMesh(kind, trackGeo, trackMat);
          group.add(token);
          const angle = (i / 6) * Math.PI * 2;
          burstParticles.push({
            obj: token,
            basePos: new Vector3(housePos.x, housePos.y + 3.5, housePos.z),
            dir: new Vector3(Math.cos(angle) * 5.2, 0, Math.sin(angle) * 5.2),
            phase: i / 6,
            speed: 0.45,
            peakHeight: 11,
          });
        }
        break;
      }

      case "chain_industry": {
        const kilnPos =
          findBestBuilding(anchors, ["kiln", "clay pit"], null, castlePos) ??
          castlePos.clone().add(new Vector3(-28, 0, -14));
        const woodPos =
          findBestBuilding(anchors, ["joinery", "woodlot"], null, castlePos) ??
          castlePos.clone().add(new Vector3(28, 0, -16));

        addFlowArc(kilnPos, castlePos, "bricks", 13, 4);
        addFlowArc(woodPos, castlePos, "timber", 13, 4);
        addFlowArc(castlePos, harborPos, "coin", 16, 4);

        addBadge(kilnPos, "KILNS", "Clay → Bricks", 0xc95232, 9.5, 13.5);
        addBadge(woodPos, "WOODLOTS", "Timber → Wonders", 0x8f5d32, 9.5, 15.5);
        addBadge(castlePos, "CITADEL", "Shared monument", 0xf08a45, 17.5, 17);
        addBadge(harborPos, "HARBOR", "Sell for gold coin", 0xffd24a, 12.5, 16);
        break;
      }

      case "scaling_bars": {
        // Three compact, fully framed 3D comparison monoliths over the open harbor plaza
        const base = castlePos.clone().add(new Vector3(4, 0, 52));
        addComparisonPillar(
          base.clone().add(new Vector3(-26, 0, 0)),
          10,
          9,
          0x60a5fa,
          "1 AI ALONE",
          "Baseline: 1.0x",
          false,
          0,
        );
        addComparisonPillar(
          base.clone().add(new Vector3(0, 0, 0)),
          38,
          9,
          0xfbf6ec,
          "EXPECTED 20x",
          "Zero coordination loss",
          true,
          0.2,
        );
        addComparisonPillar(
          base.clone().add(new Vector3(26, 0, 0)),
          19,
          9,
          0xf08a45,
          "REAL 20-AI TEAM",
          "4.7x solo (GPT-6.2 Astra)",
          false,
          0.45,
        );
        break;
      }

      case "autopilot_sleep": {
        const zzzTex = trackTex(makeZzzTexture());
        const agents = frame?.agents ?? [];
        let sleepCount = 0;
        let gearCount = 0;

        for (let i = 0; i < agents.length; i++) {
          const ag = agents[i]!;
          const a = ctx.getSeatAnchor(ag.seat);
          if (!a) continue;

          if (!ag.awake && sleepCount < 14) {
            sleepCount++;
            const mat = trackMat(
              new SpriteMaterial({
                map: zzzTex,
                transparent: true,
                opacity: 0.92,
                depthTest: false,
                depthWrite: false,
                fog: false,
                toneMapped: false,
              }),
            );
            const sp = new Sprite(mat);
            sp.scale.set(6.5, 6.5, 1);
            sp.renderOrder = 39;
            group.add(sp);
            zzzSprites.push({
              sprite: sp,
              baseX: a.pos[0],
              baseY: a.pos[1] + 8.5,
              baseZ: a.pos[2],
              phase: i * 0.63,
              driftHeight: 9.5,
            });
          }

          if (gearCount < 6 && i % 3 === 0) {
            gearCount++;
            const gear = createClockworkGear(4.2, 0xffc857, trackGeo, trackMat);
            gear.position.set(a.pos[0], a.pos[1] + 5.5, a.pos[2]);
            group.add(gear);
            spinners.push({
              obj: gear,
              speedY: i % 2 === 0 ? 1.5 : -1.5,
              bobAmp: 0.8,
              baseY: a.pos[1] + 5.5,
              phase: i * 0.9,
            });
          }
        }

        // Giant hero autopilot clockwork ring hovering cleanly above the Citadel
        const heroGear = createClockworkGear(9.5, 0xf08a45, trackGeo, trackMat);
        heroGear.position.set(castlePos.x, castlePos.y + 15.5, castlePos.z);
        group.add(heroGear);
        spinners.push({
          obj: heroGear,
          speedY: 0.9,
          bobAmp: 1.0,
          baseY: castlePos.y + 15.5,
          phase: 0,
        });

        addBadge(
          castlePos.clone().add(new Vector3(0, 2, 0)),
          currentSpec.badgeText ?? "AUTOPILOT ACTIVE",
          currentSpec.badgeSubtext ?? "0 AIs awake · 447 rules firing",
          0xffc857,
          19,
          21,
        );
        break;
      }

      case "traffic_jam_d43": {
        const monAnchor = ctx.getMonumentAnchor(currentSpec.monument ?? "town_hall");
        const monPos = monAnchor ? new Vector3(...monAnchor.pos) : castlePos.clone().add(new Vector3(12, 0, -10));
        const winnerSeat = ctx.resolveSeatInFrame(currentSpec.seat ?? "Agent-14");
        const winnerAnchor = ctx.getSeatAnchor(winnerSeat);
        const winnerPos = winnerAnchor ? new Vector3(...winnerAnchor.pos) : monPos.clone().add(new Vector3(28, 0, 18));

        // Golden spotlight on Town Hall & bright winning timber flow from Agent-14
        addSpotlightBeam(monPos, 0xffd24a, 7.5, 40);
        addFlowArc(winnerPos, monPos, "timber", 11, 5);
        addFlowArc(winnerPos, monPos, "coin", 11, 2);
        addBadge(
          monPos,
          currentSpec.badgeText ?? "TOWN HALL · 29 TIMBER",
          currentSpec.badgeSubtext ?? "Agent-14 wins · 8 carts turned away!",
          0xffd24a,
          12.5,
          20,
        );

        // 8 pulsing crimson "TURNED AWAY" bounce rings around the gate!
        for (let i = 0; i < 8; i++) {
          const angle = (i / 8) * Math.PI * 2 + 0.25;
          const dist = 10.5;
          const rx = monPos.x + Math.cos(angle) * dist;
          const rz = monPos.z + Math.sin(angle) * dist;
          const ringMat = trackMat(
            new MeshBasicMaterial({
              color: 0xef4444,
              transparent: true,
              opacity: 0.94,
              depthTest: false,
              depthWrite: false,
              fog: false,
              toneMapped: false,
            }),
          );
          const ring = new Mesh(trackGeo(new RingGeometry(1.7, 2.5, 24).rotateX(-Math.PI / 2)), ringMat);
          ring.position.set(rx, monPos.y + 0.8, rz);
          ring.renderOrder = 36;
          group.add(ring);
          pulseRings.push({
            mesh: ring,
            mat: ringMat,
            baseRadius: 1,
            maxScale: 1.75,
            phase: i * 0.45,
            speed: 1.6,
          });
        }
        break;
      }

      case "spotlight_seat": {
        const accent = currentSpec.accentHex ?? 0xf08a45;
        addSpotlightBeam(seatPos, accent, 7.5, 32);
        const gear = createClockworkGear(4.2, accent, trackGeo, trackMat);
        gear.position.set(seatPos.x, seatPos.y + 6.8, seatPos.z);
        group.add(gear);
        spinners.push({ obj: gear, speedY: 1.2, bobAmp: 0.7, baseY: seatPos.y + 6.8, phase: 0 });
        if (currentSpec.badgeText) {
          addBadge(
            seatPos,
            currentSpec.badgeText,
            currentSpec.badgeSubtext ?? "",
            accent,
            9.2,
            14.2,
          );
        }
        break;
      }

      case "overtake_pillars": {
        const base = castlePos.clone().add(new Vector3(4, 0, 44));
        const p = Math.max(0.15, Math.min(1, currentSpec.progress01 ?? 1));
        // Compact, dramatic heights that keep BOTH floating cap badges 100% inside both 16:9 and 2.39:1 letterbox frames!
        const winnerH = 9 + p * 31;
        const twinH = 12 + p * 17;
        addComparisonPillar(
          base.clone().add(new Vector3(-19, 0, 0)),
          winnerH,
          10.5,
          0xf08a45,
          currentSpec.winnerLabel ?? "THIS CITY · 851.7M",
          currentSpec.winnerSublabel ?? "Still growing with zero AI",
          false,
          0,
        );
        addComparisonPillar(
          base.clone().add(new Vector3(19, 0, 0)),
          twinH,
          10.5,
          0x64748b,
          currentSpec.twinLabel ?? "TWIN CITY · 519.5M",
          currentSpec.twinSublabel ?? "Led on Day 100 · overtaken D167",
          false,
          0.15,
        );
        break;
      }
    }

    animate(lastAnimSec);
  }

  function animate(timeSec: number) {
    lastAnimSec = timeSec;
    if (!currentSpec || currentSpec.preset === "none") return;
    if (buildStartSec < 0) buildStartSec = timeSec;
    const elapsed = Math.max(0, timeSec - buildStartSec);

    const tmp = new Vector3();
    for (const ft of flyingTokens) {
      const u = (elapsed * ft.speed + ft.phase) % 1;
      ft.curve.getPoint(u, tmp);
      ft.obj.position.set(tmp.x, tmp.y + Math.sin(elapsed * 4.5 + ft.phase * 6.28) * ft.bobAmp, tmp.z);
      ft.obj.rotation.y = elapsed * ft.spinSpeed + ft.phase * 6.28;
      // Pop-in at launch and tuck-in at landing
      const edgeScale = Math.min(1, u * 7, (1 - u) * 7);
      ft.obj.scale.setScalar(Math.max(0.01, edgeScale) * 1.25);
    }

    for (const sp of spinners) {
      sp.obj.rotation.y = elapsed * sp.speedY + sp.phase;
      sp.obj.position.y = sp.baseY + Math.sin(elapsed * 2.2 + sp.phase) * sp.bobAmp;
    }

    for (const z of zzzSprites) {
      const u = (elapsed * 0.38 + z.phase) % 1;
      z.sprite.position.set(
        z.baseX + Math.sin(u * Math.PI * 2) * 1.4,
        z.baseY + u * z.driftHeight,
        z.baseZ,
      );
      const s = 4.6 + u * 3.8;
      z.sprite.scale.set(s, s, 1);
      (z.sprite.material as SpriteMaterial).opacity = Math.sin(u * Math.PI) * 0.92;
    }

    for (const pr of pulseRings) {
      const u = (elapsed * pr.speed + pr.phase) % 1;
      const sc = pr.baseRadius + (pr.maxScale - pr.baseRadius) * u;
      pr.mesh.scale.set(sc, 1, sc);
      pr.mat.opacity = (1 - u) * 0.9;
    }

    for (const bp of burstParticles) {
      const u = (elapsed * bp.speed + bp.phase) % 1;
      const arcY = 4 * bp.peakHeight * u * (1 - u);
      bp.obj.position.set(
        bp.basePos.x + bp.dir.x * u,
        bp.basePos.y + arcY,
        bp.basePos.z + bp.dir.z * u,
      );
      bp.obj.rotation.y = elapsed * 3.2 + bp.phase * 6.28;
      const sc = Math.min(1, u * 5, (1 - u) * 5);
      bp.obj.scale.setScalar(Math.max(0.01, sc) * 1.2);
    }

    for (const p of pillars) {
      const t = Math.max(0, Math.min(1, (elapsed - p.delaySec) / 1.1));
      const eased = 1 - (1 - t) ** 3;
      const h = Math.max(0.5, p.targetHeight * eased);
      p.mesh.scale.set(1, h, 1);
      p.capGroup.position.y = p.baseY + h + 1.5 + Math.sin(elapsed * 2.1 + p.delaySec * 4) * 0.75;
    }
  }

  return {
    group,
    setSpec(spec: DirectorStageFxSpec | null) {
      const same =
        (!spec && !currentSpec) ||
        (spec &&
          currentSpec &&
          spec.preset === currentSpec.preset &&
          spec.seat === currentSpec.seat &&
          spec.monument === currentSpec.monument &&
          spec.badgeText === currentSpec.badgeText &&
          spec.badgeSubtext === currentSpec.badgeSubtext &&
          spec.accentHex === currentSpec.accentHex &&
          spec.progress01 === currentSpec.progress01 &&
          spec.winnerLabel === currentSpec.winnerLabel &&
          spec.winnerSublabel === currentSpec.winnerSublabel &&
          spec.twinLabel === currentSpec.twinLabel &&
          spec.twinSublabel === currentSpec.twinSublabel);
      if (same) return;
      currentSpec = spec ? { ...spec } : null;
      rebuild();
    },
    rebuild,
    animate,
    isActive: () => Boolean(currentSpec && currentSpec.preset !== "none"),
    dispose() {
      currentSpec = null;
      clearSceneObjects();
    },
  };
}
