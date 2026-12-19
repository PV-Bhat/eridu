import { arrivalProgress, beginArrival } from "./arrival";

const params = new URLSearchParams(location.search);
const classic = params.has("classic") && !params.has("prototype") && !location.pathname.startsWith("/prototype");
const panel = document.getElementById("arrival")!;
const previewRaw = params.get("arrival_preview");
const previewPct = previewRaw !== null ? Number(previewRaw) : NaN;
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
    previewPct >= 62
      ? "Day 100 · 20 citizens · 72,435 buildings"
      : previewPct >= 24
        ? `astra-castle-n20-01 · ${(5.1 * Math.min(1, (previewPct - 20) / 48)).toFixed(1)} / 5.1 MB`
        : "Project ERiDU · v11";
  arrivalProgress(frac, title, detail, true);
} else {
  if (classic || params.has("gallery")) panel.hidden = true;
  else beginArrival();

  // Parallelize main + prototype shell chunks WITHOUT pulling 1.4 MB of Three.js/scene ahead of shellPaint (Gate G-P4).
  // PrototypeApp mounts its canvas and kicks off import("./prototype/scene") immediately after first shell paint.
  if (!classic && !params.has("gallery")) {
    void import("./prototype").catch(() => {
      /* main.tsx will surface any prototype load error */
    });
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
