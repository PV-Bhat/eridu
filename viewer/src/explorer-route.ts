/**
 * Dependency-free route classifier for `/explore` so bare Explorer Hub never imports
 * Three.js, `prototype/index.tsx`, `scene.ts`, or the replay worker before the visitor chooses a door.
 */

export type ExplorerMode = "hub" | "world" | "research";

const WORLD_PARAMS = [
  "run", "city", "source", "sourceId", "day", "era", "panel", "lens",
  "view", "pose", "zoom", "from", "follow", "beat", "gallery", "classic",
  "cinema", "arrival_preview", "ep", "game", "screen",
] as const;

export function detectInitialExplorerMode(search = typeof location !== "undefined" ? location.search : ""): ExplorerMode {
  const q = new URLSearchParams(search);
  if ((q.get("mode") ?? "").toLowerCase() === "research") return "research";
  return WORLD_PARAMS.some((k) => q.has(k)) ? "world" : "hub";
}

/** True when the current URL opens bare `/explore` Hub with no 3D world, Watch, Swarm, or Research stage requested. */
export function isBareExplorerHub(
  search = typeof location !== "undefined" ? location.search : "",
  pathname = typeof location !== "undefined" ? location.pathname : "/",
): boolean {
  const page = typeof document !== "undefined" ? document.documentElement.dataset.page : "";
  const isExplore = page === "explore" || /(?:^|\/)explore(?:\.html)?\/?$/.test(pathname);
  if (!isExplore) return false;
  return detectInitialExplorerMode(search) === "hub";
}
