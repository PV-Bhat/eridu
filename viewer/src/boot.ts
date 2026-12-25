import { beginGameArrival } from "./arrival";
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
  if (document.documentElement.dataset.boot !== "game") {
    const retry = document.createElement("button");
    retry.textContent = message + ". Try again";
    retry.onclick = () => location.reload();
    document.querySelector(".lab-actions")?.append(retry);
    return;
  }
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

if (document.documentElement.dataset.boot === "game" && Number.isFinite(previewPct) && previewPct >= 0 && previewPct <= 100) {
  beginGameArrival();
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
  if (classic || params.has("gallery")) document.querySelector(".lab-static")?.remove();
  if (document.documentElement.dataset.boot === "game") beginGameArrival();
  if (!classic && !params.has("gallery")) {
    void importWithRetry(() => import("./prototype")).catch(() => {});
  }
  void importWithRetry(() => import("./main")).catch((error) => {
    console.error("Could not start ERiDU", error);
    showBootRetry("Couldn’t open the viewer");
  });
}
