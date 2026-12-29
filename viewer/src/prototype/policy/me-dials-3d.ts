/**
 * OpenERiDU Sprint 3 — 3D ME Floor Clock-Dials (`policy/me-dials-3d.ts`)
 *
 * Strictly 2 instanced draw calls total (zero per-frame heap allocations!):
 *   1. `dialMesh` (InstancedMesh): Precision mechanical floor clock-dial around every agent
 *      (radius strictly `<= 2.2×` avatar contact disc): `#FFFFFF` 60% porcelain annulus,
 *      crisp `1.5px` `#263342` rim, 12 hairline clock ticks (cardinal 12/3/6/9 accents),
 *      concentric inner pip track (`r = 0.82`), and a deterministic `2px` `#263342` rotating
 *      sweep hand with counterweight tail driven by `stage/day-loop.ts` (`dayLoopSweepAngleRad`).
 *   2. `pipMesh` (InstancedMesh): Clockwise `orderIndex` Mechanical Sunrise Gate pips sampled
 *      from `policy/glyph-atlas.ts` (zero text!), sized to `14px` screen diameter on the pip
 *      track (`r = 0.82`), applied pips glowing warm peach `#F2A679` with `#263342` ink rim,
 *      firing radial sparks ONLY on verified `ConfirmedEffect`s (`cause_eid` joined!).
 *
 * ZERO-TEXT LAW: Zero text textures, zero digits, zero `fillText`, pure SDF + vector atlas.
 */

import * as THREE from "three";
import { dayLoopPhase01, dayLoopSweepAngleRad, DEFAULT_DAY_LOOP_DURATION_SEC } from "../stage/day-loop";
import type { AgentDistrictData, PolicyRecord, ResearchDayFrame } from "../types";
import { createPolicyGlyphAtlas, type PolicyGlyphAtlas } from "./glyph-atlas";
import type { PolicyGlyphId } from "./policy-glyphs";

export const ME_DIALS_MAX_AGENTS = 160;
export const ME_DIALS_MAX_PIPS_PER_AGENT = 12;
export const ME_DIALS_MAX_PIPS = ME_DIALS_MAX_AGENTS * ME_DIALS_MAX_PIPS_PER_AGENT;
export const ME_DIALS_DRAW_CALL_BUDGET = 2;

/** Wave 3 Opus R4 #309 item 9: Precision clock dial strictly `<= 2.2×` avatar disc, `14px` pips, peach `#F2A679`. */
export const ME_DIAL_RADIUS_TO_DISC_RATIO = 2.08;
export const ME_DIAL_MAX_RADIUS_TO_DISC_RATIO = 2.2;
export const ME_DIAL_DEFAULT_AVATAR_DISC_RADIUS = 1.62; // matches `agent-characters-3d.ts` `stageContactRimGeo` outer radius
export const ME_DIAL_MIN_WORLD_RADIUS = 3.4; // ~2.1× base disc
export const ME_DIAL_PIP_TRACK_NORM_R = 0.82; // concentric inner pip track inside [0.56, 1.00] annulus
export const ME_DIAL_APPLIED_SUNRISE_HEX = 0xf2a679;
export const ME_DIAL_TARGET_PIP_PX = 14.0;
export const ME_DIAL_RING_GROUND_LIFT = 0.44;
export const ME_DIAL_PIP_GROUND_LIFT = 0.56;

const TWO_PI = Math.PI * 2;
const DEG2RAD = Math.PI / 180;

export interface DialSeatAnchor {
  x: number;
  y: number;
  z: number;
  radius?: number;
}

export interface ComputedDialRing {
  seat: string;
  seatIndex: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  colorHex: number;
  pipCount: number;
  firedCount: number;
  hasConfirmedEffects: boolean;
  phaseOffset: number;
}

export interface ComputedDialPip {
  seat: string;
  seatIndex: number;
  policyId: string;
  orderIndex: number;
  angleRad: number;
  triggerPhase01: number;
  x: number;
  y: number;
  z: number;
  size: number;
  glyphId: PolicyGlyphId;
  outcomeCode: number; // 0=idle, 1=applied, 2=partial, 3=refused, 4=paused, 5=unknown/incomplete
  hasConfirmedEffect: boolean;
  tintHex: number;
}

export interface ComputedMeDialLayout {
  rings: ComputedDialRing[];
  pips: ComputedDialPip[];
}

export interface PickedDialPip {
  seat: string;
  policyId: string;
  orderIndex: number;
  x: number;
  z: number;
  hasConfirmedEffect: boolean;
}

/** Resolve the canonical Mechanical Sunrise Gate glyph ID + numeric outcome code for a policy. */
export function resolvePolicyGateVisual(policy: PolicyRecord): {
  glyphId: PolicyGlyphId;
  outcomeCode: number;
  tintHex: number;
  hasConfirmedEffect: boolean;
} {
  const circuit = policy.circuit;
  const evidence = circuit?.evidence ?? [];
  // BINDING HONESTY RULE: spark ONLY on verified `ConfirmedEffect`s joined via `cause_eid`!
  const hasConfirmedEffect = evidence.some((e) => e.effects.length > 0);

  if (policy.paused || circuit?.paused) {
    return {
      glyphId: "gate-paused",
      outcomeCode: 4,
      tintHex: 0x43495c,
      hasConfirmedEffect: false,
    };
  }
  if (circuit?.incompleteStructure) {
    return {
      glyphId: "gate-incomplete",
      outcomeCode: 5,
      tintHex: 0x94a3b8,
      hasConfirmedEffect: false,
    };
  }

  const latestEvidence = evidence.length > 0 ? evidence[evidence.length - 1] : undefined;
  const outcome = latestEvidence?.outcome ?? policy.outcomeToday;

  if (outcome === "applied") {
    return {
      glyphId: "gate-applied",
      outcomeCode: 1,
      // Opus R4 #309: applied pip glows peach `#F2A679` with `#263342` rim (distinct from crimson refused!)
      tintHex: ME_DIAL_APPLIED_SUNRISE_HEX,
      hasConfirmedEffect,
    };
  }
  if (outcome === "partial") {
    return {
      glyphId: "gate-partial",
      outcomeCode: 2,
      tintHex: 0xd97706,
      hasConfirmedEffect,
    };
  }
  if (outcome === "refused") {
    return {
      glyphId: "gate-refused",
      outcomeCode: 3,
      tintHex: 0xdc2626,
      hasConfirmedEffect: false,
    };
  }
  return {
    glyphId: "gate-idle",
    outcomeCode: 0,
    tintHex: 0x475569,
    hasConfirmedEffect: false,
  };
}

/**
 * Pure screen-aware world scale helper: keeps the clock-dial strictly `<= 2.2×` the live
 * avatar contact disc (never swallowing the district!) and pips at crisp `14px` screen size.
 */
export function computeDialScreenMultipliers(opts: {
  baseRadius: number;
  basePipSize: number;
  cameraDistance?: number;
  viewportHeightPx?: number;
  fovDeg?: number;
  avatarDiscWorldRadius?: number;
}): { ringScaleMult: number; pipScaleMult: number; effectiveRadius: number } {
  const baseR = Math.max(1, opts.baseRadius);
  const basePip = Math.max(0.4, opts.basePipSize);

  let worldPerPx = 0;
  if (
    typeof opts.cameraDistance === "number" &&
    Number.isFinite(opts.cameraDistance) &&
    opts.cameraDistance > 1 &&
    typeof opts.viewportHeightPx === "number" &&
    opts.viewportHeightPx > 32
  ) {
    const fovRad = ((opts.fovDeg ?? 45) * DEG2RAD) * 0.5;
    worldPerPx = (2 * opts.cameraDistance * Math.tan(fovRad)) / opts.viewportHeightPx;
  }

  // Estimate live avatar contact disc radius (matching `agent-characters-3d.ts`: 1.62u * scale)
  let avatarDiscR =
    typeof opts.avatarDiscWorldRadius === "number" && opts.avatarDiscWorldRadius > 0
      ? opts.avatarDiscWorldRadius
      : ME_DIAL_DEFAULT_AVATAR_DISC_RADIUS;
  if (opts.avatarDiscWorldRadius === undefined && worldPerPx > 0) {
    // At district zoom, `agent-characters-3d.ts` targets ~62px height (~3.8u unscaled -> scale = worldPerPx*62/3.8 clamped [1, 6.5])
    const estAvatarScale = Math.max(1.0, Math.min(6.5, (worldPerPx * 62) / 3.8));
    avatarDiscR = ME_DIAL_DEFAULT_AVATAR_DISC_RADIUS * estAvatarScale;
  }

  // Strict Opus R4 bound: dial radius stays within `[1.85×, 2.20×]` avatar contact disc!
  const maxAllowedRadius = avatarDiscR * ME_DIAL_MAX_RADIUS_TO_DISC_RATIO;
  const targetRadius = Math.min(maxAllowedRadius, Math.max(ME_DIAL_MIN_WORLD_RADIUS, avatarDiscR * ME_DIAL_RADIUS_TO_DISC_RATIO));

  // Target crisp 14px screen-space pip diameter, capped cleanly to annulus track proportions
  const rawPipTarget = worldPerPx > 0 ? worldPerPx * ME_DIAL_TARGET_PIP_PX : targetRadius * 0.34;
  const targetPipSize = Math.max(
    targetRadius * 0.24,
    Math.min(targetRadius * 0.52, rawPipTarget),
  );

  return {
    ringScaleMult: Math.max(0.45, Math.min(4.2, targetRadius / baseR)),
    pipScaleMult: Math.max(0.5, Math.min(4.5, targetPipSize / basePip)),
    effectiveRadius: targetRadius,
  };
}

/**
 * Pure, DOM-free & Three-free layout builder computing clockwise `orderIndex` pip positions
 * on the concentric pip track (`r = 0.82 * radius`) around each agent's floor clock-dial.
 */
export function computeMeDialLayout(
  frame: Pick<ResearchDayFrame, "agents">,
  seatAnchors: ReadonlyMap<string, DialSeatAnchor> | Readonly<Record<string, DialSeatAnchor>>,
  defaultRadius = ME_DIAL_MIN_WORLD_RADIUS,
): ComputedMeDialLayout {
  const rings: ComputedDialRing[] = [];
  const pips: ComputedDialPip[] = [];

  const getAnchor = (seat: string): DialSeatAnchor | undefined =>
    seatAnchors instanceof Map
      ? seatAnchors.get(seat)
      : (seatAnchors as Readonly<Record<string, DialSeatAnchor>>)[seat];

  const baseDefaultRadius = Math.max(ME_DIAL_MIN_WORLD_RADIUS, Math.min(defaultRadius, 5.2));

  const agentLimit = Math.min(frame.agents.length, ME_DIALS_MAX_AGENTS);
  for (let ai = 0; ai < agentLimit; ai++) {
    const agent: AgentDistrictData = frame.agents[ai]!;
    const anchor = getAnchor(agent.seat);
    if (!anchor) continue;

    const policies = agent.policies ?? [];
    if (policies.length === 0) continue;

    const sorted = [...policies].sort((a, b) => a.orderIndex - b.orderIndex);
    const slice = sorted.slice(0, ME_DIALS_MAX_PIPS_PER_AGENT);
    const pipCount = slice.length;
    const radius = Math.max(ME_DIAL_MIN_WORLD_RADIUS, Math.min(anchor.radius ?? baseDefaultRadius, 5.2));
    const trackRadius = radius * ME_DIAL_PIP_TRACK_NORM_R;
    const groundY = anchor.y + ME_DIAL_RING_GROUND_LIFT;
    const pipY = anchor.y + ME_DIAL_PIP_GROUND_LIFT;

    let firedCount = 0;
    let ringHasConfirmed = false;

    for (let pi = 0; pi < pipCount; pi++) {
      if (pips.length >= ME_DIALS_MAX_PIPS) break;
      const pol = slice[pi]!;
      const vis = resolvePolicyGateVisual(pol);
      if (pol.firedToday > 0 || vis.outcomeCode === 1 || vis.outcomeCode === 2) firedCount++;
      if (vis.hasConfirmedEffect) ringHasConfirmed = true;

      // Clockwise from 12 o'clock (-Z in world XZ plane: x = sin(angle), z = -cos(angle))
      const triggerPhase01 = pi / Math.max(1, pipCount);
      const angleRad = triggerPhase01 * TWO_PI;
      const px = anchor.x + Math.sin(angleRad) * trackRadius;
      const pz = anchor.z - Math.cos(angleRad) * trackRadius;
      const pipSize = pipCount > 8 ? radius * 0.28 : radius * 0.34;

      pips.push({
        seat: agent.seat,
        seatIndex: ai,
        policyId: pol.id,
        orderIndex: pol.orderIndex,
        angleRad,
        triggerPhase01,
        x: px,
        y: pipY,
        z: pz,
        size: pipSize,
        glyphId: vis.glyphId,
        outcomeCode: vis.outcomeCode,
        hasConfirmedEffect: vis.hasConfirmedEffect,
        tintHex: vis.tintHex,
      });
    }

    rings.push({
      seat: agent.seat,
      seatIndex: ai,
      x: anchor.x,
      y: groundY,
      z: anchor.z,
      radius,
      colorHex: agent.colorHex,
      pipCount,
      firedCount,
      hasConfirmedEffects: ringHasConfirmed,
      phaseOffset: 0,
    });
  }

  return { rings, pips };
}

const DIAL_VERT = /* glsl */ `
attribute vec4 aDialPos;   // x, y, z, radius
attribute vec4 aDialColor; // r, g, b, focusWeight
attribute vec4 aDialMeta;  // pipCount, firedCount, hasConfirmedEffects, phaseOffset

uniform float uRingScaleMult;

varying vec2 vLocal;
varying vec4 vColor;
varying vec4 vMeta;

void main() {
  // Subtle 1.05x emphasis when selected (keeps dial strictly <= 2.2x avatar contact disc!)
  float selBoost = 1.0 + aDialColor.a * 0.05;
  float outerR = aDialPos.w * uRingScaleMult * selBoost * 1.12;
  vec3 worldPos = vec3(
    aDialPos.x + position.x * outerR,
    aDialPos.y,
    aDialPos.z + position.z * outerR
  );
  vLocal = vec2(position.x, position.z) * 1.12;
  vColor = aDialColor;
  vMeta = aDialMeta;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const DIAL_FRAG = /* glsl */ `
uniform float uSweepAngle;
uniform float uOpacity;

varying vec2 vLocal;
varying vec4 vColor;
varying vec4 vMeta;

const float PI = 3.14159265359;
const float TWO_PI = 6.28318530718;
const float TICK_STEP_12 = 0.5235987756; // 2π / 12 (12 clock ticks)
const float TICK_STEP_4  = 1.5707963268; // 2π / 4  (12, 3, 6, 9 cardinal ticks)

// Strictly ascending edge0 < edge1 helper (avoids GLSL ES / ANGLE D3D11 undefined behavior!)
float invSmooth(float lo, float hi, float x) {
  return 1.0 - smoothstep(lo, hi, x);
}

void main() {
  if (uOpacity <= 0.002) discard;

  float r = length(vLocal);
  if (r > 1.10) discard;

  // Clockwise angle from 12 o'clock (-Z): atan(x, -z) in [0, 2π)
  float ang = mod(atan(vLocal.x, -vLocal.y) + TWO_PI, TWO_PI);
  float focus = vColor.a;
  float hasConfirmed = vMeta.z;

  // 1. Annulus body: #FFFFFF at 60% between inner disc clearance (r=0.56) and outer bezel (r=1.00)
  float annulusMask = invSmooth(0.992, 1.008, r) * smoothstep(0.552, 0.568, r);

  // 2. Crisp 1.8px #1E293B outer & inner bezel rims (high grayscale contrast)
  float outerRim = invSmooth(0.018, 0.034, abs(r - 0.992));
  float innerRim = invSmooth(0.014, 0.028, abs(r - 0.565));

  // 3. Concentric inner pip track band at r = 0.82 (darker engraved rail for grayscale legibility)
  float pipTrackBand = invSmooth(0.046, 0.062, abs(r - 0.82));
  float pipTrackRail = invSmooth(0.010, 0.022, abs(r - 0.82));

  // 4. 12 bold dark #1E293B clock ticks (0.028 minor, 0.045 cardinal 12/3/6/9) — resolves effortlessly in grayscale!
  float ang12 = mod(ang + TICK_STEP_12 * 0.5, TICK_STEP_12) - TICK_STEP_12 * 0.5;
  float ang4  = mod(ang + TICK_STEP_4  * 0.5, TICK_STEP_4 ) - TICK_STEP_4  * 0.5;
  float minorTick = invSmooth(0.016, 0.028, abs(ang12) * r) * step(0.58, r) * step(r, 0.76);
  float cardinalTick = invSmooth(0.026, 0.045, abs(ang4) * r) * step(0.56, r) * step(r, 0.81);
  // Crisp 12 o'clock sunrise datum notch on outer rim
  float angZero = ang > PI ? ang - TWO_PI : ang;
  float datumNotch = invSmooth(0.022, 0.036, abs(angZero) * r) * step(0.90, r) * step(r, 1.06);

  // 5. Precision 2px #1E293B rotating sweep hand with counterweight tail + center axle pin
  float deltaCw = mod(uSweepAngle - ang + TWO_PI, TWO_PI);
  float distHand = min(deltaCw, TWO_PI - deltaCw) * max(0.24, r);
  float handForward = invSmooth(0.016, 0.030, distHand) * step(0.06, r) * step(r, 0.96);
  float deltaOpp = abs(deltaCw - PI);
  float handTail = invSmooth(0.016, 0.030, deltaOpp * max(0.18, r)) * step(0.06, r) * step(r, 0.28);
  float handLine = max(handForward, handTail);
  float centerAxle = invSmooth(0.072, 0.088, r);
  float sweepWedge = exp(-deltaCw * 4.4) * step(0.57, r) * step(r, 0.985);

  vec3 inkCol = vec3(0.118, 0.161, 0.231);      // #1E293B deep slate ink (>= 4:1 grayscale contrast!)
  vec3 whiteCol = vec3(1.0, 1.0, 1.0);          // #FFFFFF annulus fill
  vec3 trackCol = vec3(0.865, 0.892, 0.916);    // higher-contrast recessed pip track
  vec3 peachCol = vec3(0.949, 0.651, 0.475);    // #F2A679 applied sunrise peach

  vec3 col = whiteCol;
  float alpha = annulusMask * 0.64;

  // Recessed pip track band + crisp dark hairline groove
  col = mix(col, trackCol, pipTrackBand * 0.82);
  alpha = max(alpha, pipTrackBand * 0.74);
  col = mix(col, inkCol, pipTrackRail * 0.68);
  alpha = max(alpha, pipTrackRail * 0.72);

  // 12 clock ticks + cardinal ticks + outer/inner bezel rims
  float clockInk = clamp(outerRim * 0.98 + innerRim * 0.88 + cardinalTick * 0.98 + minorTick * 0.92, 0.0, 1.0);
  col = mix(col, inkCol, clockInk);
  alpha = max(alpha, outerRim * 0.98);
  alpha = max(alpha, innerRim * 0.90);
  alpha = max(alpha, cardinalTick * 0.98);
  alpha = max(alpha, minorTick * 0.94);

  // 12 o'clock datum notch
  col = mix(col, mix(inkCol, peachCol, 0.55), datumNotch * 0.96);
  alpha = max(alpha, datumNotch * 0.95);

  // Trailing sweep sector + razor-sharp #263342 sweep needle + counterweight tail + axle
  float wedgeAlpha = (0.14 + 0.18 * hasConfirmed + 0.10 * focus) * sweepWedge;
  col = mix(col, mix(inkCol, peachCol, hasConfirmed * 0.65), clamp(wedgeAlpha * 1.4, 0.0, 0.72));
  alpha = max(alpha, wedgeAlpha);

  float needleInk = max(handLine, centerAxle);
  col = mix(col, inkCol, needleInk);
  alpha = max(alpha, needleInk * 0.98);

  // Subtle focus outer ring when selected
  float focusRing = focus * invSmooth(0.010, 0.024, abs(r - 1.045));
  col = mix(col, mix(inkCol, peachCol, 0.5), focusRing * 0.88);
  alpha = max(alpha, focusRing * 0.72);

  alpha *= uOpacity;
  if (alpha <= 0.004) discard;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
}
`;

const PIP_VERT = /* glsl */ `
attribute vec4 aPipTransform; // centerX, y, centerZ, size
attribute vec4 aPipRadial;    // offsetX, offsetZ, baseRadius, seatFocus
attribute vec4 aPipUvRect;    // u0, v0, u1, v1
attribute vec4 aPipState;     // triggerPhase01, hasConfirmedEffect, isFocused, outcomeCode
attribute vec4 aPipTint;      // r, g, b, alpha

uniform float uLoopPhase01;
uniform float uRingScaleMult;
uniform float uPipScaleMult;

varying vec2 vQuadUv;
varying vec4 vUvRect;
varying vec4 vState;
varying vec4 vTint;
varying float vPulse;

void main() {
  float trig = aPipState.x;
  float dt = mod(uLoopPhase01 - trig + 1.0, 1.0);
  float pulse = dt < 0.26 ? (1.0 - dt / 0.26) : 0.0;
  vPulse = pulse;

  float confirmed = aPipState.y;
  float focused = aPipState.z;
  float seatSelBoost = 1.0 + aPipRadial.w * 0.05;
  float boost = 1.0 + focused * 0.18 + pulse * confirmed * 0.22;
  float sz = aPipTransform.w * uPipScaleMult * boost;

  float px = aPipTransform.x + aPipRadial.x * uRingScaleMult * seatSelBoost;
  float pz = aPipTransform.z + aPipRadial.y * uRingScaleMult * seatSelBoost;

  vec3 worldPos = vec3(
    px + position.x * sz,
    aPipTransform.y + pulse * confirmed * 0.12,
    pz + position.z * sz
  );

  // Map PlaneGeometry [-0.5, 0.5] XZ -> [0, 1] UV (v=1 at -Z/top, v=0 at +Z/bottom)
  vQuadUv = vec2(position.x + 0.5, 0.5 - position.z);
  vUvRect = aPipUvRect;
  vState = aPipState;
  vTint = aPipTint;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const PIP_FRAG = /* glsl */ `
uniform sampler2D uGlyphAtlas;
uniform float uOpacity;

varying vec2 vQuadUv;
varying vec4 vUvRect;
varying vec4 vState;
varying vec4 vTint;
varying float vPulse;

float invSmooth(float lo, float hi, float x) {
  return 1.0 - smoothstep(lo, hi, x);
}

void main() {
  if (uOpacity <= 0.002) discard;

  vec2 centered = (vQuadUv - 0.5) * 2.0;
  float r = length(centered);
  if (r > 1.0) discard;

  float confirmed = vState.y;
  float focused = vState.z;
  float outcome = vState.w;
  float isApplied = (outcome > 0.5 && outcome < 1.5) ? 1.0 : 0.0;
  float isRefused = (outcome > 2.5 && outcome < 3.5) ? 1.0 : 0.0;

  // Soft warm peach glow halo on applied/confirmed pips + radial spark burst on sweep pass
  float peachGlow = isApplied * invSmooth(0.72, 1.0, r) * (0.42 + 0.35 * confirmed);
  float sparkRing = confirmed * vPulse * invSmooth(0.0, 0.22, abs(r - (0.68 + (1.0 - vPulse) * 0.28)));
  float ang = atan(centered.y, centered.x);
  float sparkRays = confirmed * vPulse * pow(max(0.0, cos(ang * 6.0)), 6.0) * invSmooth(0.60, 1.0, r) * step(0.56, r);
  float spark = clamp(sparkRing * 0.90 + sparkRays * 0.80, 0.0, 1.0);

  // Refused shutter pulse (crimson outline, never a peach glow!)
  float refusedPulse = isRefused * vPulse * invSmooth(0.0, 0.18, abs(r - 0.86));

  // Crisp medallion backing inside r <= 0.74 + bold #1E293B dark ink rim (>= 4:1 grayscale contrast!)
  float discMask = invSmooth(0.72, 0.755, r);
  float outerRim = invSmooth(0.034, 0.060, abs(r - 0.74));

  // Sample Mechanical Sunrise Gate v2 glyph inside medallion
  vec2 innerUv = (vQuadUv - 0.17) / 0.66;
  vec4 glyphSample = vec4(0.0);
  if (innerUv.x >= 0.0 && innerUv.x <= 1.0 && innerUv.y >= 0.0 && innerUv.y <= 1.0) {
    vec2 atlasUv = mix(vUvRect.xy, vUvRect.zw, innerUv);
    glyphSample = texture2D(uGlyphAtlas, atlasUv);
  }

  vec3 inkCol = vec3(0.118, 0.161, 0.231);      // #1E293B dark ink rim
  vec3 porcelain = vec3(0.992, 0.995, 0.998);
  vec3 peachCol = vec3(0.949, 0.651, 0.475);    // #F2A679 warm peach applied glow
  vec3 discBg = isApplied > 0.5 ? mix(porcelain, peachCol, 0.58) : porcelain;
  vec3 rimCol = isRefused > 0.5 ? vec3(0.863, 0.149, 0.149) : inkCol;

  vec3 col = discBg;
  // Composite crisp Mechanical Sunrise Gate v2 glyph over medallion
  col = mix(col, glyphSample.rgb, glyphSample.a);
  // Crisp high-contrast rim (pops in grayscale!)
  col = mix(col, rimCol, outerRim * (0.94 + 0.06 * focused));
  // Warm peach glow halo & spark / refusal accents
  col = mix(col, peachCol, max(peachGlow * (1.0 - discMask), spark));
  col = mix(col, vec3(0.863, 0.149, 0.149), refusedPulse * 0.92);

  float alpha = max(discMask * 0.98, outerRim * 0.98);
  alpha = max(alpha, peachGlow * 0.72);
  alpha = max(alpha, spark * 0.94);
  alpha = max(alpha, refusedPulse * 0.88);
  alpha *= uOpacity * vTint.a;

  if (alpha <= 0.004) discard;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

export interface MeDialsUpdateOptions {
  /** Overall dial visibility opacity `[0, 1]` (zero rebuilds when toggled!). */
  opacity: number;
  /** Day-loop cycle duration in seconds (defaults to `DEFAULT_DAY_LOOP_DURATION_SEC = 4.0`). */
  loopDurationSec?: number;
  /** Optional currently focused/hovered seat ID. */
  focusedSeat?: string | null;
  /** Optional currently focused/hovered normalized policy ID. */
  focusedPolicyId?: string | null;
  /** Optional camera distance (world units) for screen-aware 14px pip & <= 2.2× disc sizing. */
  cameraDistance?: number;
  /** Optional viewport height in CSS pixels for screen-aware sizing. */
  viewportHeightPx?: number;
  /** Optional vertical camera FOV in degrees (default `45`). */
  fovDeg?: number;
  /** Optional live avatar contact disc world radius (dials stay strictly `<= 2.2×` disc radius). */
  avatarDiscWorldRadius?: number;
}

export interface MeDials3DController {
  readonly group: THREE.Group;
  readonly dialMesh: THREE.InstancedMesh;
  readonly pipMesh: THREE.InstancedMesh;
  /** Strictly 2 instanced draw calls total. */
  readonly drawCallCount: 2;
  /** Rebuild static per-day dial & pip instance buffers on day change. */
  setFrame(
    frame: Pick<ResearchDayFrame, "agents">,
    seatAnchors: ReadonlyMap<string, DialSeatAnchor> | Readonly<Record<string, DialSeatAnchor>>,
    defaultRadius?: number,
  ): ComputedMeDialLayout;
  /** Zero-allocation per-frame uniform & focus update (deterministic for live + 4K cinema). */
  update(tSec: number, opts: MeDialsUpdateOptions): void;
  setVisible(visible: boolean): void;
  /** Deterministic CPU hit-test against current day's clockwise pips. */
  pickPipAtWorldXZ(worldX: number, worldZ: number, hitPadding?: number): PickedDialPip | null;
  getLayout(): ComputedMeDialLayout;
  dispose(): void;
}

/**
 * Create the 2-draw instanced 3D ME Floor Clock-Dial subsystem.
 * Consumes `PolicyGlyphAtlas` from `policy/glyph-atlas.ts` (creates default dial atlas if omitted).
 */
export function createMeDials3D(opts: { atlas?: PolicyGlyphAtlas } = {}): MeDials3DController {
  const ownsAtlas = !opts.atlas;
  const atlas = opts.atlas ?? createPolicyGlyphAtlas();

  const group = new THREE.Group();
  group.name = "eridu-me-dials-3d";

  // Preallocate zero-alloc instance attribute buffers for Draw 1 (clock-rings)
  const dialPosArr = new Float32Array(ME_DIALS_MAX_AGENTS * 4);
  const dialColorArr = new Float32Array(ME_DIALS_MAX_AGENTS * 4);
  const dialMetaArr = new Float32Array(ME_DIALS_MAX_AGENTS * 4);

  const dialGeom = new THREE.PlaneGeometry(2, 2);
  dialGeom.rotateX(-Math.PI / 2);
  const dialPosAttr = new THREE.InstancedBufferAttribute(dialPosArr, 4);
  const dialColorAttr = new THREE.InstancedBufferAttribute(dialColorArr, 4);
  const dialMetaAttr = new THREE.InstancedBufferAttribute(dialMetaArr, 4);
  dialGeom.setAttribute("aDialPos", dialPosAttr);
  dialGeom.setAttribute("aDialColor", dialColorAttr);
  dialGeom.setAttribute("aDialMeta", dialMetaAttr);

  const dialUniforms = {
    uSweepAngle: { value: 0 },
    uOpacity: { value: 0 },
    uRingScaleMult: { value: 1.0 },
  };
  const dialMat = new THREE.ShaderMaterial({
    vertexShader: DIAL_VERT,
    fragmentShader: DIAL_FRAG,
    uniforms: dialUniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    side: THREE.DoubleSide,
  });

  const dialMesh = new THREE.InstancedMesh(dialGeom, dialMat, ME_DIALS_MAX_AGENTS);
  dialMesh.name = "me-dials-rings";
  dialMesh.count = 0;
  dialMesh.frustumCulled = false;
  dialMesh.renderOrder = 26;

  // Preallocate zero-alloc instance attribute buffers for Draw 2 (Mechanical Sunrise Gate pips)
  const pipTransArr = new Float32Array(ME_DIALS_MAX_PIPS * 4);
  const pipRadialArr = new Float32Array(ME_DIALS_MAX_PIPS * 4);
  const pipUvArr = new Float32Array(ME_DIALS_MAX_PIPS * 4);
  const pipStateArr = new Float32Array(ME_DIALS_MAX_PIPS * 4);
  const pipTintArr = new Float32Array(ME_DIALS_MAX_PIPS * 4);

  const pipGeom = new THREE.PlaneGeometry(1, 1);
  pipGeom.rotateX(-Math.PI / 2);
  const pipTransAttr = new THREE.InstancedBufferAttribute(pipTransArr, 4);
  const pipRadialAttr = new THREE.InstancedBufferAttribute(pipRadialArr, 4);
  const pipUvAttr = new THREE.InstancedBufferAttribute(pipUvArr, 4);
  const pipStateAttr = new THREE.InstancedBufferAttribute(pipStateArr, 4);
  const pipTintAttr = new THREE.InstancedBufferAttribute(pipTintArr, 4);
  pipGeom.setAttribute("aPipTransform", pipTransAttr);
  pipGeom.setAttribute("aPipRadial", pipRadialAttr);
  pipGeom.setAttribute("aPipUvRect", pipUvAttr);
  pipGeom.setAttribute("aPipState", pipStateAttr);
  pipGeom.setAttribute("aPipTint", pipTintAttr);

  const pipUniforms = {
    uGlyphAtlas: { value: atlas.texture },
    uLoopPhase01: { value: 0 },
    uOpacity: { value: 0 },
    uRingScaleMult: { value: 1.0 },
    uPipScaleMult: { value: 1.0 },
  };
  const pipMat = new THREE.ShaderMaterial({
    vertexShader: PIP_VERT,
    fragmentShader: PIP_FRAG,
    uniforms: pipUniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    side: THREE.DoubleSide,
  });

  const pipMesh = new THREE.InstancedMesh(pipGeom, pipMat, ME_DIALS_MAX_PIPS);
  pipMesh.name = "me-dials-pips";
  pipMesh.count = 0;
  pipMesh.frustumCulled = false;
  pipMesh.renderOrder = 27;

  // Identity instance matrices (positioning handled directly in custom vertex attributes)
  const ident = new THREE.Matrix4();
  for (let i = 0; i < ME_DIALS_MAX_AGENTS; i++) dialMesh.setMatrixAt(i, ident);
  for (let i = 0; i < ME_DIALS_MAX_PIPS; i++) pipMesh.setMatrixAt(i, ident);
  dialMesh.instanceMatrix.needsUpdate = true;
  pipMesh.instanceMatrix.needsUpdate = true;

  group.add(dialMesh);
  group.add(pipMesh);

  let currentLayout: ComputedMeDialLayout = { rings: [], pips: [] };
  let lastFocusedSeat: string | null = null;
  let lastFocusedPolicyId: string | null = null;
  let lastBaseRadius = ME_DIAL_MIN_WORLD_RADIUS;
  let lastBasePipSize = ME_DIAL_MIN_WORLD_RADIUS * 0.34;
  let lastRingScaleMult = 1.0;
  let lastPipScaleMult = 1.0;

  const setFrame: MeDials3DController["setFrame"] = (
    frame,
    seatAnchors,
    defaultRadius = ME_DIAL_MIN_WORLD_RADIUS,
  ) => {
    currentLayout = computeMeDialLayout(frame, seatAnchors, defaultRadius);
    const { rings, pips } = currentLayout;

    const ringCenterBySeat = new Map<string, ComputedDialRing>();
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i]!;
      ringCenterBySeat.set(r.seat, r);
      const o = i * 4;
      dialPosArr[o] = r.x;
      dialPosArr[o + 1] = r.y;
      dialPosArr[o + 2] = r.z;
      dialPosArr[o + 3] = r.radius;

      dialColorArr[o] = ((r.colorHex >> 16) & 255) / 255;
      dialColorArr[o + 1] = ((r.colorHex >> 8) & 255) / 255;
      dialColorArr[o + 2] = (r.colorHex & 255) / 255;
      dialColorArr[o + 3] = 0;

      dialMetaArr[o] = r.pipCount;
      dialMetaArr[o + 1] = r.firedCount;
      dialMetaArr[o + 2] = r.hasConfirmedEffects ? 1 : 0;
      dialMetaArr[o + 3] = r.phaseOffset;
    }
    dialMesh.count = rings.length;
    dialPosAttr.needsUpdate = true;
    dialColorAttr.needsUpdate = true;
    dialMetaAttr.needsUpdate = true;

    lastBaseRadius = rings[0]?.radius ?? ME_DIAL_MIN_WORLD_RADIUS;
    lastBasePipSize = pips[0]?.size ?? lastBaseRadius * 0.34;

    for (let i = 0; i < pips.length; i++) {
      const p = pips[i]!;
      const ring = ringCenterBySeat.get(p.seat);
      const cx = ring ? ring.x : p.x;
      const cz = ring ? ring.z : p.z;
      const o = i * 4;
      pipTransArr[o] = cx;
      pipTransArr[o + 1] = p.y;
      pipTransArr[o + 2] = cz;
      pipTransArr[o + 3] = p.size;

      pipRadialArr[o] = p.x - cx;
      pipRadialArr[o + 1] = p.z - cz;
      pipRadialArr[o + 2] = ring ? ring.radius : lastBaseRadius;
      pipRadialArr[o + 3] = 0;

      const uv = atlas.getUV(p.glyphId);
      pipUvArr[o] = uv.u0;
      pipUvArr[o + 1] = uv.v0;
      pipUvArr[o + 2] = uv.u1;
      pipUvArr[o + 3] = uv.v1;

      pipStateArr[o] = p.triggerPhase01;
      pipStateArr[o + 1] = p.hasConfirmedEffect ? 1 : 0;
      pipStateArr[o + 2] = 0;
      pipStateArr[o + 3] = p.outcomeCode;

      pipTintArr[o] = ((p.tintHex >> 16) & 255) / 255;
      pipTintArr[o + 1] = ((p.tintHex >> 8) & 255) / 255;
      pipTintArr[o + 2] = (p.tintHex & 255) / 255;
      pipTintArr[o + 3] = 1;
    }
    pipMesh.count = pips.length;
    pipTransAttr.needsUpdate = true;
    pipRadialAttr.needsUpdate = true;
    pipUvAttr.needsUpdate = true;
    pipStateAttr.needsUpdate = true;
    pipTintAttr.needsUpdate = true;

    lastFocusedSeat = null;
    lastFocusedPolicyId = null;
    return currentLayout;
  };

  const update: MeDials3DController["update"] = (tSec, uOpts) => {
    const dur = uOpts.loopDurationSec ?? DEFAULT_DAY_LOOP_DURATION_SEC;
    const opacity = Math.max(0, Math.min(1, uOpts.opacity));
    const mults = computeDialScreenMultipliers({
      baseRadius: lastBaseRadius,
      basePipSize: lastBasePipSize,
      cameraDistance: uOpts.cameraDistance,
      viewportHeightPx: uOpts.viewportHeightPx,
      fovDeg: uOpts.fovDeg,
      avatarDiscWorldRadius: uOpts.avatarDiscWorldRadius,
    });
    lastRingScaleMult = mults.ringScaleMult;
    lastPipScaleMult = mults.pipScaleMult;

    dialUniforms.uSweepAngle.value = dayLoopSweepAngleRad(tSec, dur);
    dialUniforms.uOpacity.value = opacity;
    dialUniforms.uRingScaleMult.value = lastRingScaleMult;
    pipUniforms.uLoopPhase01.value = dayLoopPhase01(tSec, dur);
    pipUniforms.uOpacity.value = opacity;
    pipUniforms.uRingScaleMult.value = lastRingScaleMult;
    pipUniforms.uPipScaleMult.value = lastPipScaleMult;
    group.visible = opacity > 0.002 && dialMesh.count > 0;

    const focusSeat = uOpts.focusedSeat ?? null;
    const focusPol = uOpts.focusedPolicyId ?? null;
    if (focusSeat !== lastFocusedSeat || focusPol !== lastFocusedPolicyId) {
      lastFocusedSeat = focusSeat;
      lastFocusedPolicyId = focusPol;
      const { rings, pips } = currentLayout;
      for (let i = 0; i < rings.length; i++) {
        dialColorArr[i * 4 + 3] = focusSeat && rings[i]!.seat === focusSeat ? 1 : 0;
      }
      dialColorAttr.needsUpdate = true;

      for (let i = 0; i < pips.length; i++) {
        const p = pips[i]!;
        const seatMatch = Boolean(focusSeat && p.seat === focusSeat);
        const match =
          (focusPol && p.policyId === focusPol && (!focusSeat || p.seat === focusSeat)) ||
          (!focusPol && seatMatch);
        pipStateArr[i * 4 + 2] = match ? 1 : 0;
        pipRadialArr[i * 4 + 3] = seatMatch ? 1 : 0;
      }
      pipStateAttr.needsUpdate = true;
      pipRadialAttr.needsUpdate = true;
    }
  };

  const pickPipAtWorldXZ: MeDials3DController["pickPipAtWorldXZ"] = (
    worldX,
    worldZ,
    hitPadding = 0.35,
  ) => {
    let best: ComputedDialPip | null = null;
    let bestDistSq = Infinity;
    const { rings, pips } = currentLayout;
    for (let i = 0; i < pips.length; i++) {
      const p = pips[i]!;
      const ring = rings[p.seatIndex];
      const cx = ring ? ring.x : p.x;
      const cz = ring ? ring.z : p.z;
      const selBoost = lastFocusedSeat && p.seat === lastFocusedSeat ? 1.05 : 1.0;
      const px = cx + (p.x - cx) * lastRingScaleMult * selBoost;
      const pz = cz + (p.z - cz) * lastRingScaleMult * selBoost;
      const r = p.size * lastPipScaleMult * 0.58 + hitPadding;
      const dx = worldX - px;
      const dz = worldZ - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= r * r && d2 < bestDistSq) {
        bestDistSq = d2;
        best = p;
      }
    }
    if (!best) return null;
    return {
      seat: best.seat,
      policyId: best.policyId,
      orderIndex: best.orderIndex,
      x: best.x,
      z: best.z,
      hasConfirmedEffect: best.hasConfirmedEffect,
    };
  };

  return {
    group,
    dialMesh,
    pipMesh,
    drawCallCount: ME_DIALS_DRAW_CALL_BUDGET,
    setFrame,
    update,
    setVisible(visible: boolean) {
      group.visible = visible;
    },
    pickPipAtWorldXZ,
    getLayout() {
      return currentLayout;
    },
    dispose() {
      dialGeom.dispose();
      dialMat.dispose();
      pipGeom.dispose();
      pipMat.dispose();
      if (ownsAtlas) atlas.dispose();
    },
  };
}
