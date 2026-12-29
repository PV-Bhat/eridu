/**
 * Project Eridu — Cities: Skylines "Living, Breathing, Share-Worthy City" VFX & Atmosphere System
 *
 * 100% GPU-animated (zero per-frame CPU allocations, ONE shared `uTime` uniform write per frame):
 *   - Rising artisan chimney & hearth smoke plumes anchored to REAL kilns, bakeries, wineries, joineries & houses.
 *   - Soaring flocks of articulated V-wing swallows & harbor gulls wheeling over the Castle, river bend & harbor.
 *   - Sun-glint river sparkles, civic fountain mist, golden-hour sun motes & festival market pennants.
 *   - Synthwave Dawn window lanterns glowing across the whole city.
 *
 * Every layer is a single instanced draw call (7 total), frustum-independent, distance-faded by the
 * viewer render-distance multiplier, frozen with Play/Pause, and cleanly hidden in whiteout analysis lenses.
 */

import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DataTexture,
  LinearFilter,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
  type Blending,
} from "three";
import { riverCenterX, riverHalfWidth, type CityRoadGraph } from "./grid";
import { getActiveWorldPlan, type WorldPlan } from "./world-plan";
import {
  ATMOSPHERE_ALIASES, resolveAtmospherePreset,
  type AtmosphereId, type AtmospherePreset, type EconomicBuildingAnchor,
  type InfoView, type MachineEraVisualState, type RenderDistancePreset,
} from "./types";

// ---------------------------------------------------------------- Presets

/** Viewer render-distance multipliers (scales LOD altitude thresholds, detail radius, camera far, fog, shadows & VFX draw distance). */
export const RENDER_DISTANCE_MULTIPLIERS: Readonly<Record<RenderDistancePreset, number>> = {
  near: 0.65,
  balanced: 1.0,
  far: 1.55,
  ultra: 2.45,
};

export function renderDistanceMultiplier(preset: RenderDistancePreset | undefined | null): number {
  return (preset && RENDER_DISTANCE_MULTIPLIERS[preset]) || RENDER_DISTANCE_MULTIPLIERS.far;
}

export {
  ATMOSPHERE_PRESET_IDS as ATMOSPHERE_IDS, ATMOSPHERE_ALIASES, resolveAtmospherePreset,
  type AtmosphereId, type AtmospherePreset,
} from "./types";

function withAliases<T>(looks: Record<AtmosphereId, T>): Readonly<Record<AtmospherePreset, T>> {
  // Old links can still index these tables, but selectors only enumerate canonical looks.
  for (const [alias, id] of Object.entries(ATMOSPHERE_ALIASES)) {
    Object.defineProperty(looks, alias, { value: looks[id] });
  }
  return looks as Record<AtmospherePreset, T>;
}

// North is -Z and east is +X. Keep the rig at a constant distance from its target.
function sunPosition(elevation: number, azimuth: number) {
  const el = elevation * Math.PI / 180, az = azimuth * Math.PI / 180;
  const r = 300 * Math.cos(el);
  return { elevation, azimuth, sunOffset: [r * Math.sin(az), 300 * Math.sin(el), -r * Math.cos(az)] as const };
}

export interface AtmospherePalette {
  label: string;
  elevation: number;
  azimuth: number;
  discTop: number;
  discBottom: number;
  cloudCoverage: number;
  cirrus: number;
  windowsLit: number;
  sunColor: number;
  sunIntensity: number;
  /** Sun offset from the camera target (x, y, z): lower `y` = lower elevation & longer sculptural shadows. */
  sunOffset: readonly [number, number, number];
  fillColor: number;
  fillIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  zenith: number;
  horizon: number;
  sunHalo: number;
  skyGround: number;
  fogColor: number;
  fogDensity: number;
  exposure: number;
  bloom: number;
  /** Drifting cloud-shadow darkening strength (0 = off). */
  cloudShadow: number;
  terrainWarmth: number;
  terrainNight: number;
}

export const ATMOSPHERE_PRESETS = withAliases<AtmospherePalette>({
  dawn_rise: {
    label: "Dawn rise", ...sunPosition(9, 96), sunColor: 0xffc79a, sunIntensity: 2.55,
    discTop: 0xffd9a3, discBottom: 0xe0703a, zenith: 0x3d5279, horizon: 0xe9b795,
    sunHalo: 0xffc79a, skyGround: 0x4a4b54, fogColor: 0x8d8a90, fogDensity: 0.00029,
    fillColor: 0x7f90b0, fillIntensity: 0.68, hemiSky: 0x8a9ab6, hemiGround: 0x5b554c, hemiIntensity: 0.72,
    exposure: 1.04, bloom: 0, cloudCoverage: 0.30, cirrus: 0.55, cloudShadow: 0.14,
    terrainWarmth: 0.28, terrainNight: 0.12, windowsLit: 0.42,
  },
  mediterranean_noon: {
    label: "Mediterranean noon", ...sunPosition(58, 168), sunColor: 0xfff6e3, sunIntensity: 3.35,
    discTop: 0xfffaf0, discBottom: 0xfffaf0, zenith: 0x2d74d6, horizon: 0xcbe4f7,
    sunHalo: 0xfff6e3, skyGround: 0xd9cdb5, fogColor: 0xd9e8f2, fogDensity: 0.00022,
    fillColor: 0x84b0e6, fillIntensity: 0.56, hemiSky: 0xaad0fa, hemiGround: 0x7d8f58, hemiIntensity: 0.90,
    exposure: 1.04, bloom: 0, cloudCoverage: 0.22, cirrus: 0.15, cloudShadow: 0.22,
    terrainWarmth: 0, terrainNight: 0, windowsLit: 0,
  },
  golden_harbor: {
    label: "Golden harbor", ...sunPosition(18, 232), sunColor: 0xffdfa2, sunIntensity: 3.45,
    discTop: 0xffe4b3, discBottom: 0xf39a4e, zenith: 0x4a73a6, horizon: 0xf2cda0,
    sunHalo: 0xffdfa2, skyGround: 0xcdbda4, fogColor: 0xc6bfb4, fogDensity: 0.00026,
    fillColor: 0x87a3cc, fillIntensity: 0.68, hemiSky: 0x9ab5d8, hemiGround: 0x79766a, hemiIntensity: 0.74,
    exposure: 1.05, bloom: 0, cloudCoverage: 0.36, cirrus: 0.35, cloudShadow: 0.24,
    terrainWarmth: 0.24, terrainNight: 0, windowsLit: 0.14,
  },
  nordic_crisp: {
    label: "Nordic crisp", ...sunPosition(34, 150), sunColor: 0xf7fbff, sunIntensity: 3.05,
    discTop: 0xffffff, discBottom: 0xffffff, zenith: 0x3269b5, horizon: 0xddebf5,
    sunHalo: 0xf7fbff, skyGround: 0xc5cdd1, fogColor: 0xdfebf4, fogDensity: 0.00016,
    fillColor: 0x9ab8d8, fillIntensity: 0.50, hemiSky: 0xc4ddf5, hemiGround: 0x7a8890, hemiIntensity: 0.84,
    exposure: 1.02, bloom: 0, cloudCoverage: 0.44, cirrus: 0.12, cloudShadow: 0.26,
    terrainWarmth: 0, terrainNight: 0, windowsLit: 0,
  },
  synthwave_dawn: {
    label: "Synthwave Dawn", ...sunPosition(6, 212), sunColor: 0xebb27a, sunIntensity: 1.55,
    discTop: 0xffd2a0, discBottom: 0xe0955c, zenith: 0x162238, horizon: 0xb07a5a,
    sunHalo: 0xebb27a, skyGround: 0x232936, fogColor: 0x343b4a, fogDensity: 0.00032,
    fillColor: 0x6d809c, fillIntensity: 0.60, hemiSky: 0x5a6b87, hemiGround: 0x34363a, hemiIntensity: 0.62,
    exposure: 1.02, bloom: 0, cloudCoverage: 0.26, cirrus: 0.58, cloudShadow: 0.10,
    terrainWarmth: 0.14, terrainNight: 0.38, windowsLit: 0.88,
  },
});

export function atmospherePalette(preset?: string | null): AtmospherePalette {
  return ATMOSPHERE_PRESETS[resolveAtmospherePreset(preset)];
}

/** Resolve a static asset path under `viewer/public/` cleanly against Vite's `import.meta.env.BASE_URL` (zero circular import). */
function resolveStaticAssetUrl(relPath: string, baseOverride?: string): string {
  const trimmed = relPath.trim();
  if (!trimmed) return "";
  if (/^(?:https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  const rawBase =
    baseOverride !== undefined
      ? baseOverride
      : ((typeof import.meta !== "undefined" &&
          (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) ||
        "/");
  const normBase = rawBase === "" ? "/" : rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
  const cleanRel = trimmed.replace(/^\/+/, "");
  if (normBase !== "/" && normBase !== "./" && trimmed.startsWith(normBase)) {
    return trimmed;
  }
  return `${normBase}${cleanRel}`;
}

export const CLOUD_FIELD_URL = resolveStaticAssetUrl("sky/cloud-field.png");

/**
 * The photographic sky of the 3D city: the same CC0 golden-hour and nightfall photos as the page sky (`src/site/sky`),
 * WebP first so it reuses the exact files preloaded by `index.html` and prefetched by Home, with AVIF fallback.
 */
export const SKY_PHOTO_URLS = {
  day: [resolveStaticAssetUrl("sky/golden-day.webp"), resolveStaticAssetUrl("sky/golden-day.avif")],
  night: [resolveStaticAssetUrl("sky/golden-night.webp"), resolveStaticAssetUrl("sky/golden-night.avif")],
} as const;

/**
 * How each look wears the sky photos. `night` blends the golden photo into the nightfall photo, `tint` keeps the clouds
 * of the photo but takes the colors of the look (a blue noon from a golden photo), and `stars` lights the clear sky.
 */
export interface SkyPhotoLook {
  night: number;
  tint: number;
  stars: number;
}

export const SKY_PHOTO_LOOKS = withAliases<SkyPhotoLook>({
  dawn_rise: { night: 0.35, tint: 0.4, stars: 0 },
  mediterranean_noon: { night: 0, tint: 0.85, stars: 0 },
  golden_harbor: { night: 0, tint: 0.08, stars: 0 },
  nordic_crisp: { night: 0, tint: 0.85, stars: 0 },
  synthwave_dawn: { night: 1, tint: 0.16, stars: 0.45 },
});

export interface AtmosphereLutParams {
  shadowTint: number;
  highlightTint: number;
  contrast: number;
  contrastPivot: number;
  saturation: number;
  vibrance: number;
  terracottaRichness: number;
  microContrast: number;
}

export const ATMOSPHERE_LUT_PRESETS = withAliases<AtmosphereLutParams>({
  dawn_rise: { shadowTint: 0x283446, highlightTint: 0xffe0b8, contrast: 1.06, contrastPivot: 0.42,
    saturation: 1.02, vibrance: 0.14, terracottaRichness: 0.48, microContrast: 0.14 },
  mediterranean_noon: { shadowTint: 0x243b54, highlightTint: 0xfff9ed, contrast: 1.08, contrastPivot: 0.46,
    saturation: 1.06, vibrance: 0.10, terracottaRichness: 0.36, microContrast: 0.16 },
  golden_harbor: { shadowTint: 0x2a3444, highlightTint: 0xffeace, contrast: 1.09, contrastPivot: 0.43,
    saturation: 1.05, vibrance: 0.16, terracottaRichness: 0.58, microContrast: 0.18 },
  nordic_crisp: { shadowTint: 0x20354c, highlightTint: 0xf4f9ff, contrast: 1.12, contrastPivot: 0.46,
    saturation: 0.92, vibrance: 0.06, terracottaRichness: 0.16, microContrast: 0.20 },
  synthwave_dawn: { shadowTint: 0x1b2430, highlightTint: 0xf4c798, contrast: 1.10, contrastPivot: 0.39,
    saturation: 1.0, vibrance: 0.10, terracottaRichness: 0.38, microContrast: 0.14 },
});

export function atmosphereLut(preset?: string | null): AtmosphereLutParams {
  return ATMOSPHERE_LUT_PRESETS[resolveAtmospherePreset(preset)];
}

/** Linear RGB, adjacent 32x32 blue slices. Rows increase with green, no flipY. */
export function createIdentityLutStrip(): DataTexture {
  const pixels = new Uint8Array(32 ** 3 * 4);
  for (let g = 0; g < 32; g++) for (let b = 0; b < 32; b++) for (let r = 0; r < 32; r++) {
    const i = 4 * (g * 1024 + b * 32 + r);
    pixels[i] = Math.round(r * 255 / 31);
    pixels[i + 1] = Math.round(g * 255 / 31);
    pixels[i + 2] = Math.round(b * 255 / 31);
    pixels[i + 3] = 255;
  }
  const texture = new DataTexture(pixels, 1024, 32);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createFilmicLutShaderConfig(width: number, height: number) {
  const init = ATMOSPHERE_LUT_PRESETS.golden_harbor;
  const identity = createIdentityLutStrip();
  return {
    name: "EriduFilmicLutShader",
    uniforms: {
      tDiffuse: { value: null as unknown },
      uCityDepth: { value: null as unknown },
      uProjection: { value: new Vector2() },
      uCameraHeight: { value: 0 },
      uViewUp: { value: new Vector3(0,1,0) },
      uRayScale: { value: new Vector2() },
      uSeaView: { value: new Vector2() },
      uAirColor: { value: new Color(0xe7d6bf) },
      uSunDir: { value: new Vector3(-0.74, 0.31, 0.59).normalize() },
      uSunColor: { value: new Color(0xffdfa2) },
      uResolution: { value: new Vector2(Math.max(1, width), Math.max(1, height)) },
      uStrength: { value: 1.0 },
      /** W6: smooth fade (`1 - smoothstep(0.90, 0.995, whiteout)`) so composer->diagram handoff produces identical pixels. */
      uPostFade: { value: 1.0 },
      /** Normalized Split Compare X divider (`1.0` = full screen; `vUv.x >= uSplitX` bypasses LUT cleanly). */
      uSplitX: { value: 1.0 },
      uShadowTint: { value: new Color(init.shadowTint) },
      uHighlightTint: { value: new Color(init.highlightTint) },
      uContrastPivot: { value: init.contrastPivot },
      uVibrance: { value: init.vibrance },
      uFirstLight: { value: 0 },
      uLutA: { value: identity },
      uLutB: { value: identity },
      uLutBlend: { value: 0 },
      uLutMix: { value: 0 },
      uContrast: { value: init.contrast },
      uSaturation: { value: init.saturation },
      uTerracottaRichness: { value: init.terracottaRichness },
      uMicroContrast: { value: init.microContrast },
      uDayBloom: { value: 0 },
      uReflectionSteps:{value:12},
      uContactPairs:{value:4},
      uHaze:{value:1},
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uStrength;
      uniform float uPostFade;
      uniform float uSplitX;
      uniform vec3 uShadowTint;
      uniform float uContrastPivot, uVibrance, uFirstLight;
      uniform sampler2D uLutA, uLutB;
      uniform float uLutBlend, uLutMix;

      vec3 sampleStrip(sampler2D strip, vec3 color) {
        vec3 p = clamp(color, 0.0, 1.0) * 31.0;
        float slice = floor(p.b);
        vec2 uv = (p.rg + vec2(32.0 * slice, 0.0) + 0.5) / vec2(1024.0, 32.0);
        vec2 nextUV = uv + vec2(step(slice, 30.0) / 32.0, 0.0);
        return mix(texture2D(strip, uv).rgb, texture2D(strip, nextUV).rgb, fract(p.b));
      }
      uniform vec3 uHighlightTint;
      uniform float uContrast;
      uniform float uSaturation;
      uniform float uTerracottaRichness;
      uniform float uMicroContrast;
      uniform float uDayBloom;
      uniform int uReflectionSteps;
      uniform int uContactPairs;
      uniform float uHaze;
      uniform sampler2D uCityDepth;
      uniform vec2 uProjection;
      uniform float uCameraHeight;
      uniform vec3 uViewUp;
      uniform vec2 uRayScale;
      uniform vec2 uSeaView; // vertical ray offset and camera height above the sea
      uniform vec3 uAirColor;
      varying vec2 vUv;

      float eyeDistance(vec2 uv) {
        float z = texture2D(uCityDepth, uv).x * 2.0 - 1.0;
        return uProjection.y / (z + uProjection.x);
      }

      // Reconstruct the river plane from perspective depth. Only waterline
      // fragments trace reflection rays, and off-screen misses keep the
      // material's sky reflection. Never sample the other comparison half.
      vec3 riverReflection(vec3 original, float d, float maxU) {
        vec3 ray = vec3((vUv * 2.0 - 1.0) * uRayScale, -1.0);
        float y = uCameraHeight + d * dot(ray,uViewUp);
        if (abs(y+0.58) > 0.19 || d > 320.0) return original;
        vec3 eye = normalize(ray);
        vec3 reflected = reflect(eye,uViewUp);
        float shimmer = sin(1911.0*vUv.y+18.0*vUv.x) + 0.47*sin(637.0*vUv.y-52.0*vUv.x);
        float fresnel = 1.0 - max(0.0,-dot(eye,uViewUp));
        // Keep the ray length fixed. Higher quality refines hit spacing.
        for (int i=1;i<=24;i++) {
          if(i>uReflectionSteps) break;
          float stepIndex=float(i)*12./float(uReflectionSteps);
          float t=stepIndex*(.32+stepIndex*.20);
          vec3 q = ray*d + t*reflected;
          if (q.z > -1.0) break;
          vec2 uv = 0.5 - 0.5*q.xy/(q.z*uRayScale);
          uv.x += shimmer * (0.00055 + t*0.00024);
          if (uv.x < 0.001 || uv.x >= maxU || uv.y > 0.998 || uv.y < 0.001) break;
          float diff = -q.z - eyeDistance(uv);
          if (diff > 0.02 && diff < 1.3 + t*0.16) {
            vec3 mirrored = texture2D(tDiffuse,uv).rgb;
            float opacity = (0.21+0.41*fresnel)*(1.0-smoothstep(12.0,33.0,t));
            return mix(original,mirrored*vec3(0.77,0.93,0.96),opacity);
          }
        }
        return original;
      }

      // Opposite taps cancel the slope of a flat road. A positive residual
      // indicates a concavity. Reject silhouettes across distant blocks.
      float contact(vec2 delta, float d, float maxU, float radius) {
        vec2 a = vUv + delta, b = vUv - delta;
        if (max(a.x,b.x) > maxU || min(a.x,b.x) < 0.0) return 0.0;
        vec2 offsets = (d - vec2(eyeDistance(a),eyeDistance(b))) / radius;
        float cavity = max(0.0, clamp(offsets.x,-1.0,1.0) + clamp(offsets.y,-1.0,1.0));
        return cavity * (1.0 - smoothstep(2.0, 7.0, max(abs(offsets.x),abs(offsets.y))));
      }

      float eriduLuma(vec3 c) {
        return dot(c, vec3(0.2126, 0.7152, 0.0722));
      }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        // W9: Guard HDR input against NaN / Infinity before bloom & filmic LUT.
        vec3 col = clamp(base.rgb, 0.0, 24.0);
        if (!(col.r == col.r && col.g == col.g && col.b == col.b)) col = vec3(0.0);
        base.rgb = col;
        if (uStrength <= 0.001 || vUv.x >= uSplitX) {
          gl_FragColor = base;
          return;
        }
        float postFade = clamp(uPostFade, 0.0, 1.0);

        // Resolve isolated high-contrast roof edges before grading. Preserve
        // low-contrast masonry and avoid sharpening subpixel rails into glitter.
        if (uMicroContrast > 0.001 && postFade > 0.001) {
          vec2 px = 1.0 / max(uResolution, vec2(1.0));
          float maxU = max(0.0, uSplitX - px.x * 1.25);
          vec3 east = clamp(texture2D(tDiffuse, vec2(min(maxU, vUv.x + px.x), vUv.y)).rgb, 0.0, 24.0);
          vec3 west = clamp(texture2D(tDiffuse, vec2(max(0.0, vUv.x - px.x), vUv.y)).rgb, 0.0, 24.0);
          vec3 north = clamp(texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb, 0.0, 24.0);
          vec3 south = clamp(texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb, 0.0, 24.0);
          vec3 blur = (east + west + north + south) * 0.25;
          vec3 detail = clamp(col - blur, vec3(-0.08), vec3(0.08));
          float edge = smoothstep(0.10,0.65,abs(eriduLuma(col-blur)) / (0.036 + eriduLuma(blur+col)));
          vec3 sharpCol = max(mix(col + detail * (uMicroContrast * postFade), blur, edge * 0.42 * postFade), vec3(0.0));
          col = sharpCol;

          // Daylight halation uses the HDR neighborhood already gathered
          // by the edge filter. Keep strong and defocused bloom separate.
          vec3 halo = max(blur - vec3(1.32), vec3(0.0));
          col += (uDayBloom * postFade) * halo * vec3(1.14, 1.04, 0.94);
          float d = eyeDistance(vUv);
          if (uReflectionSteps > 0 && uCameraHeight < 220.0) {
            vec3 reflCol = riverReflection(col, d, maxU);
            col = mix(col, reflCol, postFade);
          }
          float span = clamp(uResolution.y * 1.2 / max(1.0, d), 1.8, 8.0);
          float radius = max(0.12, span * d / uResolution.y);
          vec2 offset = span * px;
          // At macro overview altitude contact AO is sub-pixel; skip 4-8 opposite depth fetches per fragment.
          if (uContactPairs > 0 && uCameraHeight < 185.0) {
            float occ = contact(vec2(offset.x, 0.0), d, maxU, radius)
                      + contact(vec2(0.0, offset.y), d, maxU, radius);
            if (uContactPairs >= 4) occ += contact(offset * 0.42, d, maxU, radius * 0.58)
                      + contact(offset * vec2(-0.42, 0.42), d, maxU, radius * 0.58);
            if (uContactPairs >= 8) occ += contact(offset * vec2(0.36, 0.86), d, maxU, radius * 0.94)
                      + contact(offset * vec2(0.86, -0.36), d, maxU, radius * 0.94)
                      + contact(offset * vec2(0.86, 0.36), d, maxU, radius * 0.94)
                      + contact(offset * vec2(0.36, -0.86), d, maxU, radius * 0.94);
            // At grazing angles a pixel crosses several swells. Depth differences
            // there are wave slopes, which the contact filter reads as dark pits.
            if (uSeaView.y > 0.0) {
              vec3 ray = vec3((vUv * 2.0 - 1.0) * uRayScale, -1.0);
              float slope = dot(ray, uViewUp) + uSeaView.x;
              float aboveSea = uSeaView.y + d * slope;
              float waterline = 1.0 - smoothstep(0.30, 0.52, abs(aboveSea));
              occ *= 1.0 - waterline * (1.0 - smoothstep(0.10, 0.23, abs(slope)));
            }
            col *= 1.0 - vec3(0.63, 0.56, 0.43) * (min(1.0, occ * 1.44 / float(uContactPairs)) * postFade);
          }
        }

        // Caesar V Secret #7: Directional valley/harbor height-fog + sun-forward golden Mie aerial perspective
        if (uSeaView.y > 0.0 && postFade > 0.001) {
          float hazeD = eyeDistance(vUv);
          if (hazeD < 2400.0) {
            vec3 hRay = normalize(vec3((vUv * 2.0 - 1.0) * uRayScale, -1.0));
            float hSlope = dot(hRay, uViewUp) + uSeaView.x;
            float hWorldY = uSeaView.y + hazeD * hSlope;
            float valleyMist = exp(-max(0.0, hWorldY) * 0.045) * (1.0 - exp(-max(0.0, hazeD - 45.0) * 0.0014));
            float sunCos = clamp(dot(hRay, normalize(vec3(0.0, 0.32, -0.94))), 0.0, 1.0);
            float mie = pow(sunCos, 5.0) * 0.22 * smoothstep(55.0, 260.0, hazeD);
            vec3 mistCol = mix(uAirColor, uHighlightTint, 0.28 + mie);
            // The mist thins out before the far limit, so its end never draws a line across the sea.
            float mistFar = 1.0 - smoothstep(1200.0, 2400.0, hazeD);
            col = mix(col, mistCol, clamp((valleyMist * 0.14 + mie * 0.12) * mistFar * postFade, 0.0, 0.28));
          }
        }

        // 2. Analytic 3-zone filmic split-tone LUT (shadows / midtones / highlights in perceptual log-like domain)
        float lum = eriduLuma(col);
        float pLum = lum / (lum + 0.55); // smooth perceptual tone position in [0, 1)
        float wShadow = pow(clamp(1.0 - pLum * 1.45, 0.0, 1.0), 1.6);
        float wHigh = pow(clamp((pLum - 0.36) * 1.65, 0.0, 1.0), 1.5);
        float wMid = clamp(1.0 - wShadow - wHigh, 0.0, 1.0);
        vec3 graded = col * mix(vec3(1.0), uHighlightTint, 0.28 * wHigh);
        graded += uShadowTint * (0.12 * wShadow);

        // 3. Subtle terracotta/burnt-umber midtone depth (enriches Sumerian bricks & roofs without over-frying greens/skies)
        float warmHue = clamp((graded.r - max(graded.g, graded.b) * 0.92) * 2.8, 0.0, 1.0) * wMid;
        graded *= mix(vec3(1.0), vec3(1.03, 0.945, 0.89), warmHue * uTerracottaRichness);

        // The contrast pivot is perceptual. Preserve HDR ratios for the fused ACES shoulder.
        vec3 pivot = vec3(uContrastPivot * uContrastPivot);
        vec3 curved = pivot * pow(max(graded / pivot, vec3(1e-4)), vec3(uContrast));

        // 5. Luminance-preserving perceptual saturation (vibrance-weighted so already-saturated pixels stay tasteful)
        float gLum = eriduLuma(curved);
        float maxC = max(curved.r, max(curved.g, curved.b));
        float minC = min(curved.r, min(curved.g, curved.b));
        float sat = (maxC - minC) / max(maxC, 1e-4);
        float effSat = uSaturation + uVibrance * (1.0 - sat) * (1.0 - sat);
        curved = mix(vec3(gLum), curved, effSat);

        vec3 outCol = mix(col, max(curved, vec3(0.0)), clamp(uStrength, 0.0, 1.0));
        if (uLutMix > 0.0) {
          vec3 mapped = mix(sampleStrip(uLutA, outCol), sampleStrip(uLutB, outCol), uLutBlend);
          outCol = mix(outCol, mapped + max(outCol - 1.0, 0.0), uLutMix * uStrength);
        }
        // Beat 2 fades a warm veil before tone mapping, including the sky.
        // Keep the sun brighter than its surroundings. A full-screen white
        // lift would erase the indigo sky and the sea during the dissolve.
        float dawnBand = 1.0 - smoothstep(0.0, 0.48, abs(vUv.y - 0.44));
        outCol += vec3(0.14, 0.055, 0.018) * dawnBand * uFirstLight * postFade;
        gl_FragColor = vec4(outCol, base.a);
      }
    `,
  };
}

/**
 * Split-Compare-Aware Social-Media Cinematic Lens (`ShaderPass` config):
 *   - Miniature tilt-shift focus band + soft vignette + perceptual vibrance.
 *   - Honors `uSplitX` (`1.0` = full screen; in Split Compare `vUv.x >= uSplitX` passes untouched & blur taps clamp strictly `< uSplitX`!).
 */
export function createCinematicLensShaderConfig(width: number, height: number) {
  return {
    name: "EriduCinematicLensShader",
    uniforms: {
      tDiffuse: { value: null as unknown },
      uCityDepth: { value: null as unknown },
      uProjection: { value: new Vector2(0, 0) },
      uFocusDist: { value: 85.0 },
      uResolution: { value: new Vector2(Math.max(1, width), Math.max(1, height)) },
      uFocusY: { value: 0.49 },
      uBand: { value: 0.105 },
      uBlurPx: { value: 5.5 },
      uVignette: { value: 0.22 },
      uVibrance: { value: 0.20 },
      uSplitX: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform sampler2D uCityDepth;
      uniform vec2 uProjection;
      uniform float uFocusDist;
      uniform vec2 uResolution;
      uniform float uFocusY;
      uniform float uBand;
      uniform float uBlurPx;
      uniform float uVignette;
      uniform float uVibrance;
      uniform float uSplitX;
      varying vec2 vUv;

      vec2 clampCityUv(vec2 uv, float maxU) {
        return vec2(clamp(uv.x, 0.0, maxU), clamp(uv.y, 0.0, 1.0));
      }

      float lensEyeDepth(vec2 uv) {
        float z = texture2D(uCityDepth, uv).x * 2.0 - 1.0;
        float denom = z + uProjection.x;
        return abs(denom) > 1e-6 ? (-uProjection.y / denom) : uFocusDist;
      }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        if (vUv.x >= uSplitX) {
          gl_FragColor = base;
          return;
        }
        vec3 col = base.rgb;
        // Caesar V Secret #2: 12-tap depth-gated far-plane bokeh (never blurs tall foreground landmarks at focus depth; saves ~1.5-2.5ms!)
        float blurAmt = 0.0;
        if (abs(uProjection.y) > 1e-5) {
          float eyeD = lensEyeDepth(vUv);
          float focusD = max(12.0, uFocusDist);
          blurAmt = smoothstep(focusD * 1.45, focusD * 3.2, eyeD) * uBlurPx;
        } else {
          float d = abs(vUv.y - uFocusY);
          blurAmt = smoothstep(uBand, uBand + 0.34, d) * uBlurPx;
        }
        if (blurAmt > 0.08) {
          vec2 px = blurAmt / max(uResolution, vec2(1.0));
          float maxU = max(0.0, uSplitX - 1.5 / max(uResolution.x, 1.0));
          vec3 acc = col;
          vec2 r = vec2(1.0, 0.0);
          for (int i = 1; i <= 12; i++) {
            r = mat2(-0.73737, 0.67549, -0.67549, -0.73737) * r;
            vec2 uv = clampCityUv(vUv + r * sqrt(float(i) / 12.0) * px, maxU);
            acc += texture2D(tDiffuse, uv).rgb;
          }
          col = acc / 13.0;
        }
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float maxC = max(col.r, max(col.g, col.b));
        float minC = min(col.r, min(col.g, col.b));
        float sat = (maxC - minC) / max(maxC, 1e-4);
        col = mix(vec3(luma), col, 1.0 + uVibrance * (1.0 - sat));
        vec2 q = (vUv - 0.5) * vec2(1.0, 0.86);
        float vig = 1.0 - smoothstep(0.22, 0.88, length(q));
        col *= mix(1.0, vig, uVignette);
        gl_FragColor = vec4(max(col, vec3(0.0)), base.a);
      }
    `,
  };
}

// ---------------------------------------------------------------- Public API

export interface LivingCityStats {
  smokeEmitters: number;
  smokePuffs: number;
  birds: number;
  glints: number;
  mistMotes: number;
  riverMist: number;
  sunMotes: number;
  lanterns: number;
  pennants: number;
  visible: boolean;
  enabled: boolean;
  drawDistanceMult: number;
  atmosphere: AtmospherePreset;
}

export interface LivingCityDecorAnchors {
  fountains: ReadonlyArray<{ x: number; y: number; z: number }>;
  markets: ReadonlyArray<{ x: number; y: number; z: number; yaw: number }>;
}

export interface LivingCity {
  group: Group;
  /** Re-anchor smoke, lanterns, fountain mist, motes, pennants & bird flocks onto the real city layout. */
  rebuild(
    graph: CityRoadGraph,
    anchors: ReadonlyArray<EconomicBuildingAnchor>,
    decor?: LivingCityDecorAnchors,
  ): void;
  /** Camera focus + altitude (drives emitter re-selection near focus & altitude gating). */
  setCameraState(focusX: number, focusZ: number, altitude: number): void;
  setView(view: InfoView, splitCompare: boolean): void;
  /** Instant per-half Split Compare toggle (left City half visible, right analysis half hidden). */
  setSplitHalfVisible(visible: boolean): void;
  /** Master Studio toggle for all living-city VFX. */
  setEnabled(enabled: boolean): void;
  setEffects(settings:import('./graphics').Graphics):void;
  setAtmosphere(preset: AtmospherePreset): void;
  setDrawDistanceMultiplier(mult: number): void;
  /** Optional render tier scaling (`interactive` = clean LOD fade, `cinema_4k` = max VFX draw distance). */
  setRenderTier?(tier: "interactive" | "studio" | "cinema_4k"): void;
  /** Optional prosperity scaling (Day 1 calm frontier `stage=0` -> Day 100 thriving metropolis `stage=3`). */
  setProsperity(stage: number, loads?: number): void;
  /** Day-100 "The Last Thought" ceremony: dims per-agent mind lights sequentially over ~3s, then shifts to cool steady machine glow. */
  setInferenceState(
    mode: "live" | "shutting" | "machine",
    opts?: { order?: readonly string[]; progress?: number },
  ): void;
  /** Act II autonomous industrial smoke surge (`1.0×` at D100 -> `2.6×` vigorous plumes across Act II kiln smokestacks at D400; subdued if stalled). */
  setMachineEraVisual(
    visual: MachineEraVisualState,
    extraStacks?: ReadonlyArray<{ x: number; y: number; z: number }>,
  ): void;
  /** Gentle rising warm steam wisps anchored directly to L4+ kiln/bakery flues & L7+ Sumer-Steampunk mid-rise rooftops. */
  setSteampunkSteamAnchors(anchors: ReadonlyArray<{ x: number; y: number; z: number }>): void;
  /** Advance GPU animation clock (call ONLY while playing -> unified Play/Pause freeze). */
  animate(elapsedSec: number): void;
  getStats(): LivingCityStats;
  dispose(): void;
}

// ---------------------------------------------------------------- Shaders

const MODE_SMOKE = 0;
const MODE_GLINT = 1;
const MODE_MIST = 2;
const MODE_MOTE = 3;
const MODE_LANTERN = 4;
const MODE_RIVER_MIST = 5;

const PARTICLE_VERT = /* glsl */ `
  attribute vec3 aOrigin;
  attribute vec4 aParams; // x: seed, y: phase, z: size, w: life / rate
  attribute float aSeatRank;
  uniform float uTime;
  uniform float uSmokeTime;
  uniform vec2 uWind;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform float uAltFade;
  uniform float uSparkle;
  uniform float uSmokeRiseScale;
  uniform float uSmokeSpeedScale;
  uniform float uInferProgress;
  uniform float uInferMode;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vSeed;
  varying float vLifeT;
  #ifdef USE_FOG
    varying float vFogDepth;
  #endif

  void main() {
    float seed = aParams.x;
    vec3 c = aOrigin;
    float size = aParams.z;
    float alpha = 1.0;
    float rot = seed * 6.2831;
    float lifeT = 0.0;

    #if PARTICLE_MODE == ${MODE_SMOKE}
      float t = fract(uSmokeTime / aParams.w + aParams.y);
      lifeT = t;
      // Varied per-emitter plume heights (3.2u..7.8u) rising lazily straight up first, then curling with slow 2-frequency breeze waves!
      float maxRise = (3.2 + 4.6 * fract(seed * 5.37)) * uSmokeRiseScale;
      float rise = maxRise * pow(t, 0.92);
      c.y += rise;
      float bend = smoothstep(0.20, 0.96, t);
      float gust = .74 + .26*sin(aOrigin.x*.23 + aOrigin.z*.18 - uTime*1.41);
      float driftLen = (3.8 + 3.2 * fract(seed * 3.13)) * uSmokeRiseScale * gust;
      float sway1 = sin(uTime * 0.28 + seed * 6.283 + t * 2.4) * 0.55;
      float sway2 = cos(uTime * 0.14 + seed * 11.7 - t * 1.6) * 0.35;
      c.x += uWind.x * bend * bend * driftLen + (sway1 + sway2) * bend * (0.65 + 0.5 * seed);
      c.z += uWind.y * bend * bend * driftLen + (sway2 - sway1 * 0.6) * bend * (0.65 + 0.5 * seed);
      size *= (0.62 + 2.54 * pow(t, 0.78));
      alpha = smoothstep(0.0, 0.16, t) * pow(1.0 - smoothstep(0.38, 1.0, t), 1.35);
      rot += t * (seed - 0.5) * 1.6 + sin(uTime * 0.18 + seed * 9.0) * 0.25;
    #elif PARTICLE_MODE == ${MODE_GLINT}
      c.z += sin(uTime * 0.35 + seed * 31.0) * 0.8;
      c.x += cos(uTime * 0.29 + seed * 17.0) * 0.5;
      // A slow swell carries a quicker ripple, so the water never blinks on one beat.
      float tw = max(0.0, 0.74 * sin(uTime * (1.7 + seed * 2.9) + seed * 43.0)
        + 0.30 * sin(uTime * (4.9 + seed * 3.7) + seed * 91.0));
      alpha = min(1.0, tw * tw * tw * tw * tw);
      // Low sun picks out a few brief sparks.
      float spark = pow(max(0.0, sin(uTime * (1.3 + seed * 2.1) + seed * 77.0)), 24.0)
        * step(0.86, fract(seed * 7.31)) * uSparkle;
      alpha = max(alpha, spark);
      size *= 0.52 + 0.52 * alpha + 0.22 * spark;
      // Keep wave-crest glints strictly view-horizontal (never randomly rotated discs)
      rot = 0.0;
    #elif PARTICLE_MODE == ${MODE_MIST}
      // Delicate sparkling translucent water spray droplets arcing gracefully from the fountain finial back into the basin
      float t = fract(uTime / aParams.w + aParams.y);
      lifeT = t;
      float ang = seed * 6.2831 + floor(uTime / aParams.w + aParams.y) * 1.618;
      float r = (0.14 + 0.92 * fract(seed * 7.13)) * t;
      c.x += cos(ang) * r;
      c.z += sin(ang) * r;
      c.y += 2.35 * t - 2.65 * t * t + 0.52;
      size *= 0.85 + 0.35 * sin(t * 3.14159);
      alpha = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.72, 1.0, t));
    #elif PARTICLE_MODE == ${MODE_MOTE}
      c.x += sin(uTime * 0.21 + seed * 19.0) * 2.4;
      c.y += sin(uTime * 0.33 + seed * 11.0) * 1.2;
      c.z += cos(uTime * 0.18 + seed * 23.0) * 2.4;
      alpha = 0.45 + 0.55 * sin(uTime * (0.8 + seed) + seed * 9.0);
      alpha = clamp(alpha, 0.0, 1.0);
    #elif PARTICLE_MODE == ${MODE_RIVER_MIST}
      // Low golden-hour Euphrates mist ribbons drifting lazily downstream along the river bend.
      float t = fract(uTime / aParams.w + aParams.y);
      lifeT = t;
      c.z += (t - 0.5) * 18.0;
      c.x += sin(uTime * 0.14 + seed * 13.0 + t * 2.1) * 2.1;
      c.y += sin(t * 3.14159) * 0.65;
      size *= (0.78 + 0.55 * sin(t * 3.14159));
      alpha = smoothstep(0.0, 0.24, t) * (1.0 - smoothstep(0.68, 1.0, t));
      rot = 0.0;
    #else
      // Lanterns: warm steady glow with a gentle hearth flicker + Day-100 sequential mind-light dimming.
      float fl = 0.82 + 0.12 * sin(uTime * (2.3 + seed * 1.7) + seed * 29.0) + 0.06 * sin(uTime * 7.1 + seed * 13.0);
      alpha = fl;
      size *= 0.9 + 0.1 * fl;
      if (uInferMode > 0.5 && uInferMode < 1.5) {
        // Sequential per-seat dimming across ~3s during "The Last Thought" ceremony.
        float gate = smoothstep(aSeatRank - 0.10, aSeatRank + 0.04, uInferProgress);
        alpha *= (1.0 - gate * 0.92);
        size *= mix(1.0, 0.55, gate);
      } else if (uInferMode >= 1.5) {
        // Steady cool machine glow (no nervous flicker).
        alpha = 0.86;
      }
    #endif

    vec4 mv = modelViewMatrix * vec4(c, 1.0);
    #if PARTICLE_MODE == ${MODE_GLINT}
      // ~3.45:1 view-horizontal wave-crest shimmer ribbon
      vec2 corner = vec2(position.x * 1.92, position.y * 0.56);
    #elif PARTICLE_MODE == ${MODE_RIVER_MIST}
      // Wide low-slung horizontal mist ribbon skimming just above the river
      vec2 corner = vec2(position.x * 2.9, position.y * 0.42);
    #else
      float cr = cos(rot);
      float sr = sin(rot);
      vec2 corner = vec2(position.x * cr - position.y * sr, position.x * sr + position.y * cr);
    #endif
    mv.xy += corner * size;
    float dist = length(mv.xyz);
    alpha *= (1.0 - smoothstep(uFadeNear, uFadeFar, dist)) * uAltFade;
    vAlpha = alpha;
    vUv = uv;
    vSeed = seed;
    vLifeT = lifeT;
    #ifdef USE_FOG
      vFogDepth = -mv.z;
    #endif
    gl_Position = projectionMatrix * mv;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uColor2;
  uniform float uOpacity;
  uniform vec3 fogColor;
  #ifdef USE_FOG
    varying float vFogDepth;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear;
      uniform float fogFar;
    #endif
  #endif
  varying vec2 vUv;
  varying float vAlpha;
  varying float vSeed;
  varying float vLifeT;

  void main() {
    vec2 q = vUv * 2.0 - 1.0;
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;
    vec3 col;
    float a;
    #if PARTICLE_MODE == ${MODE_SMOKE}
      // Painterly feathered multi-lobe swirling wisp (ZERO circular dots/balls!)
      vec2 qs = vec2(q.x * (1.0 - 0.18 * vLifeT), q.y * (1.0 + 0.16 * vLifeT));
      float r2s = dot(qs, qs);
      if (r2s > 1.0) discard;
      float ph = vSeed * 6.2831;
      vec2 o1 = vec2(cos(ph), sin(ph)) * 0.24;
      vec2 o2 = vec2(cos(ph + 2.25), sin(ph + 2.25)) * 0.26;
      vec2 o3 = vec2(cos(ph + 4.35), sin(ph + 4.35)) * 0.20;
      float d1 = exp(-dot(qs - o1, qs - o1) * 4.4);
      float d2 = exp(-dot(qs - o2, qs - o2) * 5.1);
      float d3 = exp(-dot(qs - o3, qs - o3) * 5.6);
      float lobes = clamp(d1 * 0.58 + d2 * 0.48 + d3 * 0.42, 0.0, 1.0);
      float swirl1 = 0.5 + 0.5 * sin(qs.x * 5.2 + cos(qs.y * 4.6 + ph) + vLifeT * 1.4);
      float swirl2 = 0.5 + 0.5 * cos(qs.y * 8.4 - sin(qs.x * 7.8 - ph * 1.7) - vLifeT * 2.1);
      float feather = mix(0.55, 1.15, swirl1 * 0.65 + swirl2 * 0.35);
      float edgeMask = 1.0 - smoothstep(0.06, 0.98, max(r2,r2s));
      a = lobes * feather * edgeMask * 0.78;
      // Warm backlit sunward rim on upper smoke wisps (zero flat grey circles)
      float rim = smoothstep(0.15, 0.88, qs.y * 0.85 + qs.x * 0.35 + swirl1 * 0.25);
      col = mix(uColor2, uColor, clamp(0.42 + qs.y * 0.38 + swirl1 * 0.22, 0.0, 1.0));
      col += uColor * rim * 0.09;
    #elif PARTICLE_MODE == ${MODE_RIVER_MIST}
      // Ultra-soft feathery horizontal mist ribbon drifting above the river surface
      float mistEnv = exp(-(q.x * q.x * 2.1 + q.y * q.y * 5.8));
      float wisp = 0.72 + 0.28 * sin(q.x * 4.8 + vSeed * 17.0 + uTime * 0.45);
      float fadeEdge = 1.0 - smoothstep(0.58, 1.0, r2);
      a = mistEnv * wisp * fadeEdge * 0.58;
      col = mix(uColor2, uColor, clamp(0.5 + q.y * 0.45, 0.0, 1.0));
    #elif PARTICLE_MODE == ${MODE_GLINT}
      // Anisotropic sunlit horizontal wave-crest shimmer (ZERO circular white polka-dots!)
      float crestX = exp(-q.x * q.x * 4.2);
      float crestY = exp(-q.y * q.y * 15.0);
      float softSheen = exp(-(q.x * q.x * 2.2 + q.y * q.y * 6.5)) * 0.24;
      float streak = crestX * crestY * 0.88 + softSheen;
      float rippleMod = 0.78 + 0.22 * cos(q.x * 5.2 + vSeed * 19.0 + uTime * 2.6);
      float edgeFade = 1.0 - smoothstep(0.68, 1.0, r2);
      a = streak * rippleMod * edgeFade;
      col = mix(uColor2, uColor, clamp(crestX * crestY * 1.15, 0.0, 1.0));
    #elif PARTICLE_MODE == ${MODE_MIST}
      // Crisp sparkling translucent water spray droplet
      float dropCore = exp(-r2 * 18.0);
      float dropHalo = exp(-r2 * 4.8) * 0.28;
      float sparkle = 0.62 + 0.38 * sin(uTime * 7.5 + vSeed * 41.0);
      a = (dropCore * 1.15 + dropHalo) * sparkle;
      col = mix(uColor, vec3(1.0), dropCore * 0.65);
    #else
      // Additive glows (glints, motes, lanterns): hot core + soft halo.
      float core = exp(-r2 * 14.0);
      float halo = exp(-r2 * 3.4) * 0.35;
      a = core + halo;
      col = mix(uColor2, uColor, core);
    #endif
    a *= vAlpha * uOpacity;
    if (a < 0.003) discard;

    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fogF = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      #if PARTICLE_ADDITIVE == 1
        a *= 1.0 - fogF;
      #else
        col = mix(col, fogColor, fogF);
      #endif
    #endif

    #if PARTICLE_ADDITIVE == 1
      gl_FragColor = vec4(col * a, 1.0);
    #else
      gl_FragColor = vec4(col, a);
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const BIRD_VERT = /* glsl */ `
  attribute vec4 aFlock;     // xyz: flock centre, w: orbit radius / path sweep
  attribute vec4 aBird;      // x: individual seed, y: shared flock angular speed (signed), z: wing-beat freq, w: size
  attribute vec4 aFormation; // x: slot angle (thermal) or along-offset (V), y: radial/lateral offset, z: altitude offset, w: +flockSeed (thermal) or -flockSeed (V-skein)
  attribute vec3 aTint;
  uniform float uTime;
  uniform float uFadeFar;
  uniform float uAltFade;
  varying vec3 vTint;
  varying float vShade;
  varying float vFade;
  #ifdef USE_FOG
    varying float vFogDepth;
  #endif

  void main() {
    float seed = aBird.x;
    bool isV = aFormation.w < 0.0;
    float flockSeed = abs(aFormation.w);
    vec3 centre;
    vec2 fwd;
    float dir;
    float bankSign;
    float wavePhase;
    float glide;

    if (isV) {
      // Migratory V-formation skein sweeping smoothly along a wide curved valley path.
      float tPath = uTime * aBird.y + flockSeed * 6.2831;
      float rx = aFlock.w * 0.58;
      float rz = aFlock.w;
      vec3 leader = aFlock.xyz + vec3(
        sin(tPath) * rx,
        sin(tPath * 2.0) * 3.2,
        cos(tPath) * rz
      );
      vec2 vel = vec2(cos(tPath) * rx, -sin(tPath) * rz) * aBird.y;
      fwd = normalize(vel);
      vec2 rightL = vec2(-fwd.y, fwd.x);
      // Tiny aerodynamic draft bob inside exact V-slot — cohesive skein, zero mosquito jitter!
      float draft = sin(uTime * 0.72 + aFormation.x * 0.5 + flockSeed * 5.0) * 0.22;
      centre = leader
        + vec3(fwd.x * aFormation.x + rightL.x * aFormation.y, aFormation.z + draft, fwd.y * aFormation.x + rightL.y * aFormation.y);
      dir = aBird.y >= 0.0 ? 1.0 : -1.0;
      bankSign = -sin(tPath) * dir * 0.22;
      // Aerodynamic wave propagating from the leader down both V arms.
      wavePhase = uTime * aBird.z + flockSeed * 14.0 + aFormation.x * 0.44;
      glide = smoothstep(-0.35, 0.50, sin(uTime * 0.34 + flockSeed * 9.0 + aFormation.x * 0.14));
    } else {
      // Cohesive soaring thermal echelon: EVERY bird shares the exact same flock omega & centre!
      float ang = aBird.y * uTime + flockSeed * 6.2831 + aFormation.x;
      float breathe = sin(uTime * 0.18 + flockSeed * 9.0) * 1.6;
      float rad = max(6.0, aFlock.w + aFormation.y + breathe);
      float bob = sin(uTime * 0.26 + flockSeed * 7.0 + aFormation.x * 0.7) * 1.4;
      centre = aFlock.xyz + vec3(cos(ang) * rad, aFormation.z + bob, sin(ang) * rad);
      dir = aBird.y >= 0.0 ? 1.0 : -1.0;
      fwd = normalize(vec2(-sin(ang), cos(ang)) * dir);
      bankSign = 0.34 * dir;
      wavePhase = uTime * aBird.z + flockSeed * 11.0 + aFormation.x * 1.6;
      glide = smoothstep(-0.30, 0.48, sin(uTime * 0.40 + flockSeed * 13.0 + aFormation.x * 0.45));
    }

    vec2 right = vec2(-fwd.y, fwd.x);
    vec3 p = position * aBird.w;
    // Swallow / gull / crane wing cadence: graceful synchronized glides punctuated by steady beats.
    float flap = sin(wavePhase) * mix(isV ? 0.28 : 0.10, 1.0, glide);
    float span = abs(position.x);
    p.y += span * span * aBird.w * flap * (isV ? 0.72 : 0.80);
    // Bank cleanly into the turn.
    p.y += position.x * aBird.w * bankSign;

    // The material is opaque, so a far bird fades by shrinking into its own centre.
    vFade = (1.0 - smoothstep(uFadeFar * 0.68, uFadeFar, length((modelViewMatrix * vec4(centre, 1.0)).xyz))) * uAltFade;
    vec3 world = centre + vec3(right.x * p.x + fwd.x * p.z, p.y, right.y * p.x + fwd.y * p.z) * vFade;
    vec4 mv = modelViewMatrix * vec4(world, 1.0);
    // Natural gull/swallow/crane plumage: darker charcoal-slate primary wingtips & sunlit dorsal catch
    float tipDark = smoothstep(0.58, 0.98, span);
    vTint = mix(aTint, aTint * vec3(0.38, 0.40, 0.46), tipDark * 0.80);
    float dorsalCatch = clamp(0.48 + flap * 0.30 + position.y * 2.8 + smoothstep(-0.22, 0.42, position.z) * 0.10, 0.0, 1.0);
    vShade = mix(0.68, 1.05, dorsalCatch);
    // Warm sun along the back and leading edge.
    float rim = smoothstep(0.55, 1.0, dorsalCatch) * smoothstep(-0.20, 0.20, position.z);
    vTint = mix(vTint, vTint * vec3(1.20, 1.07, 0.88) + vec3(0.09, 0.055, 0.02), rim * 0.6);
    #ifdef USE_FOG
      vFogDepth = -mv.z;
    #endif
    gl_Position = projectionMatrix * mv;
  }
`;

const FLAT_FRAG = /* glsl */ `
  uniform float uLight;
  uniform vec3 fogColor;
  #ifdef USE_FOG
    varying float vFogDepth;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear;
      uniform float fogFar;
    #endif
  #endif
  varying vec3 vTint;
  varying float vShade;
  varying float vFade;

  void main() {
    if (vFade < 0.02) discard;
    vec3 col = vTint * vShade * uLight;
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fogF = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      col = mix(col, fogColor, fogF);
    #endif
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const PENNANT_VERT = /* glsl */ `
  attribute vec4 aOrigin; // xyz: hang point, w: yaw
  attribute vec4 aParams; // x: seed, y: size
  attribute vec3 aTint;
  uniform float uTime;
  uniform float uFadeFar;
  uniform float uAltFade;
  varying vec3 vTint;
  varying float vShade;
  varying float vFade;
  #ifdef USE_FOG
    varying float vFogDepth;
  #endif

  void main() {
    float seed = aParams.x;
    vec3 p = position * aParams.y;
    // Flutter grows toward the pennant tip (local -y).
    float tip = clamp(-position.y, 0.0, 1.0);
    float gust = 0.78 + 0.22 * sin(uTime * 1.3 + aOrigin.x * 0.21 + aOrigin.z * 0.17);
    float wave = (sin(uTime * 5.2 + seed * 13.0 + tip * 3.4) * 0.22 + sin(uTime * 8.7 + seed * 5.0 + tip * 6.8) * 0.07) * gust;
    p.z += wave * tip * aParams.y;
    // The cross-breeze swings the tip and curls it up as the wave passes.
    p.x += sin(uTime * 3.1 + seed * 7.0 + tip * 2.2) * 0.09 * gust * tip * aParams.y;
    p.y += abs(wave) * 0.35 * tip * tip * aParams.y;
    vFade = (1.0 - smoothstep(uFadeFar * 0.7, uFadeFar, length((modelViewMatrix * vec4(aOrigin.xyz, 1.0)).xyz))) * uAltFade;
    p *= vFade;
    float cy = cos(aOrigin.w);
    float sy = sin(aOrigin.w);
    vec3 world = aOrigin.xyz + vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
    vec4 mv = modelViewMatrix * vec4(world, 1.0);
    vTint = aTint;
    vShade = 0.82 + 0.18 * wave * 4.0;
    #ifdef USE_FOG
      vFogDepth = -mv.z;
    #endif
    gl_Position = projectionMatrix * mv;
  }
`;

// ---------------------------------------------------------------- Helpers

// An emitter belongs to a parcel, not to the current ordering of the
// economic anchor list. Rebuilding an unrelated district must not
// restart the phase, puff count, size or lifetime of an existing plume.
export function hearthSeed(x:number,z:number){
  return Math.round(x*8)*7919 + Math.round(z*8)*.271;
}

function hash01(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

interface ParticleLayer {
  mesh: Mesh;
  geo: InstancedBufferGeometry;
  mat: ShaderMaterial;
  origin: InstancedBufferAttribute;
  params: InstancedBufferAttribute;
  capacity: number;
  fadeNear: { value: number };
  fadeFar: { value: number };
  color: { value: Color };
  color2: { value: Color };
  opacity: { value: number };
  altFade: { value: number };
  baseFadeNear: number;
  baseFadeFar: number;
}

const SMOKE_ROLE_WEIGHT: Partial<Record<string, number>> = {
  kiln: 1.0,
  bakery: 0.92,
  winery: 0.66,
  joinery: 0.62,
  weavery: 0.34,
  house: 0.3,
  "great house": 0.42,
};

const MAX_SMOKE_EMITTERS = 42;
const BASE_ACT1_SMOKE_EMITTERS = 22;
const PUFFS_PER_EMITTER = 7;
const MAX_GLINTS = 640;
const MAX_FOUNTAINS = 14;
const MIST_PER_FOUNTAIN = 24;
const MAX_RIVER_MIST = 52;
const MAX_MOTES = 160;
const MAX_LANTERNS = 1600;
const MAX_PENNANT_SITES = 24;
const PENNANTS_PER_SITE = 5;
const MAX_BIRDS = 84;

const FESTIVAL_PALETTE = [0xc8553d, 0xf2b134, 0x2f5d8a, 0xf4ede0, 0x7a9e3d, 0xb83b5e];

// ---------------------------------------------------------------- Factory

export function createLivingCity(): LivingCity {
  const group = new Group();
  group.name = "LivingCityVFX";

  const timeUniform = { value: 0 };
  const smokeTimeUniform = { value: 0 };
  const windUniform = { value: new Vector2(0.62, 0.31) };
  const smokeRiseScaleUniform = { value: 1.0 };
  const smokeSpeedScaleUniform = { value: 1.0 };
  const sparkleUniform = { value: 0.0 };
  let targetSmokeRiseScale = 1.0;
  let targetSmokeSpeedScale = 1.0;
  let lastAnimSec: number | null = null;
  let lastBirdsGraph: CityRoadGraph | null = null;
  let lastBirdsPlan: WorldPlan | null = null;
  let lastGlintsPlan: WorldPlan | null = null;
  const disposables: Array<{ dispose(): void }> = [];

  const quad = new PlaneGeometry(1, 1);
  disposables.push(quad);

  function makeParticleLayer(
    name: string,
    mode: number,
    capacity: number,
    blending: Blending,
    fadeNear: number,
    fadeFar: number,
  ): ParticleLayer {
    const geo = new InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute("position", quad.getAttribute("position"));
    geo.setAttribute("uv", quad.getAttribute("uv"));
    const origin = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    const params = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    geo.setAttribute("aOrigin", origin);
    geo.setAttribute("aParams", params);
    geo.instanceCount = 0;

    const additive = blending === AdditiveBlending;
    const fadeNearU = { value: fadeNear };
    const fadeFarU = { value: fadeFar };
    const colorU = { value: new Color(0xffffff) };
    const color2U = { value: new Color(0xffffff) };
    const opacityU = { value: 1 };
    const altFadeU = { value: 1 };
    const uniforms = UniformsUtils.merge([UniformsLib.fog]);
    uniforms.uTime = timeUniform;
    uniforms.uSmokeTime = smokeTimeUniform;
    uniforms.uWind = windUniform;
    uniforms.uSmokeRiseScale = smokeRiseScaleUniform;
    uniforms.uSmokeSpeedScale = smokeSpeedScaleUniform;
    uniforms.uFadeNear = fadeNearU;
    uniforms.uFadeFar = fadeFarU;
    uniforms.uColor = colorU;
    uniforms.uColor2 = color2U;
    uniforms.uOpacity = opacityU;
    uniforms.uAltFade = altFadeU;
    uniforms.uSparkle = sparkleUniform;
    const mat = new ShaderMaterial({
      name: `LivingCity_${name}`,
      uniforms,
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      defines: { PARTICLE_MODE: mode, PARTICLE_ADDITIVE: additive ? 1 : 0 },
      transparent: true,
      depthWrite: false,
      blending,
      fog: true,
      side: DoubleSide,
    });
    const mesh = new Mesh(geo, mat);
    mesh.name = `LivingCity_${name}`;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = additive ? 6 : 5;
    mesh.visible = false;
    group.add(mesh);
    disposables.push(geo, mat);
    return {
      mesh,
      geo,
      mat,
      origin,
      params,
      capacity,
      fadeNear: fadeNearU,
      fadeFar: fadeFarU,
      color: colorU,
      color2: color2U,
      opacity: opacityU,
      altFade: altFadeU,
      baseFadeNear: fadeNear,
      baseFadeFar: fadeFar,
    };
  }

  const smoke = makeParticleLayer("ChimneySmoke", MODE_SMOKE, MAX_SMOKE_EMITTERS * PUFFS_PER_EMITTER, NormalBlending, 170, 330);
  const glints = makeParticleLayer("RiverGlints", MODE_GLINT, MAX_GLINTS, AdditiveBlending, 120, 300);
  const mist = makeParticleLayer("FountainMist", MODE_MIST, MAX_FOUNTAINS * MIST_PER_FOUNTAIN, NormalBlending, 90, 200);
  const riverMist = makeParticleLayer("RiverMistRibbons", MODE_RIVER_MIST, MAX_RIVER_MIST, NormalBlending, 130, 340);
  const motes = makeParticleLayer("SunMotes", MODE_MOTE, MAX_MOTES, AdditiveBlending, 70, 190);
  const lanterns = makeParticleLayer("DawnLanterns", MODE_LANTERN, MAX_LANTERNS, AdditiveBlending, 380, 900);
  const lanternSeatRank = new InstancedBufferAttribute(new Float32Array(MAX_LANTERNS), 1);
  lanterns.geo.setAttribute("aSeatRank", lanternSeatRank);
  const lanternInferProgress = { value: 0.0 };
  const lanternInferMode = { value: 0.0 }; // 0 = live, 1 = shutting, 2 = machine
  lanterns.mat.uniforms.uInferProgress = lanternInferProgress;
  lanterns.mat.uniforms.uInferMode = lanternInferMode;
  const particleLayers = [smoke, glints, mist, riverMist, motes, lanterns];

  // ---------------------------------------------------------------- Birds (sleek 18-vertex swept-wing gulls & swallows)
  const birdBase = new BufferGeometry();
  // Slender fuselage, arched forward wrists, tapered swept primaries & forked tail (x: span, y: camber, z: forward)
  const N = [0, 0.02, 0.44];
  const C = [0, -0.005, -0.18];
  const WL = [-0.46, 0.055, 0.16];
  const EL = [-0.32, 0.015, -0.06];
  const TipL = [-1.0, -0.02, -0.24];
  const TailBaseL = [-0.11, 0.0, -0.04];
  const TailL = [-0.13, -0.015, -0.42];
  const WR = [0.46, 0.055, 0.16];
  const ER = [0.32, 0.015, -0.06];
  const TipR = [1.0, -0.02, -0.24];
  const TailBaseR = [0.11, 0.0, -0.04];
  const TailR = [0.13, -0.015, -0.42];
  // 6 sculpted triangles = 18 vertices total (0 extra draw calls)
  const birdVerts = [
    ...N, ...WL, ...C,
    ...WL, ...TipL, ...EL,
    ...C, ...TailL, ...TailBaseL,
    ...N, ...C, ...WR,
    ...WR, ...ER, ...TipR,
    ...C, ...TailBaseR, ...TailR,
  ];
  birdBase.setAttribute("position", new Float32BufferAttribute(birdVerts, 3));
  const birdGeo = new InstancedBufferGeometry();
  birdGeo.setAttribute("position", birdBase.getAttribute("position"));
  const birdFlock = new InstancedBufferAttribute(new Float32Array(MAX_BIRDS * 4), 4);
  const birdParams = new InstancedBufferAttribute(new Float32Array(MAX_BIRDS * 4), 4);
  const birdFormation = new InstancedBufferAttribute(new Float32Array(MAX_BIRDS * 4), 4);
  const birdTint = new InstancedBufferAttribute(new Float32Array(MAX_BIRDS * 3), 3);
  birdGeo.setAttribute("aFlock", birdFlock);
  birdGeo.setAttribute("aBird", birdParams);
  birdGeo.setAttribute("aFormation", birdFormation);
  birdGeo.setAttribute("aTint", birdTint);
  birdGeo.instanceCount = 0;
  const birdFadeFar = { value: 580 };
  const birdLight = { value: 1 };
  const birdUniforms = UniformsUtils.merge([UniformsLib.fog]);
  birdUniforms.uTime = timeUniform;
  birdUniforms.uFadeFar = birdFadeFar;
  birdUniforms.uLight = birdLight;
  const birdAltFade = { value: 1 };
  birdUniforms.uAltFade = birdAltFade;
  const birdMat = new ShaderMaterial({
    name: "LivingCity_Birds",
    uniforms: birdUniforms,
    vertexShader: BIRD_VERT,
    fragmentShader: FLAT_FRAG,
    side: DoubleSide,
    fog: true,
  });
  const birdMesh = new Mesh(birdGeo, birdMat);
  birdMesh.name = "LivingCity_Birds";
  birdMesh.frustumCulled = false;
  birdMesh.matrixAutoUpdate = false;
  birdMesh.visible = false;
  group.add(birdMesh);
  disposables.push(birdBase, birdGeo, birdMat);

  // ---------------------------------------------------------------- Festival market pennants
  const pennantBase = new BufferGeometry();
  // Triangle hanging from a horizontal cord: top edge at y = 0, tip at y = -1.
  pennantBase.setAttribute("position", new Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0, -1, 0], 3));
  const pennantGeo = new InstancedBufferGeometry();
  pennantGeo.setAttribute("position", pennantBase.getAttribute("position"));
  const pennantOrigin = new InstancedBufferAttribute(new Float32Array(MAX_PENNANT_SITES * PENNANTS_PER_SITE * 4), 4);
  const pennantParams = new InstancedBufferAttribute(new Float32Array(MAX_PENNANT_SITES * PENNANTS_PER_SITE * 4), 4);
  const pennantTint = new InstancedBufferAttribute(new Float32Array(MAX_PENNANT_SITES * PENNANTS_PER_SITE * 3), 3);
  pennantGeo.setAttribute("aOrigin", pennantOrigin);
  pennantGeo.setAttribute("aParams", pennantParams);
  pennantGeo.setAttribute("aTint", pennantTint);
  pennantGeo.instanceCount = 0;
  const pennantFadeFar = { value: 230 };
  const pennantLight = { value: 1 };
  const pennantUniforms = UniformsUtils.merge([UniformsLib.fog]);
  pennantUniforms.uTime = timeUniform;
  pennantUniforms.uFadeFar = pennantFadeFar;
  pennantUniforms.uLight = pennantLight;
  const pennantAltFade = { value: 1 };
  pennantUniforms.uAltFade = pennantAltFade;
  const pennantMat = new ShaderMaterial({
    name: "LivingCity_Pennants",
    uniforms: pennantUniforms,
    vertexShader: PENNANT_VERT,
    fragmentShader: FLAT_FRAG,
    side: DoubleSide,
    fog: true,
  });
  const pennantMesh = new Mesh(pennantGeo, pennantMat);
  pennantMesh.name = "LivingCity_Pennants";
  pennantMesh.frustumCulled = false;
  pennantMesh.matrixAutoUpdate = false;
  pennantMesh.visible = false;
  group.add(pennantMesh);
  disposables.push(pennantBase, pennantGeo, pennantMat);

  // ---------------------------------------------------------------- State
  let view: InfoView = "city";
  let splitCompare = false;
  let splitHalfVisible = true;
  let enabled = true;
  let atmosphere: AtmospherePreset = "golden_harbor";
  let drawMult = 1.0;
  let baseDrawMult = 1.0;
  let renderTier: "interactive" | "studio" | "cinema_4k" = "interactive";
  let focusX = 0;
  let focusZ = 0;
  let altitude = 140;
  let lastSmokeFocusX = 1e9;
  let lastSmokeFocusZ = 1e9;
  let smokeEmitterCount = 0;
  let smokeEmitterBudget = BASE_ACT1_SMOKE_EMITTERS;
  let prosperityStage = 3;
  let prosperityLoads = 0;
  let inferenceMode: "live" | "shutting" | "machine" = "live";
  let inferenceOrder: readonly string[] = [];
  let shuttingAutoProgress = 0;
  let shuttingManual = false;
  let smokeOpacityMult = 1.0;
  let cachedLanternSeatIds: (string | null)[] = [];
  function updateLanternSeatRanks() {
    const rankArr = lanternSeatRank.array as Float32Array;
    const order = inferenceOrder;
    const rankMap = new Map<string, number>();
    const total = Math.max(1, order.length);
    for (let i = 0; i < order.length; i++) rankMap.set(order[i]!, i / total);
    for (let p = 0; p < cachedLanternSeatIds.length && p < MAX_LANTERNS; p++) {
      const seat = cachedLanternSeatIds[p];
      if (seat && rankMap.has(seat)) {
        rankArr[p] = rankMap.get(seat)!;
      } else {
        // Fallback deterministic rank so unmapped/castle lanterns dim gracefully in order
        rankArr[p] = 0.08 + hash01(p * 1.618 + 3.1) * 0.84;
      }
    }
    lanternSeatRank.needsUpdate = true;
  }

  let cachedAnchors: ReadonlyArray<EconomicBuildingAnchor> = [];
  let cachedExtraStacks: ReadonlyArray<{ x: number; y: number; z: number }> = [];
  let cachedSteampunkAnchors: ReadonlyArray<{ x: number; y: number; z: number }> = [];
  let machineEraVisual: MachineEraVisualState = { active: false, progress: 0, regime: "none", gainRatio: 1, scoreMultiplier: 1 };
  // Reused smoke selection scratch (grown only on rebuild -> zero per-frame allocations).
  let smokeScoreIdx: number[] = [];
  let smokeScoreVal: Float32Array = new Float32Array(0);

  const _col = new Color();

  // River & coastal harbor glints (35% redistributed into coastal harbor basin & flanking coves when coastal).
  function populateRiverGlints(plan: WorldPlan) {
    lastGlintsPlan = plan;
    const arr = glints.origin.array as Float32Array;
    const prm = glints.params.array as Float32Array;
    if (plan.kind === "coastal") {
      const harborCount = Math.round(MAX_GLINTS * 0.35);
      const canalCount = MAX_GLINTS - harborCount;
      const hx = plan.harbor.x;
      const hz = plan.seafrontZ;
      const hwHarbor = Math.max(24, plan.harbor.width * 1.45);
      const gy = plan.seaLevel + 0.08;
      for (let i = 0; i < MAX_GLINTS; i++) {
        if (i < harborCount) {
          // 35% sparkling across coastal harbor basin, pier apron & flanking coves
          const u = hash01(i * 11.7 + 0.9);
          const v = hash01(i * 7.3 + 2.1);
          const inBasin = u < 0.62;
          const x = inBasin
            ? hx + (hash01(i * 17.3 + 3.7) * 2 - 1) * hwHarbor
            : (hash01(i * 5.9 + 1.1) > 0.5 ? 1 : -1) * (hwHarbor * 0.8 + hash01(i * 13.1) * plan.seafrontHalfWidth * 0.55);
          const z = inBasin
            ? hz - plan.harbor.depth * 0.25 + v * (plan.harbor.depth * 2.25 + 48)
            : hz + 6 + v * 78;
          arr[i * 3] = x;
          arr[i * 3 + 1] = gy;
          arr[i * 3 + 2] = z;
          prm[i * 4] = hash01(i * 1.37 + 0.5);
          prm[i * 4 + 1] = 0;
          prm[i * 4 + 2] = 0.68 + hash01(i * 4.1) * 0.56;
          prm[i * 4 + 3] = 1;
        } else {
          // 65% along the main canal & outer river approach
          const k = i - harborCount;
          const zMin = plan.canalRange[0];
          const zMax = plan.seafrontZ;
          const z = zMin + ((zMax - zMin) * (k + hash01(i * 5.3))) / canalCount;
          const cw = plan.canalHalfWidth(z);
          const x = plan.canalCenterX(z) + (hash01(i * 7.7 + 1.3) * 2 - 1) * cw * 0.78;
          arr[i * 3] = x;
          arr[i * 3 + 1] = gy;
          arr[i * 3 + 2] = z;
          prm[i * 4] = hash01(i * 1.37 + 0.5);
          prm[i * 4 + 1] = 0;
          prm[i * 4 + 2] = 0.56 + hash01(i * 4.1) * 0.52;
          prm[i * 4 + 3] = 1;
        }
      }
    } else {
      const ribbon = Math.round(MAX_GLINTS * 0.71);
      for (let i = 0; i < MAX_GLINTS; i++) {
        const heroBand = i >= ribbon;
        const z = heroBand
          ? -145 + (290 * (i - ribbon + hash01(i * 5.3))) / (MAX_GLINTS - ribbon)
          : -460 + (920 * (i + hash01(i * 3.1))) / ribbon;
        const hw = riverHalfWidth(z);
        const x = riverCenterX(z) + (hash01(i * 7.7 + 1.3) * 2 - 1) * hw * 0.80;
        arr[i * 3] = x;
        arr[i * 3 + 1] = -0.38;
        arr[i * 3 + 2] = z;
        prm[i * 4] = hash01(i * 1.37 + 0.5);
        prm[i * 4 + 1] = 0;
        prm[i * 4 + 2] = (heroBand ? 0.62 : 0.55) + hash01(i * 4.1) * 0.58;
        prm[i * 4 + 3] = 1;
      }
    }
    glints.origin.needsUpdate = true;
    glints.params.needsUpdate = true;
    glints.geo.instanceCount = MAX_GLINTS;
  }
  populateRiverGlints(getActiveWorldPlan());

  // Low drifting golden-hour mist ribbons skimming gently along the curved Euphrates surface.
  {
    const arr = riverMist.origin.array as Float32Array;
    const prm = riverMist.params.array as Float32Array;
    for (let i = 0; i < MAX_RIVER_MIST; i++) {
      const z = -220 + (440 * (i + hash01(i * 4.7 + 0.2))) / MAX_RIVER_MIST;
      const hw = riverHalfWidth(z);
      const x = riverCenterX(z) + (hash01(i * 6.3 + 2.1) * 2 - 1) * hw * 0.68;
      arr[i * 3] = x;
      arr[i * 3 + 1] = -0.18 + hash01(i * 2.9) * 0.62;
      arr[i * 3 + 2] = z;
      prm[i * 4] = hash01(i * 3.17 + 0.9);
      prm[i * 4 + 1] = hash01(i * 8.13 + 1.4);
      prm[i * 4 + 2] = 2.6 + hash01(i * 5.7) * 2.4;
      prm[i * 4 + 3] = 18.0 + hash01(i * 1.93) * 14.0;
    }
    riverMist.origin.needsUpdate = true;
    riverMist.params.needsUpdate = true;
    riverMist.geo.instanceCount = MAX_RIVER_MIST;
  }

  function selectSmokeEmitters() {
    lastSmokeFocusX = focusX;
    lastSmokeFocusZ = focusZ;
    const anchors = cachedAnchors;
    const n = anchors.length;
    if (smokeScoreVal.length < n) {
      smokeScoreVal = new Float32Array(Math.max(n, 64));
      smokeScoreIdx = new Array<number>(Math.max(n, 64));
    }
    const radius = 210 * drawMult;
    const r2 = radius * radius;
    let cand = 0;
    for (let i = 0; i < n; i++) {
      const a = anchors[i]!;
      let w = 0;
      if (a.kind === "castle") w = 0.55;
      else if (a.kind === "role" && a.role) {
        w = SMOKE_ROLE_WEIGHT[a.role] ?? 0;
        // L7+ Sumer-Steampunk mid-rise guild halls & civic roofs vent gentle warm boiler steam!
        if (w <= 0 && (a.level ?? 1) >= 7) w = 0.44;
        // Workshops only smoke while actively working; houses always keep a hearth going.
        if (w > 0 && a.role !== "house" && a.role !== "great house" && a.working <= 0) w *= 0.25;
      }
      if (w <= 0) continue;
      const dx = a.x - focusX;
      const dz = a.z - focusZ;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      // Deterministic per-building variety so not every house smokes.
      const jitter = hash01(hearthSeed(a.x,a.z)*1.618);
      if (a.role === "house" && jitter < 0.55) continue;
      smokeScoreVal[i] = w * (0.75 + 0.5 * jitter) / (1 + Math.sqrt(d2) / 70);
      smokeScoreIdx[cand++] = i;
    }
    const arr = smoke.origin.array as Float32Array;
    const prm = smoke.params.array as Float32Array;
    const maxPuffs = MAX_SMOKE_EMITTERS * PUFFS_PER_EMITTER;
    let p = 0;
    let usedEmitters = 0;
    // Curated spatial spacing so smoke wisps breathe naturally across the city and NEVER stack into smog!
    const minSpacing = machineEraVisual.active ? 15.0 : 18.5;
    const minSpacing2 = minSpacing * minSpacing;
    const pickedX: number[] = [];
    const pickedZ: number[] = [];
    const isWellSpaced = (x: number, z: number): boolean => {
      for (let pi = 0; pi < pickedX.length; pi++) {
        const dx = x - pickedX[pi]!;
        const dz = z - pickedZ[pi]!;
        if (dx * dx + dz * dz < minSpacing2) return false;
      }
      return true;
    };

    // 1. In Act II Machine Era, pick a curated well-spaced subset of newly risen kiln towers with slow, varied hearth plumes
    const extraCap = machineEraVisual.active && cachedExtraStacks.length > 0
      ? Math.min(smokeEmitterBudget, Math.ceil(smokeEmitterBudget * 0.58))
      : 0;
    for (let si = 0; si < cachedExtraStacks.length && usedEmitters < extraCap && usedEmitters < MAX_SMOKE_EMITTERS; si++) {
      const st = cachedExtraStacks[si]!;
      if (!isWellSpaced(st.x, st.z)) continue;
      pickedX.push(st.x);
      pickedZ.push(st.z);
      usedEmitters++;
      // Slow lazy 13..25s wisp lifecycle + varied puff count (3..7) + irregular golden-ratio staggered offsets!
      const site = hearthSeed(st.x,st.z);
      const life = 13.0 + hash01(site * 3.17 + 0.9) * 12.0;
      const emitterSeed = hash01(site * 1.61803 + 7.7);
      const puffCount = 3 + Math.min(4, Math.floor(hash01(site * 5.73 + 2.1) * 5));
      const baseSize = 0.65 + hash01(site * 8.13 + 1.4) * 0.85;
      for (let j = 0; j < puffCount && p < maxPuffs; j++, p++) {
        const phaseJitter = (hash01(site * 23.7 + j * 11.3) - 0.5) * (0.46 / puffCount);
        arr[p * 3] = st.x;
        arr[p * 3 + 1] = st.y;
        arr[p * 3 + 2] = st.z;
        prm[p * 4] = hash01(site * 17.3 + j * 4.1);
        prm[p * 4 + 1] = ((j / puffCount + emitterSeed + phaseJitter) % 1 + 1) % 1;
        prm[p * 4 + 2] = baseSize * (0.78 + hash01(site * 6.7 + j * 2.9) * 0.52);
        prm[p * 4 + 3] = life * (0.88 + hash01(site * 4.1 + j * 3.3) * 0.24);
      }
    }

    // 1b. Subtle warm artisan chimney wisps rising from active kilns & bakeries (cozy Classic ERiDU craft atmosphere!)
    if (cachedSteampunkAnchors.length > 0 && usedEmitters < MAX_SMOKE_EMITTERS) {
      const steamCap = Math.min(
        MAX_SMOKE_EMITTERS,
        usedEmitters + Math.min(14, Math.max(8, Math.ceil(smokeEmitterBudget * 0.48))),
      );
      for (let si = 0; si < cachedSteampunkAnchors.length && usedEmitters < steamCap; si++) {
        const st = cachedSteampunkAnchors[si]!;
        const dx = st.x - focusX;
        const dz = st.z - focusZ;
        if (dx * dx + dz * dz > r2) continue;
        if (!isWellSpaced(st.x, st.z)) continue;
        pickedX.push(st.x);
        pickedZ.push(st.z);
        usedEmitters++;
        const site = hearthSeed(st.x,st.z);
        const life = 13.0 + hash01(site * 4.31 + 1.3) * 11.0;
        const emitterSeed = hash01(site * 1.61803 + 11.9);
        const puffCount = 3 + Math.min(2, Math.floor(hash01(site * 7.19 + 0.7) * 3));
        const baseSize = 0.52 + hash01(site * 6.37 + 2.1) * 0.40;
        for (let j = 0; j < puffCount && p < maxPuffs; j++, p++) {
          const phaseJitter = (hash01(site * 19.1 + j * 13.7) - 0.5) * (0.42 / puffCount);
          arr[p * 3] = st.x;
          arr[p * 3 + 1] = st.y;
          arr[p * 3 + 2] = st.z;
          prm[p * 4] = hash01(site * 15.7 + j * 5.3);
          prm[p * 4 + 1] = ((j / puffCount + emitterSeed + phaseJitter) % 1 + 1) % 1;
          prm[p * 4 + 2] = baseSize * (0.82 + hash01(site * 5.9 + j * 3.1) * 0.42);
          prm[p * 4 + 3] = life * (0.88 + hash01(site * 3.9 + j * 4.7) * 0.24);
        }
      }
    }

    // 2. Fill remaining smoke emitter budget from real D100 kilns, bakeries, wineries, joineries & houses near focus (well spaced!)
    const targetEmitters = Math.min(MAX_SMOKE_EMITTERS, smokeEmitterBudget);
    const sortLimit = Math.min(cand, targetEmitters * 4);
    for (let k = 0; k < sortLimit; k++) {
      let best = k;
      for (let j = k + 1; j < cand; j++) {
        if (smokeScoreVal[smokeScoreIdx[j]!]! > smokeScoreVal[smokeScoreIdx[best]!]!) best = j;
      }
      if (best !== k) {
        const tmp = smokeScoreIdx[k]!;
        smokeScoreIdx[k] = smokeScoreIdx[best]!;
        smokeScoreIdx[best] = tmp;
      }
    }
    for (let k = 0; k < sortLimit && usedEmitters < targetEmitters; k++) {
      const ai = smokeScoreIdx[k]!;
      const a = anchors[ai]!;
      const isCastle = a.kind === "castle";
      const isHouse = a.role === "house" || a.role === "great house";
      const lvl = Math.max(1, a.level || 1);
      // Chimney sits toward the rear corner of the footprint (local +x / -z), rotated by building yaw.
      const lx = (a.halfW || 2) * (isCastle ? 0.3 : 0.42);
      const lz = -(a.halfD || 2) * (isCastle ? 0.3 : 0.32);
      const c = Math.cos(a.yaw || 0);
      const s = Math.sin(a.yaw || 0);
      const cx = a.x + lx * c + lz * s;
      const cz = a.z - lx * s + lz * c;
      if (!isWellSpaced(cx, cz)) continue;
      pickedX.push(cx);
      pickedZ.push(cz);
      usedEmitters++;
      const cy = isCastle
        ? (lvl >= 4 ? 16.0 + lvl * 1.35 : 12.5)
        : lvl >= 4
          ? 2.6 + lvl * 1.15
          : isHouse
            ? 2.7 + lvl * 0.75
            : 3.1 + lvl * 0.95;
      const strength = isCastle ? 1.05 : a.role === "kiln" ? 1.15 : isHouse ? 0.65 : 0.88;
      // Slow lazy 14..28s hearth wisp lifecycle + varied puff count (3..7) + organic irregular timing!
      const site = hearthSeed(a.x,a.z);
      const life = (isHouse ? 16.0 : 14.0) + hash01(site * 2.31 + 0.4) * 12.0;
      const emitterSeed = hash01(site * 1.61803 + 3.3);
      const puffCount = 3 + Math.min(4, Math.floor(hash01(site * 6.19 + 1.7) * 5));
      for (let j = 0; j < puffCount && p < maxPuffs; j++, p++) {
        const phaseJitter = (hash01(site * 19.3 + j * 9.7) - 0.5) * (0.46 / puffCount);
        arr[p * 3] = cx;
        arr[p * 3 + 1] = cy;
        arr[p * 3 + 2] = cz;
        prm[p * 4] = hash01(site * 13.1 + j * 3.7);
        prm[p * 4 + 1] = ((j / puffCount + emitterSeed + phaseJitter) % 1 + 1) % 1;
        prm[p * 4 + 2] = (0.58 + hash01(site * 5.3 + j * 2.7) * 0.92) * strength;
        prm[p * 4 + 3] = life * (0.88 + hash01(site * 3.7 + j * 5.1) * 0.24);
      }
    }
    smokeEmitterCount = usedEmitters;
    smoke.geo.instanceCount = p;
    smoke.origin.needsUpdate = true;
    smoke.params.needsUpdate = true;
  }

  function rebuild(
    graph: CityRoadGraph,
    anchors: ReadonlyArray<EconomicBuildingAnchor>,
    decor?: LivingCityDecorAnchors,
  ) {
    cachedAnchors = anchors;
    selectSmokeEmitters();

    // --- Fountain water spray droplets (delicate sparkling arcs splashing back into the basin)
    const fountains = decor?.fountains ?? [];
    {
      const arr = mist.origin.array as Float32Array;
      const prm = mist.params.array as Float32Array;
      const fCount = Math.min(MAX_FOUNTAINS, fountains.length);
      let p = 0;
      for (let f = 0; f < fCount; f++) {
        const ft = fountains[f]!;
        for (let j = 0; j < MIST_PER_FOUNTAIN; j++, p++) {
          arr[p * 3] = ft.x;
          arr[p * 3 + 1] = ft.y + 0.85;
          arr[p * 3 + 2] = ft.z;
          prm[p * 4] = hash01(f * 31.7 + j * 2.9);
          prm[p * 4 + 1] = (j / MIST_PER_FOUNTAIN + hash01(f * 3.3 + j * 1.7) * 0.14) % 1;
          prm[p * 4 + 2] = 0.085 + hash01(f * 7.1 + j) * 0.095;
          prm[p * 4 + 3] = 1.05 + hash01(f + j * 0.37) * 0.45;
        }
      }
      mist.geo.instanceCount = p;
      mist.origin.needsUpdate = true;
      mist.params.needsUpdate = true;
    }

    // --- Golden-hour sun motes over the Castle forum, fountains & markets
    {
      const hubs: Array<{ x: number; z: number; r: number }> = [];
      const castle = graph.nodes[0];
      if (castle) hubs.push({ x: castle.x, z: castle.z, r: 26 });
      for (let i = 0; i < fountains.length && hubs.length < 10; i++) hubs.push({ x: fountains[i]!.x, z: fountains[i]!.z, r: 12 });
      const markets = decor?.markets ?? [];
      for (let i = 0; i < markets.length && hubs.length < 14; i++) hubs.push({ x: markets[i]!.x, z: markets[i]!.z, r: 10 });
      const arr = motes.origin.array as Float32Array;
      const prm = motes.params.array as Float32Array;
      let p = 0;
      if (hubs.length > 0) {
        for (; p < MAX_MOTES; p++) {
          const h = hubs[p % hubs.length]!;
          const ang = hash01(p * 2.71) * Math.PI * 2;
          const rr = Math.sqrt(hash01(p * 5.13 + 0.7)) * h.r;
          arr[p * 3] = h.x + Math.cos(ang) * rr;
          arr[p * 3 + 1] = 1.6 + hash01(p * 9.7) * 7.5;
          arr[p * 3 + 2] = h.z + Math.sin(ang) * rr;
          prm[p * 4] = hash01(p * 1.91 + 4.2);
          prm[p * 4 + 1] = 0;
          prm[p * 4 + 2] = 0.22 + hash01(p * 3.3) * 0.22;
          prm[p * 4 + 3] = 1;
        }
      }
      motes.geo.instanceCount = p;
      motes.origin.needsUpdate = true;
      motes.params.needsUpdate = true;
    }

    // --- Suppress arbitrary wall-hashed floating white lantern billboard orbs off real lamp fixtures (see #758).
    {
      lanterns.geo.instanceCount = 0;
      lanterns.origin.needsUpdate = true;
      lanterns.params.needsUpdate = true;
      cachedLanternSeatIds = [];
      updateLanternSeatRanks();
    }

    // --- Festival pennant bunting over market stalls & market monuments
    {
      const sites: Array<{ x: number; y: number; z: number; yaw: number }> = [];
      const markets = decor?.markets ?? [];
      for (let i = 0; i < markets.length && sites.length < MAX_PENNANT_SITES; i++) sites.push(markets[i]!);
      for (let i = 0; i < anchors.length && sites.length < MAX_PENNANT_SITES; i++) {
        const a = anchors[i]!;
        if (a.kind === "monument" && /market|tavern/i.test(a.monumentName ?? "")) {
          sites.push({ x: a.x, y: 0, z: a.z + (a.halfD || 3) * 1.1, yaw: a.yaw || 0 });
        }
      }
      const ori = pennantOrigin.array as Float32Array;
      const prm = pennantParams.array as Float32Array;
      const tint = pennantTint.array as Float32Array;
      let p = 0;
      for (let si = 0; si < sites.length; si++) {
        const st = sites[si]!;
        const c = Math.cos(st.yaw);
        const s = Math.sin(st.yaw);
        for (let j = 0; j < PENNANTS_PER_SITE; j++, p++) {
          const lx = (j - (PENNANTS_PER_SITE - 1) * 0.5) * 0.78;
          const sag = 0.22 * (1 - Math.pow((2 * j) / (PENNANTS_PER_SITE - 1) - 1, 2));
          ori[p * 4] = st.x + lx * c;
          ori[p * 4 + 1] = st.y + 3.5 - sag;
          ori[p * 4 + 2] = st.z - lx * s;
          ori[p * 4 + 3] = st.yaw;
          prm[p * 4] = hash01(si * 7.7 + j * 1.3);
          prm[p * 4 + 1] = 0.62;
          prm[p * 4 + 2] = 0;
          prm[p * 4 + 3] = 0;
          _col.setHex(FESTIVAL_PALETTE[(si * 2 + j) % FESTIVAL_PALETTE.length]!);
          tint[p * 3] = _col.r;
          tint[p * 3 + 1] = _col.g;
          tint[p * 3 + 2] = _col.b;
        }
      }
      pennantGeo.instanceCount = p;
      pennantOrigin.needsUpdate = true;
      pennantParams.needsUpdate = true;
      pennantTint.needsUpdate = true;
    }

    const activePlan = getActiveWorldPlan();
    if (activePlan !== lastGlintsPlan) {
      populateRiverGlints(activePlan);
    }

    // --- Organized Bird Flocks:
    //     * Cohesive soaring thermal echelons (swallows over Castle & river bend, white gulls over Harbor & Pharos lighthouse)
    //     * Majestic migratory V-formation skeins (ibis/cranes/swallows) sweeping across the valley sky
    // Only rebuild bird flocks when the river/city graph or world plan actually changes (never jitter on day-to-day lot updates).
    if (graph !== lastBirdsGraph || activePlan !== lastBirdsPlan) {
      lastBirdsGraph = graph;
      lastBirdsPlan = activePlan;
      const castle = graph.nodes[0] ?? { x: 0, z: 0 };
      const bridge = graph.bridges[0];
      const bendZ = bridge ? bridge.z : 30;
      const bendX = bridge ? bridge.x : riverCenterX(bendZ);
      const harbor = graph.harborPos ?? { x: riverCenterX(-120), z: -120 };
      const lighthouseFlock = activePlan.kind === "coastal"
        ? [{ x: activePlan.lighthouse.x, y: 26, z: activePlan.lighthouse.z, r: 20, count: 12, kind: "gull" as const, dir: -1 as const }]
        : [];
      const flocks: ReadonlyArray<{
        x: number;
        y: number;
        z: number;
        r: number;
        count: number;
        kind: "swallow" | "gull" | "highSwallow" | "vCrane" | "vSwallow";
        dir: 1 | -1;
      }> = [
        // 1. Cohesive swallow thermal circling cleanly above the Castle spire
        { x: castle.x, y: 36, z: castle.z, r: 26, count: 12, kind: "swallow", dir: 1 },
        // 2. Cohesive swallow thermal circling over the river bend & bridge
        { x: bendX, y: 28, z: bendZ, r: 34, count: 11, kind: "swallow", dir: -1 },
        // 3. White-winged harbor gulls soaring lazily in a wide circle above the pier
        { x: harbor.x, y: 22, z: harbor.z, r: 22, count: 10, kind: "gull", dir: 1 },
        // 4. High-altitude sunlit swallow thermal drifting over the valley ridge
        { x: bendX + 18, y: 54, z: bendZ - 26, r: 54, count: 10, kind: "highSwallow", dir: -1 },
        // 5. Migratory V-formation skein #1: white river ibis / cranes crossing the valley
        { x: bendX - 10, y: 42, z: bendZ - 18, r: 118, count: 9, kind: "vCrane", dir: 1 },
        // 6. Migratory V-formation skein #2: dark swallows cruising high over the harbor horizon
        { x: harbor.x + 24, y: 49, z: harbor.z + 32, r: 132, count: 9, kind: "vSwallow", dir: -1 },
        // 7. Distant high V-formation skein #3: cranes framing the golden-hour skyline
        { x: castle.x + 36, y: 62, z: castle.z - 42, r: 148, count: 7, kind: "vCrane", dir: 1 },
        // 8. Coastal white seagull thermal orbiting the Pharos lighthouse (12 birds -> 80/84 total)
        ...lighthouseFlock,
      ];
      const fl = birdFlock.array as Float32Array;
      const bp = birdParams.array as Float32Array;
      const bf = birdFormation.array as Float32Array;
      const bt = birdTint.array as Float32Array;
      let b = 0;
      for (let f = 0; f < flocks.length; f++) {
        const fk = flocks[f]!;
        const dir = fk.dir;
        const isV = fk.kind === "vCrane" || fk.kind === "vSwallow";
        const flockSeed = 0.13 + hash01(f * 29.3 + 4.7) * 0.85;
        const sharedOmega = dir * (
          fk.kind === "vCrane" ? 0.088 :
          fk.kind === "vSwallow" ? 0.112 :
          fk.kind === "highSwallow" ? 0.11 :
          fk.kind === "gull" ? 0.155 :
          0.225
        );
        const sharedWingFreq =
          fk.kind === "vCrane" ? 4.8 :
          fk.kind === "vSwallow" ? 8.2 :
          fk.kind === "highSwallow" ? 7.6 :
          fk.kind === "gull" ? 5.8 :
          9.4;

        for (let j = 0; j < fk.count && b < MAX_BIRDS; j++, b++) {
          const seed = hash01(f * 19.3 + j * 2.17);
          fl[b * 4] = fk.x;
          fl[b * 4 + 1] = fk.y;
          fl[b * 4 + 2] = fk.z;
          fl[b * 4 + 3] = fk.r;
          bp[b * 4] = seed;
          bp[b * 4 + 1] = sharedOmega;
          bp[b * 4 + 2] = sharedWingFreq;
          bp[b * 4 + 3] =
            fk.kind === "vCrane" ? 0.88 + (j === 0 ? 0.08 : 0) :
            fk.kind === "vSwallow" ? 0.58 + (j === 0 ? 0.05 : 0) :
            fk.kind === "highSwallow" ? 0.46 + seed * 0.10 :
            fk.kind === "gull" ? 0.72 + seed * 0.14 :
            0.52 + seed * 0.10;

          if (isV) {
            // Exact V-formation chevron: leader at (0,0), wings stepped cleanly backward & outward.
            const rank = j === 0 ? 0 : Math.ceil(j / 2);
            const side = j === 0 ? 0 : (j % 2 === 1 ? 1 : -1);
            const backStep = fk.kind === "vCrane" ? 2.85 : 2.15;
            const latStep = fk.kind === "vCrane" ? 2.45 : 1.85;
            // Subtle natural asymmetry so the skein breathes like real wild birds.
            const asym = rank === 0 ? 0 : (side > 0 ? 0.18 : -0.14) * rank;
            bf[b * 4] = -rank * backStep + asym;
            bf[b * 4 + 1] = side * rank * latStep;
            bf[b * 4 + 2] = rank * (fk.kind === "vCrane" ? 0.24 : 0.16);
            bf[b * 4 + 3] = -flockSeed; // negative encodes V-formation skein
          } else {
            // Cohesive staggered echelon / soaring ring: evenly spaced with subtle tiering, zero chaos.
            const arcSpan = fk.kind === "gull" ? Math.PI * 1.45 : Math.PI * 1.65;
            const slotAng = (j / fk.count) * arcSpan + (hash01(f * 7.1 + j * 3.3) - 0.5) * 0.18;
            const radTier = ((j % 3) - 1) * (fk.kind === "highSwallow" ? 3.2 : 2.2);
            const altTier = ((j % 4) - 1.5) * (fk.kind === "gull" ? 1.4 : 1.7);
            bf[b * 4] = slotAng;
            bf[b * 4 + 1] = radTier;
            bf[b * 4 + 2] = altTier;
            bf[b * 4 + 3] = flockSeed; // positive encodes cohesive thermal echelon
          }

          _col.setHex(
            fk.kind === "gull" || fk.kind === "vCrane"
              ? (seed > 0.40 ? 0xf2eee6 : 0xe0dad0)
              : fk.kind === "highSwallow" || fk.kind === "vSwallow"
                ? 0x3b3844
                : 0x302c36,
          );
          bt[b * 3] = _col.r;
          bt[b * 3 + 1] = _col.g;
          bt[b * 3 + 2] = _col.b;
        }
      }
      birdGeo.instanceCount = b;
      birdFlock.needsUpdate = true;
      birdParams.needsUpdate = true;
      birdFormation.needsUpdate = true;
      birdTint.needsUpdate = true;
    }

    syncVisibility();
  }

  function applyAtmosphereLook() {
    if (atmosphere === "synthwave_dawn") {
      smoke.color.value.setHex(machineEraVisual.active ? 0xe6d0be : 0xb4a4a8);
      smoke.color2.value.setHex(machineEraVisual.active ? 0x907466 : 0x685c66);
      smoke.opacity.value = machineEraVisual.active ? 0.36 : 0.25;
      glints.color.value.setRGB(1.50, 0.98, 0.52);
      glints.color2.value.setRGB(0.75, 0.42, 0.22);
      glints.opacity.value = 0.34;
      mist.color.value.setHex(0xc9cdd4);
      mist.opacity.value = 0.44;
      riverMist.color.value.setHex(0xb0a8a4);
      riverMist.color2.value.setHex(0x5e636e);
      riverMist.opacity.value = 0.16;
      motes.opacity.value = 0.0;
      lanterns.color.value.setRGB(3.4, 2.1, 0.85);
      lanterns.color2.value.setRGB(1.5, 0.72, 0.22);
      lanterns.opacity.value = 1.0;
      birdLight.value = 0.55;
      pennantLight.value = 0.55;
      sparkleUniform.value = 0.8;
    } else if (atmosphere === "dawn_rise") {
      smoke.color.value.setHex(machineEraVisual.active ? 0xf0d6cc : 0xe4c6c0);
      smoke.color2.value.setHex(machineEraVisual.active ? 0x9e7d86 : 0x7e6878);
      smoke.opacity.value = machineEraVisual.active ? 0.34 : 0.27;
      glints.color.value.setRGB(1.55, 1.14, 0.82);
      glints.color2.value.setRGB(0.84, 0.54, 0.44);
      glints.opacity.value = 0.38;
      mist.color.value.setHex(0xdcb8be);
      mist.opacity.value = 0.48;
      riverMist.color.value.setHex(0xeab5a6);
      riverMist.color2.value.setHex(0x7c637a);
      riverMist.opacity.value = 0.18;
      motes.color.value.setRGB(2.2, 1.55, 1.15);
      motes.color2.value.setRGB(0.88, 0.52, 0.42);
      motes.opacity.value = 0.36;
      lanterns.color.value.setRGB(3.1, 2.0, 1.05);
      lanterns.color2.value.setRGB(1.45, 0.78, 0.36);
      lanterns.opacity.value = 0.52;
      birdLight.value = 0.80;
      pennantLight.value = 0.88;
      sparkleUniform.value = 0.55;
    } else if (atmosphere === "mediterranean_noon" || atmosphere === "nordic_crisp") {
      smoke.color.value.setHex(machineEraVisual.active ? 0xfcf2e2 : 0xf6f3ec);
      smoke.color2.value.setHex(machineEraVisual.active ? 0xdec4a6 : 0xd8d6d0);
      smoke.opacity.value = machineEraVisual.active ? 0.34 : 0.29;
      glints.color.value.setRGB(1.45, 1.50, 1.48);
      glints.color2.value.setRGB(0.68, 0.86, 0.92);
      glints.opacity.value = 0.36;
      mist.color.value.setHex(0xeaf6ff);
      mist.opacity.value = 0.62;
      riverMist.color.value.setHex(0xf4f9fc);
      riverMist.color2.value.setHex(0xc9dfe6);
      riverMist.opacity.value = 0.12;
      motes.color.value.setRGB(1.8, 1.7, 1.4);
      motes.color2.value.setRGB(0.6, 0.55, 0.4);
      motes.opacity.value = 0.18;
      lanterns.opacity.value = 0.0;
      birdLight.value = 1.0;
      pennantLight.value = 1.0;
      sparkleUniform.value = 0.0;
    } else {
      // golden_hour — warm backlit amber-ivory hearth wisps with soft sandstone belly shadow
      smoke.color.value.setHex(machineEraVisual.active ? 0xfcf2e2 : 0xf6efe2);
      smoke.color2.value.setHex(machineEraVisual.active ? 0xdec4a6 : 0xd8cfc2);
      smoke.opacity.value = machineEraVisual.active ? 0.34 : 0.30;
      glints.color.value.setRGB(1.55, 1.32, 0.86);
      glints.color2.value.setRGB(0.82, 0.70, 0.44);
      glints.opacity.value = 0.44;
      mist.color.value.setHex(0xf4f8ff);
      mist.opacity.value = 0.58;
      riverMist.color.value.setHex(0xffe8c6);
      riverMist.color2.value.setHex(0xdcb98f);
      riverMist.opacity.value = 0.19;
      motes.color.value.setRGB(2.4, 1.85, 0.95);
      motes.color2.value.setRGB(0.9, 0.6, 0.25);
      motes.opacity.value = 0.6;
      lanterns.opacity.value = 0.0;
      birdLight.value = 0.92;
      pennantLight.value = 1.05;
      sparkleUniform.value = 0.3;
    }
    const maxSmokeOp = machineEraVisual.active ? 0.54 : 0.41;
    smoke.opacity.value = Math.min(maxSmokeOp, smoke.opacity.value * smokeOpacityMult * 1.25);
    const prosperityBoost = 0.86 + Math.min(3, prosperityStage) * 0.055 + Math.min(0.08, prosperityLoads * 0.008);
    glints.opacity.value = Math.min(0.56, glints.opacity.value * prosperityBoost);
    // Day-100 "The Last Thought" ceremony lantern palette override
    if (inferenceMode === "machine") {
      // Steady, desaturated architectural slate tone (zero neon cyan!)
      lanterns.color.value.setRGB(1.22, 1.32, 1.44);
      lanterns.color2.value.setRGB(0.54, 0.60, 0.68);
      lanterns.opacity.value = atmosphere === "synthwave_dawn" ? 0.68 : 0.30;
    } else if (inferenceMode === "shutting") {
      lanterns.color.value.setRGB(3.4, 2.1, 0.85);
      lanterns.color2.value.setRGB(1.5, 0.72, 0.22);
      lanterns.opacity.value = Math.max(lanterns.opacity.value, 0.82);
    }
    syncVisibility();
  }

  function setMachineEraVisual(
    visual: MachineEraVisualState,
    extraStacks?: ReadonlyArray<{ x: number; y: number; z: number }>,
  ) {
    const prevBudget = smokeEmitterBudget;
    const prevExtraLen = cachedExtraStacks.length;
    machineEraVisual = { ...visual };
    if (extraStacks) cachedExtraStacks = extraStacks;
    if (!visual.active) {
      smokeEmitterBudget = BASE_ACT1_SMOKE_EMITTERS;
      targetSmokeRiseScale = 1.0;
      targetSmokeSpeedScale = 1.0;
      smokeOpacityMult = 1.0;
      cachedExtraStacks = [];
    } else {
      const isStalled =
        visual.regime === "stalled" ||
        visual.regime === "reversal" ||
        visual.regime === "incomplete" ||
        visual.regime === "undefined";
      if (isStalled) {
        smokeEmitterBudget = 8;
        targetSmokeRiseScale = 0.58;
        targetSmokeSpeedScale = 0.42;
        smokeOpacityMult = 0.48;
      } else {
        const mult = Math.max(1, visual.scoreMultiplier ?? 1 + visual.progress * 36);
        const surge = Math.max(0, Math.min(1, Math.log2(mult) / Math.log2(32)));
        // Clear, lazy feathered Act II D400 kiln smoke: 32..44 well-spaced emitters, tall gentle rise (<= 1.52× / 1.28×), crisp warm backlit amber-ivory wisps (up to 0.54) against smoked-umber twilight!
        smokeEmitterBudget = Math.min(MAX_SMOKE_EMITTERS, Math.round(32 + 12 * surge));
        targetSmokeRiseScale = 1.0 + 0.52 * surge;
        targetSmokeSpeedScale = 1.0 + 0.28 * surge;
        smokeOpacityMult = 1.28 + 0.38 * surge;
      }
    }
    applyAtmosphereLook();
    const extraChanged = cachedExtraStacks.length !== prevExtraLen;
    if ((smokeEmitterBudget !== prevBudget || extraChanged) && (cachedAnchors.length > 0 || cachedExtraStacks.length > 0)) {
      selectSmokeEmitters();
    }
  }

  let effects:import("./graphics").Graphics|undefined;
  /** Sets how much of an effect is left at this height: all below `from`, none from `to`. */
  function fadeByAltitude(fade: { value: number }, from: number, to: number): boolean {
    const t = Math.max(0, Math.min(1, (altitude / drawMult - from) / (to - from)));
    fade.value = 1 - t * t * (3 - 2 * t);
    return fade.value > 0;
  }
  function syncVisibility() {
    // Split Compare: Left half is ALWAYS the sunlit City (visible), Right analysis half hidden per-render.
    const active = enabled && (splitCompare ? splitHalfVisible : view === "city");
    group.visible = active;
    if (!active) return;
    const smokeUp = fadeByAltitude(smoke.altFade, 260, 320);
    const glintsUp = fadeByAltitude(glints.altFade, 230, 290);
    const mistUp = fadeByAltitude(mist.altFade, 130, 175);
    const riverMistUp = fadeByAltitude(riverMist.altFade, 190, 250);
    const birdsUp = fadeByAltitude(birdAltFade, 480, 560);
    const pennantsUp = fadeByAltitude(pennantAltFade, 180, 230);
    smoke.mesh.visible = effects?.smoke!==false && smoke.geo.instanceCount > 0 && smokeUp;
    glints.mesh.visible = effects?.glints!==false && glints.opacity.value > 0 && glintsUp;
    mist.mesh.visible = effects?.haze!=='off' && mist.geo.instanceCount > 0 && mistUp;
    riverMist.mesh.visible = effects?.haze!=='off' && riverMist.geo.instanceCount > 0 && riverMist.opacity.value > 0 && riverMistUp;
    // Floating golden sun-motes / ember dots disabled per user direction.
    motes.mesh.visible = false;
    lanterns.mesh.visible = lanterns.geo.instanceCount > 0 && lanterns.opacity.value > 0;
    birdMesh.visible = effects?.birds!==false && birdGeo.instanceCount > 0 && birdsUp;
    pennantMesh.visible = pennantGeo.instanceCount > 0 && pennantsUp;
  }

  function applyEffectiveDrawMult() {
    const next = renderTier === "cinema_4k" ? Math.max(2.45, baseDrawMult) : baseDrawMult;
    if (Math.abs(next - drawMult) < 1e-4) return;
    drawMult = next;
    for (const l of particleLayers) {
      l.fadeNear.value = l.baseFadeNear * next;
      l.fadeFar.value = l.baseFadeFar * next;
    }
    birdFadeFar.value = 580 * next;
    pennantFadeFar.value = 230 * next;
    if (cachedAnchors.length > 0) selectSmokeEmitters();
  }

  function setDrawDistanceMultiplier(mult: number) {
    const next = Math.max(0.4, Math.min(3.0, Number.isFinite(mult) ? mult : 1));
    if (Math.abs(next - baseDrawMult) < 1e-4) return;
    baseDrawMult = next;
    applyEffectiveDrawMult();
    syncVisibility();
  }

  function setRenderTier(tier: "interactive" | "studio" | "cinema_4k") {
    if (renderTier === tier) return;
    renderTier = tier;
    applyEffectiveDrawMult();
    syncVisibility();
  }

  function setCameraState(fx: number, fz: number, alt: number) {
    focusX = fx;
    focusZ = fz;
    altitude = alt;
    const dx = fx - lastSmokeFocusX;
    const dz = fz - lastSmokeFocusZ;
    if (cachedAnchors.length > 0 && dx * dx + dz * dz > 28 * 28) selectSmokeEmitters();
    syncVisibility();
  }

  function setView(next: InfoView, split: boolean) {
    view = next;
    splitCompare = split;
    syncVisibility();
  }

  function setSplitHalfVisible(visible: boolean) {
    if (splitHalfVisible === visible && group.visible === (enabled && visible)) return;
    splitHalfVisible = visible;
    syncVisibility();
  }

  function setEnabled(next: boolean) {
    if (enabled === next) return;
    enabled = next;
    syncVisibility();
  }

  // Particle lighting follows the wall-clock grade even while the simulation is paused.
  const fxColors = particleLayers.flatMap(layer => [layer.color.value, layer.color2.value]);
  const fxLevels = [...particleLayers.map(layer => layer.opacity), birdLight, pennantLight];
  let fxFrame: number | undefined;
  let initializedLook = false;
  function setAtmosphere(preset: AtmospherePreset) {
    const next = resolveAtmospherePreset(preset);
    if (initializedLook && next === atmosphere) return;
    if (fxFrame !== undefined) cancelAnimationFrame(fxFrame);
    const tween = initializedLook && typeof requestAnimationFrame === "function" &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    initializedLook = true;
    atmosphere = next;
    if (!tween) {
      applyAtmosphereLook();
      return;
    }
    const start = performance.now();
    const from = fxColors.map(c => c.clone());
    const levels = fxLevels.map(u => u.value);
    applyAtmosphereLook();
    const to = fxColors.map(c => c.clone());
    const targets = fxLevels.map(u => u.value);
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / 600));
      const ease = t * t * (3 - 2 * t);
      fxColors.forEach((c, i) => c.lerpColors(from[i]!, to[i]!, ease));
      fxLevels.forEach((u, i) => { u.value = levels[i]! + (targets[i]! - levels[i]!) * ease; });
      syncVisibility();
      fxFrame = t < 1 ? requestAnimationFrame(tick) : undefined;
      if (t === 1) applyAtmosphereLook();
    };
    tick(start);
  }

  function setSteampunkSteamAnchors(anchors: ReadonlyArray<{ x: number; y: number; z: number }>) {
    cachedSteampunkAnchors = anchors;
    if (cachedAnchors.length > 0 || cachedSteampunkAnchors.length > 0) {
      selectSmokeEmitters();
    }
    syncVisibility();
  }

  function animate(elapsedSec: number) {
    const dtAnim = lastAnimSec === null ? 0 : Math.max(0, Math.min(0.25, elapsedSec - lastAnimSec));
    lastAnimSec = elapsedSec;
    timeUniform.value = elapsedSec;
    // C1-continuous phase integration so day-to-day speed/rise changes NEVER snap smoke puffs!
    smokeTimeUniform.value += dtAnim * targetSmokeSpeedScale;
    smokeSpeedScaleUniform.value = 1.0;
    if (dtAnim > 0) {
      const k = 1 - Math.exp(-dtAnim * 2.5);
      smokeRiseScaleUniform.value += (targetSmokeRiseScale - smokeRiseScaleUniform.value) * k;
      if (inferenceMode === "shutting" && !shuttingManual) {
        shuttingAutoProgress = Math.min(1.0, shuttingAutoProgress + dtAnim / 3.0);
        lanternInferProgress.value = shuttingAutoProgress;
      }
    }
  }

  function setInferenceState(
    mode: "live" | "shutting" | "machine",
    opts?: { order?: readonly string[]; progress?: number },
  ) {
    const prevMode = inferenceMode;
    inferenceMode = mode;
    if (opts?.order) {
      inferenceOrder = opts.order;
      updateLanternSeatRanks();
    }
    if (mode === "live") {
      lanternInferMode.value = 0.0;
      lanternInferProgress.value = 0.0;
      shuttingAutoProgress = 0.0;
      shuttingManual = false;
    } else if (mode === "shutting") {
      lanternInferMode.value = 1.0;
      if (typeof opts?.progress === "number" && Number.isFinite(opts.progress)) {
        shuttingManual = true;
        lanternInferProgress.value = Math.max(0, Math.min(1, opts.progress));
      } else if (prevMode !== "shutting") {
        shuttingManual = false;
        shuttingAutoProgress = 0.0;
        lanternInferProgress.value = 0.0;
      }
    } else {
      lanternInferMode.value = 2.0;
      lanternInferProgress.value = 1.0;
      shuttingManual = false;
    }
    applyAtmosphereLook();
  }

  function setProsperity(stage: number, loads = 0) {
    const clampedStage = Math.max(0, Math.min(3, Math.round(Number.isFinite(stage) ? stage : 3)));
    const clampedLoads = Math.max(0, Number.isFinite(loads) ? loads : 0);
    if (clampedStage === prosperityStage && clampedLoads === prosperityLoads) return;
    prosperityStage = clampedStage;
    prosperityLoads = clampedLoads;
    if (!machineEraVisual.active) {
      const stageBudget = [10, 15, 20, BASE_ACT1_SMOKE_EMITTERS][clampedStage] ?? BASE_ACT1_SMOKE_EMITTERS;
      const nextBudget = Math.min(MAX_SMOKE_EMITTERS, stageBudget + (clampedLoads > 8 ? 2 : 0));
      if (nextBudget !== smokeEmitterBudget) {
        smokeEmitterBudget = nextBudget;
        if (cachedAnchors.length > 0) selectSmokeEmitters();
      }
    }
    applyAtmosphereLook();
  }

  function getStats(): LivingCityStats {
    return {
      smokeEmitters: smokeEmitterCount,
      smokePuffs: smoke.geo.instanceCount,
      birds: birdGeo.instanceCount,
      glints: glints.geo.instanceCount,
      mistMotes: mist.geo.instanceCount,
      riverMist: riverMist.geo.instanceCount,
      sunMotes: motes.geo.instanceCount,
      lanterns: lanterns.geo.instanceCount,
      pennants: pennantGeo.instanceCount,
      visible: group.visible,
      enabled,
      drawDistanceMult: drawMult,
      atmosphere,
    };
  }

  function dispose() {
    if (fxFrame !== undefined) cancelAnimationFrame(fxFrame);
    group.removeFromParent();
    group.clear();
    for (const d of disposables) d.dispose();
    disposables.length = 0;
    cachedAnchors = [];
  }

  applyAtmosphereLook();

  return {
    group,
    rebuild,
    setCameraState,
    setView,
    setSplitHalfVisible,
    setEnabled,
    setEffects(settings){effects=settings;syncVisibility();},
    setAtmosphere,
    setDrawDistanceMultiplier,
    setRenderTier,
    setProsperity,
    setInferenceState,
    setMachineEraVisual,
    setSteampunkSteamAnchors,
    animate,
    getStats,
    dispose,
  };
}
