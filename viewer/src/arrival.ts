import { paintFlock } from "./swarm-art";

// This module also runs before the Preact/Three.js bundle has arrived.
// The plate is decorative. Its four marks track real work, never a timer.
let active: HTMLElement | null = null;
let dispose: (() => void) | undefined;
let fade: number | undefined;

export function beginArrival() {
  const panel = document.getElementById("arrival");
  if (!panel || active || new URLSearchParams(location.search).has("gallery")) return;
  clearTimeout(fade);
  dispose?.();
  active = panel;
  panel.hidden = false;
  panel.removeAttribute("data-leaving");
  document.getElementById("app")?.setAttribute("aria-busy", "true");
  arrivalStage(1, "Opening the observatory", "Project ERiDU · v11");

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  panel.prepend(canvas);
  let worker: Worker | undefined;
  let raf = 0;
  let local: ReturnType<typeof paintFlock> | undefined;
  let surface: HTMLCanvasElement = canvas;

  function tick(now: number) {
    local?.draw(now / 1000);
    raf = requestAnimationFrame(tick);
  }
  function size() {
    return { width: innerWidth, height: innerHeight, scale: Math.min(1.5, devicePixelRatio), still: motion.matches };
  }
  function resize() {
    if (worker) return worker.postMessage(size());
    const { width, height, scale, still } = size();
    cancelAnimationFrame(raf);
    local?.resize(width, height, scale);
    if (still) local?.draw(0);
    else tick(performance.now());
  }
  function fallback() {
    worker?.terminate();
    worker = undefined;
    // A transferred canvas cannot be reused on the main thread.
    surface = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(surface);
    if (!surface.getContext("2d", { alpha: false })) return;
    local = paintFlock(surface, (w, h) => {
      const layer = document.createElement("canvas");
      layer.width = w;
      layer.height = h;
      return layer;
    });
    resize();
  }
  if (canvas.transferControlToOffscreen && typeof Worker !== "undefined") {
    try {
      worker = new Worker(new URL("./swarm.worker.ts", import.meta.url), { type: "module" });
      worker.onerror = event => {
        event.preventDefault();
        if (worker && active) fallback();
      };
      const target = canvas.transferControlToOffscreen();
      worker.postMessage({ ...size(), surface: target }, [target]);
    } catch { fallback(); }
  } else fallback();
  window.addEventListener("resize", resize);
  motion.addEventListener("change", resize);
  dispose = () => {
    window.removeEventListener("resize", resize);
    motion.removeEventListener("change", resize);
    worker?.terminate();
    worker = undefined;
    cancelAnimationFrame(raf);
    surface.remove();
  };
}

export function arrivalStage(stage: number, title: string, detail: string) {
  if (!active) return;
  active.querySelector("strong")!.textContent = title;
  active.querySelector(".reading span")!.textContent = detail;
  active.querySelectorAll(".progress i").forEach((el, i) => el.toggleAttribute("data-complete", i < stage));
}

export function finishArrival() {
  if (!active) return;
  const panel = active;
  active = null;
  document.getElementById("app")?.removeAttribute("aria-busy");
  panel.setAttribute("data-leaving", "");
  // No minimum dwell. A new run can interrupt the fade.
  fade = window.setTimeout(() => {
    panel.hidden = true;
    dispose?.();
    dispose = undefined;
  }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 440);
}
