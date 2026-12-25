/** Proximity selection. The shared city event gate owns playback and release timing. */

import { cityReady } from "./city-events";
import {
  fadeOutAmbientSfx,
  isClickSfxMuted,
  playAmbientSfx,
  registerAmbientDuckListener,
  resolveClickSfxRole,
  setAmbientBedDuck,
  setAmbientBedGains,
  stopAmbientBeds,
  type AmbientBedRole,
  type ClickSfxRole,
} from "./click-sfx";

export interface SpatialEmitterInput {
  readonly role: string;
  readonly x: number;
  readonly z: number;
  readonly active?: boolean;
}

export interface SpatialEmitter {
  role: Exclude<ClickSfxRole, "default">;
  x: number;
  z: number;
  active: boolean;
}

export interface SpatialAmbientTickInput {
  readonly nowMs: number;
  readonly targetX: number;
  readonly targetZ: number;
  readonly camY: number;
  readonly hidden?: boolean;
  /** Optional projector returning NDC `screenX ∈ [-1, 1]` for gentle stereo panning. */
  readonly projectScreenX?: (x: number, z: number) => number;
  /** Optional simulation day for early-settlement density bias. */
  readonly day?: number;
  /** Optional explicit count of buildings near the camera target (otherwise inferred from scanned emitters). */
  readonly nearbyBuildingCount?: number;
  /** Optional total urban building count for density-bed classification. */
  readonly totalBuildingCount?: number;
  /** Optional proximity distance (m) to nearest trees/groves/parks (`ambient_birds_grove`). */
  readonly treeDistanceM?: number;
  /** Optional proximity distance (m) to canal/river bank (`ambient_canal_water`). */
  readonly canalDistanceM?: number;
  /** Optional proximity distance (m) to courtyard fountains / public basins (`ambient_canal_water`). */
  readonly fountainDistanceM?: number;
  /** Optional proximity distance (m) to seafront/coast (`ambient_sea_waves`). */
  readonly seaDistanceM?: number;
  /** Optional street activity level ∈ [0, 1] from walker/cart density (`ambient_crowded_street`). */
  readonly streetActivity?: number;
}

export type BedMix = Record<AmbientBedRole, number>;

export interface SpatialAmbientChoice {
  readonly role: Exclude<ClickSfxRole, "default">;
  readonly x: number;
  readonly z: number;
  readonly distance: number;
  readonly gain: number;
  readonly pan: number;
}

export const SPATIAL_AMBIENT_DEFAULTS = {
  scanIntervalMs: 2500,
  innerRadiusM: 12,
  cutoffRadiusM: 52,
  streetMaxCamY: 46,
  overviewCutoffCamY: 66,
  minIntervalMs: 7000,
  maxIntervalMs: 15000,
  roleCooldownMs: 55000,
  zoneCooldownMs: 60000,
  bedCooldownMs: 68000,
  clickHoldMs: 5000,
  clickFadeMs: 150,
  minGain: 0.14,
  maxGain: 0.24,
  maxPan: 0.65,
  bedMaxGain: 0,
  bedOverviewMinScale: 0,
  bedSmoothMs: 1800,
  bedDuckFactor: 0.22,
  groveCutoffM: 18,
  canalCutoffM: 26,
  seaCutoffM: 55,
} as const;

const ZERO_BED_MIX: BedMix = {
  ambient_farmland_bed: 0,
  ambient_settlement_bed: 0,
  ambient_city_bed: 0,
};

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Compute smooth, continuous density-reactive background bed gains crossfading
 * between `ambient_farmland_bed`, `ambient_settlement_bed`, and `ambient_city_bed`.
 */
export function computeDensityBedMix(params: {
  nearbyBuildings: number;
  totalBuildings?: number;
  camY: number;
  day?: number;
  maxGain?: number;
}): BedMix {
  const maxGain = params.maxGain ?? SPATIAL_AMBIENT_DEFAULTS.bedMaxGain;
  // Blend local density (weighted 70%) with scaled total-city maturity when available.
  const local = Math.max(0, Number.isFinite(params.nearbyBuildings) ? params.nearbyBuildings : 0);
  const totalScaled =
    typeof params.totalBuildings === "number" && Number.isFinite(params.totalBuildings)
      ? Math.max(0, params.totalBuildings) * 0.25
      : local;
  const effectiveDensity = local * 0.7 + totalScaled * 0.3;

  // Early-day settlements stay slightly warmer/quieter until they mature.
  const dayCap =
    typeof params.day === "number" && Number.isFinite(params.day)
      ? Math.min(1, Math.max(0.25, params.day / 18))
      : 1;
  const density = effectiveDensity * (0.65 + 0.35 * dayCap);

  // Farmland dominant <= 6, crossfades to Settlement across 4..12, City across 16..28.
  const toSettlement = smooth01((density - 4) / 8);
  const toCity = smooth01((density - 16) / 12);

  let farmlandW = 1 - toSettlement;
  let settlementW = toSettlement * (1 - toCity);
  let cityW = toCity;
  const sum = farmlandW + settlementW + cityW;
  if (sum > 1e-4) {
    farmlandW /= sum;
    settlementW /= sum;
    cityW /= sum;
  }

  // Keep a gentle atmospheric wash even from aerial overview (`bedOverviewMinScale`).
  const zoomScale =
    SPATIAL_AMBIENT_DEFAULTS.bedOverviewMinScale +
    (1 - SPATIAL_AMBIENT_DEFAULTS.bedOverviewMinScale) * computeZoomGain(params.camY, 44, 96);
  const level = maxGain * zoomScale;
  return {
    ambient_farmland_bed: farmlandW * level,
    ambient_settlement_bed: settlementW * level,
    ambient_city_bed: cityW * level,
  };
}

export function computeDistanceGain(
  distM: number,
  innerRadius = SPATIAL_AMBIENT_DEFAULTS.innerRadiusM,
  cutoff = SPATIAL_AMBIENT_DEFAULTS.cutoffRadiusM,
): number {
  if (!Number.isFinite(distM) || distM >= cutoff) return 0;
  if (distM <= innerRadius) return 1;
  const t = (distM - innerRadius) / Math.max(1e-4, cutoff - innerRadius);
  // Smoothstep falloff for natural acoustic attenuation.
  const s = 1 - t;
  return s * s * (3 - 2 * s);
}

export function computeZoomGain(
  camY: number,
  streetMaxY: number = SPATIAL_AMBIENT_DEFAULTS.streetMaxCamY,
  overviewCutoffY: number = SPATIAL_AMBIENT_DEFAULTS.overviewCutoffCamY,
): number {
  if (!Number.isFinite(camY) || camY >= overviewCutoffY) return 0;
  if (camY <= streetMaxY) return 1;
  const t = (camY - streetMaxY) / Math.max(1e-4, overviewCutoffY - streetMaxY);
  const s = 1 - t;
  return s * s * (3 - 2 * s);
}

export function computeAmbientPan(screenX: number): number {
  if (!Number.isFinite(screenX)) return 0;
  return Math.max(-SPATIAL_AMBIENT_DEFAULTS.maxPan, Math.min(SPATIAL_AMBIENT_DEFAULTS.maxPan, screenX * 0.65));
}

export function selectAmbientCandidate(
  emitters: readonly SpatialEmitter[],
  targetX: number,
  targetZ: number,
  camY: number,
  roleLastPlayedMs: ReadonlyMap<string, number>,
  nowMs: number,
  cooldownMs: number = SPATIAL_AMBIENT_DEFAULTS.roleCooldownMs,
  rng: () => number = Math.random,
  projectScreenX?: (x: number, z: number) => number,
  lastPlayedRole?: string | null,
): SpatialAmbientChoice | null {
  const zoomGain = computeZoomGain(camY);
  if (zoomGain <= 0.01) return null;

  // Pick the closest active emitter per eligible role (skipping roles still on cooldown
  // and strictly preventing the exact same role from playing twice in a row).
  const bestByRole = new Map<Exclude<ClickSfxRole, "default">, { emitter: SpatialEmitter; dist: number; weight: number }>();
  for (let i = 0; i < emitters.length; i++) {
    const e = emitters[i]!;
    if (!e.active) continue;
    if (lastPlayedRole && e.role === lastPlayedRole) continue;
    const last = roleLastPlayedMs.get(e.role);
    if (last !== undefined && nowMs - last < cooldownMs) continue;
    const dx = e.x - targetX;
    const dz = e.z - targetZ;
    const dist = Math.hypot(dx, dz);
    const distGain = computeDistanceGain(dist);
    if (distGain <= 0.02) continue;
    const prev = bestByRole.get(e.role);
    if (!prev || dist < prev.dist) {
      bestByRole.set(e.role, { emitter: e, dist, weight: distGain });
    }
  }
  if (bestByRole.size === 0) return null;

  let totalWeight = 0;
  for (const entry of bestByRole.values()) totalWeight += entry.weight;
  if (totalWeight <= 0) return null;

  let roll = Math.max(0, Math.min(0.9999, rng())) * totalWeight;
  let chosen: { emitter: SpatialEmitter; dist: number; weight: number } | null = null;
  for (const entry of bestByRole.values()) {
    roll -= entry.weight;
    chosen = entry;
    if (roll <= 0) break;
  }
  if (!chosen) return null;

  const baseGain =
    SPATIAL_AMBIENT_DEFAULTS.minGain +
    (SPATIAL_AMBIENT_DEFAULTS.maxGain - SPATIAL_AMBIENT_DEFAULTS.minGain) * chosen.weight;
  const gain = Math.min(SPATIAL_AMBIENT_DEFAULTS.maxGain, baseGain * zoomGain);
  const rawScreenX = projectScreenX ? projectScreenX(chosen.emitter.x, chosen.emitter.z) : 0;
  const pan = computeAmbientPan(rawScreenX);
  return {
    role: chosen.emitter.role,
    x: chosen.emitter.x,
    z: chosen.emitter.z,
    distance: chosen.dist,
    gain,
    pan,
  };
}

export interface SpatialAmbientOptions {
  rng?: () => number;
  playFn?: (role: Exclude<ClickSfxRole, "default">, opts: { gain: number; pan: number }) => void;
  fadeOutFn?: (fadeMs: number) => void;
  isMutedFn?: () => boolean;
  setBedGainsFn?: (gains: Readonly<BedMix>) => void;
  setBedDuckFn?: (factor: number, rampMs?: number) => void;
  stopBedsFn?: () => void;
  registerDuckHook?: boolean;
}

export interface SpatialAmbientScheduler {
  notifyUserGesture(): void;
  hasUserGesture(): boolean;
  setMuted(next: boolean): void;
  isMuted(): boolean;
  onUserClickPriority(nowMs: number): void;
  scanEmitters(buildings: readonly SpatialEmitterInput[], force?: boolean, nowMs?: number): number;
  tick(input: SpatialAmbientTickInput): SpatialAmbientChoice | null;
  getBedMix(): BedMix;
  getNextPlayMs(): number;
  getHoldUntilMs(): number;
  dispose(): void;
}

export function createSpatialAmbientScheduler(opts: SpatialAmbientOptions = {}): SpatialAmbientScheduler {
  const rng = opts.rng ?? Math.random;
  const playFn = opts.playFn ?? playAmbientSfx;
  const fadeOutFn = opts.fadeOutFn ?? fadeOutAmbientSfx;
  const isMutedFn = opts.isMutedFn ?? isClickSfxMuted;
  const setBedGainsFn = opts.setBedGainsFn ?? setAmbientBedGains;
  const setBedDuckFn = opts.setBedDuckFn ?? setAmbientBedDuck;
  const stopBedsFn = opts.stopBedsFn ?? stopAmbientBeds;

  const emitters: SpatialEmitter[] = [];
  const tickEmitters: SpatialEmitter[] = [];
  const roleLastPlayedMs = new Map<string, number>();
  const curBed: BedMix = { ...ZERO_BED_MIX };

  let gestureSeen = false;
  let localMuted = false;
  let lastScanMs = -Infinity;
  let lastTickMs = -Infinity;
  let holdUntilMs = 0;
  let duckActive = false;
  let nextPlayMs = 0;
  let lastPlayedRole: string | null = null;
  let disposed = false;

  const scheduleNext = (fromMs: number) => {
    const span = SPATIAL_AMBIENT_DEFAULTS.maxIntervalMs - SPATIAL_AMBIENT_DEFAULTS.minIntervalMs;
    nextPlayMs = fromMs + SPATIAL_AMBIENT_DEFAULTS.minIntervalMs + Math.round(rng() * span);
  };

  // Continuous looping background beds are disabled (eliminates 5s loop buzz).
  // All beds now play strictly as calm, occasional one-shot ambient swells via `tick()`.
  const resetBeds = () => {
    curBed.ambient_farmland_bed = 0;
    curBed.ambient_settlement_bed = 0;
    curBed.ambient_city_bed = 0;
    stopBedsFn();
  };

  const selectDominantBedRole = (nearbyBuildings: number, totalBuildings: number, day?: number): AmbientBedRole => {
    const mix = computeDensityBedMix({ nearbyBuildings, totalBuildings, camY: 28, day, maxGain: 1 });
    if (mix.ambient_city_bed >= mix.ambient_settlement_bed && mix.ambient_city_bed >= mix.ambient_farmland_bed) {
      return "ambient_city_bed";
    }
    if (mix.ambient_settlement_bed >= mix.ambient_farmland_bed) return "ambient_settlement_bed";
    return "ambient_farmland_bed";
  };

  const onUserClickPriority = (nowMs: number) => {
    fadeOutFn(SPATIAL_AMBIENT_DEFAULTS.clickFadeMs);
    duckActive = true;
    setBedDuckFn(SPATIAL_AMBIENT_DEFAULTS.bedDuckFactor, SPATIAL_AMBIENT_DEFAULTS.clickFadeMs);
    holdUntilMs = Math.max(holdUntilMs, nowMs + SPATIAL_AMBIENT_DEFAULTS.clickHoldMs);
    if (nextPlayMs < holdUntilMs) scheduleNext(holdUntilMs - SPATIAL_AMBIENT_DEFAULTS.minIntervalMs * 0.4);
  };

  const unregisterDuck =
    opts.registerDuckHook !== false
      ? registerAmbientDuckListener(() => onUserClickPriority(typeof performance !== "undefined" ? performance.now() : Date.now()))
      : null;

  return {
    notifyUserGesture() {
      gestureSeen = true;
    },
    hasUserGesture: () => gestureSeen,
    setMuted(next: boolean) {
      localMuted = next;
      if (next) {
        fadeOutFn(SPATIAL_AMBIENT_DEFAULTS.clickFadeMs);
        resetBeds();
      }
    },
    isMuted: () => localMuted || isMutedFn(),
    onUserClickPriority,
    scanEmitters(buildings, force = false, nowMs = typeof performance !== "undefined" ? performance.now() : Date.now()) {
      if (!force && nowMs - lastScanMs < SPATIAL_AMBIENT_DEFAULTS.scanIntervalMs) return emitters.length;
      lastScanMs = nowMs;
      emitters.length = 0;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i]!;
        const role = resolveClickSfxRole(b.role);
        if (role === "default" || role === "walker") continue;
        // Skip bed roles from discrete one-shot emitter list; beds are driven continuously.
        if (role === "ambient_farmland_bed" || role === "ambient_settlement_bed" || role === "ambient_city_bed") continue;
        emitters.push({
          role,
          x: b.x,
          z: b.z,
          active: b.active !== false,
        });
      }
      return emitters.length;
    },
    tick(input) {
      if (disposed || !gestureSeen || localMuted || isMutedFn() || input.hidden) {
        if (input.hidden || localMuted || isMutedFn()) resetBeds();
        return null;
      }

      // Compute dt for smooth continuous bed crossfades.
      const dtMs = Number.isFinite(lastTickMs) ? Math.max(0, Math.min(2000, input.nowMs - lastTickMs)) : 250;
      lastTickMs = input.nowMs;

      // Count nearby building emitters when caller doesn't supply explicit nearbyBuildingCount.
      let inferredNearby = 0;
      if (input.nearbyBuildingCount === undefined) {
        const rSq = SPATIAL_AMBIENT_DEFAULTS.cutoffRadiusM * SPATIAL_AMBIENT_DEFAULTS.cutoffRadiusM;
        for (let i = 0; i < emitters.length; i++) {
          const e = emitters[i]!;
          if (!e.active) continue;
          const dx = e.x - input.targetX;
          const dz = e.z - input.targetZ;
          if (dx * dx + dz * dz <= rSq) inferredNearby++;
        }
      }
      // Keep continuous looping bed elements permanently stopped (zero 5s buzz!).
      const nearbyBuildings = input.nearbyBuildingCount ?? inferredNearby;
      const bedMixPreview = computeDensityBedMix({
        nearbyBuildings,
        totalBuildings: input.totalBuildingCount ?? emitters.length,
        camY: input.camY,
        day: input.day,
        maxGain: SPATIAL_AMBIENT_DEFAULTS.minGain,
      });
      curBed.ambient_farmland_bed = 0;
      curBed.ambient_settlement_bed = 0;
      curBed.ambient_city_bed = 0;
      void bedMixPreview;
      setBedGainsFn(curBed);

      if (input.nowMs < holdUntilMs) return null;
      if (duckActive) {
        duckActive = false;
        setBedDuckFn(1.0, 450);
      }

      if (nextPlayMs === 0) {
        scheduleNext(input.nowMs);
        return null;
      }
      if (input.nowMs < nextPlayMs) return null;

      // Immediately attenuate / skip when zoomed out to aerial overview (`camY >= 66m`).
      if (computeZoomGain(input.camY) <= 0.01) {
        scheduleNext(input.nowMs);
        return null;
      }

      // Merge tight spatial zone proximity triggers + occasional one-shot density swell (zero loop buzz!).
      let candidatePool: readonly SpatialEmitter[] = emitters;
      const waterDistM =
        typeof input.canalDistanceM === "number" && typeof input.fountainDistanceM === "number"
          ? Math.min(input.canalDistanceM, input.fountainDistanceM)
          : input.canalDistanceM ?? input.fountainDistanceM;
      // Suppress woodland birds on heavily crowded urban streets so zones stay acoustically distinct
      const birdsEligible =
        typeof input.treeDistanceM === "number" &&
        input.treeDistanceM < SPATIAL_AMBIENT_DEFAULTS.groveCutoffM &&
        (input.streetActivity ?? 0) < 0.72;
      const hasZones =
        birdsEligible ||
        (typeof waterDistM === "number" && waterDistM < SPATIAL_AMBIENT_DEFAULTS.canalCutoffM) ||
        (typeof input.seaDistanceM === "number" && input.seaDistanceM < SPATIAL_AMBIENT_DEFAULTS.seaCutoffM) ||
        (typeof input.streetActivity === "number" && input.streetActivity >= 0.58) ||
        typeof input.day === "number";
      if (hasZones) {
        tickEmitters.length = 0;
        for (let i = 0; i < emitters.length; i++) tickEmitters.push(emitters[i]!);
        if (birdsEligible && typeof input.treeDistanceM === "number") {
          const mapped = (input.treeDistanceM / SPATIAL_AMBIENT_DEFAULTS.groveCutoffM) * SPATIAL_AMBIENT_DEFAULTS.cutoffRadiusM;
          tickEmitters.push({ role: "ambient_birds_grove", x: input.targetX + mapped, z: input.targetZ, active: true });
        }
        if (typeof waterDistM === "number" && waterDistM < SPATIAL_AMBIENT_DEFAULTS.canalCutoffM) {
          const mapped = (waterDistM / SPATIAL_AMBIENT_DEFAULTS.canalCutoffM) * SPATIAL_AMBIENT_DEFAULTS.cutoffRadiusM;
          tickEmitters.push({ role: "ambient_canal_water", x: input.targetX, z: input.targetZ + mapped, active: true });
        }
        if (typeof input.seaDistanceM === "number" && input.seaDistanceM < SPATIAL_AMBIENT_DEFAULTS.seaCutoffM) {
          const mappedDist = (input.seaDistanceM / SPATIAL_AMBIENT_DEFAULTS.seaCutoffM) * SPATIAL_AMBIENT_DEFAULTS.cutoffRadiusM;
          tickEmitters.push({ role: "ambient_sea_waves", x: input.targetX, z: input.targetZ + mappedDist, active: true });
        }
        if (typeof input.streetActivity === "number" && input.streetActivity >= 0.58) {
          const mappedDist = (1 - Math.min(1, input.streetActivity)) * 28;
          tickEmitters.push({ role: "ambient_crowded_street", x: input.targetX + mappedDist, z: input.targetZ, active: true });
        }
        // Calm occasional one-shot ambient bed swell (68s per-bed cooldown, never looped!).
        if (typeof input.day === "number") {
          const bedRole = selectDominantBedRole(nearbyBuildings, input.totalBuildingCount ?? emitters.length, input.day);
          const lastBed = roleLastPlayedMs.get(bedRole);
          if (lastBed === undefined || input.nowMs - lastBed >= SPATIAL_AMBIENT_DEFAULTS.bedCooldownMs) {
            tickEmitters.push({ role: bedRole, x: input.targetX, z: input.targetZ, active: true });
          }
        }
        candidatePool = tickEmitters;
      }
      void dtMs;

      const choice = selectAmbientCandidate(
        opts.playFn ? candidatePool : candidatePool.filter(e => cityReady(e.role)),
        input.targetX,
        input.targetZ,
        input.camY,
        roleLastPlayedMs,
        input.nowMs,
        SPATIAL_AMBIENT_DEFAULTS.roleCooldownMs,
        rng,
        input.projectScreenX,
        opts.playFn ? lastPlayedRole : null,
      );
      if (!choice) {
        if (opts.playFn) scheduleNext(input.nowMs);
        else nextPlayMs = input.nowMs + 350;
        return null;
      }
      if (!opts.playFn && !playAmbientSfx(choice.role, choice)) {
        nextPlayMs = input.nowMs + 350;
        return null;
      }
      if (opts.playFn) scheduleNext(input.nowMs);
      else nextPlayMs = input.nowMs + 7000;
      roleLastPlayedMs.set(choice.role, input.nowMs);
      lastPlayedRole = choice.role;
      if (opts.playFn) playFn(choice.role, { gain: choice.gain, pan: choice.pan });
      return choice;
    },
    getBedMix: () => ({ ...curBed }),
    getNextPlayMs: () => nextPlayMs,
    getHoldUntilMs: () => holdUntilMs,
    dispose() {
      disposed = true;
      unregisterDuck?.();
      emitters.length = 0;
      tickEmitters.length = 0;
      roleLastPlayedMs.clear();
      fadeOutFn(80);
      resetBeds();
    },
  };
}
