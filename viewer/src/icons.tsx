// Icons: drawn for Eridu (viewer/assets/icons, 128 px PNGs scaled from the owner's 1024 px set). This file is the
// one place that names them. `iconUrl` serves the DOM, canvases and three.js textures alike.

const DRAWN = import.meta.glob("../assets/icons/*.png", { query: "?url", import: "default", eager: true }) as
  Record<string, string>;
const BY_NAME = new Map(Object.entries(DRAWN).map(([path, url]) => [path.split("/").pop()!.replace(/\.png$/, ""), url]));

export const GOOD_COLOR: Record<string, string> = {
  grain: "#c9962e", flax: "#5f7fb8", timber: "#8a5a33", clay: "#b8653f",
  bread: "#b7783a", cloth: "#7d6aa8", bricks: "#a84a32", furniture: "#6b4a2e", coin: "#c79a1e",
};

const fallback = (name: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5" fill="${GOOD_COLOR[name] ?? "#888"}"/></svg>`)}`;

/** A good's or a status's icon URL. An unknown name gets a plain disc in the good's colour. */
export function iconUrl(name: string): string {
  return BY_NAME.get(name) ?? fallback(name);
}

export function GoodIcon({ good, size = 16, title }: { good: string; size?: number; title?: string }) {
  return <img class="good-icon" src={iconUrl(good)} width={size} height={size} alt={title ?? good} title={title ?? good} />;
}
