/**
 * Project ERiDU — Brand-Literal `i`-Pawn Agent Tokens (`stage/agent-tokens.ts`)
 *
 * Regional/macro zoom protagonists rendered in EXACTLY 3 `InstancedMesh` draws total:
 *   1. `stemMesh`: Tapered house-color pedestal stem + emblem base ring (procedural
 *      silhouette/cutout/border crest matching `stage/house-emblems.ts` — ZERO text!)
 *   2. `crownMesh`: Rising sun lantern dot + 5 projecting rays (Awake / Signal-Woken)
 *      OR lowered sun + crescent cradle filling toward `sleepUntil` (Sleeping)
 *      OR calm unoccupied sculpted marker (Machine-Era)
 *   3. `mechInboxMesh`: Rotating toothed mechanical gear ring (steps discretely ONLY
 *      when `policyFiredTodayCount > 0` while asleep, or in validated Machine-Era)
 *      + miniature folded inbox envelope stack (`queuedInboxCount`, bursting outward
 *      when day delivery transitions `queued -> shown`!)
 *
 * Zero per-frame heap allocations. Populates `SeatTextureStore` (`writeHead`,
 * `writeState`) directly every frame for `stage/message-ribbons.ts` & `me-dials-3d.ts`.
 */

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { getHouseEmblem } from "./house-emblems";
import {
  MAX_AGENT_SEAT_SLOTS,
  SeatStateCode,
  type SeatTextureStore,
} from "./seat-texture";
import { dayLoopPhase01 } from "./day-loop";
import type { AgentDistrictData, ResearchDayFrame } from "../types";

export interface TokenAnchor {
  x: number;
  y: number;
  z: number;
  yaw?: number;
}

export type AgentLodMode = "macro" | "district";

export interface AgentLodTransitionState {
  mode: AgentLodMode;
  /** Cross-fade progress in `[0, 1]` where `0 = district avatars`, `1 = macro i-Pawns`. */
  macroWeight: number;
  /** Opacity/dither threshold for `stage/agent-tokens.ts`. */
  tokenOpacity: number;
  /** Opacity/dither threshold for `agent-characters-3d.ts`. */
  avatarOpacity: number;
}

export const AGENT_LOD_SWITCH_ALTITUDE = 260;
export const AGENT_LOD_HYSTERESIS_U = 15;
export const AGENT_LOD_CROSSFADE_SEC = 0.18;
export const MAX_VISIBLE_ENVELOPES = 8;

const DEFAULT_MAX_TOKENS = MAX_AGENT_SEAT_SLOTS; // 254

// ============================================================================
// Pure evidence-gated state & LOD math (exported for unit tests)
// ============================================================================

/**
 * Derive the evidence-gated `SeatStateCode` for an agent on the current day.
 *
 * CRITICAL HONESTY RULE:
 *   - NEVER infer automation merely because an agent is asleep!
 *   - `ASLEEP_AUTOMATED` requires `policyFiredTodayCount > 0` (recorded event).
 *   - `MACHINE_ERA` requires validated `machineEraActive === true`.
 *   - `SIGNAL_WOKEN` requires a proved wake link (`provedSignalWake`).
 */
export function deriveAgentSeatState(
  agent: Pick<AgentDistrictData, "awake" | "policyFiredTodayCount" | "wakeCause">,
  options?: { machineEraActive?: boolean; provedSignalWake?: boolean },
): SeatStateCode {
  if (options?.machineEraActive) return SeatStateCode.MACHINE_ERA;
  if (!agent.awake) {
    const confirmedFirings = agent.policyFiredTodayCount ?? 0;
    return confirmedFirings > 0
      ? SeatStateCode.ASLEEP_AUTOMATED
      : SeatStateCode.ASLEEP;
  }
  if (
    options?.provedSignalWake ||
    (typeof agent.wakeCause === "string" && /\bsignal\b/i.test(agent.wakeCause))
  ) {
    return SeatStateCode.SIGNAL_WOKEN;
  }
  return SeatStateCode.AWAKE;
}

/** Compute deterministic `[0, 1]` crescent sleep fill toward `sleepUntil`. */
export function computeSleepProgress01(
  agent: Pick<AgentDistrictData, "awake" | "sleepUntil">,
  currentDay: number,
): number {
  if (agent.awake) return 0;
  const su = agent.sleepUntil;
  if (typeof su === "number" && Number.isFinite(su)) {
    const remaining = Math.max(0, su - currentDay);
    // Normalize smoothly into [0.18, 0.96] so crescent always shows readable progress.
    const progress = 1 / (1 + remaining * 0.45);
    return Math.min(0.96, Math.max(0.18, progress));
  }
  return 0.55;
}

/**
 * Pure camera-altitude LOD hysteresis + 180 ms cross-fade stepper.
 * Mutates `out` in place for zero-allocation hot loops.
 */
export function stepAgentLodTransition(
  altitude: number,
  dtSec: number,
  state: AgentLodTransitionState,
  switchAlt: number = AGENT_LOD_SWITCH_ALTITUDE,
  hysteresis: number = AGENT_LOD_HYSTERESIS_U,
): AgentLodTransitionState {
  const prevMode = state.mode;
  if (prevMode === "district" && altitude >= switchAlt + hysteresis) {
    state.mode = "macro";
  } else if (prevMode === "macro" && altitude <= switchAlt - hysteresis) {
    state.mode = "district";
  }
  const target = state.mode === "macro" ? 1 : 0;
  const step = dtSec > 0 ? Math.min(1, dtSec / AGENT_LOD_CROSSFADE_SEC) : 1;
  if (state.macroWeight < target) {
    state.macroWeight = Math.min(target, state.macroWeight + step);
  } else if (state.macroWeight > target) {
    state.macroWeight = Math.max(target, state.macroWeight - step);
  }
  const t = state.macroWeight;
  // Smoothstep curve for crisp, zero-pop cross-fade
  const s = t * t * (3 - 2 * t);
  state.tokenOpacity = s;
  state.avatarOpacity = 1 - s;
  return state;
}

/**
 * Compute world-space scale for an `i`-Pawn token so its projected screen height
 * stays in the legible `28–40 px` band at regional/macro zoom (+15% when selected).
 */
export function computeTokenWorldScale(
  cameraDistance: number,
  viewportHeightPx: number,
  fovDeg: number,
  selected: boolean,
  stageProminence: number = 1,
): number {
  const dist = Math.max(10, cameraDistance);
  const vh = Math.max(360, viewportHeightPx);
  const fovRad = (Math.max(15, Math.min(90, fovDeg)) * Math.PI) / 180;
  const worldPerPx = (2 * dist * Math.tan(fovRad * 0.5)) / vh;
  // Wave 2 E3: guarantee >= 32px projected height at regional/macro zoom (+15% when selected).
  const targetPx = Math.max(32, Math.min(48, 38 + (stageProminence - 0.5) * 10));
  // Native token height in local space is ~2.2u
  const rawScale = (targetPx * worldPerPx) / 2.2;
  const clamped = Math.max(1.15, Math.min(14.5, rawScale));
  return selected ? clamped * 1.15 : clamped;
}

/** Discrete mechanical gear angle stepping once per recorded policy firing. */
export function computeDiscreteGearAngleRad(
  timeSec: number,
  firingsToday: number,
  slotIndex: number,
): number {
  if (firingsToday <= 0) return 0;
  const teeth = 8;
  const stepAngle = (Math.PI * 2) / teeth;
  const phase = dayLoopPhase01(timeSec, 4.0);
  const totalSteps = Math.max(1, Math.min(12, firingsToday));
  const scaled = (phase * totalSteps + slotIndex * 0.13) % totalSteps;
  const stepIdx = Math.floor(scaled);
  const frac = scaled - stepIdx;
  // Crisp mechanical detent: hold 72% of slot, snap smoothly in remaining 28%
  const detent = frac < 0.72 ? 0 : (frac - 0.72) / 0.28;
  const smooth = detent * detent * (3 - 2 * detent);
  return (stepIdx + smooth) * stepAngle;
}

// ============================================================================
// Minimal zero-dependency geometry merger (tags `aPartId` per sub-geometry)
// ============================================================================

interface TaggedPart {
  geo: BufferGeometry;
  partId: number;
  subIndex?: number;
}

function mergeTaggedGeometries(parts: readonly TaggedPart[]): BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i]!.geo;
    totalVerts += g.getAttribute("position").count;
    totalIndices += g.index ? g.index.count : g.getAttribute("position").count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const partIds = new Float32Array(totalVerts);
  const subIndices = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (let p = 0; p < parts.length; p++) {
    const { geo, partId, subIndex = 0 } = parts[p]!;
    if (!geo.getAttribute("normal")) geo.computeVertexNormals();
    const pos = geo.getAttribute("position") as BufferAttribute;
    const norm = geo.getAttribute("normal") as BufferAttribute;
    const count = pos.count;

    for (let v = 0; v < count; v++) {
      const dst = (vOffset + v) * 3;
      positions[dst] = pos.getX(v);
      positions[dst + 1] = pos.getY(v);
      positions[dst + 2] = pos.getZ(v);
      normals[dst] = norm.getX(v);
      normals[dst + 1] = norm.getY(v);
      normals[dst + 2] = norm.getZ(v);
      partIds[vOffset + v] = partId;
      subIndices[vOffset + v] = subIndex;
    }

    if (geo.index) {
      const srcIdx = geo.index;
      for (let k = 0; k < srcIdx.count; k++) {
        indices[iOffset + k] = srcIdx.getX(k) + vOffset;
      }
      iOffset += srcIdx.count;
    } else {
      for (let k = 0; k < count; k++) {
        indices[iOffset + k] = vOffset + k;
      }
      iOffset += count;
    }

    vOffset += count;
    geo.dispose();
  }

  const merged = new BufferGeometry();
  merged.setAttribute("position", new BufferAttribute(positions, 3));
  merged.setAttribute("normal", new BufferAttribute(normals, 3));
  merged.setAttribute("aPartId", new BufferAttribute(partIds, 1));
  merged.setAttribute("aSubIndex", new BufferAttribute(subIndices, 1));
  merged.setIndex(new BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// Procedural geometry builders for the 3 instanced draws
// ============================================================================

/** Draw 1: Pedestal stem + chamfered porcelain collar + geometric emblem base disc. */
function buildStemAndBaseGeometry(): BufferGeometry {
  const base = new CylinderGeometry(0.68, 0.74, 0.14, 16);
  base.translate(0, 0.07, 0);

  const stem = new CylinderGeometry(0.19, 0.27, 1.32, 12);
  stem.translate(0, 0.78, 0);

  const collar = new CylinderGeometry(0.32, 0.24, 0.12, 12);
  collar.translate(0, 1.44, 0);

  return mergeTaggedGeometries([
    { geo: base, partId: 0, subIndex: 0 },   // base emblem disc
    { geo: stem, partId: 1, subIndex: 0 },   // house-color pedestal stem
    { geo: collar, partId: 2, subIndex: 0 }, // crisp ink horizon collar
  ]);
}

/**
 * Draw 2: Sun lantern dot (`partId=0`) + 5 projecting rays (`partId=1`, `subIndex=0..4`)
 * + crescent cradle (`partId=2`).
 */
function buildCrownGeometry(): BufferGeometry {
  const parts: TaggedPart[] = [];

  const sun = new SphereGeometry(0.28, 16, 12);
  sun.translate(0, 1.92, 0);
  parts.push({ geo: sun, partId: 0, subIndex: 0 });

  for (let i = 0; i < 5; i++) {
    // 5 sunrise rays fanning from -70° to +70° above the horizon
    const angle = -Math.PI * 0.39 + (i * Math.PI * 0.78) / 4;
    const ray = new BoxGeometry(0.065, 0.28, 0.055);
    ray.translate(0, 0.45, 0);
    ray.rotateZ(angle);
    ray.translate(0, 1.92, 0);
    parts.push({ geo: ray, partId: 1, subIndex: i });
  }

  // Crescent cradle at ~1.6× base disc silhouette (high contrast in color & grayscale)
  const crescent = new TorusGeometry(0.68, 0.115, 10, 24, Math.PI * 1.18);
  crescent.rotateZ(Math.PI * 0.91);
  crescent.translate(0, 1.72, 0);
  parts.push({ geo: crescent, partId: 2, subIndex: 0 });

  return mergeTaggedGeometries(parts);
}

/**
 * Draw 3: Toothed mechanical gear ring (`partId=0`) + 8 stacked miniature
 * folded inbox envelopes (`partId=1`, `subIndex=0..7`).
 */
function buildGearAndInboxGeometry(): BufferGeometry {
  const parts: TaggedPart[] = [];

  // Gear core torus ring positioned cleanly OUTSIDE the house contact disc (`r = 1.08 > 0.74`)
  const gearRing = new TorusGeometry(1.08, 0.085, 8, 28);
  gearRing.rotateX(Math.PI * 0.5);
  gearRing.translate(0, 0.22, 0);
  parts.push({ geo: gearRing, partId: 0, subIndex: 0 });

  // 10 crisp high-contrast mechanical gear teeth around the outer ring
  const teeth = 10;
  for (let t = 0; t < teeth; t++) {
    const a = (t * Math.PI * 2) / teeth;
    const tooth = new BoxGeometry(0.24, 0.14, 0.20);
    tooth.translate(Math.cos(a) * 1.24, 0.22, Math.sin(a) * 1.24);
    tooth.rotateY(-a);
    parts.push({ geo: tooth, partId: 0, subIndex: t + 1 });
  }

  // Stacked miniature folded envelopes beside the pedestal stem (up to 8 visible)
  for (let e = 0; e < MAX_VISIBLE_ENVELOPES; e++) {
    const env = new BoxGeometry(0.34, 0.055, 0.24);
    // Slight organic fan offset in stack
    const ox = 0.62 + (e % 2) * 0.025;
    const oy = 0.18 + e * 0.072;
    const oz = 0.26;
    env.rotateY(0.28 + (e % 3 - 1) * 0.07);
    env.translate(ox, oy, oz);
    parts.push({ geo: env, partId: 1, subIndex: e });
  }

  return mergeTaggedGeometries(parts);
}

// ============================================================================
// Shared Bayer 4x4 dither helper (180ms pop-free cross-fade)
// ============================================================================

const BAYER_DITHER_GLSL = /* glsl */ `
float bayer4(vec2 p) {
  vec2 ip = floor(mod(p, 4.0));
  float x = ip.x;
  float y = ip.y;
  float idx = y * 4.0 + x;
  if (idx < 0.5) return 0.0 / 16.0;
  if (idx < 1.5) return 8.0 / 16.0;
  if (idx < 2.5) return 2.0 / 16.0;
  if (idx < 3.5) return 10.0 / 16.0;
  if (idx < 4.5) return 12.0 / 16.0;
  if (idx < 5.5) return 4.0 / 16.0;
  if (idx < 6.5) return 14.0 / 16.0;
  if (idx < 7.5) return 6.0 / 16.0;
  if (idx < 8.5) return 3.0 / 16.0;
  if (idx < 9.5) return 11.0 / 16.0;
  if (idx < 10.5) return 1.0 / 16.0;
  if (idx < 11.5) return 9.0 / 16.0;
  if (idx < 12.5) return 15.0 / 16.0;
  if (idx < 13.5) return 7.0 / 16.0;
  if (idx < 14.5) return 13.0 / 16.0;
  return 5.0 / 16.0;
}
`;

// ============================================================================
// Public API
// ============================================================================

export interface AgentTokensSystem {
  group: Group;
  /** Exact draw count (always 3 instanced meshes). */
  readonly drawCount: 3;
  /** Synchronize frame data, house emblem IDs, and queued->shown inbox burst triggers. */
  sync(
    frame: ResearchDayFrame,
    anchors: ReadonlyMap<string, TokenAnchor>,
    selectedSeat: string | null,
    options?: { machineEraActive?: boolean; provedWakeSeats?: ReadonlySet<string> },
  ): void;
  /**
   * Zero-allocation per-frame update: applies camera-aware `28–40 px` scale,
   * updates cross-fade opacity, steps discrete gears, animates inbox bursts,
   * and writes head sockets + states directly into `seatTexture`.
   */
  update(
    timeSec: number,
    cameraDistance: number,
    viewportHeightPx: number,
    fovDeg: number,
    tokenOpacity: number,
    stageProminence: number,
    seatTexture?: SeatTextureStore | null,
  ): void;
  setVisible(visible: boolean): void;
  /** Hit-test lookup from `InstancedMesh` `instanceId` back to seat ID. */
  getSeatAtInstance(instanceId: number): string | undefined;
  /** Current world-space position of the given seat token (zero alloc). */
  readSeatWorldHeadInto(seat: string, out: Vector3): boolean;
  dispose(): void;
}

interface TokenSlotState {
  seat: string;
  slotIndex: number;
  emblemSilhouette: number;
  emblemCutout: number;
  emblemBorder: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  yaw: number;
  stateCode: SeatStateCode;
  sleepProgress01: number;
  firingsToday: number;
  queuedInboxCount: number;
  prevQueuedCount: number;
  burstStartSec: number;
  selected: boolean;
  colorHex: string;
  darkHex: string;
  active: boolean;
  headY: number;
  lastScale: number;
}

export function createAgentTokens(maxTokens: number = DEFAULT_MAX_TOKENS): AgentTokensSystem {
  const group = new Group();
  group.name = "AgentTokensIPawn";
  group.visible = false;

  const capacity = Math.max(1, Math.min(DEFAULT_MAX_TOKENS, Math.floor(maxTokens)));

  // Preallocated GPU instanced attributes (zero per-frame heap allocs!)
  const emblemAttr = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  emblemAttr.setUsage(DynamicDrawUsage);

  const stateAttr = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  stateAttr.setUsage(DynamicDrawUsage);

  const mechAttr = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  mechAttr.setUsage(DynamicDrawUsage);

  const uGlobalOpacity = { value: 1.0 };
  const uTimeSec = { value: 0.0 };

  // ---- Draw 1: Pedestal Stem + Geometric Emblem Base ----
  const stemGeo = buildStemAndBaseGeometry();
  stemGeo.setAttribute("aEmblem", emblemAttr);
  stemGeo.setAttribute("aState", stateAttr);

  const stemMat = new ShaderMaterial({
    name: "AgentTokenStemMat",
    uniforms: {
      uOpacity: uGlobalOpacity,
      uTime: uTimeSec,
    },
    vertexShader: /* glsl */ `
      attribute float aPartId;
      attribute vec4 aEmblem;
      attribute vec4 aState;
      varying float vPartId;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vColor;
      varying vec4 vEmblem;
      varying vec4 vState;
      void main() {
        vPartId = aPartId;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vLocalPos = position;
        vColor = instanceColor;
        vEmblem = aEmblem;
        vState = aState;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      ${BAYER_DITHER_GLSL}
      uniform float uOpacity;
      varying float vPartId;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vColor;
      varying vec4 vEmblem;
      varying vec4 vState;
      void main() {
        if (uOpacity <= 0.005) discard;
        if (uOpacity < 0.995 && bayer4(gl_FragCoord.xy) > uOpacity) discard;

        vec3 n = normalize(vNormal);
        float light = 0.58 + 0.42 * max(0.0, dot(n, normalize(vec3(0.45, 0.85, 0.35))));
        float isSelected = vState.w;
        float stateCode = vState.x;
        bool isMachine = stateCode > 2.5 && stateCode < 3.5;

        vec3 col = vColor;
        if (vPartId < 0.5) {
          // Base plinth disc: crisp porcelain ground with geometric house ring
          float r = length(vLocalPos.xz) / 0.74;
          float borderKind = vEmblem.z;
          float angle = atan(vLocalPos.z, vLocalPos.x);
          float ringMask = smoothstep(0.68, 0.72, r) * (1.0 - smoothstep(0.92, 0.97, r));
          if (borderKind > 2.5) {
            ringMask *= step(0.15, sin(angle * 8.0)); // beaded
          } else if (borderKind > 1.5) {
            ringMask *= step(-0.2, sin(angle * 6.0)); // notched
          } else if (borderKind > 0.5) {
            ringMask = max(ringMask, smoothstep(0.44, 0.48, r) * (1.0 - smoothstep(0.56, 0.60, r))); // double
          }
          vec3 baseTone = isSelected > 0.5 ? vec3(0.94, 0.77, 0.39) : vec3(0.97, 0.98, 0.985);
          col = mix(baseTone, vColor, ringMask * 0.92);
          // Crisp dark ink edge outline
          float outerInk = smoothstep(0.90, 0.98, r);
          col = mix(col, vec3(0.15, 0.20, 0.26), outerInk * 0.65);
        } else if (vPartId > 1.5) {
          // Horizon collar ring (brand-literal 'i' ink bar)
          col = isSelected > 0.5 ? vec3(0.94, 0.77, 0.39) : vec3(0.15, 0.20, 0.26);
        } else if (isMachine) {
          // Machine-Era unoccupied marker: muted slate porcelain
          col = mix(vec3(0.42, 0.46, 0.52), vColor, 0.32);
        }

        gl_FragColor = vec4(col * light, 1.0);
      }
    `,
    side: DoubleSide,
  });

  const stemMesh = new InstancedMesh(stemGeo, stemMat, capacity);
  stemMesh.name = "IPawnStemAndBase";
  stemMesh.count = 0;
  stemMesh.frustumCulled = false;
  stemMesh.instanceMatrix.setUsage(DynamicDrawUsage);

  // ---- Draw 2: Sun Lantern Dot + 5 Rays + Crescent Cradle ----
  const crownGeo = buildCrownGeometry();
  crownGeo.setAttribute("aState", stateAttr);

  const crownMat = new ShaderMaterial({
    name: "AgentTokenCrownMat",
    uniforms: {
      uOpacity: uGlobalOpacity,
      uTime: uTimeSec,
    },
    vertexShader: /* glsl */ `
      attribute float aPartId;
      attribute float aSubIndex;
      attribute vec4 aState; // (stateCode, sleepProgress01, firingsToday, selected)
      uniform float uTime;
      varying float vPartId;
      varying float vNormalY;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vStateCode;
      varying float vSleepFill;
      varying float vAngle;
      void main() {
        float stateCode = aState.x;
        float sleepProg = aState.y;
        float selected = aState.w;
        bool isAwake = stateCode < 0.5 || stateCode > 3.5;
        bool isSignalWoken = stateCode > 3.5;
        bool isAsleep = stateCode > 0.5 && stateCode < 2.5;
        bool isMachine = stateCode > 2.5 && stateCode < 3.5;

        vec3 p = position;
        float vis = 1.0;

        if (aPartId < 0.5) {
          // Sun lantern dot: risen when awake, lowered into cradle when asleep, hidden in machine-era
          float targetY = isAsleep ? -0.18 : (isSignalWoken ? 0.08 + 0.05 * sin(uTime * 6.0) : 0.02);
          p.y += targetY;
          float sc = isMachine ? 0.0 : (isAsleep ? 0.72 : (selected > 0.5 ? 1.15 : 1.0));
          p = (p - vec3(0.0, 1.92 + targetY, 0.0)) * sc + vec3(0.0, 1.92 + targetY, 0.0);
          vis = isMachine ? 0.0 : 1.0;
        } else if (aPartId < 1.5) {
          // 5 projecting sunrise rays: visible ONLY when Awake or Signal-Woken
          float pulse = isSignalWoken ? 1.18 + 0.16 * sin(uTime * 5.0 + aSubIndex) : 1.0 + 0.06 * sin(uTime * 2.2 + aSubIndex);
          vec3 center = vec3(0.0, 1.92, 0.0);
          p = center + (p - center) * (isAwake ? pulse : 0.0);
          vis = isAwake ? 1.0 : 0.0;
        } else {
          // Crescent cradle: visible when Sleeping or Sleeping+Automation
          vis = isAsleep ? 1.0 : 0.0;
          if (!isAsleep) p = vec3(0.0, 1.72, 0.0);
        }

        vPartId = aPartId;
        vNormalY = normal.y;
        vColor = instanceColor;
        vAlpha = vis;
        vStateCode = stateCode;
        vSleepFill = sleepProg;
        vAngle = atan(position.y - 1.72, position.x);

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      ${BAYER_DITHER_GLSL}
      uniform float uOpacity;
      varying float vPartId;
      varying float vNormalY;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vStateCode;
      varying float vSleepFill;
      varying float vAngle;
      void main() {
        if (vAlpha <= 0.05 || uOpacity <= 0.005) discard;
        if (uOpacity < 0.995 && bayer4(gl_FragCoord.xy) > uOpacity) discard;

        vec3 sunWarm = vec3(0.96, 0.72, 0.24);
        // Crescent v2 (Opus R5 #322): pale moonlight #9AA7C7 filling toward sleepUntil with crisp dark slate contrast
        vec3 sleepCradleEmpty = vec3(0.16, 0.21, 0.28);
        vec3 sleepCradleFull = vec3(0.604, 0.655, 0.780);

        vec3 col = sunWarm;
        if (vPartId < 0.5) {
          bool isAsleep = vStateCode > 0.5 && vStateCode < 2.5;
          col = isAsleep ? mix(vec3(0.68, 0.54, 0.28), vColor, 0.25) : mix(sunWarm, vColor, 0.18);
        } else if (vPartId > 1.5) {
          // Fill crescent cradle left-to-right toward sleepUntil
          float normArc = clamp((vAngle + 3.14159) / 3.14159, 0.0, 1.0);
          col = normArc <= vSleepFill ? sleepCradleFull : sleepCradleEmpty;
        } else {
          col = vec3(0.98, 0.78, 0.28);
        }

        float light = 0.72 + 0.28 * max(0.0, vNormalY);
        gl_FragColor = vec4(col * light, 1.0);
      }
    `,
  });

  const crownMesh = new InstancedMesh(crownGeo, crownMat, capacity);
  crownMesh.name = "IPawnCrownSunAndCrescent";
  crownMesh.count = 0;
  crownMesh.frustumCulled = false;
  crownMesh.instanceMatrix.setUsage(DynamicDrawUsage);

  // ---- Draw 3: Rotating Mechanical Gear Ring + Queued Envelope Stack ----
  const mechGeo = buildGearAndInboxGeometry();
  mechGeo.setAttribute("aState", stateAttr);
  mechGeo.setAttribute("aMech", mechAttr);

  const mechMat = new ShaderMaterial({
    name: "AgentTokenGearAndInboxMat",
    uniforms: {
      uOpacity: uGlobalOpacity,
      uTime: uTimeSec,
    },
    vertexShader: /* glsl */ `
      attribute float aPartId;
      attribute float aSubIndex;
      attribute vec4 aState; // (stateCode, sleepProgress01, firingsToday, selected)
      attribute vec4 aMech;  // (firingsToday, gearAngleRad, queuedCount, burstPhase01)
      varying float vPartId;
      varying float vAlpha;
      varying float vNormalY;
      varying vec3 vColor;
      varying float vBurst;
      void main() {
        float stateCode = aState.x;
        float firings = aMech.x;
        float gearAngle = aMech.y;
        float queued = aMech.z;
        float burst = aMech.w;

        bool isAsleepAuto = stateCode > 1.5 && stateCode < 2.5 && firings > 0.5;
        bool isMachine = stateCode > 2.5 && stateCode < 3.5;
        bool showGear = isAsleepAuto || isMachine;

        vec3 p = position;
        float vis = 0.0;

        if (aPartId < 0.5) {
          // Discrete rotating mechanical gear ring
          if (showGear) {
            float c = cos(gearAngle);
            float s = sin(gearAngle);
            p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
            vis = 1.0;
          }
        } else {
          // Folded inbox envelope stack (partId == 1, subIndex = 0..7)
          bool isQueued = aSubIndex < queued - 0.5;
          bool isBursting = burst > 0.001 && aSubIndex < 4.0;
          if (isQueued) {
            vis = 1.0;
          } else if (isBursting) {
            // Burst outward on queued -> shown transition!
            float ang = aSubIndex * 1.5708 + 0.4;
            float spread = burst * 0.95;
            p.x += cos(ang) * spread;
            p.z += sin(ang) * spread;
            p.y += sin(burst * 3.14159) * 0.72 + burst * 0.35;
            vis = 1.0 - burst;
          }
        }

        vPartId = aPartId;
        vAlpha = vis;
        vNormalY = normal.y;
        vColor = instanceColor;
        vBurst = burst;

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      ${BAYER_DITHER_GLSL}
      uniform float uOpacity;
      varying float vPartId;
      varying float vAlpha;
      varying float vNormalY;
      varying vec3 vColor;
      varying float vBurst;
      void main() {
        if (vAlpha <= 0.05 || uOpacity <= 0.005) discard;
        if (uOpacity < 0.995 && bayer4(gl_FragCoord.xy) > uOpacity) discard;

        float light = 0.68 + 0.32 * max(0.0, vNormalY);
        vec3 col;
        if (vPartId < 0.5) {
          // High-contrast dark ink/steel mechanical gear ring (reads clearly in grayscale!)
          col = vec3(0.12, 0.16, 0.22);
        } else {
          // Cream folded paper envelope with warm wax seal accent on top face
          col = vBurst > 0.01 ? vec3(0.98, 0.85, 0.42) : vec3(0.97, 0.95, 0.90);
        }
        gl_FragColor = vec4(col * light, 1.0);
      }
    `,
  });

  const mechMesh = new InstancedMesh(mechGeo, mechMat, capacity);
  mechMesh.name = "IPawnGearAndInbox";
  mechMesh.count = 0;
  mechMesh.frustumCulled = false;
  mechMesh.instanceMatrix.setUsage(DynamicDrawUsage);

  group.add(stemMesh, crownMesh, mechMesh);

  // Preallocated scratch objects (ZERO hot-loop heap allocs!)
  const tmpMat = new Matrix4();
  const tmpPos = new Vector3();
  const tmpQuat = new Quaternion();
  const tmpScale = new Vector3();
  const tmpColor = new Color();

  const slotsBySeat = new Map<string, TokenSlotState>();
  const orderedSlots: TokenSlotState[] = [];
  let visibleCount = 0;
  let lastDay = -1;
  let lastTimeSec = 0;
  let disposed = false;

  function sync(
    frame: ResearchDayFrame,
    anchors: ReadonlyMap<string, TokenAnchor>,
    selectedSeat: string | null,
    options?: { machineEraActive?: boolean; provedWakeSeats?: ReadonlySet<string> },
  ): void {
    if (disposed) return;
    const isDayAdvance = lastDay >= 0 && frame.day !== lastDay;
    lastDay = frame.day;

    for (let i = 0; i < orderedSlots.length; i++) {
      orderedSlots[i]!.active = false;
    }

    const activeCount = Math.min(capacity, frame.agents.length);
    for (let i = 0; i < activeCount; i++) {
      const ag = frame.agents[i]!;
      const anchor = anchors.get(ag.seat);
      if (!anchor) continue;

      let slot = slotsBySeat.get(ag.seat);
      if (!slot) {
        const emblem = getHouseEmblem(ag.seat, ag.index ?? i);
        slot = {
          seat: ag.seat,
          slotIndex: orderedSlots.length,
          emblemSilhouette: emblem.silhouetteId,
          emblemCutout: emblem.cutoutId,
          emblemBorder: emblem.borderId,
          anchorX: anchor.x,
          anchorY: anchor.y,
          anchorZ: anchor.z,
          yaw: anchor.yaw ?? 0,
          stateCode: SeatStateCode.AWAKE,
          sleepProgress01: 0,
          firingsToday: 0,
          queuedInboxCount: 0,
          prevQueuedCount: 0,
          burstStartSec: -10,
          selected: false,
          colorHex: emblem.baseHex,
          darkHex: emblem.darkHex,
          active: true,
          headY: anchor.y + 2.0,
          lastScale: 1,
        };
        slotsBySeat.set(ag.seat, slot);
        orderedSlots.push(slot);
      }

      const prevQueued = slot.queuedInboxCount;
      const nextQueued = Math.max(0, ag.queuedInboxCount ?? 0);
      if (isDayAdvance && prevQueued > nextQueued) {
        // Trigger envelope burst outward on observed queued -> shown delivery!
        slot.burstStartSec = lastTimeSec;
      }

      slot.active = true;
      slot.anchorX = anchor.x;
      slot.anchorY = anchor.y;
      slot.anchorZ = anchor.z;
      slot.yaw = anchor.yaw ?? 0;
      slot.selected = selectedSeat === ag.seat;
      slot.prevQueuedCount = prevQueued;
      slot.queuedInboxCount = nextQueued;
      // Evidence-gated: NEVER infer automation from mere sleep!
      slot.firingsToday = ag.policyFiredTodayCount ?? 0;
      slot.stateCode = deriveAgentSeatState(ag, {
        machineEraActive: options?.machineEraActive,
        provedSignalWake: options?.provedWakeSeats?.has(ag.seat),
      });
      slot.sleepProgress01 = computeSleepProgress01(ag, frame.day);
    }

    // Recompute compact draw list ordering
    visibleCount = 0;
    for (let i = 0; i < orderedSlots.length; i++) {
      const s = orderedSlots[i]!;
      if (!s.active) continue;
      s.slotIndex = visibleCount++;
    }
  }

  function update(
    timeSec: number,
    cameraDistance: number,
    viewportHeightPx: number,
    fovDeg: number,
    tokenOpacity: number,
    stageProminence: number,
    seatTexture?: SeatTextureStore | null,
  ): void {
    if (disposed) return;
    lastTimeSec = timeSec;
    uTimeSec.value = timeSec;
    uGlobalOpacity.value = Math.max(0, Math.min(1, tokenOpacity));

    const embArr = emblemAttr.array as Float32Array;
    const stArr = stateAttr.array as Float32Array;
    const mArr = mechAttr.array as Float32Array;

    let idx = 0;
    for (let i = 0; i < orderedSlots.length; i++) {
      const s = orderedSlots[i]!;
      if (!s.active) continue;

      const scale = computeTokenWorldScale(
        cameraDistance,
        viewportHeightPx,
        fovDeg,
        s.selected,
        stageProminence,
      );
      s.lastScale = scale;

      tmpPos.set(s.anchorX, s.anchorY, s.anchorZ);
      tmpQuat.setFromAxisAngle(Vector3_UP, s.yaw);
      tmpScale.set(scale, scale, scale);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);

      stemMesh.setMatrixAt(idx, tmpMat);
      crownMesh.setMatrixAt(idx, tmpMat);
      mechMesh.setMatrixAt(idx, tmpMat);

      tmpColor.set(s.colorHex);
      stemMesh.setColorAt(idx, tmpColor);
      crownMesh.setColorAt(idx, tmpColor);
      mechMesh.setColorAt(idx, tmpColor);

      const o = idx * 4;
      embArr[o] = s.emblemSilhouette;
      embArr[o + 1] = s.emblemCutout;
      embArr[o + 2] = s.emblemBorder;
      embArr[o + 3] = s.yaw;

      const selW = s.selected ? 1 : 0;
      stArr[o] = s.stateCode;
      stArr[o + 1] = s.sleepProgress01;
      stArr[o + 2] = s.firingsToday;
      stArr[o + 3] = selW;

      const gearAngle = computeDiscreteGearAngleRad(timeSec, s.firingsToday, idx);
      const burstElapsed = timeSec - s.burstStartSec;
      const burstPhase =
        burstElapsed >= 0 && burstElapsed < 0.75 ? burstElapsed / 0.75 : 0;

      mArr[o] = s.firingsToday;
      mArr[o + 1] = gearAngle;
      mArr[o + 2] = Math.min(MAX_VISIBLE_ENVELOPES, s.queuedInboxCount);
      mArr[o + 3] = burstPhase;

      const headY = s.anchorY + (s.stateCode === SeatStateCode.ASLEEP || s.stateCode === SeatStateCode.ASLEEP_AUTOMATED ? 1.74 : 1.92) * scale;
      s.headY = headY;

      // Populate SeatTextureStore directly with zero allocations
      if (seatTexture) {
        const seatIdx = seatTexture.indexOf(s.seat);
        if (seatIdx >= 0) {
          seatTexture.writeHead(seatIdx, s.anchorX, headY, s.anchorZ, scale);
          seatTexture.writeState(
            seatIdx,
            s.stateCode,
            s.sleepProgress01,
            s.firingsToday,
            selW,
          );
        }
      }

      idx++;
    }

    visibleCount = idx;
    stemMesh.count = idx;
    crownMesh.count = idx;
    mechMesh.count = idx;

    stemMesh.instanceMatrix.needsUpdate = true;
    crownMesh.instanceMatrix.needsUpdate = true;
    mechMesh.instanceMatrix.needsUpdate = true;
    if (stemMesh.instanceColor) stemMesh.instanceColor.needsUpdate = true;
    if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
    if (mechMesh.instanceColor) mechMesh.instanceColor.needsUpdate = true;
    emblemAttr.needsUpdate = true;
    stateAttr.needsUpdate = true;
    mechAttr.needsUpdate = true;
  }

  function setVisible(visible: boolean): void {
    group.visible = visible;
  }

  function getSeatAtInstance(instanceId: number): string | undefined {
    let cur = 0;
    for (let i = 0; i < orderedSlots.length; i++) {
      const s = orderedSlots[i]!;
      if (!s.active) continue;
      if (cur === instanceId) return s.seat;
      cur++;
    }
    return undefined;
  }

  function readSeatWorldHeadInto(seat: string, out: Vector3): boolean {
    const s = slotsBySeat.get(seat);
    if (!s || !s.active) return false;
    out.set(s.anchorX, s.headY, s.anchorZ);
    return true;
  }

  function dispose(): void {
    disposed = true;
    stemGeo.dispose();
    stemMat.dispose();
    crownGeo.dispose();
    crownMat.dispose();
    mechGeo.dispose();
    mechMat.dispose();
    slotsBySeat.clear();
    orderedSlots.length = 0;
  }

  return {
    group,
    drawCount: 3,
    sync,
    update,
    setVisible,
    getSeatAtInstance,
    readSeatWorldHeadInto,
    dispose,
  };
}

const Vector3_UP = new Vector3(0, 1, 0);
