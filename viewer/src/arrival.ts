import {
  PEAK_HOLD_SEC,
  REDUCED_REVEAL_SEC,
  VEIL_REVEAL_SEC,
  brandIntroFrame,
  type BrandIntroFrame,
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
  kind: "begin" | "finish" | "run_switch_begin" | "run_switch_finish";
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
const GLIDE_CEILINGS = [0.10, 0.24, 0.48, 0.70, 0.92, 1.0] as const;
const DEFAULT_PHASE_MS = [1200, 1800, 2200, 2200, 2400, 1200] as const;

// Project ERiDU v12 Rising-Sun Boot & Arrival (§3):
// - Runs full-screen veil AT MOST ONCE per page load (module-level guard `arrivalStartedOnce`).
// - Subsequent run switches keep the previous city visible with a 2px dawn hairline under the top bar.
// - Never-still compositor glide moves toward 60% of the next milestone ceiling on the GPU thread.
let arrivalStartedOnce = false;
let active: HTMLElement | null = null;
let runSwitchActive = false;
let runSwitchBarEl: HTMLElement | null = null;
let runSwitchHideTimer: ReturnType<typeof setTimeout> | null = null;
let firstLightEl: HTMLElement | null = null;
let firstLightTimer: ReturnType<typeof setTimeout> | null = null;
let rafId = 0;
let skipCleanup: (() => void) | undefined;
let gateCleanup: (() => void) | undefined;
let currentProgress = 0;
let currentTitle = "Surveying the valley";
let currentDetail = "";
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

const arrivalCompleteListeners = new Set<() => void>();
const arrivalEvents: ArrivalEventRecord[] = [];

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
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
    tsMs: Math.round(typeof performance !== "undefined" ? performance.now() : Date.now()),
    detail,
  });
  if (arrivalEvents.length > 40) arrivalEvents.shift();
}

export function getArrivalEvents(): ArrivalEventRecord[] {
  return arrivalEvents.slice();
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
  const now = performance.now();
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

function applyVisualFrameVars(panel: HTMLElement, f: BrandIntroFrame, updateRealProgress: boolean) {
  panel.dataset.phase = f.phase;
  panel.style.setProperty("--veil-opacity", f.veil.toFixed(4));
  panel.style.setProperty("--dawn-glow-alpha", f.haloOpacity.toFixed(4));
  panel.style.setProperty("--dawn-opacity", f.dawnBandOpacity.toFixed(4));
  panel.style.setProperty("--dawn-scale-y", f.dawnBandScaleY.toFixed(4));
  panel.style.setProperty("--horizon-opacity", f.horizonOpacity.toFixed(4));
  panel.style.setProperty("--sun-y-u", f.sunTranslateY.toFixed(2));
  panel.style.setProperty("--sun-opacity", f.sunOpacity.toFixed(4));
  panel.style.setProperty("--glyph-opacity", f.glyphOpacity.toFixed(4));
  panel.style.setProperty("--ray-1", f.rayScale[0].toFixed(4));
  panel.style.setProperty("--ray-2", f.rayScale[1].toFixed(4));
  panel.style.setProperty("--ray-3", f.rayScale[2].toFixed(4));
  panel.style.setProperty("--ray-4", f.rayScale[3].toFixed(4));
  panel.style.setProperty("--ray-5", f.rayScale[4].toFixed(4));
  panel.style.setProperty("--tier-1", f.skylineTierOpacity[0].toFixed(4));
  panel.style.setProperty("--tier-2", f.skylineTierOpacity[1].toFixed(4));
  panel.style.setProperty("--tier-3", f.skylineTierOpacity[2].toFixed(4));
  panel.style.setProperty("--tier-4", f.skylineTierOpacity[3].toFixed(4));
  panel.style.setProperty("--lantern-opacity", f.lanternOpacity.toFixed(4));
  if (updateRealProgress) {
    panel.style.setProperty("--arrival-progress", f.horizonGrow01.toFixed(4));
  }
}

/**
 * Commit the real progress frame and immediately schedule a slow GPU-compositor glide
 * 60% of the way to the next milestone ceiling so the sun never freezes during main-thread work.
 */
function applyBrandFrameWithGlide(panel: HTMLElement, progress01: number, isPreview: boolean) {
  const reduced = isReducedMotion();
  const realFrame = brandIntroFrame(0, {
    holding: true,
    loadingProgress01: progress01,
    reducedMotion: reduced,
  });

  if (isPreview || reduced) {
    panel.style.setProperty("--sun-glide-ms", "0ms");
    applyVisualFrameVars(panel, realFrame, true);
    return;
  }

  // First commit real milestone state (keep --arrival-progress at the exact truthful value)
  panel.style.setProperty("--sun-glide-ms", "240ms");
  panel.style.setProperty("--sun-glide-ease", "cubic-bezier(0.22, 1, 0.36, 1)");
  applyVisualFrameVars(panel, realFrame, true);

  // Only start synchronous CSS compositor glide when mounted in a real browser DOM
  if (typeof panel.getBoundingClientRect !== "function") return;
  const { target, phaseIdx } = computeGlideTarget(progress01);
  if (target <= progress01 + 0.002) return;

  const saved = readSavedPhaseTimings();
  const glideMs = Math.round(Math.max(1800, Math.min(8500, saved[phaseIdx] ?? 3600)));

  // Force style commit of the starting transform so the compositor transition starts immediately
  void panel.getBoundingClientRect();

  const glideFrame = brandIntroFrame(0, {
    holding: true,
    loadingProgress01: target,
    reducedMotion: false,
  });
  panel.style.setProperty("--sun-glide-ms", `${glideMs}ms`);
  panel.style.setProperty("--sun-glide-ease", "cubic-bezier(0.18, 0.55, 0.35, 1)");
  // Apply glide target to visual transforms/opacities while keeping --arrival-progress exact
  applyVisualFrameVars(panel, glideFrame, false);
}

function renderProgressDom(panel: HTMLElement, value: number, title: string, detail: string) {
  const clamped = clamp01(value);
  const pct = Math.round(clamped * 100);
  const stage = progressToStage(clamped);
  panel.dataset.state = pct >= 100 ? "ready" : "loading";
  panel.dataset.stage = stage;
  panel.style.setProperty("--arrival-progress", clamped.toFixed(4));
  const statusEl = panel.querySelector(".arrival-status");
  if (statusEl) {
    statusEl.textContent = formatStatusLine(title, detail);
  } else {
    const titleEl = panel.querySelector("strong");
    if (titleEl) titleEl.textContent = title;
    const detailEl = panel.querySelector(".reading span");
    if (detailEl) detailEl.textContent = detail;
  }
  const fillEl = panel.querySelector<HTMLElement>(".progress-fill");
  if (fillEl) fillEl.style.width = `${(clamped * 100).toFixed(1)}%`;
  const pctEl = panel.querySelector(".progress .pct");
  if (pctEl) pctEl.textContent = `${pct}%`;
  const horizonPcts = typeof panel.querySelectorAll === "function" ? panel.querySelectorAll(".arrival-horizon-pct") : [];
  for (const el of horizonPcts) {
    el.textContent = `${pct}%`;
  }
  const barEl = panel.querySelector(".arrival-horizon-wrap") ?? panel.querySelector(".progress");
  if (barEl) barEl.setAttribute("aria-valuenow", String(pct));
}

function cleanupListeners() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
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
  // Any subsequent call (e.g. switching runs) keeps the previous city on screen and uses the 2px hairline.
  if (arrivalStartedOnce) {
    if (!active) {
      beginRunSwitch(0.15);
    }
    return;
  }
  if (active) return;

  arrivalStartedOnce = true;
  cleanupListeners();
  resetTracks();
  active = panel;
  currentProgress = 0.05;
  currentTitle = "Surveying the valley";
  currentDetail = "";
  const now = performance.now();
  lastPhaseIdx = 0;
  lastPhaseEnteredMs = now;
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
  panel.style.setProperty("--sun-opacity-ms", "260ms");
  document.getElementById("app")?.setAttribute("aria-busy", "true");
  renderProgressDom(panel, currentProgress, currentTitle, currentDetail);
  applyBrandFrameWithGlide(panel, currentProgress, false);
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
  // Truthful monotonic progress (never moves backward except explicit preview mode)
  const next = allowDecrease ? clamped : Math.max(currentProgress, clamped);
  if (!allowDecrease) {
    const nextPhase = phaseIndexForProgress(next);
    if (nextPhase > lastPhaseIdx) {
      const now = performance.now();
      measuredPhaseMs[lastPhaseIdx] = Math.round(now - lastPhaseEnteredMs);
      lastPhaseIdx = nextPhase;
      lastPhaseEnteredMs = now;
    }
  }
  currentProgress = next;
  if (title !== undefined) currentTitle = title;
  if (detail !== undefined) currentDetail = detail;
  renderProgressDom(active, currentProgress, currentTitle, currentDetail);
  applyBrandFrameWithGlide(active, currentProgress, allowDecrease);
  recordMilestone(currentProgress, currentTitle, currentDetail);
}

export function arrivalTrack(track: ArrivalTrack, local01: number, detail?: string): void {
  const clampedLocal = clamp01(local01);
  if (clampedLocal > trackValues[track]) {
    trackValues[track] = clampedLocal;
  }
  const weighted = computeArrivalTrackProgress(trackValues);
  if (track === "shaders" && active && detail !== undefined) {
    active.dataset.shaderProgress = detail;
  }

  let nextTitle: string | undefined;
  let nextDetail: string | undefined;
  if (track === "firstFrame" && clampedLocal > 0) {
    nextTitle = "First light over Eridu";
    nextDetail = "";
  } else if (track === "city" || track === "shaders") {
    nextTitle = "Raising the city";
    if (track === "city" && detail !== undefined) {
      nextDetail = detail;
    }
  } else if (track === "data") {
    nextTitle = "Opening the chronicles";
    if (detail !== undefined) nextDetail = detail;
  } else if (track === "catalog") {
    if (clampedLocal >= 1 && detail) {
      nextTitle = "Opening the chronicles";
      nextDetail = detail;
    } else {
      nextTitle = "Surveying the valley";
      if (detail !== undefined) nextDetail = detail;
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

export function finishArrival(immediate = false) {
  if (!active) {
    if (runSwitchActive) finishRunSwitch();
    return;
  }
  const panel = active;
  active = null;
  cleanupListeners();
  document.getElementById("app")?.removeAttribute("aria-busy");
  const now = performance.now();
  measuredPhaseMs[lastPhaseIdx] = Math.round(now - lastPhaseEnteredMs);
  savePhaseTimings(measuredPhaseMs);

  if (timing && timing.finishMs === null) {
    timing.finishMs = Math.round(now);
    timing.totalFromNavStartMs = Math.round(now);
    timing.totalFromArrivalMs = Math.round(now - timing.arrivalStartMs);
  }
  recordArrivalEvent("finish", immediate ? "immediate" : "reveal");

  const dismissNow = () => {
    cleanupListeners();
    const gateEl = panel.querySelector<HTMLElement>(".arrival-gate");
    if (gateEl) gateEl.hidden = true;
    panel.setAttribute("data-leaving", "");
    emitArrivalComplete();
    panel.hidden = true;
  };

  if (immediate || new URLSearchParams(location.search).has("cinema")) {
    if (timing) panel.dataset.bootTiming = JSON.stringify(timing);
    dismissNow();
    return;
  }

  currentProgress = 1;
  renderProgressDom(panel, 1, "First light over Eridu", "");
  recordMilestone(1, "First light over Eridu", "");
  if (timing) panel.dataset.bootTiming = JSON.stringify(timing);

  const reduced = isReducedMotion();
  const useTitleGate = new URLSearchParams(location.search).get("title_gate") === "1";

  // Any key, click, or touch skips cleanly
  const onSkip = () => dismissNow();
  window.addEventListener("keydown", onSkip, { once: true });
  panel.addEventListener("pointerdown", onSkip, { once: true });
  skipCleanup = () => {
    window.removeEventListener("keydown", onSkip);
    panel.removeEventListener("pointerdown", onSkip);
  };

  // Disable slow CSS glide & sun opacity transition so Beat 2 rAF drives exact synchronized dissolve
  panel.style.setProperty("--sun-glide-ms", "0ms");
  panel.style.setProperty("--sun-opacity-ms", "0ms");
  let washSpawned = false;
  const t0 = performance.now();
  const peakHoldSec = reduced ? 0 : PEAK_HOLD_SEC;
  const veilDurSec = reduced ? REDUCED_REVEAL_SEC : VEIL_REVEAL_SEC;
  const totalSec = peakHoldSec + veilDurSec;

  const step = (ts: number) => {
    const elapsedSec = Math.max(0, (ts - t0) / 1000);
    const frame = brandIntroFrame(elapsedSec, {
      preDawnSec: 0,
      reducedMotion: reduced,
      peakHoldSec,
      veilDurationSec: veilDurSec,
    });
    applyVisualFrameVars(panel, frame, true);

    if (!reduced && !washSpawned && elapsedSec >= peakHoldSec) {
      washSpawned = true;
      spawnFirstLightWash();
    }

    if (useTitleGate && frame.settled) {
      const gateEl = panel.querySelector<HTMLElement>(".arrival-gate");
      const enterBtn = panel.querySelector<HTMLButtonElement>(".arrival-enter-btn");
      if (gateEl && enterBtn) {
        gateEl.hidden = false;
        enterBtn.focus();
        enterBtn.addEventListener("click", dismissNow, { once: true });
        gateCleanup = () => enterBtn.removeEventListener("click", dismissNow);
        return;
      }
    }

    if (elapsedSec >= totalSec) {
      dismissNow();
      return;
    }
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

/** Test-only reset hook so unit tests can verify the once-per-load guard cleanly. */
export function _resetArrivalForTests(): void {
  cleanupListeners();
  active = null;
  arrivalStartedOnce = false;
  runSwitchActive = false;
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
  currentTitle = "Surveying the valley";
  currentDetail = "";
  lastPhaseIdx = 0;
  lastPhaseEnteredMs = 0;
  measuredPhaseMs = [];
  resetTracks();
  timing = null;
  arrivalEvents.length = 0;
}

if (typeof window !== "undefined") {
  window.__ERIDU_ARRIVAL__ = {
    preview(fraction: number, title = "Raising the city", detail = "Day 100 · 20 agents · 72,435 buildings") {
      if (!active) {
        const panel = document.getElementById("arrival");
        if (panel) {
          active = panel;
          panel.hidden = false;
          panel.removeAttribute("data-leaving");
        }
      }
      if (active) {
        active.dataset.preview = "1";
      }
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
