import {
  LIGHTHOUSE_LANTERN_THRESHOLD,
  MIN_FIRST_SUNRISE_MS,
  MIN_REPEAT_SUNRISE_MS,
  PEAK_HOLD_REPEAT_SEC,
  PEAK_HOLD_SEC,
  REDUCED_REVEAL_SEC,
  SKYLINE_TIER_RAMP,
  SKYLINE_TIER_THRESHOLDS,
  SUN_MIN_EXPOSURE,
  SUN_PEAK_EXPOSURE,
  VEIL_REVEAL_SEC,
  WORDMARK_FADE_SEC,
  sunTranslateYForExposure,
} from "./prototype/brand-intro";

export type ArrivalTrack = "catalog" | "data" | "scene" | "city" | "shaders" | "firstFrame";

export const ARRIVAL_TRACK_BASE = 0.06;
export const ARRIVAL_TRACK_WEIGHTS: Readonly<Record<ArrivalTrack, number>> = {
  catalog: 0.04,
  data: 0.14,
  scene: 0.24,
  city: 0.22,
  shaders: 0.22,
  firstFrame: 0.08,
};

/** Sprint 7 §6 timing constants. */
export const CHASE_TIME_CONSTANT_SEC = 0.35;
export const STATUS_CROSSFADE_MS = 160;
export const SKIP_FADE_MS = 220;
export const STALL_WATCHDOG_MS = 12_000;

export interface ArrivalTimingMilestone {
  label: string;
  detail: string;
  progress: number;
  msFromNavStart: number;
  msFromArrivalStart: number;
}

export interface ArrivalTimingReport {
  arrivalStartMs: number;
  finishMs: number | null;
  totalFromNavStartMs: number | null;
  totalFromArrivalMs: number | null;
  milestones: ArrivalTimingMilestone[];
}

export interface ArrivalEventRecord {
  kind: "begin" | "reveal" | "finish" | "run_switch_begin" | "run_switch_finish";
  tsMs: number;
  detail?: string;
}

declare global {
  interface Window {
    __ERIDU_BOOT_TIMING__?: ArrivalTimingReport;
    __ERIDU_ARRIVAL__?: {
      preview: (fraction: number, title?: string, detail?: string) => void;
      dismiss: () => void;
      getTiming: () => ArrivalTimingReport | null;
      getEvents: () => ArrivalEventRecord[];
    };
  }
}

const BOOT_PHASE_STORAGE_KEY = "eridu:boot-phase-ms";
const ARRIVAL_SESSION_SEEN_KEY = "eridu:arrival-seen";
function isRepeatArrivalSession(): boolean {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem(ARRIVAL_SESSION_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}
function markArrivalSessionSeen(): void {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(ARRIVAL_SESSION_SEEN_KEY, "1");
  } catch {
    /* ignore storage quota / private mode */
  }
}
const GLIDE_CEILINGS = [0.22, 0.44, 0.64, 0.80, 0.94, 1.0] as const;
const DEFAULT_PHASE_MS = [1100, 1600, 2000, 2000, 2000, 900] as const;
const TIMELINE_DURATION_MS = 1000;
const MAX_LOADING_RATE = 0.16;
const MAX_RATE_ACCEL_PER_SEC = 1.2;

// Percentage translateY in `.arrival-sun-svg` (height = 285u) and `.arrival-sun-corona` (height = 240u)
const SUN_START_U = sunTranslateYForExposure(SUN_MIN_EXPOSURE); // 88.55968u
const SUN_PEAK_U = sunTranslateYForExposure(SUN_PEAK_EXPOSURE); // 26.44048u
const SUN_START_PCT = (SUN_START_U / 285) * 100;
const SUN_PEAK_PCT = (SUN_PEAK_U / 285) * 100;
const CORONA_START_PCT = (SUN_START_U / 240) * 100;
const CORONA_PEAK_PCT = (SUN_PEAK_U / 240) * 100;

interface ArrivalWaapiRig {
  master: Animation;
  all: Animation[];
  lastRate: number;
}

/**
 * Project ERiDU v12.1 Rising-Sun Boot & Arrival (Sprint 7 §6):
 * - Runs full-screen veil AT MOST ONCE per page load (`arrivalStartedOnce`).
 * - ONE compositor-driven Web Animations API timeline per moving element (1000ms = 0..100%),
 *   steered smoothly via `updatePlaybackRate()` from a single rAF clock (350ms chase constant).
 * - Zero root `#arrival` custom-property writes during loading in WAAPI browsers.
 * - Percentage labels and `aria-valuenow` read directly from timeline `currentTime`.
 * - 12s stall watchdog surfaces a clean "Try again" button if no track advances.
 * - Beat 2 waits for 2 consecutive <20ms presented frames, then runs compositor opacity animations.
 * - Interactive skip plays a smooth 220ms compositor fade instead of cutting in 1 tick.
 */
let arrivalStartedOnce = false;
let active: HTMLElement | null = null;
let waapiRig: ArrivalWaapiRig | null = null;
let revealAnims: Animation[] = [];
let runSwitchActive = false;
let runSwitchBarEl: HTMLElement | null = null;
let runSwitchHideTimer: ReturnType<typeof setTimeout> | null = null;
let firstLightEl: HTMLElement | null = null;
let firstLightTimer: ReturnType<typeof setTimeout> | null = null;
let statusFadeTimer: ReturnType<typeof setTimeout> | null = null;
let watchdogTimer: ReturnType<typeof setInterval> | null = null;
let revealGateRaf = 0;
let revealGateTimer: ReturnType<typeof setTimeout> | null = null;
let finishSweepRaf = 0;
let finishSweepTimer: ReturnType<typeof setTimeout> | null = null;
let steerRaf = 0;
let skipCleanup: (() => void) | undefined;
let gateCleanup: (() => void) | undefined;
let currentProgress = 0;
let displayProgress = 0;
let lastRenderedPct = -1;
let lastRenderedStatus = "";
let pendingStatus = "";
let currentTitle = "Surveying the valley";
let currentDetail = "";
let telemetryRun = "";
let telemetryBytes = "";
let telemetryCity = "";
let telemetryShaders = "";
let isPreviewMode = false;
let lastTrackAdvanceMs = 0;
let stallUiShown = false;
let timing: ArrivalTimingReport | null = null;
let lastPhaseIdx = 0;
let lastPhaseEnteredMs = 0;
let measuredPhaseMs: number[] = [];

let trackValues: Record<ArrivalTrack, number> = {
  catalog: 0,
  data: 0,
  scene: 0,
  city: 0,
  shaders: 0,
  firstFrame: 0,
};

const arrivalRevealListeners = new Set<() => void>();
const arrivalCompleteListeners = new Set<() => void>();
const arrivalEvents: ArrivalEventRecord[] = [];
let arrivalRevealed = false;

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function resetTracks(): void {
  trackValues = {
    catalog: 0,
    data: 0,
    scene: 0,
    city: 0,
    shaders: 0,
    firstFrame: 0,
  };
}

/** Shared lazy-chunk retry helper (Sprint 7 §8.6). */
export async function importChunkWithRetry<T>(loader: () => Promise<T>, retries = 1, delayMs = 400): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await loader();
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastErr;
}

export function computeArrivalTrackProgress(
  values: Readonly<Record<ArrivalTrack, number>> = trackValues,
): number {
  const sum =
    ARRIVAL_TRACK_BASE +
    ARRIVAL_TRACK_WEIGHTS.catalog * clamp01(values.catalog) +
    ARRIVAL_TRACK_WEIGHTS.data * clamp01(values.data) +
    ARRIVAL_TRACK_WEIGHTS.scene * clamp01(values.scene) +
    ARRIVAL_TRACK_WEIGHTS.city * clamp01(values.city) +
    ARRIVAL_TRACK_WEIGHTS.shaders * clamp01(values.shaders) +
    ARRIVAL_TRACK_WEIGHTS.firstFrame * clamp01(values.firstFrame);
  return clamp01(sum);
}

function isReducedMotion(): boolean {
  try {
    return Boolean(typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

function readSavedPhaseTimings(): number[] {
  try {
    if (typeof localStorage === "undefined") return [...DEFAULT_PHASE_MS];
    const raw = localStorage.getItem(BOOT_PHASE_STORAGE_KEY);
    if (!raw) return [...DEFAULT_PHASE_MS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PHASE_MS];
    return DEFAULT_PHASE_MS.map((fallback, idx) => {
      const val = Number(parsed[idx]);
      return Number.isFinite(val) && val >= 400 ? Math.min(12000, Math.max(1200, val)) : fallback;
    });
  } catch {
    return [...DEFAULT_PHASE_MS];
  }
}

function savePhaseTimings(durations: number[]): void {
  try {
    if (typeof localStorage === "undefined" || durations.length === 0) return;
    const prev = readSavedPhaseTimings();
    const merged = prev.map((oldMs, idx) => {
      const cur = durations[idx];
      if (cur === undefined || !Number.isFinite(cur) || cur <= 0) return oldMs;
      return Math.round(oldMs * 0.4 + cur * 0.6);
    });
    localStorage.setItem(BOOT_PHASE_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    /* ignore storage quota / private-mode restrictions */
  }
}

function phaseIndexForProgress(p: number): number {
  for (let i = 0; i < GLIDE_CEILINGS.length; i++) {
    if (p < GLIDE_CEILINGS[i]! - 0.005) return i;
  }
  return GLIDE_CEILINGS.length - 1;
}

/** Compute the never-still target 60% of the way to the next milestone ceiling (never crossing it). */
export function computeGlideTarget(progress01: number): { target: number; ceiling: number; phaseIdx: number } {
  const p = clamp01(progress01);
  const phaseIdx = phaseIndexForProgress(p);
  const ceiling = GLIDE_CEILINGS[phaseIdx]!;
  if (p >= 0.96 || ceiling <= p) {
    return { target: p, ceiling: Math.max(ceiling, p), phaseIdx };
  }
  const target = Math.min(0.96, p + 0.60 * (ceiling - p));
  return { target, ceiling, phaseIdx };
}

function recordArrivalEvent(kind: ArrivalEventRecord["kind"], detail?: string) {
  arrivalEvents.push({
    kind,
    tsMs: Math.round(nowMs()),
    detail,
  });
  if (arrivalEvents.length > 40) arrivalEvents.shift();
}

export function getArrivalEvents(): ArrivalEventRecord[] {
  return arrivalEvents.slice();
}

export function onArrivalReveal(cb: () => void): () => void {
  if (arrivalRevealed) {
    try {
      cb();
    } catch (err) {
      console.error("onArrivalReveal callback failed", err);
    }
    return () => {};
  }
  arrivalRevealListeners.add(cb);
  return () => {
    arrivalRevealListeners.delete(cb);
  };
}

function emitArrivalReveal(recordEvent = true) {
  if (arrivalRevealed) return;
  arrivalRevealed = true;
  if (recordEvent) recordArrivalEvent("reveal");
  for (const cb of [...arrivalRevealListeners]) {
    try {
      cb();
    } catch (err) {
      console.error("onArrivalReveal callback failed", err);
    }
  }
}

export function onArrivalComplete(cb: () => void): () => void {
  arrivalCompleteListeners.add(cb);
  return () => {
    arrivalCompleteListeners.delete(cb);
  };
}

function emitArrivalComplete() {
  for (const cb of [...arrivalCompleteListeners]) {
    try {
      cb();
    } catch (err) {
      console.error("onArrivalComplete callback failed", err);
    }
  }
}

function progressToStage(clamped: number): "1" | "2" | "3" | "4" {
  if (clamped >= 0.995) return "4";
  if (clamped >= 0.62) return "3";
  if (clamped >= 0.24) return "2";
  return "1";
}

function formatStatusLine(title: string, detail: string): string {
  const cleanTitle = (title || "Surveying the valley").trim();
  const cleanDetail = (detail || "").trim();
  if (!cleanDetail || cleanDetail.toLowerCase() === "open eridu") {
    return cleanTitle;
  }
  return `${cleanTitle} · ${cleanDetail}`;
}

function recordMilestone(progress: number, label: string, detail: string) {
  if (!timing) return;
  const now = nowMs();
  const prev = timing.milestones.at(-1);
  if (prev && prev.label === label && progress < 1 && progress - prev.progress < 0.1) {
    prev.detail = detail;
    prev.progress = Number(progress.toFixed(3));
    return;
  }
  timing.milestones.push({
    label,
    detail,
    progress: Number(progress.toFixed(3)),
    msFromNavStart: Math.round(now),
    msFromArrivalStart: Math.round(now - timing.arrivalStartMs),
  });
}

function ensureRunSwitchBar(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  if (runSwitchBarEl && runSwitchBarEl.isConnected) return runSwitchBarEl;
  const bar = document.createElement("div");
  bar.id = "eridu-run-switch-bar";
  bar.setAttribute("aria-hidden", "true");
  const fill = document.createElement("div");
  fill.className = "eridu-run-switch-fill";
  bar.appendChild(fill);
  document.body.appendChild(bar);
  runSwitchBarEl = bar;
  return bar;
}

function spawnFirstLightWash(): void {
  if (typeof document === "undefined" || !document.body || isReducedMotion()) return;
  if (firstLightTimer !== null) {
    clearTimeout(firstLightTimer);
    firstLightTimer = null;
  }
  firstLightEl?.remove();
  const wash = document.createElement("div");
  wash.id = "eridu-first-light-wash";
  wash.setAttribute("aria-hidden", "true");
  document.body.appendChild(wash);
  firstLightEl = wash;
  firstLightTimer = setTimeout(() => {
    firstLightTimer = null;
    wash.remove();
    if (firstLightEl === wash) firstLightEl = null;
  }, 1500);
}

export function beginRunSwitch(initialProgress = 0.15): void {
  if (runSwitchHideTimer !== null) {
    clearTimeout(runSwitchHideTimer);
    runSwitchHideTimer = null;
  }
  runSwitchActive = true;
  const bar = ensureRunSwitchBar();
  if (bar) {
    bar.style.setProperty("--switch-progress", clamp01(initialProgress).toFixed(4));
    bar.dataset.active = "1";
  }
  recordArrivalEvent("run_switch_begin");
}

export function updateRunSwitchProgress(fraction: number): void {
  if (!runSwitchActive) return;
  const bar = ensureRunSwitchBar();
  if (bar) {
    bar.style.setProperty("--switch-progress", clamp01(fraction).toFixed(4));
    bar.dataset.active = "1";
  }
}

export function finishRunSwitch(): void {
  if (!runSwitchActive) return;
  runSwitchActive = false;
  const bar = runSwitchBarEl;
  if (bar) {
    bar.style.setProperty("--switch-progress", "1");
    runSwitchHideTimer = setTimeout(() => {
      runSwitchHideTimer = null;
      bar.dataset.active = "0";
    }, 220);
  }
  recordArrivalEvent("run_switch_finish");
}

function supportsWaapi(el: Element | null | undefined): el is Element & { animate: Element["animate"] } {
  return Boolean(el && typeof (el as Element).animate === "function");
}

function setAnimPlaybackRate(anim: Animation, rate: number): void {
  if (typeof anim.updatePlaybackRate === "function") {
    anim.updatePlaybackRate(rate);
  } else {
    anim.playbackRate = rate;
  }
}

/**
 * Create ONE compositor-driven Web Animations API timeline per moving element (duration = 1000ms).
 * Every moving element stays strictly locked to `currentTime = progress * 1000`, using transform/opacity only.
 */
function buildWaapiRig(panel: HTMLElement, initialProgress: number, reduced: boolean): ArrivalWaapiRig | null {
  const sunSvg = panel.querySelector(".arrival-sun-svg");
  const horizonL = panel.querySelector(".arrival-horizon-line--l");
  const horizonR = panel.querySelector(".arrival-horizon-line--r");
  if (!supportsWaapi(sunSvg) && !supportsWaapi(horizonL)) {
    return null;
  }

  const opts: KeyframeAnimationOptions = {
    duration: TIMELINE_DURATION_MS,
    fill: "both",
    easing: "linear",
  };
  const all: Animation[] = [];
  const startMs = clamp01(initialProgress) * TIMELINE_DURATION_MS;

  const add = (el: Element | null, keyframes: Keyframe[]): Animation | null => {
    if (!supportsWaapi(el)) return null;
    const anim = el.animate(keyframes, opts);
    anim.currentTime = startMs;
    setAnimPlaybackRate(anim, 0);
    if (reduced) {
      anim.pause();
    } else {
      anim.play();
    }
    all.push(anim);
    return anim;
  };

  // 1. Sun disc SVG (static under reduced motion)
  const sunAnim = add(
    sunSvg,
    reduced
      ? [{ transform: "translate3d(0, 0%, 0)" }, { transform: "translate3d(0, 0%, 0)" }]
      : [
          { transform: `translate3d(0, ${SUN_START_PCT.toFixed(4)}%, 0)` },
          { transform: `translate3d(0, ${SUN_PEAK_PCT.toFixed(4)}%, 0)` },
        ],
  );

  // 2. Sun corona (transform + opacity along p^1.4)
  const coronaEl = panel.querySelector(".arrival-sun-corona");
  if (coronaEl) {
    const coronaFrames: Keyframe[] = [];
    for (let i = 0; i <= 10; i++) {
      const p = i / 10;
      const pct = reduced ? 0 : CORONA_START_PCT + (CORONA_PEAK_PCT - CORONA_START_PCT) * p;
      const op = reduced ? 1 : 0.35 + 0.65 * Math.pow(p, 1.4);
      coronaFrames.push({
        offset: p,
        transform: `translate3d(0, ${pct.toFixed(4)}%, 0)`,
        opacity: Number(op.toFixed(4)),
      });
    }
    add(coronaEl, coronaFrames);
  }

  // 3. Dawn band rising behind the centered Roman horizon:
  //    Stays deep dark pre-dawn (0.03 -> 0.14) across 0..98% so contrast stays razor-sharp
  //    while the surrounding Roman silhouettes catch soft edge-bleed dawn gradients.
  //    ONLY at 98.5..100% (when loading finishes!) does the bright sunrise bloom!
  const dawnEl = panel.querySelector(".arrival-dawn-band");
  if (dawnEl) {
    add(
      dawnEl,
      reduced
        ? [{ transform: "scaleY(1)", opacity: 1 }, { transform: "scaleY(1)", opacity: 1 }]
        : [
            { offset: 0, transform: "scaleY(0.54)", opacity: 0.03 },
            { offset: 0.45, transform: "scaleY(0.58)", opacity: 0.07 },
            { offset: 0.85, transform: "scaleY(0.64)", opacity: 0.13 },
            { offset: 0.985, transform: "scaleY(0.68)", opacity: 0.15 },
            { offset: 1, transform: "scaleY(1)", opacity: 1 },
          ],
    );
  }

  // 4. Outward-expanding bright white-day dome (Light theme; hidden under dark theme wrapper):
  //    Stays strictly opacity 0 across 0..98.5% so the screen stays dark all the way through
  //    loading, then radiates outward from the centered rising sun at 100% while fading!
  const parchmentSkyEl = panel.querySelector(".arrival-parchment-sky");
  if (parchmentSkyEl) {
    add(
      parchmentSkyEl,
      reduced
        ? [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(1)", opacity: 1 }]
        : [
            { offset: 0, transform: "scale(0.06)", opacity: 0 },
            { offset: 0.985, transform: "scale(0.08)", opacity: 0 },
            { offset: 1, transform: "scale(1)", opacity: 1 },
          ],
    );
  }

  // 5. Both horizon beams (scaleX 0 -> 1)
  const hLAnim = add(horizonL, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }]);
  add(horizonR, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }]);

  // 6. Five sun rays (progressive emergence: center 0.35..0.60, inner 0.50..0.75, outer 0.65..0.90)
  const rayWindows: ReadonlyArray<readonly [string, number, number]> = [
    [".sun-ray-1", 0.65, 0.90],
    [".sun-ray-2", 0.50, 0.75],
    [".sun-ray-3", 0.35, 0.60],
    [".sun-ray-4", 0.50, 0.75],
    [".sun-ray-5", 0.65, 0.90],
  ];
  for (const [sel, start, end] of rayWindows) {
    const rayEl = panel.querySelector(sel);
    if (!rayEl) continue;
    add(
      rayEl,
      reduced
        ? [{ transform: "scale(1)" }, { transform: "scale(1)" }]
        : [
            { offset: 0, transform: "scale(0)" },
            { offset: start, transform: "scale(0)" },
            { offset: end, transform: "scale(1)" },
            { offset: 1, transform: "scale(1)" },
          ],
    );
  }

  // 7. Four Classical Roman skyline lit tiers sweeping outward from the Sovereign Citadel
  for (let i = 0; i < SKYLINE_TIER_THRESHOLDS.length; i++) {
    const tierEl = panel.querySelector(`#skyline-lit-${i + 1}`);
    if (!tierEl) continue;
    const t0 = SKYLINE_TIER_THRESHOLDS[i]!;
    const t1 = Math.min(1, t0 + SKYLINE_TIER_RAMP);
    add(
      tierEl,
      reduced
        ? [{ opacity: 1 }, { opacity: 1 }]
        : [
            { offset: 0, opacity: 0 },
            { offset: t0, opacity: 0 },
            { offset: t1, opacity: 1 },
            { offset: 1, opacity: 1 },
          ],
    );
  }

  // 8. Pharos Lighthouse watch-fire brazier (soft pre-dawn watch glow -> full golden dawn brilliance)
  const lanternEl = panel.querySelector("#skyline-lantern");
  if (lanternEl) {
    add(
      lanternEl,
      reduced
        ? [{ opacity: 1 }, { opacity: 1 }]
        : [
            { offset: 0, opacity: 0.44 },
            { offset: 0.5, opacity: 0.68 },
            { offset: LIGHTHOUSE_LANTERN_THRESHOLD, opacity: 0.86 },
            { offset: 1, opacity: 1 },
          ],
    );
  }

  // 9. Calm harbor water reflection shimmer waking beneath Citadel & Pharos
  const waterGlintEl = panel.querySelector(".arrival-water-glint");
  if (waterGlintEl) {
    add(
      waterGlintEl,
      reduced
        ? [{ opacity: 0.9 }, { opacity: 0.9 }]
        : [
            { offset: 0, opacity: 0.16 },
            { offset: 0.45, opacity: 0.56 },
            { offset: 0.85, opacity: 0.94 },
            { offset: 1, opacity: 1 },
          ],
    );
  }

  // 10. Living Roman sky layer (birds lifting off roofs + rising morning kiln/hearth smoke wisps)
  const livingEl = panel.querySelector(".arrival-living-layer");
  if (livingEl) {
    add(
      livingEl,
      reduced
        ? [{ opacity: 0.88 }, { opacity: 0.88 }]
        : [
            { offset: 0, opacity: 0.42 },
            { offset: 0.45, opacity: 0.86 },
            { offset: 0.85, opacity: 0.98 },
            { offset: 1, opacity: 1 },
          ],
    );
  }

  const master = hLAnim ?? sunAnim ?? all[0];
  if (!master) return null;
  return { master, all, lastRate: 0 };
}

function cancelWaapiRig(): void {
  if (waapiRig) {
    for (const anim of waapiRig.all) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
    waapiRig = null;
  }
}

function cancelRevealAnims(): void {
  for (const anim of revealAnims) {
    try { anim.cancel(); } catch { /* ignore */ }
  }
  revealAnims = [];
}

function formatScaleTelemetry(detail: string): string {
  const parts: string[] = [];
  if (telemetryCity) {
    parts.push(telemetryCity);
  } else if (telemetryRun) {
    parts.push(telemetryBytes ? `${telemetryRun} · ${telemetryBytes}` : telemetryRun);
  } else if (detail && detail.toLowerCase() !== "open eridu") {
    parts.push(detail);
  }
  if (telemetryShaders) {
    parts.push(telemetryShaders);
  }
  return parts.join(" · ");
}

function setStatusTextCrossFade(panel: HTMLElement, title: string, detail: string, immediate = false): void {
  const statusEl = panel.querySelector(".arrival-status") as HTMLElement | null;
  const scaleEl = panel.querySelector(".arrival-scale") as HTMLElement | null;
  const cleanTitle = (title || "Surveying the valley").trim();
  const cleanScale = formatScaleTelemetry((detail || "").trim());
  if (scaleEl) {
    const nextScale = cleanScale || ((detail || "").trim() || "Project ERiDU · v12");
    if (scaleEl.textContent !== nextScale) scaleEl.textContent = nextScale;
  }
  const formatted = scaleEl ? cleanTitle : formatStatusLine(title, detail);
  if (statusEl) {
    if (formatted === lastRenderedStatus && !pendingStatus) return;
    if (formatted === pendingStatus) return;
    if (statusFadeTimer !== null) {
      clearTimeout(statusFadeTimer);
      statusFadeTimer = null;
    }
    if (immediate || !lastRenderedStatus || isReducedMotion() || typeof statusEl.classList?.add !== "function") {
      statusEl.textContent = formatted;
      lastRenderedStatus = formatted;
      pendingStatus = "";
      statusEl.classList?.remove?.("is-fading");
      return;
    }
    // 160ms cross-fade (80ms out + 80ms in) without touching root #arrival styles
    pendingStatus = formatted;
    statusEl.classList.add("is-fading");
    statusFadeTimer = setTimeout(() => {
      statusFadeTimer = null;
      statusEl.textContent = formatted;
      lastRenderedStatus = formatted;
      pendingStatus = "";
      statusEl.classList.remove("is-fading");
    }, Math.round(STATUS_CROSSFADE_MS / 2));
    return;
  }
  // Legacy mock DOM fallback for unit tests
  const titleEl = panel.querySelector("strong");
  if (titleEl) titleEl.textContent = title;
  const detailEl = panel.querySelector(".reading span");
  if (detailEl) detailEl.textContent = detail;
  lastRenderedStatus = formatted;
}

function syncProgressLabels(panel: HTMLElement, progress01: number, writeRootFallbackVar: boolean): void {
  const clamped = clamp01(progress01);
  const pct = Math.round(clamped * 100);
  const stage = progressToStage(clamped);

  if (panel.dataset.stage !== stage) panel.dataset.stage = stage;
  const nextState = pct >= 100 ? "ready" : "loading";
  if (panel.dataset.state !== nextState) panel.dataset.state = nextState;

  // Never write root #arrival custom properties during loading when WAAPI timelines drive visuals!
  if (writeRootFallbackVar) {
    panel.style.setProperty("--arrival-progress", clamped.toFixed(4));
  }

  if (pct === lastRenderedPct && !writeRootFallbackVar) return;
  lastRenderedPct = pct;

  const pctText = `${pct}%`;
  const arrivalPctEl = panel.querySelector(".arrival-pct");
  if (arrivalPctEl) arrivalPctEl.textContent = pctText;
  const fillEl = panel.querySelector(".progress-fill") as HTMLElement | null;
  if (fillEl) fillEl.style.width = `${(clamped * 100).toFixed(1)}%`;
  const pctEl = panel.querySelector(".progress .pct");
  if (pctEl) pctEl.textContent = pctText;
  const barEl = panel.querySelector(".arrival-horizon-wrap") ?? panel.querySelector(".progress");
  if (barEl) barEl.setAttribute("aria-valuenow", String(pct));
}

function showStallRetry(panel: HTMLElement): void {
  if (stallUiShown) return;
  stallUiShown = true;
  setStatusTextCrossFade(panel, "Taking longer than expected", "Check connection or try again", true);
  const reading = panel.querySelector(".reading");
  if (!reading || reading.querySelector(".arrival-retry-btn")) return;
  if (typeof document === "undefined" || typeof document.createElement !== "function") return;
  const wrap = document.createElement("div");
  wrap.className = "arrival-retry-wrap";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ui-btn ui-btn--outline arrival-retry-btn";
  btn.textContent = "Try again";
  btn.onclick = () => {
    if (typeof location !== "undefined" && typeof location.reload === "function") {
      location.reload();
    }
  };
  wrap.appendChild(btn);
  reading.appendChild(wrap);
}

function hideStallRetry(panel: HTMLElement): void {
  if (!stallUiShown) return;
  stallUiShown = false;
  const wrap = panel.querySelector(".arrival-retry-wrap");
  wrap?.remove?.();
}

function startWatchdog(panel: HTMLElement): void {
  stopWatchdog();
  if (typeof setInterval !== "function") return;
  lastTrackAdvanceMs = nowMs();
  stallUiShown = false;
  watchdogTimer = setInterval(() => {
    if (!active || active !== panel || isPreviewMode) {
      stopWatchdog();
      return;
    }
    if (nowMs() - lastTrackAdvanceMs >= STALL_WATCHDOG_MS) {
      showStallRetry(panel);
    }
  }, 1000);
}

function stopWatchdog(): void {
  if (watchdogTimer !== null) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
}

function stopSteering(): void {
  if (steerRaf) {
    cancelAnimationFrame(steerRaf);
    steerRaf = 0;
  }
}

/**
 * Single rAF clock steering the WAAPI compositor timelines via `updatePlaybackRate()`.
 * - `displayProgress` reads directly from `waapiRig.master.currentTime / 1000`.
 * - Chases `targetProgress` with a 350ms time constant and gently eases toward the learned phase soft ceiling.
 * - Never moves backward and never reaches 100% before `finishArrival()`.
 */
function startSteeringLoop(panel: HTMLElement): void {
  stopSteering();
  if (!waapiRig || isReducedMotion() || typeof requestAnimationFrame !== "function") return;
  const savedPhaseMs = readSavedPhaseTimings();
  let lastTickMs = nowMs();

  const tick = () => {
    if (!active || active !== panel || !waapiRig || isPreviewMode) {
      steerRaf = 0;
      return;
    }

    const now = nowMs();
    const dtSec = Math.max(0.004, Math.min(0.12, (now - lastTickMs) / 1000));
    lastTickMs = now;

    const { target: softTarget, phaseIdx } = computeGlideTarget(currentProgress);
    const maxAllowedWhileLoading = currentProgress >= 0.995 ? 1 : 0.96;
    const chaseTarget = currentProgress >= 0.995
      ? 1
      : Math.min(maxAllowedWhileLoading, Math.max(currentProgress, softTarget));

    const rawTimeMs = typeof waapiRig.master.currentTime === "number" ? waapiRig.master.currentTime : displayProgress * TIMELINE_DURATION_MS;
    const clampedTimeline = clamp01(rawTimeMs / TIMELINE_DURATION_MS);

    // Prevent compositor runaway past the active loading phase during long synchronous WebGL/scene stalls
    const safeCeiling = currentProgress >= 0.995
      ? 1
      : Math.min(maxAllowedWhileLoading, Math.max(displayProgress, chaseTarget));

    if (clampedTimeline > safeCeiling + 0.001) {
      const capMs = safeCeiling * TIMELINE_DURATION_MS;
      for (const anim of waapiRig.all) anim.currentTime = capMs;
      displayProgress = Math.max(displayProgress, safeCeiling);
    } else {
      displayProgress = Math.max(displayProgress, clampedTimeline);
    }

    let targetRate = 0;
    if (displayProgress < currentProgress - 0.001) {
      // Smoothly catch up to truthful milestone without overshooting during main-thread stalls
      targetRate = Math.min(
        MAX_LOADING_RATE,
        Math.max(0.06, (currentProgress - displayProgress) / CHASE_TIME_CONSTANT_SEC),
      );
    } else if (displayProgress < chaseTarget - 0.001) {
      // Gently glide toward the next phase soft ceiling using learned phase timings
      const phaseSec = Math.max(1.1, (savedPhaseMs[phaseIdx] ?? 1800) / 1000);
      targetRate = Math.min(
        0.22,
        Math.max(0.025, (chaseTarget - displayProgress) / Math.max(CHASE_TIME_CONSTANT_SEC, phaseSec * 0.65)),
      );
    } else {
      targetRate = 0;
    }

    // Slew-limit playback rate changes so velocity eases smoothly with zero sudden jerks
    const maxDelta = MAX_RATE_ACCEL_PER_SEC * dtSec;
    const nextRate = Math.max(
      0,
      waapiRig.lastRate + Math.max(-maxDelta, Math.min(maxDelta, targetRate - waapiRig.lastRate)),
    );

    if (Math.abs(nextRate - waapiRig.lastRate) > 0.003 || (targetRate === 0 && waapiRig.lastRate > 0)) {
      const appliedRate = targetRate === 0 && nextRate < 0.01 ? 0 : nextRate;
      waapiRig.lastRate = appliedRate;
      for (const anim of waapiRig.all) {
        setAnimPlaybackRate(anim, appliedRate);
      }
    }

    // Labels & aria-valuenow read directly from the drawn timeline's currentTime
    syncProgressLabels(panel, displayProgress, false);

    steerRaf = requestAnimationFrame(tick);
  };

  steerRaf = requestAnimationFrame(tick);
}

function cleanupListeners() {
  stopSteering();
  stopWatchdog();
  if (finishSweepRaf) {
    cancelAnimationFrame(finishSweepRaf);
    finishSweepRaf = 0;
  }
  if (finishSweepTimer !== null) {
    clearTimeout(finishSweepTimer);
    finishSweepTimer = null;
  }
  if (revealGateRaf) {
    cancelAnimationFrame(revealGateRaf);
    revealGateRaf = 0;
  }
  if (revealGateTimer !== null) {
    clearTimeout(revealGateTimer);
    revealGateTimer = null;
  }
  if (statusFadeTimer !== null) {
    clearTimeout(statusFadeTimer);
    statusFadeTimer = null;
  }
  skipCleanup?.();
  skipCleanup = undefined;
  gateCleanup?.();
  gateCleanup = undefined;
}

export function beginArrival() {
  if (typeof document === "undefined") return;
  const panel = document.getElementById("arrival");
  if (!panel || new URLSearchParams(location.search).has("gallery")) return;

  // Hard rule: `beginArrival()` runs the full-screen veil AT MOST ONCE per page load.
  if (arrivalStartedOnce) {
    if (!active) {
      beginRunSwitch(0.15);
    }
    return;
  }
  if (active) return;

  arrivalStartedOnce = true;
  cleanupListeners();
  cancelWaapiRig();
  cancelRevealAnims();
  resetTracks();
  active = panel;
  isPreviewMode = false;
  currentProgress = 0.05;
  displayProgress = 0.05;
  lastRenderedPct = -1;
  lastRenderedStatus = "";
  pendingStatus = "";
  currentTitle = "Surveying the valley";
  currentDetail = "";
  telemetryRun = "";
  telemetryBytes = "";
  telemetryCity = "";
  telemetryShaders = "";
  const now = nowMs();
  lastPhaseIdx = 0;
  lastPhaseEnteredMs = now;
  lastTrackAdvanceMs = now;
  measuredPhaseMs = [];
  timing = {
    arrivalStartMs: Math.round(now),
    finishMs: null,
    totalFromNavStartMs: null,
    totalFromArrivalMs: null,
    milestones: [],
  };
  if (typeof window !== "undefined") {
    window.__ERIDU_BOOT_TIMING__ = timing;
  }
  recordArrivalEvent("begin");
  panel.hidden = false;
  panel.removeAttribute("data-leaving");
  panel.removeAttribute("data-preview");
  document.getElementById("app")?.setAttribute("aria-busy", "true");

  const reduced = isReducedMotion();
  waapiRig = buildWaapiRig(panel, currentProgress, reduced);

  setStatusTextCrossFade(panel, currentTitle, currentDetail, true);
  syncProgressLabels(panel, currentProgress, !waapiRig);

  if (waapiRig && !reduced) {
    startSteeringLoop(panel);
  }
  startWatchdog(panel);
  recordMilestone(currentProgress, currentTitle, currentDetail);
}

export function arrivalProgress(fraction: number, title?: string, detail?: string, allowDecrease = false) {
  const clamped = clamp01(fraction);
  if (!active) {
    if (runSwitchActive) {
      updateRunSwitchProgress(clamped);
    }
    return;
  }
  const prev = currentProgress;
  const next = allowDecrease ? clamped : Math.max(currentProgress, clamped);
  if (!allowDecrease && next > prev + 0.0005) {
    lastTrackAdvanceMs = nowMs();
    hideStallRetry(active);
    const nextPhase = phaseIndexForProgress(next);
    if (nextPhase > lastPhaseIdx) {
      const now = nowMs();
      measuredPhaseMs[lastPhaseIdx] = Math.round(now - lastPhaseEnteredMs);
      lastPhaseIdx = nextPhase;
      lastPhaseEnteredMs = now;
    }
  }
  currentProgress = next;
  if (title !== undefined) currentTitle = title;
  if (detail !== undefined) currentDetail = detail;

  setStatusTextCrossFade(active, currentTitle, currentDetail, allowDecrease);

  if (allowDecrease) {
    // Deterministic preview scrub (`?arrival_preview=NN`)
    isPreviewMode = true;
    stopSteering();
    stopWatchdog();
    displayProgress = next;
    if (waapiRig) {
      const ms = next * TIMELINE_DURATION_MS;
      for (const anim of waapiRig.all) {
        anim.pause();
        anim.currentTime = ms;
      }
      waapiRig.lastRate = 0;
      syncProgressLabels(active, next, false);
    } else {
      syncProgressLabels(active, next, true);
    }
  } else if (!waapiRig || isReducedMotion()) {
    // Non-WAAPI fallback (Vitest mock DOM) or reduced-motion: sync immediately
    displayProgress = next;
    if (waapiRig) {
      const ms = next * TIMELINE_DURATION_MS;
      for (const anim of waapiRig.all) {
        anim.pause();
        anim.currentTime = ms;
      }
    }
    syncProgressLabels(active, next, !waapiRig);
  }
  // When WAAPI steering loop is running, it smoothly chases `currentProgress` via `updatePlaybackRate()`
  // with ZERO root custom-property writes and ZERO velocity resets!

  recordMilestone(currentProgress, currentTitle, currentDetail);
}

export function arrivalTrack(track: ArrivalTrack, local01: number, detail?: string): void {
  const clampedLocal = clamp01(local01);
  if (clampedLocal > trackValues[track]) {
    trackValues[track] = clampedLocal;
    lastTrackAdvanceMs = nowMs();
    if (active) hideStallRetry(active);
  }
  const weighted = computeArrivalTrackProgress(trackValues);
  if (track === "shaders" && active && detail !== undefined) {
    active.dataset.shaderProgress = detail;
  }
  const cleanDetail = (detail ?? "").trim();
  if (track === "catalog" && clampedLocal >= 1 && cleanDetail) {
    telemetryRun = cleanDetail;
  } else if (track === "data" && cleanDetail) {
    const byteMatch = cleanDetail.match(/(\d+(?:\.\d+)?\s*(?:KB|MB)(?:\s*\/\s*\d+(?:\.\d+)?\s*(?:KB|MB))?)/i);
    if (byteMatch) telemetryBytes = byteMatch[1]!;
    const runPart = cleanDetail.split("·")[0]?.trim();
    if (runPart && !/KB|MB/i.test(runPart)) telemetryRun = runPart;
  } else if (track === "city" && cleanDetail) {
    telemetryCity = cleanDetail;
  } else if (track === "shaders" && cleanDetail) {
    const ratio = cleanDetail.match(/(\d+\s*\/\s*\d+)/);
    telemetryShaders = ratio ? `${ratio[1]!.replace(/\s+/g, " ")} shaders` : cleanDetail;
  }

  let nextTitle: string | undefined;
  let nextDetail: string | undefined;
  if (track === "firstFrame" && clampedLocal > 0) {
    nextTitle = "First light over Eridu";
    nextDetail = "";
  } else if (track === "city" || track === "shaders") {
    nextTitle = track === "shaders" && trackValues.city >= 0.99 ? "Compiling shaders" : "Raising the city";
    if (cleanDetail) nextDetail = cleanDetail;
  } else if (track === "data") {
    nextTitle = "Opening the chronicles";
    if (cleanDetail) nextDetail = cleanDetail;
  } else if (track === "catalog") {
    if (clampedLocal >= 1 && cleanDetail) {
      nextTitle = "Opening the chronicles";
      nextDetail = cleanDetail;
    } else {
      nextTitle = "Surveying the valley";
      if (cleanDetail) nextDetail = cleanDetail;
    }
  } else if (track === "scene") {
    if (currentProgress < 0.24 && !currentTitle) {
      nextTitle = "Opening the chronicles";
    }
    if (active && detail !== undefined) {
      active.dataset.sceneProgress = detail;
    }
  }

  arrivalProgress(weighted, nextTitle, nextDetail);
}

const STAGE_PROGRESS = [0.15, 0.45, 0.72, 0.90] as const;

export function arrivalStage(stage: number, title: string, detail: string) {
  const idx = Math.max(0, Math.min(STAGE_PROGRESS.length - 1, Math.round(stage) - 1));
  arrivalProgress(STAGE_PROGRESS[idx]!, title, detail);
}

/**
 * Wait for 2 consecutive presented frames under 20ms before kicking off Beat 2 dissolve (Sprint 7 §6),
 * bounded by a 12-frame / 220ms safety cap so throttled tabs never stall.
 */
function waitForTwoFastFrames(onReady: () => void): void {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    if (revealGateRaf) {
      cancelAnimationFrame(revealGateRaf);
      revealGateRaf = 0;
    }
    if (revealGateTimer !== null) {
      clearTimeout(revealGateTimer);
      revealGateTimer = null;
    }
    onReady();
  };
  if (typeof requestAnimationFrame !== "function") {
    finish();
    return;
  }
  revealGateTimer = setTimeout(finish, 260);
  let consecutiveFast = 0;
  let frames = 0;
  let lastTs = nowMs();
  const startTs = lastTs;
  const check = (ts: number) => {
    if (done) return;
    const dt = ts - lastTs;
    lastTs = ts;
    frames++;
    if (frames > 1 && dt < 20) {
      consecutiveFast++;
    } else {
      consecutiveFast = 0;
    }
    if (consecutiveFast >= 2 || frames >= 12 || ts - startTs >= 220) {
      finish();
      return;
    }
    revealGateRaf = requestAnimationFrame(check);
  };
  revealGateRaf = requestAnimationFrame(check);
}

export function finishArrival(immediate = false) {
  if (!active) {
    if (runSwitchActive) finishRunSwitch();
    return;
  }
  const panel = active;
  active = null;
  cleanupListeners();
  hideStallRetry(panel);
  document.getElementById("app")?.removeAttribute("aria-busy");
  const now = nowMs();
  measuredPhaseMs[lastPhaseIdx] = Math.round(now - lastPhaseEnteredMs);
  savePhaseTimings(measuredPhaseMs);

  if (timing && timing.finishMs === null) {
    timing.finishMs = Math.round(now);
    timing.totalFromNavStartMs = Math.round(now);
    timing.totalFromArrivalMs = Math.round(now - timing.arrivalStartMs);
  }
  recordArrivalEvent("finish", immediate ? "immediate" : "reveal");

  let dismissed = false;
  const finalizeHide = () => {
    if (dismissed) return;
    dismissed = true;
    cleanupListeners();
    cancelRevealAnims();
    cancelWaapiRig();
    const gateEl = panel.querySelector(".arrival-gate") as HTMLElement | null;
    if (gateEl) gateEl.hidden = true;
    panel.setAttribute("data-leaving", "");
    panel.hidden = true;
    emitArrivalReveal(false);
    emitArrivalComplete();
  };

  /** Smooth 220ms skip fade (Sprint 7 §6) — never cuts in 1 tick when user skips interactively! */
  const dismissSmooth = () => {
    if (dismissed) return;
    cleanupListeners();
    cancelRevealAnims();
    const gateEl = panel.querySelector(".arrival-gate") as HTMLElement | null;
    if (gateEl) gateEl.hidden = true;
    panel.setAttribute("data-leaving", "");
    if (panel.style) panel.style.pointerEvents = "none";
    emitArrivalReveal();
    if (!isReducedMotion() && supportsWaapi(panel)) {
      const fadeAnim = panel.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: SKIP_FADE_MS,
        easing: "ease-out",
        fill: "forwards",
      });
      revealAnims.push(fadeAnim);
      fadeAnim.onfinish = () => finalizeHide();
      // Safety net in case onfinish is never invoked in a background tab
      setTimeout(() => finalizeHide(), SKIP_FADE_MS + 80);
    } else {
      finalizeHide();
    }
  };

  if (immediate || new URLSearchParams(location.search).has("cinema")) {
    if (timing) panel.dataset.bootTiming = JSON.stringify(timing);
    finalizeHide();
    return;
  }

  const reduced = isReducedMotion();
  const useTitleGate = new URLSearchParams(location.search).get("title_gate") === "1";

  // Any key, click, or touch skips cleanly with a smooth 220ms fade (even during catch-up sweep)
  const onSkip = () => dismissSmooth();
  window.addEventListener("keydown", onSkip, { once: true });
  panel.addEventListener("pointerdown", onSkip, { once: true });
  skipCleanup = () => {
    window.removeEventListener("keydown", onSkip);
    panel.removeEventListener("pointerdown", onSkip);
  };

  const repeatVisit = isRepeatArrivalSession();
  const minSunriseMs = reduced ? 0 : repeatVisit ? MIN_REPEAT_SUNRISE_MS : MIN_FIRST_SUNRISE_MS;
  const peakHoldMs = reduced ? 0 : Math.round((repeatVisit ? PEAK_HOLD_REPEAT_SEC : PEAK_HOLD_SEC) * 1000);
  const lockupFadeMs = Math.round((reduced ? REDUCED_REVEAL_SEC : WORDMARK_FADE_SEC) * 1000);
  const veilFadeMs = Math.round((reduced ? REDUCED_REVEAL_SEC : VEIL_REVEAL_SEC) * 1000);

  const settleAt100 = () => {
    currentProgress = 1;
    displayProgress = 1;
    if (waapiRig) {
      for (const anim of waapiRig.all) {
        anim.pause();
        anim.currentTime = TIMELINE_DURATION_MS;
      }
      waapiRig.lastRate = 0;
    }
    setStatusTextCrossFade(panel, "First light over Eridu", "", true);
    syncProgressLabels(panel, 1, !waapiRig);
    recordMilestone(1, "First light over Eridu", "");
    if (timing) panel.dataset.bootTiming = JSON.stringify(timing);
  };

  const startBeat2CompositorReveal = () => {
    if (dismissed) return;
    markArrivalSessionSeen();
    settleAt100();
    if (panel.style) panel.style.pointerEvents = "none";
    emitArrivalReveal();
    if (!reduced) {
      setTimeout(() => {
        if (!dismissed) spawnFirstLightWash();
      }, peakHoldMs);
    }

    const runFade = (el: Element | null, duration: number, delay = peakHoldMs): Animation | null => {
      if (!supportsWaapi(el)) return null;
      const anim = el.animate([{ opacity: 1 }, { opacity: 0 }], {
        delay,
        duration,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards",
      });
      revealAnims.push(anim);
      return anim;
    };

    // Dissolve night sky + outward white-day wave + dawn bloom + Roman skyline + harbor water + living sky
    const skyNightEl = panel.querySelector(".arrival-sky-night");
    const parchmentWrapEl = panel.querySelector(".arrival-parchment-wrap");
    const parchmentSkyEl = panel.querySelector(".arrival-parchment-sky");
    const dawnEl = panel.querySelector(".arrival-dawn-band");
    const skylineEl = panel.querySelector(".arrival-skyline-wrap");
    const livingEl = panel.querySelector(".arrival-living-layer");
    const waterEl = panel.querySelector(".arrival-water");
    const sunClipEl = panel.querySelector(".arrival-sun-clip");
    const horizonEl = panel.querySelector(".arrival-horizon-wrap");
    const stageEl = panel.querySelector(".arrival-stage");
    const readingEl = panel.querySelector(".reading");

    // Outward-moving bright white day: starts right around the centered rising sun and sweeps
    // radially outward across the Roman skyline AT THE SAME TIME as the arrival veil fades out!
    if (!reduced && supportsWaapi(parchmentSkyEl)) {
      const dayWaveAnim = parchmentSkyEl.animate(
        [
          { offset: 0, transform: "scale(0.08)", opacity: 0.55 },
          { offset: 0.25, transform: "scale(0.44)", opacity: 1 },
          { offset: 1, transform: "scale(1.9)", opacity: 1 },
        ],
        {
          delay: 0,
          duration: peakHoldMs + veilFadeMs,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "forwards",
        },
      );
      revealAnims.push(dayWaveAnim);
    }

    const skyAnim = runFade(skyNightEl, veilFadeMs);
    const parchmentAnim = runFade(parchmentWrapEl, veilFadeMs);
    if (!reduced && supportsWaapi(dawnEl)) {
      const dawnOutAnim = dawnEl.animate(
        [
          { transform: "scale(0.84, 0.72)", opacity: 1 },
          { transform: "scale(1.52, 1.32)", opacity: 0 },
        ],
        {
          delay: peakHoldMs,
          duration: veilFadeMs,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "forwards",
        },
      );
      revealAnims.push(dawnOutAnim);
    } else {
      runFade(dawnEl, veilFadeMs);
    }
    runFade(skylineEl, veilFadeMs);
    runFade(livingEl, veilFadeMs);
    runFade(waterEl, veilFadeMs);
    runFade(sunClipEl, lockupFadeMs);
    runFade(horizonEl, lockupFadeMs);
    runFade(stageEl, lockupFadeMs);
    if (!useTitleGate) {
      runFade(readingEl, lockupFadeMs);
    }

    const onRevealComplete = () => {
      if (dismissed) return;
      if (useTitleGate) {
        const gateEl = panel.querySelector(".arrival-gate") as HTMLElement | null;
        const enterBtn = panel.querySelector(".arrival-enter-btn") as HTMLButtonElement | null;
        if (gateEl && enterBtn) {
          gateEl.hidden = false;
          enterBtn.focus();
          enterBtn.addEventListener("click", dismissSmooth, { once: true });
          gateCleanup = () => enterBtn.removeEventListener("click", dismissSmooth);
          return;
        }
      }
      finalizeHide();
    };

    const revealDriver = skyAnim ?? parchmentAnim;
    if (revealDriver) {
      revealDriver.onfinish = onRevealComplete;
      setTimeout(onRevealComplete, peakHoldMs + veilFadeMs + 120);
    } else {
      // Fallback when WAAPI is unavailable (e.g. mock DOM)
      setTimeout(onRevealComplete, peakHoldMs + veilFadeMs);
    }
  };

  if (reduced) {
    startBeat2CompositorReveal();
    return;
  }

  // Smooth final sweep to 100% enforcing minimum sunrise dwell so cached reloads never flash past
  // before the skyline and rising sun register (first visit >= 1.6s sunrise + 0.9s hold; repeat ~1.0s).
  const startFrom = clamp01(displayProgress);
  const elapsedSinceArrival = timing ? Math.max(0, nowMs() - timing.arrivalStartMs) : 0;
  const minSweepRemainMs = Math.max(0, minSunriseMs - elapsedSinceArrival);
  const needsSmoothSweep = Boolean(
    typeof requestAnimationFrame === "function" &&
      (minSweepRemainMs > 60 ||
        (waapiRig && currentProgress > ARRIVAL_TRACK_BASE + 0.02 && startFrom < 0.96)),
  );

  if (!needsSmoothSweep) {
    waitForTwoFastFrames(startBeat2CompositorReveal);
    return;
  }

  const targetBeforeBloom = 0.98;
  const remaining = Math.max(0.02, targetBeforeBloom - startFrom);
  const baseSweepMs = Math.round(Math.max(320, Math.min(720, remaining * 1100)));
  const sweepMs = Math.round(Math.max(baseSweepMs, minSweepRemainMs));
  const sweepStart = nowMs();

  if (waapiRig) {
    const rate = remaining / (sweepMs / 1000);
    for (const anim of waapiRig.all) {
      anim.currentTime = startFrom * TIMELINE_DURATION_MS;
      setAnimPlaybackRate(anim, rate);
      anim.play();
    }
    waapiRig.lastRate = rate;
  }

  let sweepDone = false;
  const finishSweep = () => {
    if (sweepDone || dismissed) return;
    sweepDone = true;
    if (finishSweepRaf) {
      cancelAnimationFrame(finishSweepRaf);
      finishSweepRaf = 0;
    }
    if (finishSweepTimer !== null) {
      clearTimeout(finishSweepTimer);
      finishSweepTimer = null;
    }
    waitForTwoFastFrames(startBeat2CompositorReveal);
  };

  finishSweepTimer = setTimeout(finishSweep, sweepMs + 140);
  const stepSweep = () => {
    if (sweepDone || dismissed) return;
    const elapsed = nowMs() - sweepStart;
    const t = clamp01(elapsed / sweepMs);
    // Cubic ease-out sweep so percentage glides smoothly through every decade to 98% -> 100%
    const eased = 1 - Math.pow(1 - t, 2.2);
    const p = Math.min(targetBeforeBloom, startFrom + remaining * eased);
    displayProgress = Math.max(displayProgress, p);
    if (waapiRig) {
      const targetMs = displayProgress * TIMELINE_DURATION_MS;
      const masterMs = typeof waapiRig.master.currentTime === "number" ? waapiRig.master.currentTime : targetMs;
      if (Math.abs(masterMs - targetMs) > 25) {
        for (const anim of waapiRig.all) anim.currentTime = targetMs;
      }
    }
    syncProgressLabels(panel, displayProgress, false);
    if (t >= 1 || displayProgress >= targetBeforeBloom - 0.002) {
      finishSweep();
      return;
    }
    finishSweepRaf = requestAnimationFrame(stepSweep);
  };
  finishSweepRaf = requestAnimationFrame(stepSweep);
}

/** Test-only reset hook so unit tests can verify the once-per-load guard cleanly. */
export function _resetArrivalForTests(): void {
  cleanupListeners();
  cancelRevealAnims();
  cancelWaapiRig();
  active = null;
  arrivalStartedOnce = false;
  arrivalRevealed = false;
  runSwitchActive = false;
  isPreviewMode = false;
  stallUiShown = false;
  if (runSwitchHideTimer !== null) {
    clearTimeout(runSwitchHideTimer);
    runSwitchHideTimer = null;
  }
  if (firstLightTimer !== null) {
    clearTimeout(firstLightTimer);
    firstLightTimer = null;
  }
  firstLightEl?.remove();
  firstLightEl = null;
  runSwitchBarEl?.remove();
  runSwitchBarEl = null;
  currentProgress = 0;
  displayProgress = 0;
  lastRenderedPct = -1;
  lastRenderedStatus = "";
  pendingStatus = "";
  currentTitle = "Surveying the valley";
  currentDetail = "";
  telemetryRun = "";
  telemetryBytes = "";
  telemetryCity = "";
  telemetryShaders = "";
  lastPhaseIdx = 0;
  lastPhaseEnteredMs = 0;
  lastTrackAdvanceMs = 0;
  measuredPhaseMs = [];
  resetTracks();
  timing = null;
  arrivalEvents.length = 0;
}

if (typeof window !== "undefined") {
  window.__ERIDU_ARRIVAL__ = {
    preview(fraction: number, title = "Raising the city", detail = "Day 100 · 20 agents · 65,075 buildings") {
      if (!active) {
        const panel = document.getElementById("arrival");
        if (panel) {
          active = panel;
          panel.hidden = false;
          panel.removeAttribute("data-leaving");
          if (!waapiRig) {
            waapiRig = buildWaapiRig(panel, fraction, isReducedMotion());
          }
        }
      }
      if (active) {
        active.dataset.preview = "1";
      }
      const p = clamp01(fraction);
      telemetryRun = p >= 0.24 ? "astra-castle-n20-02" : "";
      telemetryBytes = p >= 0.24 && p < 0.62 ? "640 KB / 1.4 MB · 12 arch tiers" : "";
      telemetryCity = p >= 0.62 ? "Day 100 · 20 agents · 65,075 buildings" : "";
      telemetryShaders = p >= 0.995 ? "19 / 19 shaders" : p >= 0.62 ? "16 / 19 shaders" : "";
      arrivalProgress(fraction, title, detail, true);
    },
    dismiss() {
      finishArrival(true);
    },
    getTiming() {
      return timing;
    },
    getEvents() {
      return getArrivalEvents();
    },
  };
}
