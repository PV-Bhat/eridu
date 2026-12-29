import type { HomeStageHandle } from "./home-stage-contract";
import { ease, HORIZON } from "./walk-path";

/** A single tilted plane carries both the ceramic tiles and their filigree. Its last pose
 * is parallel to the screen, so the tiles can land on the renderer's CSS pixel coordinates. */
export function constellation(home: HTMLElement, frame: HTMLElement) {
  const plane = document.createElement("div");
  plane.className = "walk-swarm";
  plane.setAttribute("aria-hidden", "true");
  plane.hidden = true;
  plane.innerHTML = `<svg viewBox="0 0 400 300" preserveAspectRatio="none" fill="none" aria-hidden="true">
    <path d="M0 0H400V300H0ZM0 100H400M0 200H400M100 0V300M200 0V300M300 0V300"/>
    <path opacity=".6" d="M0 100L100 0L400 300M0 300L300 0L400 100M0 200L100 300L400 0M0 0L300 300L400 200"/>
  </svg>`;
  const threads = plane.firstElementChild as SVGElement;
  const tiles = Array.from({ length: 20 }, (_, i) => {
    const img = new Image(26, 26);
    img.alt = "";
    img.decoding = "async";
    img.fetchPriority = "low";
    img.dataset.src = `./icons/agents/agent-${String(i + 1).padStart(2, "0")}.webp`;
    plane.append(img);
    return img;
  });
  let tilesLoaded = false;
  function loadTiles(): void {
    if (tilesLoaded) return;
    tilesLoaded = true;
    for (const img of tiles) {
      if (img.dataset.src) {
        img.src = img.dataset.src;
        delete img.dataset.src;
      }
    }
  }
  home.after(plane);

  let width = 0, height = 0, cx = 0, cy = 0, gridW = 0, gridH = 0, spacing = 0;
  function measure(top: number) {
    const rect = frame.getBoundingClientRect();
    width = document.documentElement.clientWidth;
    height = innerHeight;
    cx = rect.left + rect.width / 2;
    cy = top + rect.height / 2;
    gridW = Math.min(rect.width * .74, height * .77);
    gridH = Math.min(rect.height * .6, gridW * .64);
    spacing = Math.min(width * .88 / 19, 62);
    threads.style.width = gridW + "px";
    threads.style.height = gridH + "px";
  }

  function draw(p: number, stage: HomeStageHandle | null) {
    const visible = p > 0 && p < 1;
    if (plane.hidden === visible) plane.hidden = !visible;
    if (!visible) return;
    loadTiles();
    const turn = ease(.18, .64, p);
    const flight = ease(.48, .89, p);
    const land = ease(.73, .98, p);
    const a = ease(.01, .13, p);
    const x = width / 2 + (cx - width / 2) * flight;
    const y = height * (HORIZON + .035 - .32 * turn) + (cy - height * (HORIZON + .035 - .32)) * flight;
    const tilt = 67 * (1 - ease(.22, .71, p));
    plane.style.transform = `translate3d(${x}px,${y}px,0) perspective(1200px) rotateX(${tilt}deg)`;
    threads.style.opacity = String(ease(.42, .61, p) * (1 - ease(.68, .84, p)));
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i]!;
      const column = Math.floor(i / 4) - 2;
      const row = i % 4 - 1.5;
      const spread = ease(.17 + .026 * (row + 1.5), .55, p);
      const anchor = land > 0 ? stage?.introDistrict?.(i) : null;
      const settle = anchor ? land : 0;
      const dx = (i - 9.5) * spacing * (1 - spread) + column * gridW / 4 * spread;
      const dy = row * gridH / 3 * spread;
      const size = Math.min(1.3, spacing / 31) * (1 - turn) + 1.18 * turn;
      const scale = size + (1 - size) * land;
      tile.style.transform = `translate3d(${dx + ((anchor?.x ?? 0) - dx) * settle}px,${dy + ((anchor?.y ?? 0) - dy) * settle}px,0) rotateX(${-tilt}deg) scale(${scale})`;
      tile.style.opacity = String(a * (1 - (anchor ? ease(.88, 1, p) : ease(.73, .91, p))));
    }
  }
  return { measure, draw, remove: () => plane.remove() };
}
