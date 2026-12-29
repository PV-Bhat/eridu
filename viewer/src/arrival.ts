import {
  LIGHTHOUSE_LANTERN_THRESHOLD,
  SKYLINE_TIER_RAMP,
  SKYLINE_TIER_THRESHOLDS,
  SUN_MIN_EXPOSURE,
  SUN_PEAK_EXPOSURE,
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

export const STATUS_CROSSFADE_MS = 160;
export const SKIP_FADE_MS = 220;
/** With no progress for this long, the status says the city is still loading. The load itself keeps going. */
export const STALL_WATCHDOG_MS = 12_000;
/** With no progress for this long, the arrival also offers a reload. Any progress starts both clocks again. */
export const STALL_RETRY_MS = 30_000;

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
      getProgress: () => number;
      getTiming: () => ArrivalTimingReport | null;
      getEvents: () => ArrivalEventRecord[];
    };
  }
}

// Percentage translateY in `.arrival-sun-svg` (height = 285u) and `.arrival-sun-corona` (height = 240u)
const SUN_START_U = sunTranslateYForExposure(SUN_MIN_EXPOSURE); // 88.55968u
const SUN_PEAK_U = sunTranslateYForExposure(SUN_PEAK_EXPOSURE); // 26.44048u
const SUN_START_PCT = (SUN_START_U / 285) * 100;
const SUN_PEAK_PCT = (SUN_PEAK_U / 285) * 100;
const CORONA_START_PCT = (SUN_START_U / 240) * 100;
const CORONA_PEAK_PCT = (SUN_PEAK_U / 240) * 100;

let runSwitchActive = false;
let runSwitchBarEl: HTMLElement | null = null;
let runSwitchHideTimer: ReturnType<typeof setTimeout> | null = null;
let timing: ArrivalTimingReport | null = null;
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


export const ARRIVAL_SUNRISE_MIN_MS = 0;
export const ARRIVAL_SETTLE_MIN_MS = 0;
export const ARRIVAL_HOLD_MS = 0;
export const ARRIVAL_FADE_MS = 160;
const RISE_MS = 12000;
export const risePos = (t: number) => 0.88 * (1 - Math.exp(-Math.pow(t / 2600, 1.5)));
export const riseVel = (t: number) => t <= 0 ? 0 :
  0.88 * (1.5 / 2600) * Math.pow(t / 2600, 0.5) * Math.exp(-Math.pow(t / 2600, 1.5));
export function settlePos(u: number, p0: number, v0: number, D: number) {
  if (u >= 1) return 1;
  const u2 = u * u, u3 = u2 * u;
  return Math.min(1, (2*u3 - 3*u2 + 1)*p0 + (u3 - 2*u2 + u)*D*v0 + (3*u2 - 2*u3));
}
export function settleDuration(_t: number) {
  return 0;
}
function sampled(curve: (u: number) => number) {
  return "linear(" + Array.from({length: 120}, (_, i) => curve(i / 119).toFixed(8)).join(",") + ")";
}
interface ArrivalWaapiRig { master: Animation; all: Animation[] }
/** Light that arrives: fast, then settling softly into place. */
const EASE_BLOOM = "cubic-bezier(0.22, 1, 0.36, 1)";
/** Light that fades up or down without a visible start or stop. */
const EASE_SOFT = "cubic-bezier(0.45, 0, 0.25, 1)";
function buildWaapiRig(panel: HTMLElement, reduced: boolean, opts: KeyframeAnimationOptions, start: number, manual: boolean): ArrivalWaapiRig | null {
  const sunSvg = panel.querySelector(".arrival-sun-svg");
  const horizonL = panel.querySelector(".arrival-horizon-line--l");
  const horizonR = panel.querySelector(".arrival-horizon-line--r");
  if (!supportsWaapi(sunSvg) && !supportsWaapi(horizonL)) {
    return null;
  }

  const all: Animation[] = [];
  const add = (el: Element | null, keyframes: Keyframe[]): Animation | null => {
    if (!supportsWaapi(el)) return null;
    const anim = el.animate(keyframes, opts);
    if (manual) {
      anim.pause();
      anim.currentTime = reduced ? 1000 : 0;
    } else anim.startTime = start;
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

  // Light and sky bloom together at the end of the same sweep.
  const dawnEl = panel.querySelector(".arrival-dawn-band");
  if (dawnEl) {
    add(
      dawnEl,
      reduced
        ? [{ transform: "scaleY(1)", opacity: 1 }, { transform: "scaleY(1)", opacity: 1 }]
        : [
            { offset: 0, transform: "scaleY(0.54)", opacity: 0.03, easing: EASE_SOFT },
            { offset: 0.45, transform: "scaleY(0.58)", opacity: 0.07, easing: EASE_SOFT },
            { offset: 0.82, transform: "scaleY(0.64)", opacity: 0.13, easing: "cubic-bezier(0.5, 0, 0.75, 0.4)" },
            { offset: 0.91, transform: "scaleY(0.8)", opacity: 0.48, easing: EASE_BLOOM },
            { offset: 1, transform: "scaleY(1)", opacity: 1 },
          ],
    );
  }

  const parchmentSkyEl = panel.querySelector(".arrival-parchment-sky");
  if (parchmentSkyEl) {
    add(
      parchmentSkyEl,
      reduced
        ? [{ transform: "scale(0.86)", opacity: 0.36 }, { transform: "scale(0.86)", opacity: 0.36 }]
        : [
            { offset: 0, transform: "scale(0.06)", opacity: 0 },
            { offset: 0.82, transform: "scale(0.08)", opacity: 0, easing: EASE_BLOOM },
            { offset: 1, transform: "scale(0.86)", opacity: 0.36 },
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
  // Each ray blooms out of the rim, reaches a hair past its length, and settles back.
  for (const [sel, start, end] of rayWindows) {
    const rayEl = panel.querySelector(sel);
    if (!rayEl) continue;
    add(
      rayEl,
      reduced
        ? [{ transform: "scale(1)" }, { transform: "scale(1)" }]
        : [
            { offset: 0, transform: "scale(0)" },
            { offset: start, transform: "scale(0)", easing: EASE_BLOOM },
            { offset: start + (end - start) * 0.74, transform: "scale(1.035)", easing: EASE_SOFT },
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
            { offset: t0, opacity: 0, easing: EASE_SOFT },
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
            { offset: 0, opacity: 0.44, easing: EASE_SOFT },
            { offset: 0.5, opacity: 0.68, easing: EASE_SOFT },
            { offset: LIGHTHOUSE_LANTERN_THRESHOLD, opacity: 0.86, easing: EASE_BLOOM },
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
  return { master, all };
}


let active: HTMLElement | null = null;
let dispose = () => {};
let ready = () => {};
/** Restarts the stall watchdog of the arrival on the screen. */
let stirred = () => {};
// Keep the read-only diagnostics available on the site without mounting a sunrise.
if (typeof window !== "undefined") {
  window.__ERIDU_ARRIVAL__ = {
    dismiss: () => {}, preview: () => {}, getProgress: () => 0,
    getTiming: () => timing, getEvents: getArrivalEvents,
  };
}
export const isArriving = () => active !== null;

function clock() { return Number(document.timeline?.currentTime ?? nowMs()); }

export function beginGameArrival(fromSite = false) {
  if (active || typeof document === "undefined") return;
  const panel = document.getElementById("arrival");
  if (!panel) return;
  // Bypass full-screen arrival ceremony on Hub, Research, Watch, and Swarm entries.
  const entry = document.documentElement?.dataset?.entry;
  if (entry === "hub" || entry === "research" || entry === "watch" || entry === "swarm") {
    panel.hidden = true;
    panel.removeAttribute("data-leaving");
    const app = document.getElementById("app");
    if (app) app.inert = false;
    emitArrivalReveal(false);
    emitArrivalComplete();
    return;
  }
  finishRunSwitch();
  active = panel;
  resetTracks();
  arrivalRevealed = false;
  const reduced = isReducedMotion();
  const delay = fromSite && !reduced ? 120 : 0;
  const start = clock() + delay;
  const manual = reduced || !globalThis.CSS?.supports("animation-timing-function", "linear(0, 1)");
  const app = document.getElementById("app");
  if (app) app.inert = false;
  panel.hidden = false;
  panel.dataset.stage = "1";
  panel.removeAttribute("data-leaving");
  const intro = delay ? panel.animate?.([{opacity:0},{opacity:1}], {duration:delay, easing:"ease-out"}) : null;
  timing = window.__ERIDU_BOOT_TIMING__ = {arrivalStartMs:start, finishMs:null, totalFromNavStartMs:null, totalFromArrivalMs:null, milestones:[]};
  recordArrivalEvent("begin");
  let rig: ArrivalWaapiRig | null = null;
  let raf = 0, finished = false, fading = false, gate = false;
  let readyAt = -1, progress = 0;
  const drive = (at: number, duration: number, curve: (u:number)=>number) => {
    const old = rig;
    rig = buildWaapiRig(panel, reduced, {duration: manual ? 1000 : duration, fill:"both",
      easing: manual ? "linear" : sampled(curve)}, at, manual);
    old?.all.forEach(a => a.cancel());
  };
  drive(start, RISE_MS, u => risePos(u*RISE_MS));
  const status = panel.querySelector(".arrival-status");
  if (status) status.textContent = "Surveying the valley";
  // A slow machine is not a stall: the watchdog counts from the last progress, and says "still loading" long before
  // it offers a reload.
  let slowTimer = 0, retryTimer = 0;
  const stopWatchdog = () => {
    window.clearTimeout(slowTimer);
    window.clearTimeout(retryTimer);
  };
  const armWatchdog = () => {
    stopWatchdog();
    if (finished || readyAt >= 0) return;
    panel.querySelector(".arrival-retry-btn")?.remove();
    slowTimer = window.setTimeout(() => {
      if (finished || readyAt >= 0 || !status) return;
      if (!status.textContent?.endsWith("still loading")) status.textContent = `${status.textContent ?? ""} · still loading`;
    }, STALL_WATCHDOG_MS);
    retryTimer = window.setTimeout(() => {
      if (finished || readyAt >= 0 || panel.querySelector(".arrival-retry-btn")) return;
      const button = document.createElement("button");
      button.className = "arrival-retry-btn";
      button.textContent = "Try again";
      button.onclick = () => location.reload();
      panel.querySelector(".reading")?.append(button);
    }, STALL_RETRY_MS);
  };
  armWatchdog();
  stirred = armWatchdog;
  let fadeTimer = 0;
  const close = () => {
    if (finished) return;
    finished = true;
    stirred = () => {};
    stopWatchdog();
    window.clearTimeout(fadeTimer);
    cancelAnimationFrame(raf);
    intro?.cancel();
    rig?.all.forEach(a => a.cancel());
    panel.querySelector(".arrival-retry-btn")?.remove();
    panel.hidden = true;
    panel.removeAttribute("data-leaving");
    window.removeEventListener("keydown", skip);
    panel.removeEventListener("click", skip);
    if (app) app.inert = false;
    active = null;
    if (timing) {
      timing.finishMs = timing.totalFromNavStartMs = nowMs();
      timing.totalFromArrivalMs = timing.finishMs - start;
    }
    recordArrivalEvent("finish");
    emitArrivalComplete();
  };
  function fade() {
    if (fading) return;
    fading = true;
    if (reduced) {
      close();
      return;
    }
    panel!.dataset.leaving = "1";
    fadeTimer = window.setTimeout(close, ARRIVAL_FADE_MS);
  }
  function skip(e?: Event) {
    if (!(typeof KeyboardEvent !== "undefined" && e instanceof KeyboardEvent) || e.key === "Escape" || e.key === "Enter") {
      if (!arrivalRevealed) emitArrivalReveal();
      fade();
    }
  }
  window.addEventListener("keydown", skip);
  panel.addEventListener("click", skip);
  const revealNow = () => {
    if (finished || fading) return;
    readyAt = Math.max(0, clock() - start);
    progress = 1;
    panel.dataset.stage = "4";
    if (manual) rig?.all.forEach(a => { a.currentTime = 1000; });
    stopWatchdog();
    panel.querySelector(".arrival-retry-btn")?.remove();
    if (!arrivalRevealed) emitArrivalReveal();
    fade();
  };
  const tick = () => {
    const now = clock();
    const t = Math.max(0, now - start);
    if (gate && readyAt < 0) {
      revealNow();
      return;
    }
    progress = Math.max(progress, reduced ? 1 : risePos(t));
    if (manual && !reduced) rig?.all.forEach(a => { a.currentTime = progress * 1000; });
    const stage = progress >= 0.91 ? "4" : progress >= 0.6 ? "3" : progress >= 0.3 ? "2" : "1";
    if (panel.dataset.stage !== stage) panel.dataset.stage = stage;
    if (!finished && !fading) raf = requestAnimationFrame(tick);
  };
  ready = () => {
    if (gate) return;
    gate = true;
    revealNow();
  };
  dispose = close;
  window.__ERIDU_ARRIVAL__ = {
    dismiss: () => skip(),
    getTiming: () => timing,
    // Observers can run earlier in the frame than tick(). Read the same
    // timeline that draws the sun, even after a main-thread rendering stall.
    getProgress: () => {
      if (manual || finished) return progress;
      return rig?.master.effect?.getComputedTiming().progress ?? progress;
    },
    getEvents: getArrivalEvents,
    preview: (p,title,detail) => {
      cancelAnimationFrame(raf);
      progress = clamp01(p);
      rig?.all.forEach(a => { a.pause(); a.effect?.updateTiming({duration:1000,easing:"linear"}); a.currentTime = progress*1000; });
      if (status) status.textContent = [title,detail].filter(Boolean).join(" · ");
      stirred = () => {};
      stopWatchdog();
    },
  };
  raf = requestAnimationFrame(tick);
}

export function arrivalProgress(fraction:number,title = "",detail = "") {
  if (!active) return;
  recordMilestone(fraction,title,detail);
  const status = active.querySelector(".arrival-status");
  if (status && title) status.textContent = [title,detail].filter(Boolean).join(" · ");
  stirred();
}
const labels: Record<ArrivalTrack,string> = {
  catalog:"Finding the city", data:"Opening the recording", scene:"Preparing the shore",
  city:"Raising the city", shaders:"Lighting the streets", firstFrame:"First light over ERiDU",
};
export function arrivalTrack(track:ArrivalTrack, fraction:number, detail = "") {
  if (!active || fraction < trackValues[track]) return;
  trackValues[track] = clamp01(fraction);
  arrivalProgress(computeArrivalTrackProgress(),labels[track],track === "city" ? detail.split(" · ").at(-1) : "");
}
export function finishArrival(_immediate = false) { if (active) ready(); else finishRunSwitch(); }
export function cancelGameArrival() { if (active) dispose(); }
export function _resetArrivalForTests() {
  cancelGameArrival();
  arrivalEvents.length = 0;
  arrivalRevealed = false;
  timing = null;
  resetTracks();
}
