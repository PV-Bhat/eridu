import "./arrival.css";
import { beginArrival } from "./arrival";
import { PROJECT_ERIDU_VERSION } from "./prototype/brand-intro";

const params = new URLSearchParams(location.search);
const classic = params.has("classic") && !params.has("prototype") && !location.pathname.startsWith("/prototype");
const panel = document.getElementById("arrival")!;
const previewRaw = params.get("arrival_preview");
const previewPct = previewRaw !== null ? Number(previewRaw) : NaN;

function loadWebFontsDeferred(): void {
  if (typeof document === "undefined" || document.getElementById("eridu-google-fonts")) return;
  const link = document.createElement("link");
  link.id = "eridu-google-fonts";
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&display=swap";
  document.head.appendChild(link);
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
        ? "Day 100 · 20 agents · 72,435 buildings"
        : previewPct >= 24
          ? "astra-castle-n20-01"
          : `Project ERiDU · ${PROJECT_ERIDU_VERSION}`;
  window.__ERIDU_ARRIVAL__?.preview(frac, title, detail);
} else {
  if (classic || params.has("gallery")) panel.hidden = true;
  else beginArrival();

  loadWebFontsDeferred();

  // Parallelize main + prototype shell chunks WITHOUT pulling 1.4 MB of Three.js/scene ahead of shellPaint (Gate G-P4).
  // Sprint 6 Round 2 (P5): Prefetch `./prototype/scene` one rAF after shell paint so the scene chunk downloads & parses
  // in parallel with the catalog fetch instead of waiting on `PrototypeApp` mount + `runs.json`.
  if (!classic && !params.has("gallery")) {
    void import("./prototype").catch(() => {
      /* main.tsx will surface any prototype load error */
    });
    const scheduleScenePrefetch = () => {
      void import("./prototype/scene")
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

  void import("./main").catch(error => {
    console.error("Could not start ERiDU", error);
    panel.hidden = false;
    const statusEl = panel.querySelector(".arrival-status") ?? panel.querySelector(".reading span");
    if (statusEl) statusEl.textContent = "Couldn’t open the viewer";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "arrival-enter-btn";
    retry.textContent = "Try again";
    retry.onclick = () => location.reload();
    panel.querySelector(".reading")?.appendChild(retry);
  });
}
