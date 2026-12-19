import { brandIntroFrame, type BrandIntroFrame } from "./prototype/brand-intro";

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

// Navy Pre-Dawn Boot & Arrival (§1.3):
// - Runs full-screen veil AT MOST ONCE per page load (module-level guard `arrivalStartedOnce`).
// - Subsequent run switches keep the previous city visible with a 2px coral hairline under the top bar
//   and a 300ms crossfade when the new city renders. Zero veil re-entry, zero white flash!
let arrivalStartedOnce = false;
let active: HTMLElement | null = null;
let runSwitchActive = false;
let runSwitchBarEl: HTMLElement | null = null;
let runSwitchHideTimer: ReturnType<typeof setTimeout> | null = null;
let rafId = 0;
let skipCleanup: (() => void) | undefined;
let gateCleanup: (() => void) | undefined;
let currentProgress = 0;
let currentTitle = "Surveying the valley";
let currentDetail = "";
let timing: ArrivalTimingReport | null = null;
const arrivalCompleteListeners = new Set<() => void>();
const arrivalEvents: ArrivalEventRecord[] = [];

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

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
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

function applyBrandFrameToDom(panel: HTMLElement, f: BrandIntroFrame) {
  panel.dataset.phase = f.phase;
  panel.style.setProperty("--veil-opacity", f.veil.toFixed(4));
  panel.style.setProperty("--dawn-glow-alpha", f.haloOpacity.toFixed(4));
  panel.style.setProperty("--horizon-opacity", f.horizonOpacity.toFixed(4));
  panel.style.setProperty("--arrival-progress", f.horizonGrow01.toFixed(4));

  const sunGroup = panel.querySelector<SVGElement>("#sunburst");
  if (sunGroup) {
    sunGroup.setAttribute("opacity", f.sunOpacity.toFixed(4));
    sunGroup.setAttribute("transform", `translate(0 ${f.sunTranslateY.toFixed(2)})`);
  }

  const openGroup = panel.querySelector<SVGElement>("#open");
  if (openGroup) {
    openGroup.setAttribute("fill", "#f3ede6");
    openGroup.setAttribute("opacity", f.openOpacity.toFixed(4));
  }

  const wordmark = panel.querySelector<SVGElement>("#eridu-wordmark");
  if (wordmark) {
    wordmark.setAttribute("fill", "#f3ede6");
    wordmark.setAttribute("opacity", f.glyphOpacity.toFixed(4));
  }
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

  // Hard rule (§1.3): `beginArrival()` runs the full-screen veil AT MOST ONCE per page load.
  // Any subsequent call (e.g. switching runs) keeps the previous city on screen and uses the 2px coral hairline instead.
  if (arrivalStartedOnce) {
    if (!active) {
      beginRunSwitch(0.15);
    }
    return;
  }
  if (active) return;

  arrivalStartedOnce = true;
  cleanupListeners();
  active = panel;
  currentProgress = 0.05;
  currentTitle = "Surveying the valley";
  currentDetail = "";
  const now = performance.now();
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
  document.getElementById("app")?.setAttribute("aria-busy", "true");
  renderProgressDom(panel, currentProgress, currentTitle, currentDetail);
  applyBrandFrameToDom(
    panel,
    brandIntroFrame(0, { holding: true, loadingProgress01: currentProgress }),
  );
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
  currentProgress = next;
  if (title !== undefined) currentTitle = title;
  if (detail !== undefined) currentDetail = detail;
  renderProgressDom(active, currentProgress, currentTitle, currentDetail);
  applyBrandFrameToDom(
    active,
    brandIntroFrame(0, { holding: true, loadingProgress01: currentProgress }),
  );
  recordMilestone(currentProgress, currentTitle, currentDetail);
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
  renderProgressDom(panel, 1, "Raising the city", currentDetail);
  recordMilestone(1, "Raising the city", currentDetail);
  if (timing) panel.dataset.bootTiming = JSON.stringify(timing);

  const reduced = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  const useTitleGate = new URLSearchParams(location.search).get("title_gate") === "1";

  // Any key, click, or touch skips cleanly
  const onSkip = () => dismissNow();
  window.addEventListener("keydown", onSkip, { once: true });
  panel.addEventListener("pointerdown", onSkip, { once: true });
  skipCleanup = () => {
    window.removeEventListener("keydown", onSkip);
    panel.removeEventListener("pointerdown", onSkip);
  };

  const t0 = performance.now();
  // §1.3: veil fades 1 -> 0 over 700ms ease-out (wordmark over first 300ms); 220ms under reduced motion (<= 800ms total!)
  const totalSec = reduced ? 0.22 : 0.70;

  const step = (ts: number) => {
    const elapsedSec = Math.max(0, (ts - t0) / 1000);
    const frame = brandIntroFrame(elapsedSec, {
      preDawnSec: 0,
      reducedMotion: reduced,
      totalDurationSec: totalSec,
    });
    applyBrandFrameToDom(panel, frame);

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
  runSwitchBarEl?.remove();
  runSwitchBarEl = null;
  currentProgress = 0;
  currentTitle = "Surveying the valley";
  currentDetail = "";
  timing = null;
  arrivalEvents.length = 0;
}

if (typeof window !== "undefined") {
  window.__ERIDU_ARRIVAL__ = {
    preview(fraction: number, title = "Raising the city", detail = "day 100, 20 agents") {
      if (!active) {
        const panel = document.getElementById("arrival");
        if (panel) {
          active = panel;
          panel.hidden = false;
          panel.removeAttribute("data-leaving");
        }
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
