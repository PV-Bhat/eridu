/**
 * Project ERiDU — Live 3D Communication Layer (`stage/message-ribbons.ts`)
 *
 * Strictly `<= 4` instanced draw calls total, ZERO per-frame heap allocations:
 *   1. `ribbonMesh`    — Direct head-height catenary cords (`~2.8–3.6 px` screen width, sag 6%,
 *                        lift `clamp(0.08*d, 1.8, 6)`, sender -> recipient house-color gradient
 *                        with dark ink casing), secondary thin dashed `1.6 px / 52%` broadcast
 *                        rays to ONLY recorded recipients, and board-post radial reader threads.
 *   2. `envelopeMesh`  — Screen-aware `18–22 px` sculpted folded envelopes (STRICTLY `<= 1` per
 *                        ribbon, zero double-stacking, head-clearance zone):
 *                        - `mode 0` (same-day shown in-flight): porcelain white solid envelope
 *                          with round wax seal (manual) or 8-tooth gear seal (`byPolicy`) gliding
 *                          strictly in `u ∈ [0.22, 0.78]` (clear of avatar heads).
 *                        - `mode 1` (queued): parked DIRECTLY ON recipient disc edge (up to 5
 *                          neatly stacked per recipient!), visibly dashed HOLLOW outline envelope
 *                          screaming "waiting at the door" in grayscale!
 *                        - `mode 2` (failed): stops cleanly at broken vermilion terminal `u = 0.72`.
 *                        - `mode 3` (delivered today `queued -> shown`): lands DIRECTLY AT
 *                          recipient disc edge as a BOLD DARK-FILLED envelope with bright white
 *                          OPENED FLAP & contrasting checkmark burst!
 *   3. `voiceRingMesh` — Bold `1.2 s` expanding horizontal broadcast voice rings (clearly outside
 *                        speaker disc, unmistakable in grayscale!), crisp recipient contact rings
 *                        lighting ONLY recorded broadcast recipients, and `0.6 s` delivery arrival
 *                        burst halos at recipients of `queued -> shown` transitions.
 *   4. `steleMesh`     — Upright engraved board-post steles beside authors (pure geometric grooves,
 *                        zero text!).
 *
 * All GLSL `smoothstep(edge0, edge1, x)` calls strictly obey `edge0 < edge1` (ANGLE/D3D11 safe).
 */

import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Ray,
  ShaderMaterial,
  Vector3,
} from "three";
import { dayLoopPhase01, DEFAULT_DAY_LOOP_DURATION_SEC } from "./day-loop";
import type { SeatTextureStore } from "./seat-texture";
import type {
  CommBoardBundle,
  CommBroadcastBundle,
  CommBundle,
  CommDirectBundle,
  StageNetworkIndex,
} from "./stage-network";

export const MESSAGE_RIBBONS_MAX_DRAW_CALLS = 4;
export const VOICE_RING_PERIOD_SEC = 1.2;
export const DELIVERY_BURST_PERIOD_SEC = 0.6;
export const MAX_QUEUED_STACK_PER_RECIPIENT = 5;

const MAX_RIBBONS = 512;
const MAX_ENVELOPES = 512;
const MAX_VOICE_RINGS = 256;
const MAX_STELES = 160;

const RIBBON_SEGMENTS = 24;
const DIRECT_SAG_RATIO = 0.06;
const MIN_HEAD_Y = 3.8;

/** Compute canonical head-height catenary lift `clamp(0.08 * d, 1.8, 6.0)`. */
export function computeCatenaryLift(horizontalDist: number): number {
  const d = Number.isFinite(horizontalDist) ? Math.max(0, horizontalDist) : 0;
  return Math.max(1.8, Math.min(6.0, 0.08 * d));
}

/**
 * Evaluate exact head-height catenary point at normalized parameter `u ∈ [0, 1]`.
 * Shared between CPU ray-picking and GLSL vertex shader so hit-testing matches visuals 1:1.
 */
export function evaluateCatenaryPoint(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  lift: number,
  sagRatio: number,
  u: number,
  out: { x: number; y: number; z: number },
): void {
  const s = Math.sin(Math.PI * u);
  const arch = lift * s * (1 - sagRatio * s);
  out.x = ax + (bx - ax) * u;
  out.y = ay + (by - ay) * u + arch;
  out.z = az + (bz - az) * u;
}

export interface MessageRibbonPickInfo {
  bundleKey: string;
  kind: "direct" | "broadcast" | "board";
  fromSeat: string;
  toSeat?: string;
  messageIds: readonly string[];
  byPolicy: boolean;
  status?: string;
  worldAnchor: { x: number; y: number; z: number };
}

export interface MessageRibbonsStats {
  drawCalls: number;
  ribbonCount: number;
  envelopeCount: number;
  voiceRingCount: number;
  steleCount: number;
  opacity: number;
}

interface RibbonSlotMeta {
  bundleKey: string;
  kind: "direct" | "broadcast" | "board";
  fromSeat: string;
  toSeat?: string;
  fromIndex: number;
  toIndex: number;
  messageIds: readonly string[];
  byPolicy: boolean;
  status?: string;
  isBoardReader?: boolean;
  steleOffsetX?: number;
  steleOffsetZ?: number;
  uMax: number;
  lift: number;
  sagRatio: number;
  baseAlpha: number;
}

interface EnvelopeSlotMeta {
  bundleKey: string;
  fromIndex: number;
  toIndex: number;
  messageIds: readonly string[];
  fromSeat: string;
  toSeat: string;
  baseAlpha: number;
  mode: number;
  stackIndex: number;
}

interface RingSlotMeta {
  bundleKey: string;
  seatIndex: number;
  seat: string;
  messageIds: readonly string[];
  baseAlpha: number;
  isGroundedSocket?: boolean;
  ringKind: number;
}

interface SteleSlotMeta {
  bundleKey: string;
  seatIndex: number;
  seat: string;
  offsetX: number;
  offsetZ: number;
  baseAlpha: number;
}

// Preallocated module-level scratch math objects (ZERO per-frame heap allocations!)
const _tmpA = { x: 0, y: 0, z: 0 };
const _tmpB = { x: 0, y: 0, z: 0 };
const _pickP0 = new Vector3();
const _pickP1 = new Vector3();
const _pickRayPt = new Vector3();
const _pickSegPt = new Vector3();
const _colorScratch = new Color();
const _identityMat = new Matrix4();

const COLOR_DIRECT_MANUAL = 0x263342;
const COLOR_DIRECT_POLICY = 0xd97706;
const COLOR_DIRECT_FAILED = 0xdc2626;
const COLOR_SUNRISE_BURST = 0xf2a679;
const COLOR_BROADCAST_FALLBACK = 0xb45309;
const COLOR_BOARD_STELE = 0x334155;
const COLOR_BOARD_UPDATED = 0xb45309;

/** Build static subdivided ribbon strip geometry (`u ∈ [0,1]`, `side ∈ {-1, +1}`). */
function createRibbonStripGeometry(): BufferGeometry {
  const segs = RIBBON_SEGMENTS;
  const vertCount = (segs + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const v0 = i * 2;
    const v1 = v0 + 1;
    positions[v0 * 3] = u;
    positions[v0 * 3 + 1] = -1;
    positions[v0 * 3 + 2] = 0;
    uvs[v0 * 2] = u;
    uvs[v0 * 2 + 1] = 0;

    positions[v1 * 3] = u;
    positions[v1 * 3 + 1] = 1;
    positions[v1 * 3 + 2] = 0;
    uvs[v1 * 2] = u;
    uvs[v1 * 2 + 1] = 1;

    if (i < segs) {
      const n0 = v0 + 2;
      const n1 = v0 + 3;
      indices.push(v0, n0, n1, v0, n1, v1);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/** Build sculpted folded envelope geometry (`width 1.48, height 1.0, depth 0.14`, normalized to unit height). */
function createFoldedEnvelopeGeometry(): BufferGeometry {
  return new BoxGeometry(1.48, 1.0, 0.14);
}

/** Build horizontal plane geometry for expanding voice rings, recipient contact sockets & burst halos. */
function createVoiceRingGeometry(): BufferGeometry {
  const geo = new PlaneGeometry(2, 2);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** Build upright engraved board-post stele geometry (standing from y = 0..2.35). */
function createSteleGeometry(): BufferGeometry {
  const geo = new BoxGeometry(1.15, 2.35, 0.24);
  geo.translate(0, 1.175, 0);
  return geo;
}

function createRibbonShaderMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uDayLoopPhase: { value: 0 },
      uVoiceRingPhase: { value: 0 },
      uFlowOpacity: { value: 1 },
      uStageProminence: { value: 1 },
      uViewportHeight: { value: 1080 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aEndA;    // xyz = fromHead, w = lift
      attribute vec4 aEndB;    // xyz = toHead, w = sagRatio
      attribute vec4 aStyle;   // x = targetWidthPx, y = kindCode (0=direct,1=bcastSecondaryRay,2=board,3=failed,4=policyDirect), z = uMax, w = alpha
      attribute vec4 aColorA;  // rgb = sender house color, a = phaseOffset
      attribute vec3 aColorB;  // rgb = recipient house color

      uniform float uStageProminence;
      uniform float uViewportHeight;

      varying vec2 vUv;
      varying vec3 vColorA;
      varying vec3 vColorB;
      varying float vKind;
      varying float vAlpha;
      varying float vPhaseOffset;

      vec3 evalArc(vec3 a, vec3 b, float lift, float sag, float u) {
        float s = sin(3.14159265 * u);
        float arch = lift * s * (1.0 - sag * s);
        return mix(a, b, u) + vec3(0.0, arch, 0.0);
      }

      void main() {
        float rawU = position.x;
        float side = position.y;
        float uMax = aStyle.z;
        float u = rawU * uMax;

        vec3 p = evalArc(aEndA.xyz, aEndB.xyz, aEndA.w, aEndB.w, u);
        float uNext = min(1.0, u + 0.025);
        float uPrev = max(0.0, u - 0.025);
        vec3 tangent = normalize(
          evalArc(aEndA.xyz, aEndB.xyz, aEndA.w, aEndB.w, uNext) -
          evalArc(aEndA.xyz, aEndB.xyz, aEndA.w, aEndB.w, uPrev) +
          vec3(1e-5, 0.0, 0.0)
        );

        vec3 toCam = normalize(cameraPosition - p);
        vec3 right = normalize(cross(tangent, toCam));
        if (length(right) < 0.001) right = vec3(1.0, 0.0, 0.0);

        float camDist = max(1.0, length(cameraPosition - p));
        float worldPerPx = (2.0 * camDist) / (max(0.1, projectionMatrix[1][1]) * max(360.0, uViewportHeight));
        float halfW = clamp(aStyle.x * 0.5 * worldPerPx * (0.9 + 0.16 * uStageProminence), 0.12, 2.2);

        float endTaper = smoothstep(0.0, 0.05, rawU) * (1.0 - smoothstep(0.95, 1.0, rawU));
        vec3 worldPos = p + right * (side * halfW * mix(0.72, 1.0, endTaper));

        vUv = vec2(rawU, side * 0.5 + 0.5);
        vColorA = aColorA.rgb;
        vColorB = aColorB;
        vPhaseOffset = aColorA.a;
        vKind = aStyle.y;
        vAlpha = aStyle.w;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDayLoopPhase;
      uniform float uVoiceRingPhase;
      uniform float uFlowOpacity;

      varying vec2 vUv;
      varying vec3 vColorA;
      varying vec3 vColorB;
      varying float vKind;
      varying float vAlpha;
      varying float vPhaseOffset;

      void main() {
        float edge = abs(vUv.y - 0.5) * 2.0;
        float coreMask = 1.0 - smoothstep(0.46, 0.72, edge);
        float inkBorder = smoothstep(0.44, 0.68, edge) * (1.0 - smoothstep(0.86, 1.0, edge));

        float pattern = 1.0;
        float pulse = 0.0;
        float p = fract(uDayLoopPhase + vPhaseOffset);

        if (vKind > 3.5) {
          // Policy-sent direct message: solid sender->recipient cord with crisp gear-cadence ticks
          float tick = smoothstep(0.72, 0.88, fract(vUv.x * 12.0 - p * 3.0));
          pulse = tick * 0.45;
        } else if (vKind > 2.5) {
          // Failed delivery: dashed vermilion cord stopping at broken terminal
          pattern = step(0.32, fract(vUv.x * 11.0));
          if (vUv.x > 0.91) pattern = 1.0;
        } else if (vKind > 1.5) {
          // Board post radial reader thread: delicate dotted hairline
          pattern = step(0.42, fract(vUv.x * 16.0 - p * 2.0));
        } else if (vKind > 0.5) {
          // Broadcast countable dashed ray (2.2px, 78% opacity, bold dark-ink contrast in grayscale!)
          float dashCell = fract(vUv.x * 13.0 - uVoiceRingPhase * 2.0);
          float chevronBias = abs(vUv.y - 0.5) * 0.42;
          pattern = step(0.26 + chevronBias, dashCell);
          float wave = 1.0 - smoothstep(0.0, 0.22, abs(vUv.x - uVoiceRingPhase));
          pulse = wave * 0.48;
          if (vUv.x > 0.90) pattern = 1.0; // crisp arrowhead arrival tick
        } else {
          // Hand-written direct message catenary cord: smooth directional sheen behind envelope
          float trail = fract(p - vUv.x);
          pulse = (1.0 - smoothstep(0.0, 0.24, trail)) * 0.40;
        }

        if (pattern < 0.05) discard;

        vec3 ink = vec3(0.118, 0.161, 0.231); // #1e293b
        vec3 gradCol = mix(vColorA, vColorB, smoothstep(0.08, 0.92, vUv.x));
        if (vKind > 0.5 && vKind < 1.5) {
          // Ensure broadcast rays stay high-contrast dark slate (#263342) in pure grayscale!
          gradCol = mix(gradCol, ink, 0.48);
        }
        vec3 baseCol = mix(gradCol, vec3(1.0), pulse * 0.30);
        vec3 finalCol = mix(ink, baseCol, coreMask);

        float alpha = clamp(coreMask + inkBorder * 0.95, 0.0, 1.0) * pattern * vAlpha * uFlowOpacity;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(finalCol, alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

function createEnvelopeShaderMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uDayLoopPhase: { value: 0 },
      uBurstPhase: { value: 0 },
      uFlowOpacity: { value: 1 },
      uStageProminence: { value: 1 },
      uViewportHeight: { value: 1080 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aEnvA;     // xyz = fromHead, w = lift
      attribute vec4 aEnvB;     // xyz = toHead, w = sagRatio
      attribute vec4 aEnvMeta;  // x = targetHeightPx (18-22px), y = sealKind (0=wax,1=gear), z = mode (0=inFlight,1=queuedOnDisc,2=failedTerm,3=deliveredDarkOnDisc), w = phaseOffsetOrStackIdx
      attribute vec4 aEnvColor; // rgb = sender house tint, a = alpha

      uniform float uDayLoopPhase;
      uniform float uBurstPhase;
      uniform float uStageProminence;
      uniform float uViewportHeight;

      varying vec2 vFaceUv;
      varying vec3 vColor;
      varying float vSealKind;
      varying float vMode;
      varying float vAlpha;

      vec3 evalArc(vec3 a, vec3 b, float lift, float sag, float u) {
        float s = sin(3.14159265 * u);
        float arch = lift * s * (1.0 - sag * s);
        return mix(a, b, u) + vec3(0.0, arch, 0.0);
      }

      void main() {
        float mode = aEnvMeta.z;
        vec3 anchor = vec3(aEnvB.x, 0.55, aEnvB.z);
        if (mode < 0.5) {
          float p = fract(uDayLoopPhase + aEnvMeta.w);
          float u = 0.22 + 0.56 * p;
          anchor = evalArc(aEnvA.xyz, aEnvB.xyz, aEnvA.w, aEnvB.w, u);
        } else if (mode > 1.5 && mode < 2.5) {
          anchor = evalArc(aEnvA.xyz, aEnvB.xyz, aEnvA.w, aEnvB.w, 0.72);
        }

        // Camera-facing basis at anchor
        vec3 toCam = normalize(cameraPosition - anchor);
        vec3 worldUp = vec3(0.0, 1.0, 0.0);
        vec3 right = normalize(cross(worldUp, toCam));
        if (length(right) < 0.001) right = vec3(1.0, 0.0, 0.0);
        vec3 up = normalize(cross(toCam, right));

        float camDist = max(1.0, length(cameraPosition - anchor));
        float worldPerPx = (2.0 * camDist) / (max(0.1, projectionMatrix[1][1]) * max(360.0, uViewportHeight));

        float scaleMult = 1.0;
        if (mode > 2.5) {
          scaleMult = 1.08 + 0.08 * sin(uBurstPhase * 6.2831853);
        } else if (mode > 0.5 && mode < 1.5) {
          scaleMult = 0.98 + 0.04 * sin(uDayLoopPhase * 6.2831853 + aEnvMeta.w * 1.1);
        }

        float worldH = clamp(aEnvMeta.x * worldPerPx * scaleMult * (0.94 + 0.14 * uStageProminence), 1.4, 15.0);
        // Clear the full contact disc, giant outer 10-tooth automation gear ring, canopy bed & nameplate!
        float discClearWorld = max(7.2, 62.0 * worldPerPx);

        vec3 center = anchor;
        if (mode > 2.5) {
          // Mode 3 (DELIVERED TODAY: dark-filled open-flap + checkmark):
          // Parked cleanly at 1:30-2 o'clock outer edge — clear of avatar, gear ring & nameplate!
          float stackIdx = aEnvMeta.w;
          center = anchor
            + right * (discClearWorld * 1.05 + stackIdx * worldH * 0.42)
            + up * (worldH * (1.28 + stackIdx * 0.34))
            + toCam * 2.8;
        } else if (mode > 0.5 && mode < 1.5) {
          // Mode 1 (QUEUED: bright-framed hollow dashed envelope with ZERO checkmark):
          // Parked cleanly OUTSIDE the black 10-tooth gear ring at 3:30-4 o'clock on clean porcelain!
          float stackIdx = aEnvMeta.w;
          center = anchor
            + right * (discClearWorld * 1.18 + stackIdx * worldH * 0.40)
            + up * (worldH * (0.18 - stackIdx * 0.36))
            + toCam * 2.6;
        }

        vec3 worldPos = center + (right * position.x + up * position.y + toCam * position.z) * worldH;

        vFaceUv = vec2(position.x / 1.48 + 0.5, position.y + 0.5);
        vColor = aEnvColor.rgb;
        vSealKind = aEnvMeta.y;
        vMode = mode;
        vAlpha = aEnvColor.a;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFlowOpacity;

      varying vec2 vFaceUv;
      varying vec3 vColor;
      varying float vSealKind;
      varying float vMode;
      varying float vAlpha;

      float distToSegment(vec2 p, vec2 a, vec2 b) {
        vec2 pa = p - a;
        vec2 ba = b - a;
        float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
        return length(pa - ba * h);
      }

      void main() {
        vec2 uv = clamp(vFaceUv, 0.0, 1.0);
        vec3 ink = vec3(0.105, 0.145, 0.212);      // #1b2536 deep charcoal ink
        vec3 paper = vec3(0.992, 0.994, 0.998);    // crisp white porcelain stock
        vec3 crimson = vec3(0.863, 0.149, 0.149);  // #dc2626 failed X
        vec3 amber = vec3(0.851, 0.467, 0.024);    // #d97706 gear seal
        vec3 sunrise = vec3(0.949, 0.651, 0.475);  // #f2a679 open-flap sunrise accent

        float bx = min(uv.x, 1.0 - uv.x) * 1.48;
        float by = min(uv.y, 1.0 - uv.y);
        float border = min(bx, by);
        float isBorder = 1.0 - smoothstep(0.08, 0.125, border);

        // Mode 3 (DELIVERED TODAY): BOLD DARK-FILLED envelope with bright white OPENED FLAP + contrasting checkmark!
        // Unmistakable vs hollow dashed queued envelopes in 100% grayscale!
        if (vMode > 2.5) {
          // Upper opened-flap triangle (y > 0.62, peaking at (0.5, 0.96))
          float openFlapTop = 0.96 - abs(uv.x - 0.5) * 0.72;
          float inBody = step(uv.y, 0.68);
          float inOpenFlap = step(0.66, uv.y) * step(uv.y, openFlapTop);
          float flapEdge = 1.0 - smoothstep(0.032, 0.058, abs(uv.y - openFlapTop));
          if (inBody < 0.5 && inOpenFlap < 0.5 && flapEdge < 0.2) discard;

          // Bold white checkmark inside the dark-filled body ((0.42, 0.34) -> (0.65, 0.18) -> (1.08, 0.50))
          vec2 p = vec2(uv.x * 1.48, uv.y);
          float dCheck1 = distToSegment(p, vec2(0.42, 0.34), vec2(0.65, 0.18));
          float dCheck2 = distToSegment(p, vec2(0.65, 0.18), vec2(1.08, 0.50));
          float dCheck = min(dCheck1, dCheck2);
          float isCheck = (1.0 - smoothstep(0.055, 0.088, dCheck)) * inBody;

          // Crisp rim around dark body
          float bodyRim = inBody * (1.0 - smoothstep(0.055, 0.095, min(bx, min(uv.y, abs(uv.y - 0.68)))));

          vec3 col = ink; // bold dark-filled delivered body!
          if (inOpenFlap > 0.5) {
            col = mix(paper, sunrise, 0.32); // bright opened flap!
          }
          col = mix(col, sunrise, bodyRim * 0.85);
          col = mix(col, ink, flapEdge * 0.92);
          col = mix(col, paper, isCheck); // razor-sharp white checkmark!

          float alpha = vAlpha * uFlowOpacity;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(col, alpha);
          return;
        }

        // V-shaped envelope flap crease from top corners to center (0.5, 0.42)
        float flapY = 0.42 + abs(uv.x - 0.5) * 1.16;
        float flapDist = abs(uv.y - flapY);
        float isFlap = (uv.y >= 0.40 ? 1.0 : 0.0) * (1.0 - smoothstep(0.038, 0.068, flapDist));

        // Subtle lower fold diagonals on filled envelopes
        float botY = 0.46 - abs(uv.x - 0.5) * 0.92;
        float isBotFold = (uv.y < 0.40 ? 1.0 : 0.0) * (1.0 - smoothstep(0.022, 0.042, abs(uv.y - botY))) * 0.45;

        // Bold center seal at (0.5, 0.45)
        vec2 sc = (uv - vec2(0.5, 0.45)) * vec2(1.48, 1.0);
        float r = length(sc);
        float ang = atan(sc.y, sc.x);

        float isSeal = 0.0;
        float isSealRim = 0.0;
        float isSealHole = 0.0;
        if (vSealKind > 0.5) {
          // 8-tooth mechanical gear seal = byPolicy
          float gearR = 0.21 + 0.055 * cos(ang * 8.0);
          isSeal = 1.0 - smoothstep(gearR - 0.018, gearR + 0.018, r);
          isSealRim = smoothstep(gearR - 0.045, gearR - 0.015, r) * isSeal;
          isSealHole = 1.0 - smoothstep(0.068, 0.088, r);
        } else {
          // Round wax seal = manual
          isSeal = 1.0 - smoothstep(0.185, 0.215, r);
          isSealRim = smoothstep(0.145, 0.178, r) * isSeal;
        }

        // Mode 2 (failed): bold vermilion broken-terminal X
        float isCross = 0.0;
        if (vMode > 1.5 && vMode < 2.5) {
          vec2 c = uv - 0.5;
          float d1 = abs(c.x - c.y);
          float d2 = abs(c.x + c.y);
          isCross = max(1.0 - smoothstep(0.055, 0.088, d1), 1.0 - smoothstep(0.055, 0.088, d2));
        }

        float alpha = vAlpha * uFlowOpacity;
        if (vMode > 0.5 && vMode < 1.5) {
          // Mode 1 (QUEUED): unmistakable WHITE-BACKED HOLLOW DASHED-OUTLINE envelope with ZERO checkmark!
          // Crisp white halo + pale translucent interior ensures it NEVER camouflages against dark gear teeth
          // while remaining unmistakably LIGHT/HOLLOW vs Mode 3's DARK-FILLED checkmark envelope in grayscale!
          float perim = (uv.x * 1.48 + uv.y) * 6.0;
          float dash = step(0.32, fract(perim));
          float thickBorder = 1.0 - smoothstep(0.11, 0.16, border);
          float dashedFrame = thickBorder * dash;
          float flapLine = isFlap * step(0.24, fract(uv.x * 9.0));
          // Hollow open ring seal (no filled center, no checkmark)
          float hollowSealRing = (1.0 - smoothstep(0.18, 0.22, r)) * smoothstep(0.095, 0.13, r);
          float darkInkMask = clamp(max(max(dashedFrame, flapLine * 0.92), hollowSealRing), 0.0, 1.0);
          vec3 qFill = vec3(0.985, 0.990, 0.996); // crisp white hollow interior
          vec3 qCol = mix(qFill, ink, darkInkMask);
          // Slight sender tint only on the hollow seal ring
          qCol = mix(qCol, vColor, hollowSealRing * 0.45);
          // Semi-translucent hollow center (0.52) with 100% solid bold dashed ink frame!
          float qAlpha = mix(0.56, 1.0, darkInkMask) * alpha;
          if (qAlpha < 0.02) discard;
          gl_FragColor = vec4(qCol, qAlpha);
          return;
        }

        vec3 sealCol = vSealKind > 0.5 ? amber : vColor;
        vec3 col = mix(paper, vColor, 0.10);
        col = mix(col, ink, isBotFold * 0.55);
        col = mix(col, ink, isFlap * 0.88);
        col = mix(col, sealCol, isSeal);
        col = mix(col, ink, isSealRim * 0.80);
        col = mix(col, paper, isSealHole * isSeal);
        col = mix(col, ink, isBorder * 0.96);
        if (isCross > 0.05) {
          col = mix(col, crimson, isCross);
        }

        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

function createVoiceRingShaderMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uDayLoopPhase: { value: 0 },
      uVoiceRingPhase: { value: 0 },
      uBurstPhase: { value: 0 },
      uFlowOpacity: { value: 1 },
      uStageProminence: { value: 1 },
      uViewportHeight: { value: 1080 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aRingCenter; // xyz = worldPos, w = minWorldRadius
      attribute vec4 aRingMeta;   // x = kind (0=1.2s broadcast voice ring, 1=0.6s delivery burst, 2=broadcast recipient contact ring), y = targetScreenRadiusPx, z = byPolicy, w = alpha
      attribute vec3 aRingColor;

      uniform float uDayLoopPhase;
      uniform float uVoiceRingPhase;
      uniform float uBurstPhase;
      uniform float uStageProminence;
      uniform float uViewportHeight;

      varying vec2 vLocal;
      varying vec3 vColor;
      varying float vKind;
      varying float vPhase;
      varying float vByPolicy;
      varying float vAlpha;

      void main() {
        float kind = aRingMeta.x;
        float p = kind < 0.5 ? uVoiceRingPhase : (kind < 1.5 ? uBurstPhase : uVoiceRingPhase);

        float camDist = max(1.0, length(cameraPosition - aRingCenter.xyz));
        float worldPerPx = (2.0 * camDist) / (max(0.1, projectionMatrix[1][1]) * max(360.0, uViewportHeight));
        float baseR = max(aRingCenter.w, aRingMeta.y * worldPerPx);

        float radius = baseR;
        if (kind < 0.5) {
          // Kind 0: HUGE expanding horizontal broadcast voice ring (ALWAYS clearly outside speaker's disc!)
          radius = baseR * (0.68 + 0.44 * p);
        } else if (kind < 1.5) {
          // Kind 1: 0.6s confirmed delivery arrival burst around recipient disc
          radius = baseR * (0.82 + 0.24 * sin(p * 3.14159265));
        } else {
          // Kind 2: Broadcast recipient contact ring pulsing on arrival!
          radius = baseR * (0.94 + 0.10 * sin(p * 6.2831853));
        }

        radius *= (0.92 + 0.12 * uStageProminence);
        vec3 worldPos = aRingCenter.xyz + vec3(position.x * radius, 0.26, position.z * radius);

        vLocal = position.xz;
        vColor = aRingColor;
        vKind = kind;
        vPhase = p;
        vByPolicy = aRingMeta.z;
        vAlpha = aRingMeta.w;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFlowOpacity;

      varying vec2 vLocal;
      varying vec3 vColor;
      varying float vKind;
      varying float vPhase;
      varying float vByPolicy;
      varying float vAlpha;

      void main() {
        float r = length(vLocal);
        if (r > 1.0) discard;
        float ang = atan(vLocal.y, vLocal.x);
        vec3 ink = vec3(0.105, 0.145, 0.212);

        float mask = 0.0;
        float inkMix = 0.0;
        float fade = 1.0;

        if (vKind > 1.5) {
          // Kind 2: Crisp broadcast recipient contact ring (bold double concentric dark-framed ring!)
          float outerR = 1.0 - smoothstep(0.055, 0.105, abs(r - 0.88));
          float innerR = (1.0 - smoothstep(0.045, 0.095, abs(r - 0.62))) * 0.82;
          mask = max(outerR, innerR);
          inkMix = (1.0 - smoothstep(0.02, 0.055, abs(r - 0.94))) * 0.85;
          fade = 0.94;
        } else if (vKind > 0.5) {
          // Kind 1: 0.6s confirmed queued -> shown arrival burst (8-ray sunburst + ring, high floor on frozen clock!)
          float ring1 = 1.0 - smoothstep(0.06, 0.11, abs(r - 0.84));
          float rays = smoothstep(0.55, 0.86, cos(ang * 8.0)) * smoothstep(0.32, 0.50, r) * (1.0 - smoothstep(0.76, 0.96, r));
          mask = max(ring1, rays * 0.92);
          inkMix = (1.0 - smoothstep(0.02, 0.055, abs(r - 0.91))) * 0.72;
          fade = 0.76 + 0.24 * sin(vPhase * 3.14159265);
        } else {
          // Kind 0: BOLD 1.2s expanding horizontal broadcast voice ring (3 unmistakable concentric dark-rimmed waves!)
          float ring1 = 1.0 - smoothstep(0.052, 0.095, abs(r - 0.90));
          float ring2 = (1.0 - smoothstep(0.044, 0.082, abs(r - 0.68))) * 0.88;
          float ring3 = (1.0 - smoothstep(0.036, 0.072, abs(r - 0.48))) * 0.68;
          // Dark ink framing on all 3 rings so grayscale contrast is unmistakable!
          float ink1 = 1.0 - smoothstep(0.018, 0.048, abs(r - 0.95));
          float ink2 = (1.0 - smoothstep(0.016, 0.042, abs(r - 0.72))) * 0.78;
          mask = max(max(ring1, ring2), max(ring3, max(ink1, ink2)));
          inkMix = clamp(max(ink1, ink2) * 0.90, 0.0, 0.92);
          if (vByPolicy > 0.5) {
            mask *= (0.72 + 0.28 * step(0.0, cos(ang * 12.0)));
          }
          fade = 0.78 + 0.22 * sin(vPhase * 3.14159265);
        }

        float alpha = mask * fade * vAlpha * uFlowOpacity;
        if (alpha < 0.02) discard;

        vec3 col = mix(vColor, ink, inkMix);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

function createSteleShaderMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uDayLoopPhase: { value: 0 },
      uFlowOpacity: { value: 1 },
      uStageProminence: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aStelePos;   // xyz = baseWorldPos, w = scale
      attribute vec4 aSteleMeta;  // x = updatedToday, y = readerCount, z = yaw, w = alpha
      attribute vec3 aSteleColor;

      uniform float uDayLoopPhase;
      uniform float uStageProminence;

      varying vec2 vFaceUv;
      varying vec3 vColor;
      varying float vUpdated;
      varying float vAlpha;

      void main() {
        float c = cos(aSteleMeta.z);
        float s = sin(aSteleMeta.z);
        float sc = aStelePos.w * (0.88 + 0.22 * uStageProminence);

        float unfold = aSteleMeta.x > 0.5
          ? (0.95 + 0.05 * sin(uDayLoopPhase * 6.2831853))
          : 1.0;

        vec3 lp = vec3(position.x * sc, position.y * sc * unfold, position.z * sc);
        vec3 rot = vec3(lp.x * c - lp.z * s, lp.y, lp.x * s + lp.z * c);
        vec3 worldPos = aStelePos.xyz + rot;

        vFaceUv = vec2(position.x / 1.15 + 0.5, position.y / 2.35);
        vColor = aSteleColor;
        vUpdated = aSteleMeta.x;
        vAlpha = aSteleMeta.w;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFlowOpacity;

      varying vec2 vFaceUv;
      varying vec3 vColor;
      varying float vUpdated;
      varying float vAlpha;

      void main() {
        vec2 uv = clamp(vFaceUv, 0.0, 1.0);
        vec3 stone = vec3(0.955, 0.962, 0.970);
        vec3 ink = vec3(0.118, 0.161, 0.231);
        vec3 ochre = vec3(0.706, 0.325, 0.035);

        float edgeX = min(uv.x, 1.0 - uv.x);
        float edgeY = min(uv.y, 1.0 - uv.y);
        float isFrame = 1.0 - smoothstep(0.07, 0.11, min(edgeX, edgeY));

        // Pure geometric carved tablet grooves (ZERO text/digits/characters!)
        float inTablet = step(0.18, uv.x) * step(uv.x, 0.82) * step(0.18, uv.y) * step(uv.y, 0.86);
        float grooveRow = fract(uv.y * 6.0);
        float isGroove = inTablet * step(0.42, grooveRow) * step(grooveRow, 0.64);
        float isCrown = step(0.18, uv.x) * step(uv.x, 0.82) * step(0.80, uv.y) * step(uv.y, 0.89);

        vec3 col = mix(stone, vColor, 0.16);
        col = mix(col, ink, isGroove * 0.58);
        col = mix(col, vUpdated > 0.5 ? ochre : vColor, isCrown * 0.88);
        col = mix(col, ink, isFrame * 0.86);

        float alpha = vAlpha * uFlowOpacity;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: true,
    side: DoubleSide,
    toneMapped: false,
  });
}

export interface MessageRibbonsLayer {
  readonly group: Group;
  /** Rebuild instanced buffers cleanly from `StageNetworkIndex` + `SeatTextureStore`. */
  syncFromNetwork(
    network: StageNetworkIndex,
    seatTex: SeatTextureStore,
    seatColorBySeat?: ReadonlyMap<string, number>,
  ): void;
  /** Refresh endpoints in-place from `seatTex` and advance purely by deterministic `dayLoopPhase01`. ZERO heap allocs! */
  update(tSec: number, seatTex: SeatTextureStore, loopDurSec?: number, viewportHeightPx?: number): void;
  /** Update uniform-only flow visibility/opacity (`0..1`) with ZERO geometry rebuilds. */
  setFlowOpacity(opacity01: number): void;
  /** Update stage prominence (`0..1`) smoothly during 320ms Ripple-Crush. */
  setStageProminence(prominence01: number): void;
  /** Bidirectional highlight from `ConversationRail` (hover/select message or seat). */
  setHighlight(opts: { messageId?: string | null; bundleKey?: string | null; seat?: string | null } | null): void;
  /** Ray-pick against active 3D message ribbons for bidirectional ConversationRail sync. */
  pickRibbon(ray: Ray): MessageRibbonPickInfo | null;
  getStats(): MessageRibbonsStats;
  dispose(): void;
}

export function createMessageRibbonsLayer(): MessageRibbonsLayer {
  const group = new Group();
  group.name = "stageMessageRibbons";

  // 1. Ribbons instanced mesh (Draw Call #1)
  const ribbonGeo = createRibbonStripGeometry();
  const ribbonEndAData = new Float32Array(MAX_RIBBONS * 4);
  const ribbonEndBData = new Float32Array(MAX_RIBBONS * 4);
  const ribbonStyleData = new Float32Array(MAX_RIBBONS * 4);
  const ribbonColorAData = new Float32Array(MAX_RIBBONS * 4);
  const ribbonColorBData = new Float32Array(MAX_RIBBONS * 3);
  const ribbonEndAAttr = new InstancedBufferAttribute(ribbonEndAData, 4).setUsage(DynamicDrawUsage);
  const ribbonEndBAttr = new InstancedBufferAttribute(ribbonEndBData, 4).setUsage(DynamicDrawUsage);
  const ribbonStyleAttr = new InstancedBufferAttribute(ribbonStyleData, 4).setUsage(DynamicDrawUsage);
  const ribbonColorAAttr = new InstancedBufferAttribute(ribbonColorAData, 4).setUsage(DynamicDrawUsage);
  const ribbonColorBAttr = new InstancedBufferAttribute(ribbonColorBData, 3).setUsage(DynamicDrawUsage);
  ribbonGeo.setAttribute("aEndA", ribbonEndAAttr);
  ribbonGeo.setAttribute("aEndB", ribbonEndBAttr);
  ribbonGeo.setAttribute("aStyle", ribbonStyleAttr);
  ribbonGeo.setAttribute("aColorA", ribbonColorAAttr);
  ribbonGeo.setAttribute("aColorB", ribbonColorBAttr);
  const ribbonMat = createRibbonShaderMaterial();
  const ribbonMesh = new InstancedMesh(ribbonGeo, ribbonMat, MAX_RIBBONS);
  ribbonMesh.name = "StageMessageRibbonsMesh";
  ribbonMesh.count = 0;
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 14;
  group.add(ribbonMesh);

  // 2. Folded envelopes instanced mesh (Draw Call #2)
  const envGeo = createFoldedEnvelopeGeometry();
  const envAData = new Float32Array(MAX_ENVELOPES * 4);
  const envBData = new Float32Array(MAX_ENVELOPES * 4);
  const envMetaData = new Float32Array(MAX_ENVELOPES * 4);
  const envColorData = new Float32Array(MAX_ENVELOPES * 4);
  const envAAttr = new InstancedBufferAttribute(envAData, 4).setUsage(DynamicDrawUsage);
  const envBAttr = new InstancedBufferAttribute(envBData, 4).setUsage(DynamicDrawUsage);
  const envMetaAttr = new InstancedBufferAttribute(envMetaData, 4).setUsage(DynamicDrawUsage);
  const envColorAttr = new InstancedBufferAttribute(envColorData, 4).setUsage(DynamicDrawUsage);
  envGeo.setAttribute("aEnvA", envAAttr);
  envGeo.setAttribute("aEnvB", envBAttr);
  envGeo.setAttribute("aEnvMeta", envMetaAttr);
  envGeo.setAttribute("aEnvColor", envColorAttr);
  const envMat = createEnvelopeShaderMaterial();
  const envelopeMesh = new InstancedMesh(envGeo, envMat, MAX_ENVELOPES);
  envelopeMesh.name = "StageMessageEnvelopesMesh";
  envelopeMesh.count = 0;
  envelopeMesh.frustumCulled = false;
  envelopeMesh.renderOrder = 18;
  group.add(envelopeMesh);

  // 3. Broadcast 1.2s voice rings, recipient contact rings & 0.6s inbox bursts instanced mesh (Draw Call #3)
  const ringGeo = createVoiceRingGeometry();
  const ringCenterData = new Float32Array(MAX_VOICE_RINGS * 4);
  const ringMetaData = new Float32Array(MAX_VOICE_RINGS * 4);
  const ringColorData = new Float32Array(MAX_VOICE_RINGS * 3);
  const ringCenterAttr = new InstancedBufferAttribute(ringCenterData, 4).setUsage(DynamicDrawUsage);
  const ringMetaAttr = new InstancedBufferAttribute(ringMetaData, 4).setUsage(DynamicDrawUsage);
  const ringColorAttr = new InstancedBufferAttribute(ringColorData, 3).setUsage(DynamicDrawUsage);
  ringGeo.setAttribute("aRingCenter", ringCenterAttr);
  ringGeo.setAttribute("aRingMeta", ringMetaAttr);
  ringGeo.setAttribute("aRingColor", ringColorAttr);
  const ringMat = createVoiceRingShaderMaterial();
  const voiceRingMesh = new InstancedMesh(ringGeo, ringMat, MAX_VOICE_RINGS);
  voiceRingMesh.name = "StageVoiceRingsMesh";
  voiceRingMesh.count = 0;
  voiceRingMesh.frustumCulled = false;
  voiceRingMesh.renderOrder = 13;
  group.add(voiceRingMesh);

  // 4. Upright engraved board-post steles instanced mesh (Draw Call #4)
  const steleGeo = createSteleGeometry();
  const stelePosData = new Float32Array(MAX_STELES * 4);
  const steleMetaData = new Float32Array(MAX_STELES * 4);
  const steleColorData = new Float32Array(MAX_STELES * 3);
  const stelePosAttr = new InstancedBufferAttribute(stelePosData, 4).setUsage(DynamicDrawUsage);
  const steleMetaAttr = new InstancedBufferAttribute(steleMetaData, 4).setUsage(DynamicDrawUsage);
  const steleColorAttr = new InstancedBufferAttribute(steleColorData, 3).setUsage(DynamicDrawUsage);
  steleGeo.setAttribute("aStelePos", stelePosAttr);
  steleGeo.setAttribute("aSteleMeta", steleMetaAttr);
  steleGeo.setAttribute("aSteleColor", steleColorAttr);
  const steleMat = createSteleShaderMaterial();
  const steleMesh = new InstancedMesh(steleGeo, steleMat, MAX_STELES);
  steleMesh.name = "StageBoardStelesMesh";
  steleMesh.count = 0;
  steleMesh.frustumCulled = false;
  steleMesh.renderOrder = 14;
  group.add(steleMesh);

  _identityMat.identity();
  for (let i = 0; i < MAX_RIBBONS; i++) ribbonMesh.setMatrixAt(i, _identityMat);
  for (let i = 0; i < MAX_ENVELOPES; i++) envelopeMesh.setMatrixAt(i, _identityMat);
  for (let i = 0; i < MAX_VOICE_RINGS; i++) voiceRingMesh.setMatrixAt(i, _identityMat);
  for (let i = 0; i < MAX_STELES; i++) steleMesh.setMatrixAt(i, _identityMat);
  ribbonMesh.instanceMatrix.needsUpdate = true;
  envelopeMesh.instanceMatrix.needsUpdate = true;
  voiceRingMesh.instanceMatrix.needsUpdate = true;
  steleMesh.instanceMatrix.needsUpdate = true;

  const ribbonSlots: RibbonSlotMeta[] = [];
  const envelopeSlots: EnvelopeSlotMeta[] = [];
  const ringSlots: RingSlotMeta[] = [];
  const steleSlots: SteleSlotMeta[] = [];

  let flowOpacity = 1.0;
  let highlightMessageId: string | null = null;
  let highlightBundleKey: string | null = null;
  let highlightSeat: string | null = null;

  function applyHighlightAlphas(): void {
    const hasHl = highlightMessageId !== null || highlightBundleKey !== null || highlightSeat !== null;

    for (let i = 0; i < ribbonSlots.length; i++) {
      const slot = ribbonSlots[i]!;
      let mult = 1.0;
      if (hasHl) {
        const match =
          (highlightBundleKey !== null && slot.bundleKey === highlightBundleKey) ||
          (highlightMessageId !== null && slot.messageIds.includes(highlightMessageId)) ||
          (highlightSeat !== null && (slot.fromSeat === highlightSeat || slot.toSeat === highlightSeat));
        mult = match ? 1.0 : 0.18;
      }
      ribbonStyleData[i * 4 + 3] = Math.min(1, slot.baseAlpha * mult);
    }
    ribbonStyleAttr.needsUpdate = true;

    for (let i = 0; i < envelopeSlots.length; i++) {
      const slot = envelopeSlots[i]!;
      let mult = 1.0;
      if (hasHl) {
        const match =
          (highlightBundleKey !== null && slot.bundleKey === highlightBundleKey) ||
          (highlightMessageId !== null && slot.messageIds.includes(highlightMessageId)) ||
          (highlightSeat !== null && (slot.fromSeat === highlightSeat || slot.toSeat === highlightSeat));
        mult = match ? 1.0 : 0.22;
      }
      envColorData[i * 4 + 3] = Math.min(1, slot.baseAlpha * mult);
    }
    envColorAttr.needsUpdate = true;

    for (let i = 0; i < ringSlots.length; i++) {
      const slot = ringSlots[i]!;
      let mult = 1.0;
      if (hasHl) {
        const match =
          (highlightBundleKey !== null && slot.bundleKey === highlightBundleKey) ||
          (highlightMessageId !== null && slot.messageIds.includes(highlightMessageId)) ||
          (highlightSeat !== null && slot.seat === highlightSeat);
        mult = match ? 1.0 : 0.2;
      }
      ringMetaData[i * 4 + 3] = Math.min(1, slot.baseAlpha * mult);
    }
    ringMetaAttr.needsUpdate = true;

    for (let i = 0; i < steleSlots.length; i++) {
      const slot = steleSlots[i]!;
      let mult = 1.0;
      if (hasHl) {
        const match =
          (highlightBundleKey !== null && slot.bundleKey === highlightBundleKey) ||
          (highlightSeat !== null && slot.seat === highlightSeat);
        mult = match ? 1.0 : 0.25;
      }
      steleMetaData[i * 4 + 3] = Math.min(1, slot.baseAlpha * mult);
    }
    steleMetaAttr.needsUpdate = true;
  }

  function syncFromNetwork(
    network: StageNetworkIndex,
    seatTex: SeatTextureStore,
    seatColorBySeat?: ReadonlyMap<string, number>,
  ): void {
    ribbonSlots.length = 0;
    envelopeSlots.length = 0;
    ringSlots.length = 0;
    steleSlots.length = 0;

    let rCount = 0;
    let eCount = 0;
    let vCount = 0;
    let sCount = 0;

    // Track per-recipient parked envelope stacks (strictly <= MAX_QUEUED_STACK_PER_RECIPIENT = 5!)
    const queuedStackByRecipient = new Map<string, number>();
    const deliveredStackByRecipient = new Map<string, number>();

    const nextQueuedStackSlot = (seat: string): number => {
      const cur = queuedStackByRecipient.get(seat) ?? 0;
      if (cur >= MAX_QUEUED_STACK_PER_RECIPIENT) return -1;
      queuedStackByRecipient.set(seat, cur + 1);
      return cur;
    };

    const nextDeliveredStackSlot = (seat: string): number => {
      const cur = deliveredStackByRecipient.get(seat) ?? 0;
      if (cur >= MAX_QUEUED_STACK_PER_RECIPIENT) return -1;
      deliveredStackByRecipient.set(seat, cur + 1);
      return cur;
    };

    const pushRibbon = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      lift: number,
      sagRatio: number,
      widthPx: number,
      kindCode: number,
      uMax: number,
      colorHexA: number,
      colorHexB: number,
      phaseOffset: number,
      alpha: number,
      meta: RibbonSlotMeta,
    ) => {
      if (rCount >= MAX_RIBBONS) return;
      const o4 = rCount * 4;
      const o3 = rCount * 3;
      ribbonEndAData[o4] = ax;
      ribbonEndAData[o4 + 1] = ay;
      ribbonEndAData[o4 + 2] = az;
      ribbonEndAData[o4 + 3] = lift;

      ribbonEndBData[o4] = bx;
      ribbonEndBData[o4 + 1] = by;
      ribbonEndBData[o4 + 2] = bz;
      ribbonEndBData[o4 + 3] = sagRatio;

      ribbonStyleData[o4] = widthPx;
      ribbonStyleData[o4 + 1] = kindCode;
      ribbonStyleData[o4 + 2] = uMax;
      ribbonStyleData[o4 + 3] = alpha;

      _colorScratch.setHex(colorHexA);
      ribbonColorAData[o4] = _colorScratch.r;
      ribbonColorAData[o4 + 1] = _colorScratch.g;
      ribbonColorAData[o4 + 2] = _colorScratch.b;
      ribbonColorAData[o4 + 3] = phaseOffset;

      _colorScratch.setHex(colorHexB);
      ribbonColorBData[o3] = _colorScratch.r;
      ribbonColorBData[o3 + 1] = _colorScratch.g;
      ribbonColorBData[o3 + 2] = _colorScratch.b;

      ribbonSlots.push(meta);
      rCount++;
    };

    const pushEnvelope = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      lift: number,
      sagRatio: number,
      heightPx: number,
      sealKind: number,
      mode: number,
      phaseOrStack: number,
      colorHex: number,
      alpha: number,
      meta: EnvelopeSlotMeta,
    ) => {
      if (eCount >= MAX_ENVELOPES) return;
      const o = eCount * 4;
      envAData[o] = ax;
      envAData[o + 1] = ay;
      envAData[o + 2] = az;
      envAData[o + 3] = lift;

      envBData[o] = bx;
      envBData[o + 1] = by;
      envBData[o + 2] = bz;
      envBData[o + 3] = sagRatio;

      envMetaData[o] = heightPx;
      envMetaData[o + 1] = sealKind;
      envMetaData[o + 2] = mode;
      envMetaData[o + 3] = phaseOrStack;

      _colorScratch.setHex(colorHex);
      envColorData[o] = _colorScratch.r;
      envColorData[o + 1] = _colorScratch.g;
      envColorData[o + 2] = _colorScratch.b;
      envColorData[o + 3] = alpha;

      envelopeSlots.push(meta);
      eCount++;
    };

    const pushRing = (
      x: number,
      y: number,
      z: number,
      minWorldRadius: number,
      kind: number,
      targetScreenRadiusPx: number,
      byPolicy: number,
      colorHex: number,
      alpha: number,
      meta: RingSlotMeta,
    ) => {
      if (vCount >= MAX_VOICE_RINGS) return;
      const o4 = vCount * 4;
      ringCenterData[o4] = x;
      ringCenterData[o4 + 1] = y;
      ringCenterData[o4 + 2] = z;
      ringCenterData[o4 + 3] = minWorldRadius;

      ringMetaData[o4] = kind;
      ringMetaData[o4 + 1] = targetScreenRadiusPx;
      ringMetaData[o4 + 2] = byPolicy;
      ringMetaData[o4 + 3] = alpha;

      _colorScratch.setHex(colorHex);
      const o3 = vCount * 3;
      ringColorData[o3] = _colorScratch.r;
      ringColorData[o3 + 1] = _colorScratch.g;
      ringColorData[o3 + 2] = _colorScratch.b;

      ringSlots.push(meta);
      vCount++;
    };

    const pushStele = (
      x: number,
      y: number,
      z: number,
      scale: number,
      updatedToday: number,
      readerCount: number,
      yaw: number,
      colorHex: number,
      alpha: number,
      meta: SteleSlotMeta,
    ) => {
      if (sCount >= MAX_STELES) return;
      const o4 = sCount * 4;
      stelePosData[o4] = x;
      stelePosData[o4 + 1] = y;
      stelePosData[o4 + 2] = z;
      stelePosData[o4 + 3] = scale;

      steleMetaData[o4] = updatedToday;
      steleMetaData[o4 + 1] = readerCount;
      steleMetaData[o4 + 2] = yaw;
      steleMetaData[o4 + 3] = alpha;

      _colorScratch.setHex(colorHex);
      const o3 = sCount * 3;
      steleColorData[o3] = _colorScratch.r;
      steleColorData[o3 + 1] = _colorScratch.g;
      steleColorData[o3 + 2] = _colorScratch.b;

      steleSlots.push(meta);
      sCount++;
    };

    const bundles: readonly CommBundle[] = network.bundles;
    const hasActiveBroadcast = network.broadcastBundles.length > 0;
    for (let i = 0; i < bundles.length; i++) {
      const b = bundles[i]!;
      const phaseOffset = (i * 0.6180339887498949) % 1;
      const baseAlpha = b.dimmed ? 0.28 : 0.96;

      if (b.kind === "direct") {
        const db: CommDirectBundle = b;
        const fromIdx = seatTex.indexOf(db.fromSeat);
        const toIdx = seatTex.indexOf(db.toSeat);
        if (fromIdx < 0 || toIdx < 0) continue;
        if (!seatTex.readHeadInto(fromIdx, _tmpA) || !seatTex.readHeadInto(toIdx, _tmpB)) continue;

        const ay = Math.max(MIN_HEAD_Y, _tmpA.y);
        const by = Math.max(MIN_HEAD_Y, _tmpB.y);
        const dist = Math.hypot(_tmpB.x - _tmpA.x, _tmpB.z - _tmpA.z);
        const lift = computeCatenaryLift(dist);
        const isFailed = db.status === "failed";
        const isQueued = db.status === "queued";
        const isDeliveredToday = db.activityKind === "delivered_today";

        const senderCol = seatColorBySeat?.get(db.fromSeat) ?? COLOR_DIRECT_MANUAL;
        const recipientCol = seatColorBySeat?.get(db.toSeat) ?? COLOR_DIRECT_MANUAL;

        const colorA = isFailed ? COLOR_DIRECT_FAILED : db.byPolicy ? COLOR_DIRECT_POLICY : senderCol;
        const colorB = isFailed ? COLOR_DIRECT_FAILED : recipientCol;

        const uMax = isFailed ? 0.72 : 1.0;
        const kindCode = isFailed ? 3 : db.byPolicy ? 4 : 0;
        const widthPx = db.touchesFocus ? 3.6 : 2.8 + Math.min(0.6, (db.count - 1) * 0.22);
        // Dim non-broadcast DM ribbons to 60% while an expanding broadcast voice ring is active!
        const dmRibbonAlpha = hasActiveBroadcast && !db.touchesFocus ? baseAlpha * 0.60 : baseAlpha;

        pushRibbon(
          _tmpA.x,
          ay,
          _tmpA.z,
          _tmpB.x,
          by,
          _tmpB.z,
          lift,
          DIRECT_SAG_RATIO,
          widthPx,
          kindCode,
          uMax,
          colorA,
          colorB,
          phaseOffset,
          dmRibbonAlpha,
          {
            bundleKey: db.key,
            kind: "direct",
            fromSeat: db.fromSeat,
            toSeat: db.toSeat,
            fromIndex: fromIdx,
            toIndex: toIdx,
            messageIds: db.messageIds,
            byPolicy: db.byPolicy,
            status: db.status,
            uMax,
            lift,
            sagRatio: DIRECT_SAG_RATIO,
            baseAlpha: dmRibbonAlpha,
          },
        );

        // STRICTLY <= 1 envelope per ribbon (ZERO double-stacking!):
        //  - Queued -> parked hollow dashed envelope ON recipient disc edge (up to 5 per recipient)
        //  - Delivered today -> landed bold dark-filled open-flap envelope ON recipient disc edge
        //  - Failed -> stops at broken terminal u = 0.72
        //  - Same-day shown -> 1 traveling in-flight envelope clear of avatar heads
        const sealCode = db.byPolicy ? 1 : 0;
        const envMode = isDeliveredToday ? 3 : isFailed ? 2 : isQueued ? 1 : 0;
        let phaseOrStack = phaseOffset;
        let skipEnv = false;
        if (envMode === 1) {
          const slot = nextQueuedStackSlot(db.toSeat);
          if (slot < 0) skipEnv = true;
          else phaseOrStack = slot;
        } else if (envMode === 3) {
          const slot = nextDeliveredStackSlot(db.toSeat);
          if (slot < 0) skipEnv = true;
          else phaseOrStack = slot;
        }

        if (!skipEnv) {
          const envHeightPx = db.touchesFocus ? 23.5 : isDeliveredToday ? 21.5 : isQueued ? 19.0 : 19.0;
          pushEnvelope(
            _tmpA.x,
            ay,
            _tmpA.z,
            _tmpB.x,
            by,
            _tmpB.z,
            lift,
            DIRECT_SAG_RATIO,
            envHeightPx,
            sealCode,
            envMode,
            phaseOrStack,
            colorA,
            baseAlpha,
            {
              bundleKey: db.key,
              fromIndex: fromIdx,
              toIndex: toIdx,
              messageIds: db.messageIds,
              fromSeat: db.fromSeat,
              toSeat: db.toSeat,
              baseAlpha,
              mode: envMode,
              stackIndex: envMode === 1 || envMode === 3 ? phaseOrStack : 0,
            },
          );
        }

        // Confirmed queued -> shown 0.6s arrival burst halo around recipient disc!
        if (isDeliveredToday) {
          pushRing(
            _tmpB.x,
            0.35,
            _tmpB.z,
            6.4,
            1,
            38.0,
            db.byPolicy ? 1 : 0,
            COLOR_SUNRISE_BURST,
            baseAlpha,
            {
              bundleKey: db.key,
              seatIndex: toIdx,
              seat: db.toSeat,
              messageIds: db.messageIds,
              baseAlpha,
              isGroundedSocket: true,
              ringKind: 1,
            },
          );
        }
      } else if (b.kind === "broadcast") {
        const bb: CommBroadcastBundle = b;
        const fromIdx = seatTex.indexOf(bb.fromSeat);
        if (fromIdx < 0 || !seatTex.readHeadInto(fromIdx, _tmpA)) continue;

        const ay = Math.max(MIN_HEAD_Y, _tmpA.y);
        const senderCol = bb.byPolicy
          ? COLOR_DIRECT_POLICY
          : seatColorBySeat?.get(bb.fromSeat) ?? COLOR_BROADCAST_FALLBACK;

        // HERO: HUGE bold expanding 1.2s horizontal voice ring around speaker's head/disc!
        // Always outside the speaker's disc (`minWorldRadius = 15.0`, `88px` screen radius) so it NEVER hides under the avatar!
        pushRing(
          _tmpA.x,
          ay * 0.55,
          _tmpA.z,
          15.0,
          0,
          88.0,
          bb.byPolicy ? 1 : 0,
          senderCol,
          baseAlpha,
          {
            bundleKey: bb.key,
            seatIndex: fromIdx,
            seat: bb.fromSeat,
            messageIds: [bb.msgId],
            baseAlpha,
            isGroundedSocket: false,
            ringKind: 0,
          },
        );

        // Secondary thin dashed rays (`1.6px`, `52%` alpha) to ONLY recorded recipients + bold recipient contact rings!
        const sealCode = bb.byPolicy ? 1 : 0;
        for (let r = 0; r < bb.recipients.length; r++) {
          const rec = bb.recipients[r]!;
          const toIdx = seatTex.indexOf(rec.seat);
          if (toIdx < 0 || !seatTex.readHeadInto(toIdx, _tmpB)) continue;
          const by = Math.max(MIN_HEAD_Y, _tmpB.y);
          const dist = Math.hypot(_tmpB.x - _tmpA.x, _tmpB.z - _tmpA.z);
          const lift = computeCatenaryLift(dist) * 1.05;
          const isFailed = rec.status === "failed";
          const isQueued = rec.status === "queued";
          const recipientCol = seatColorBySeat?.get(rec.seat) ?? senderCol;
          const rayColA = isFailed ? COLOR_DIRECT_FAILED : senderCol;
          const rayColB = isFailed ? COLOR_DIRECT_FAILED : recipientCol;
          const uMax = isFailed ? 0.72 : 1.0;

          // Crisp countable dashed broadcast ray (2.2px, 78% opacity, bold dark slate contrast in grayscale!)
          pushRibbon(
            _tmpA.x,
            ay,
            _tmpA.z,
            _tmpB.x,
            by,
            _tmpB.z,
            lift,
            DIRECT_SAG_RATIO * 0.5,
            bb.touchesFocus ? 2.8 : 2.25,
            isFailed ? 3 : 1,
            uMax,
            rayColA,
            rayColB,
            (phaseOffset + r * 0.04) % 1,
            baseAlpha * 0.82,
            {
              bundleKey: bb.key,
              kind: "broadcast",
              fromSeat: bb.fromSeat,
              toSeat: rec.seat,
              fromIndex: fromIdx,
              toIndex: toIdx,
              messageIds: [bb.msgId],
              byPolicy: bb.byPolicy,
              status: rec.status,
              uMax,
              lift,
              sagRatio: DIRECT_SAG_RATIO * 0.5,
              baseAlpha: baseAlpha * 0.82,
            },
          );

          // Bold recipient contact flash ring lighting up ONLY the recorded broadcast recipients!
          if (!isFailed) {
            pushRing(
              _tmpB.x,
              0.44,
              _tmpB.z,
              6.2,
              2,
              36.0,
              bb.byPolicy ? 1 : 0,
              senderCol,
              baseAlpha * 0.96,
              {
                bundleKey: bb.key,
                seatIndex: toIdx,
                seat: rec.seat,
                messageIds: [bb.msgId],
                baseAlpha: baseAlpha * 0.96,
                isGroundedSocket: true,
                ringKind: 2,
              },
            );
          }

          // Queued broadcast recipients park 1 hollow dashed envelope neatly ON their disc edge (capped <= 5 per disc)
          if (isQueued || isFailed) {
            const envMode = isFailed ? 2 : 1;
            const slot = envMode === 1 ? nextQueuedStackSlot(rec.seat) : 0;
            if (slot >= 0) {
              pushEnvelope(
                _tmpA.x,
                ay,
                _tmpA.z,
                _tmpB.x,
                by,
                _tmpB.z,
                lift,
                DIRECT_SAG_RATIO * 0.5,
                18.0,
                sealCode,
                envMode,
                slot,
                rayColA,
                baseAlpha * 0.94,
                {
                  bundleKey: bb.key,
                  fromIndex: fromIdx,
                  toIndex: toIdx,
                  messageIds: [bb.msgId],
                  fromSeat: bb.fromSeat,
                  toSeat: rec.seat,
                  baseAlpha: baseAlpha * 0.94,
                  mode: envMode,
                  stackIndex: slot,
                },
              );
            }
          }
        }
      } else {
        // Board post: upright engraved stele beside author + fine radial reader threads
        const bp: CommBoardBundle = b;
        const authorIdx = seatTex.indexOf(bp.seat);
        if (authorIdx < 0 || !seatTex.readHeadInto(authorIdx, _tmpA)) continue;

        const steleOffsetX = 2.8;
        const steleOffsetZ = -1.6;
        const steleX = _tmpA.x + steleOffsetX;
        const steleY = 0.14;
        const steleZ = _tmpA.z + steleOffsetZ;
        const steleCol = bp.updatedToday
          ? COLOR_BOARD_UPDATED
          : seatColorBySeat?.get(bp.seat) ?? COLOR_BOARD_STELE;

        pushStele(
          steleX,
          steleY,
          steleZ,
          bp.updatedToday ? 1.25 : 1.0,
          bp.updatedToday ? 1 : 0,
          bp.readers.length,
          (authorIdx * 0.73) % (Math.PI * 2),
          steleCol,
          baseAlpha,
          {
            bundleKey: bp.key,
            seatIndex: authorIdx,
            seat: bp.seat,
            offsetX: steleOffsetX,
            offsetZ: steleOffsetZ,
            baseAlpha,
          },
        );

        const steleTopY = steleY + 2.4;
        for (let r = 0; r < bp.readers.length; r++) {
          const readerSeat = bp.readers[r]!;
          const readerIdx = seatTex.indexOf(readerSeat);
          if (readerIdx < 0 || !seatTex.readHeadInto(readerIdx, _tmpB)) continue;
          const by = Math.max(MIN_HEAD_Y, _tmpB.y);
          const dist = Math.hypot(_tmpB.x - steleX, _tmpB.z - steleZ);
          const lift = computeCatenaryLift(dist) * 0.78;
          const readerCol = seatColorBySeat?.get(readerSeat) ?? steleCol;
          pushRibbon(
            steleX,
            steleTopY,
            steleZ,
            _tmpB.x,
            by,
            _tmpB.z,
            lift,
            DIRECT_SAG_RATIO * 0.4,
            bp.touchesFocus ? 2.4 : 1.8,
            2,
            1.0,
            steleCol,
            readerCol,
            (phaseOffset + r * 0.07) % 1,
            baseAlpha * 0.68,
            {
              bundleKey: bp.key,
              kind: "board",
              fromSeat: bp.seat,
              toSeat: readerSeat,
              fromIndex: authorIdx,
              toIndex: readerIdx,
              messageIds: [],
              byPolicy: false,
              isBoardReader: true,
              steleOffsetX,
              steleOffsetZ,
              uMax: 1.0,
              lift,
              sagRatio: DIRECT_SAG_RATIO * 0.4,
              baseAlpha: baseAlpha * 0.68,
            },
          );
        }
      }
    }

    // Confirmed delivery bursts for any recipient not already covered by a capped bundle
    for (let i = 0; i < network.deliveryBursts.length; i++) {
      const burst = network.deliveryBursts[i]!;
      const alreadyHas = ringSlots.some(
        (s) => s.seat === burst.toSeat && s.messageIds.includes(burst.msgId),
      );
      if (alreadyHas) continue;
      const toIdx = seatTex.indexOf(burst.toSeat);
      if (toIdx < 0 || !seatTex.readHeadInto(toIdx, _tmpB)) continue;
      const touchesFocus =
        network.focusedSeat === null ||
        burst.toSeat === network.focusedSeat ||
        burst.fromSeat === network.focusedSeat;
      const alpha = touchesFocus ? 0.96 : 0.32;
      pushRing(
        _tmpB.x,
        0.35,
        _tmpB.z,
        6.4,
        1,
        38.0,
        burst.byPolicy ? 1 : 0,
        COLOR_SUNRISE_BURST,
        alpha,
        {
          bundleKey: `burst|${burst.msgId}|${burst.toSeat}`,
          seatIndex: toIdx,
          seat: burst.toSeat,
          messageIds: [burst.msgId],
          baseAlpha: alpha,
          isGroundedSocket: true,
          ringKind: 1,
        },
      );
    }

    ribbonMesh.count = rCount;
    ribbonMesh.visible = rCount > 0;
    ribbonEndAAttr.needsUpdate = true;
    ribbonEndBAttr.needsUpdate = true;
    ribbonStyleAttr.needsUpdate = true;
    ribbonColorAAttr.needsUpdate = true;
    ribbonColorBAttr.needsUpdate = true;

    envelopeMesh.count = eCount;
    envelopeMesh.visible = eCount > 0;
    envAAttr.needsUpdate = true;
    envBAttr.needsUpdate = true;
    envMetaAttr.needsUpdate = true;
    envColorAttr.needsUpdate = true;

    voiceRingMesh.count = vCount;
    voiceRingMesh.visible = vCount > 0;
    ringCenterAttr.needsUpdate = true;
    ringMetaAttr.needsUpdate = true;
    ringColorAttr.needsUpdate = true;

    steleMesh.count = sCount;
    steleMesh.visible = sCount > 0;
    stelePosAttr.needsUpdate = true;
    steleMetaAttr.needsUpdate = true;
    steleColorAttr.needsUpdate = true;

    if (highlightMessageId !== null || highlightBundleKey !== null || highlightSeat !== null) {
      applyHighlightAlphas();
    }
  }

  function update(
    tSec: number,
    seatTex: SeatTextureStore,
    loopDurSec: number = DEFAULT_DAY_LOOP_DURATION_SEC,
    viewportHeightPx?: number,
  ): void {
    const phase = dayLoopPhase01(tSec, loopDurSec);
    const voicePhase = dayLoopPhase01(tSec, VOICE_RING_PERIOD_SEC);
    const burstPhase = dayLoopPhase01(tSec, DELIVERY_BURST_PERIOD_SEC);
    ribbonMat.uniforms.uDayLoopPhase!.value = phase;
    ribbonMat.uniforms.uVoiceRingPhase!.value = voicePhase;
    envMat.uniforms.uDayLoopPhase!.value = phase;
    envMat.uniforms.uBurstPhase!.value = burstPhase;
    ringMat.uniforms.uDayLoopPhase!.value = phase;
    ringMat.uniforms.uVoiceRingPhase!.value = voicePhase;
    ringMat.uniforms.uBurstPhase!.value = burstPhase;
    steleMat.uniforms.uDayLoopPhase!.value = phase;

    if (viewportHeightPx !== undefined && Number.isFinite(viewportHeightPx) && viewportHeightPx > 120) {
      ribbonMat.uniforms.uViewportHeight!.value = viewportHeightPx;
      envMat.uniforms.uViewportHeight!.value = viewportHeightPx;
      ringMat.uniforms.uViewportHeight!.value = viewportHeightPx;
    }

    if (flowOpacity <= 0.004) return;

    let ribbonDirty = false;
    for (let i = 0; i < ribbonSlots.length; i++) {
      const slot = ribbonSlots[i]!;
      const o = i * 4;
      if (seatTex.readHeadInto(slot.fromIndex, _tmpA) && seatTex.readHeadInto(slot.toIndex, _tmpB)) {
        const ax = slot.isBoardReader ? _tmpA.x + (slot.steleOffsetX ?? 2.8) : _tmpA.x;
        const ay = slot.isBoardReader ? 2.54 : Math.max(MIN_HEAD_Y, _tmpA.y);
        const az = slot.isBoardReader ? _tmpA.z + (slot.steleOffsetZ ?? -1.6) : _tmpA.z;
        const by = Math.max(MIN_HEAD_Y, _tmpB.y);
        if (
          ribbonEndAData[o] !== ax ||
          ribbonEndAData[o + 1] !== ay ||
          ribbonEndAData[o + 2] !== az ||
          ribbonEndBData[o] !== _tmpB.x ||
          ribbonEndBData[o + 1] !== by ||
          ribbonEndBData[o + 2] !== _tmpB.z
        ) {
          ribbonEndAData[o] = ax;
          ribbonEndAData[o + 1] = ay;
          ribbonEndAData[o + 2] = az;
          ribbonEndBData[o] = _tmpB.x;
          ribbonEndBData[o + 1] = by;
          ribbonEndBData[o + 2] = _tmpB.z;
          ribbonDirty = true;
        }
      }
    }
    if (ribbonDirty) {
      ribbonEndAAttr.needsUpdate = true;
      ribbonEndBAttr.needsUpdate = true;
    }

    let envDirty = false;
    for (let i = 0; i < envelopeSlots.length; i++) {
      const slot = envelopeSlots[i]!;
      const o = i * 4;
      if (seatTex.readHeadInto(slot.fromIndex, _tmpA) && seatTex.readHeadInto(slot.toIndex, _tmpB)) {
        const ay = Math.max(MIN_HEAD_Y, _tmpA.y);
        const by = Math.max(MIN_HEAD_Y, _tmpB.y);
        if (
          envAData[o] !== _tmpA.x ||
          envAData[o + 1] !== ay ||
          envAData[o + 2] !== _tmpA.z ||
          envBData[o] !== _tmpB.x ||
          envBData[o + 1] !== by ||
          envBData[o + 2] !== _tmpB.z
        ) {
          envAData[o] = _tmpA.x;
          envAData[o + 1] = ay;
          envAData[o + 2] = _tmpA.z;
          envBData[o] = _tmpB.x;
          envBData[o + 1] = by;
          envBData[o + 2] = _tmpB.z;
          envDirty = true;
        }
      }
    }
    if (envDirty) {
      envAAttr.needsUpdate = true;
      envBAttr.needsUpdate = true;
    }

    let ringDirty = false;
    for (let i = 0; i < ringSlots.length; i++) {
      const slot = ringSlots[i]!;
      const o = i * 4;
      if (seatTex.readHeadInto(slot.seatIndex, _tmpA)) {
        const ry = slot.isGroundedSocket ? 0.40 : Math.max(MIN_HEAD_Y, _tmpA.y) * 0.55;
        if (
          ringCenterData[o] !== _tmpA.x ||
          ringCenterData[o + 1] !== ry ||
          ringCenterData[o + 2] !== _tmpA.z
        ) {
          ringCenterData[o] = _tmpA.x;
          ringCenterData[o + 1] = ry;
          ringCenterData[o + 2] = _tmpA.z;
          ringDirty = true;
        }
      }
    }
    if (ringDirty) ringCenterAttr.needsUpdate = true;

    let steleDirty = false;
    for (let i = 0; i < steleSlots.length; i++) {
      const slot = steleSlots[i]!;
      const o = i * 4;
      if (seatTex.readHeadInto(slot.seatIndex, _tmpA)) {
        const sx = _tmpA.x + slot.offsetX;
        const sy = 0.14;
        const sz = _tmpA.z + slot.offsetZ;
        if (stelePosData[o] !== sx || stelePosData[o + 1] !== sy || stelePosData[o + 2] !== sz) {
          stelePosData[o] = sx;
          stelePosData[o + 1] = sy;
          stelePosData[o + 2] = sz;
          steleDirty = true;
        }
      }
    }
    if (steleDirty) stelePosAttr.needsUpdate = true;
  }

  function setFlowOpacity(opacity01: number): void {
    const clamped = Number.isFinite(opacity01) ? Math.max(0, Math.min(1, opacity01)) : 0;
    flowOpacity = clamped;
    ribbonMat.uniforms.uFlowOpacity!.value = clamped;
    envMat.uniforms.uFlowOpacity!.value = clamped;
    ringMat.uniforms.uFlowOpacity!.value = clamped;
    steleMat.uniforms.uFlowOpacity!.value = clamped;
    group.visible = clamped > 0.004;
  }

  function setStageProminence(prominence01: number): void {
    const clamped = Number.isFinite(prominence01) ? Math.max(0, Math.min(1, prominence01)) : 0;
    ribbonMat.uniforms.uStageProminence!.value = clamped;
    envMat.uniforms.uStageProminence!.value = clamped;
    ringMat.uniforms.uStageProminence!.value = clamped;
    steleMat.uniforms.uStageProminence!.value = clamped;
  }

  function setHighlight(
    opts: { messageId?: string | null; bundleKey?: string | null; seat?: string | null } | null,
  ): void {
    const nextMsg = opts?.messageId ?? null;
    const nextKey = opts?.bundleKey ?? null;
    const nextSeat = opts?.seat ?? null;
    if (
      nextMsg === highlightMessageId &&
      nextKey === highlightBundleKey &&
      nextSeat === highlightSeat
    ) {
      return;
    }
    highlightMessageId = nextMsg;
    highlightBundleKey = nextKey;
    highlightSeat = nextSeat;
    applyHighlightAlphas();
  }

  function pickRibbon(ray: Ray): MessageRibbonPickInfo | null {
    if (!group.visible || ribbonSlots.length === 0) return null;
    let bestSlot: RibbonSlotMeta | null = null;
    let bestScore = Infinity;
    let bestMidX = 0;
    let bestMidY = 0;
    let bestMidZ = 0;

    const SAMPLES = 8;
    for (let i = 0; i < ribbonSlots.length; i++) {
      const slot = ribbonSlots[i]!;
      const o = i * 4;
      const ax = ribbonEndAData[o]!;
      const ay = ribbonEndAData[o + 1]!;
      const az = ribbonEndAData[o + 2]!;
      const lift = ribbonEndAData[o + 3]!;
      const bx = ribbonEndBData[o]!;
      const by = ribbonEndBData[o + 1]!;
      const bz = ribbonEndBData[o + 2]!;
      const sag = ribbonEndBData[o + 3]!;

      evaluateCatenaryPoint(ax, ay, az, bx, by, bz, lift, sag, 0, _tmpA);
      _pickP0.set(_tmpA.x, _tmpA.y, _tmpA.z);

      for (let s = 1; s <= SAMPLES; s++) {
        const u = (s / SAMPLES) * slot.uMax;
        evaluateCatenaryPoint(ax, ay, az, bx, by, bz, lift, sag, u, _tmpB);
        _pickP1.set(_tmpB.x, _tmpB.y, _tmpB.z);
        const dSq = ray.distanceSqToSegment(_pickP0, _pickP1, _pickRayPt, _pickSegPt);
        const camDist = _pickRayPt.distanceTo(ray.origin);
        const tol = Math.max(1.4, 0.9 + camDist * 0.012);
        const tolSq = tol * tol;
        if (dSq <= tolSq) {
          const score = dSq / tolSq;
          if (score < bestScore) {
            bestScore = score;
            bestSlot = slot;
            evaluateCatenaryPoint(ax, ay, az, bx, by, bz, lift, sag, 0.5 * slot.uMax, _tmpA);
            bestMidX = _tmpA.x;
            bestMidY = _tmpA.y;
            bestMidZ = _tmpA.z;
          }
        }
        _pickP0.copy(_pickP1);
      }
    }

    if (!bestSlot) return null;
    return {
      bundleKey: bestSlot.bundleKey,
      kind: bestSlot.kind,
      fromSeat: bestSlot.fromSeat,
      toSeat: bestSlot.toSeat,
      messageIds: bestSlot.messageIds,
      byPolicy: bestSlot.byPolicy,
      status: bestSlot.status,
      worldAnchor: { x: bestMidX, y: bestMidY, z: bestMidZ },
    };
  }

  function getStats(): MessageRibbonsStats {
    let activeDraws = 0;
    if (group.visible) {
      if (ribbonMesh.visible && ribbonMesh.count > 0) activeDraws++;
      if (envelopeMesh.visible && envelopeMesh.count > 0) activeDraws++;
      if (voiceRingMesh.visible && voiceRingMesh.count > 0) activeDraws++;
      if (steleMesh.visible && steleMesh.count > 0) activeDraws++;
    }
    return {
      drawCalls: activeDraws,
      ribbonCount: ribbonMesh.count,
      envelopeCount: envelopeMesh.count,
      voiceRingCount: voiceRingMesh.count,
      steleCount: steleMesh.count,
      opacity: flowOpacity,
    };
  }

  function dispose(): void {
    ribbonGeo.dispose();
    ribbonMat.dispose();
    envGeo.dispose();
    envMat.dispose();
    ringGeo.dispose();
    ringMat.dispose();
    steleGeo.dispose();
    steleMat.dispose();
  }

  return {
    group,
    syncFromNetwork,
    update,
    setFlowOpacity,
    setStageProminence,
    setHighlight,
    pickRibbon,
    getStats,
    dispose,
  };
}
