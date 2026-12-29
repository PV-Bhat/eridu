/**
 * Street-level surface detail for stone and harbor quays, computed from the world position.
 *
 * The GLSL is ES 1.00, so it compiles in WebGL1 and WebGL2 shaders. It uses no texture sampler, no derivative and no
 * loop. A fragment farther than 52 m from the camera, or under the whiteout, skips all of it.
 *
 * Usage in a `MeshStandardMaterial` fragment shader: put `ERIDU_MICRO_DETAIL_GLSL` before `main`, and put the result
 * of `microDetailApplyGlsl` directly after the code of `#include <normal_fragment_maps>`. At that point
 * `diffuseColor`, `roughnessFactor` and `normal` are final but the lighting did not read them yet.
 */

export const ERIDU_MICRO_DETAIL_GLSL = /* glsl */ `
float eriduMicroHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Value noise in x (0..1) and its exact gradient in yzw, so the bump needs no extra noise calls.
vec4 eriduMicroNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 u = f * f * (3.0 - 2.0 * f);
  vec3 du = 6.0 * f * (1.0 - f);
  float a = eriduMicroHash(i);
  float b = eriduMicroHash(i + vec3(1.0, 0.0, 0.0));
  float c = eriduMicroHash(i + vec3(0.0, 1.0, 0.0));
  float d = eriduMicroHash(i + vec3(1.0, 1.0, 0.0));
  float e = eriduMicroHash(i + vec3(0.0, 0.0, 1.0));
  float g = eriduMicroHash(i + vec3(1.0, 0.0, 1.0));
  float h = eriduMicroHash(i + vec3(0.0, 1.0, 1.0));
  float k = eriduMicroHash(i + vec3(1.0, 1.0, 1.0));
  float kx = b - a;
  float ky = c - a;
  float kz = e - a;
  float kxy = a - b - c + d;
  float kyz = a - c - e + h;
  float kzx = a - b - e + g;
  float kxyz = b + c - a - d + e - g - h + k;
  return vec4(
    a + kx * u.x + ky * u.y + kz * u.z + kxy * u.x * u.y + kyz * u.y * u.z + kzx * u.z * u.x + kxyz * u.x * u.y * u.z,
    du.x * (kx + kxy * u.y + kzx * u.z + kxyz * u.y * u.z),
    du.y * (ky + kyz * u.z + kxy * u.x + kxyz * u.z * u.x),
    du.z * (kz + kzx * u.x + kyz * u.y + kxyz * u.x * u.y));
}
// 1 while one noise cell covers more than about 4 pixels, 0 below 2 pixels. 0.0009 rad is one pixel at 1080p and 45
// degrees. This stops the shimmer of an octave that the screen cannot show.
float eriduMicroBand(float camDist, float freq) {
  return 1.0 - smoothstep(0.24, 0.50, camDist * 0.0009 * freq);
}
// stone: 0..1 amount of grain, pits and joint shadow. wet: 0..1 amount of waterline sheen above waterY.
// relief: the tangent-space normal that the material already sampled. Its tilt marks the real mortar joints.
void eriduMicroDetail(
  vec3 worldPos, vec3 worldNormal, vec3 relief, float camDist, float microMask, float stone, float wet, float waterY,
  inout vec3 albedo, inout float rough, out vec3 bump
) {
  bump = vec3(0.0);
  if (microMask * max(stone, wet) > 0.004) {
    vec3 n = worldNormal / max(length(worldNormal), 0.0001);

    // Masonry grain in three octaves: 14 cm, 5 cm and 2 cm.
    vec4 g1 = eriduMicroNoise(worldPos * 7.0);
    vec4 g2 = eriduMicroNoise(worldPos * 19.0 + 11.7) * eriduMicroBand(camDist, 19.0);
    float band3 = eriduMicroBand(camDist, 47.0);
    vec4 g3 = vec4(0.0);
    if (band3 > 0.01) g3 = eriduMicroNoise(worldPos * 47.0 + 5.3) * band3;
    float grain = 0.5 * g1.x + 0.3 * g2.x + 0.2 * g3.x
      - 0.25 - 0.15 * eriduMicroBand(camDist, 19.0) - 0.10 * band3;
    vec3 slope = 0.030 * g1.yzw + 0.045 * g2.yzw + 0.040 * g3.yzw;

    // Limestone pits: flat holes along the bedding, so the noise is tighter in y.
    vec3 pitScale = vec3(13.0, 29.0, 13.0);
    float pitBand = eriduMicroBand(camDist, 29.0);
    float pit = 0.0;
    if (pitBand > 0.01) {
      vec4 p = eriduMicroNoise(worldPos * pitScale + 3.1 + 0.5 * g1.yzw); // The warp hides the noise lattice.
      pit = smoothstep(0.76, 0.92, p.x) * pitBand;
      slope -= 0.10 * pit * (1.0 - pit) * p.yzw * vec3(1.0, 2.0, 1.0);
    }

    // Mortar joints: the shoulder of a joint tilts the sampled normal. The grain breaks up the edge.
    float joint = smoothstep(0.05, 0.34, 1.0 - clamp(relief.z, 0.0, 1.0) + 0.06 * grain);

    float s = microMask * clamp(stone, 0.0, 1.0);
    albedo *= 1.0 + s * (0.17 * grain - 0.13 * pit - 0.10 * joint);
    rough += s * (0.10 * grain + 0.10 * pit + 0.05 * joint);

    // Wet stone above the waterline: a dark smooth film with an uneven top edge. Joints and pits hold the water.
    float w = microMask * clamp(wet, 0.0, 1.0)
      * (1.0 - smoothstep(0.10, 0.62, worldPos.y - waterY - 0.34 * (g1.x - 0.5)))
      * (1.0 - smoothstep(0.60, 0.90, abs(n.y)));
    albedo *= 1.0 - 0.12 * w;
    rough = mix(rough, 0.16 + 0.22 * g1.x, w * (0.62 + 0.30 * max(joint, pit)));
    rough = clamp(rough, 0.06, 1.0);

    // Keep the part of the slope in the surface plane. The film fills the small grain.
    slope *= s * (1.0 - 0.6 * w);
    bump = clamp(slope - n * dot(n, slope), -0.3, 0.3);
  }
}
`;

export interface MicroDetailHost {
  /** GLSL expressions in the scope of the host shader. */
  worldPos: string;
  worldNormal: string;
  /** The tangent-space normal that the host already sampled, as a `vec3` in -1..1. */
  relief: string;
  stone: string;
  wet?: string;
  waterY?: string;
  /** Set this when the host already has a `vCamDist` varying. Other hosts use the standard `vViewPosition`. */
  hasCamDistVarying?: boolean;
}

/** The call for one host shader. The host must declare `uWhiteout` and `uStageWhiteout`. */
export function microDetailApplyGlsl(host: MicroDetailHost): string {
  return /* glsl */ `
{
  ${host.hasCamDistVarying ? "" : "float vCamDist = length(vViewPosition);"}
  float microMask = (1.0 - smoothstep(18.0, 52.0, vCamDist)) * (1.0 - max(uWhiteout, uStageWhiteout));
  vec3 _microBump;
  eriduMicroDetail(${host.worldPos}, ${host.worldNormal}, ${host.relief}, vCamDist, microMask,
    ${host.stone}, ${host.wet ?? "0.0"}, ${host.waterY ?? "0.0"}, diffuseColor.rgb, roughnessFactor, _microBump);
  vec3 _microNormal = normal - (viewMatrix * vec4(_microBump, 0.0)).xyz;
  normal = _microNormal / max(length(_microNormal), 0.0001);
}
`;
}

const FORBIDDEN: readonly [RegExp, string][] = [
  [/\b(textureLod|textureGrad|textureOffset|textureProj|texelFetch|textureSize|texture)\s*\(/, "WebGL2 texture call"],
  [/\b(sampler\w+|texture2D\w*|textureCube\w*)\b/, "texture sampler"],
  [/\b(uint|uvec[234]|mat[234]x[234]|layout|flat|centroid|switch)\b|#version/, "GLSL ES 3.00 syntax"],
  [/<<|>>|%|~|(?<![&])&(?![&])|(?<![|])\|(?![|])/, "integer operator"],
  [/\b(round|roundEven|trunc|modf|sinh|cosh|tanh|asinh|acosh|atanh|isnan|isinf|inverse|transpose|determinant|outerProduct|floatBitsTo\w+)\s*\(/, "GLSL ES 3.00 function"],
  [/\b(dFdx|dFdy|fwidth)\s*\(/, "derivative, which WebGL1 has only as an extension"],
  [/\b(for|while|do)\b/, "loop"],
  [/\bnormalize\s*\(/, "normalize of a vector that can be zero (divide by max(length(v), 0.0001))"],
  [/\b(pow|sqrt|inversesqrt|log|log2|asin|acos|atan|mod)\s*\(/, "function with an undefined input range"],
  [/(?<![\w.])\d+(?![\w.])/, "integer literal in float code"],
];

/**
 * Checks GLSL text for WebGL2-only syntax and for operations that can give NaN or infinity. It is a text check, so it
 * bans risky functions completely and permits a division only by `max(..., positive literal)` or a non-zero literal.
 */
export function validateMicroDetailGlsl(source: string = ERIDU_MICRO_DETAIL_GLSL): { ok: boolean; errors: string[] } {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, " ");
  const errors: string[] = [];
  for (const [pattern, reason] of FORBIDDEN) {
    const hit = pattern.exec(code);
    if (hit) errors.push(`${reason}: "${hit[0].trim()}"`);
  }
  for (const { index } of code.matchAll(/\//g)) {
    const divisor = code.slice(index + 1).replace(/^=/, "").trimStart();
    const literal = /^(\d+\.\d*|\.\d+)/.exec(divisor);
    const guarded = divisor.startsWith("max(") && positiveFloor(divisor.slice(4));
    if (!(literal ? Number(literal[0]) > 0 : guarded)) errors.push(`unguarded division: "/ ${divisor.slice(0, 24)}"`);
  }
  for (const [call, low, high] of code.matchAll(/smoothstep\s*\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)) {
    if (Number(low) >= Number(high)) errors.push(`smoothstep edges are not in order: "${call}"`);
  }
  for (const [open, close] of ["()", "{}", "[]"] as const) {
    if (code.split(open!).length !== code.split(close!).length) errors.push(`unbalanced ${open}${close}`);
  }
  return { ok: errors.length === 0, errors };
}

/** `true` when the argument list of a `max(` call ends with a positive literal. */
function positiveFloor(args: string): boolean {
  let depth = 1;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "(") depth++;
    else if (args[i] === ")" && --depth === 0) return Number(/,\s*([\d.]+)\s*$/.exec(args.slice(0, i))?.[1] ?? 0) > 0;
  }
  return false;
}
