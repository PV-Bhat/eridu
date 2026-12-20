import "./arrival.css";
import { beginArrival } from "./arrival";
import { PROJECT_ERIDU_VERSION } from "./prototype/brand-intro";

const params = new URLSearchParams(location.search);
const classic = params.has("classic") && !params.has("prototype") && !location.pathname.startsWith("/prototype");
const panel = document.getElementById("arrival")!;
const previewRaw = params.get("arrival_preview");
const previewPct = previewRaw !== null ? Number(previewRaw) : NaN;

/**
 * Resilient lazy-chunk import helper (Sprint 7 §8.6):
 * Retries transient chunk-load failures once after 400ms before surfacing a clean retry button.
 */
async function importWithRetry<T>(loader: () => Promise<T>, retries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await loader();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
  }
  throw lastErr;
}

function showBootRetry(message: string): void {
  panel.hidden = false;
  panel.removeAttribute("data-leaving");
  const statusEl = panel.querySelector(".arrival-status") ?? panel.querySelector(".reading span");
  if (statusEl) statusEl.textContent = message;
  const reading = panel.querySelector(".reading");
  if (!reading || reading.querySelector(".arrival-retry-btn")) return;
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "ui-btn ui-btn--outline arrival-retry-btn";
  retry.textContent = "Try again";
  retry.onclick = () => location.reload();
  reading.appendChild(retry);
}

if (Number.isFinite(previewPct) && previewPct >= 0 && previewPct <= 100) {
  beginArrival();
  const frac = previewPct / 100;
  const title =
    previewPct >= 100
      ? "First light over Eridu"
      : previewPct >= 62
        ? "Raising the city"
        : previewPct >= 24
          ? "Opening the chronicles"
          : "Surveying the valley";
  const detail =
    previewPct >= 100
      ? ""
      : previewPct >= 62
        ? "Day 100 · 20 agents"
        : previewPct >= 24
          ? "astra-castle-n20-02"
          : `Project ERiDU · ${PROJECT_ERIDU_VERSION}`;
  window.__ERIDU_ARRIVAL__?.preview(frac, title, detail);
} else {
  if (classic || params.has("gallery")) panel.hidden = true;
  else beginArrival();

  // Zero third-party font requests on boot (Sprint 7 §6): no external Google Fonts <link> injection
  // so arrival paints immediately with zero mid-load font swap reflow jitter.

  // Parallelize main + prototype shell chunks WITHOUT pulling 1.4 MB of Three.js/scene ahead of shellPaint (Gate G-P4).
  // Sprint 6 Round 2 (P5): Prefetch `./prototype/scene` one rAF after shell paint so the scene chunk downloads & parses
  // in parallel with the catalog fetch instead of waiting on `PrototypeApp` mount + `runs.json`.
  if (!classic && !params.has("gallery")) {
    void importWithRetry(() => import("./prototype")).catch(() => {
      /* main.tsx will surface any prototype load error */
    });
    const scheduleScenePrefetch = () => {
      void importWithRetry(() => import("./prototype/scene"))
        .then(() => {
          try {
            if (
              typeof performance !== "undefined" &&
              typeof performance.mark === "function" &&
              (performance.getEntriesByName?.("eridu:sceneChunkLoaded", "mark").length ?? 0) === 0
            ) {
              performance.mark("eridu:sceneChunkLoaded");
            }
          } catch {
            /* ignore */
          }
        })
        .catch(() => {
          /* PrototypeApp will surface any scene load error */
        });
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(scheduleScenePrefetch);
    } else {
      setTimeout(scheduleScenePrefetch, 0);
    }
  }

  void importWithRetry(() => import("./main")).catch((error) => {
    console.error("Could not start ERiDU", error);
    showBootRetry("Couldn’t open the viewer");
  });
}
