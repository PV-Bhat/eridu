// Goods icons: the one place to swap in drawn art. Each icon is a 16 x 16 SVG body. `GoodIcon` draws it in the DOM;
// `iconUrl` gives the same drawing as a data URL, for canvas and three.js sprites.

export const GOOD_COLOR: Record<string, string> = {
  grain: "#c9962e", flax: "#5f7fb8", timber: "#8a5a33", clay: "#b8653f",
  bread: "#b7783a", cloth: "#7d6aa8", bricks: "#a84a32", furniture: "#6b4a2e", coin: "#c79a1e",
};

const BODY: Record<string, string> = {
  // a wheat ear: a stem and paired kernels
  grain: `<path d="M8 15V5" stroke="#7a5a1c" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    <g fill="#d9a838" stroke="#8f6a1e" stroke-width=".6"><ellipse cx="8" cy="3" rx="1.3" ry="2"/>
    <ellipse cx="6.2" cy="6" rx="1.2" ry="1.9" transform="rotate(-30 6.2 6)"/><ellipse cx="9.8" cy="6" rx="1.2" ry="1.9" transform="rotate(30 9.8 6)"/>
    <ellipse cx="6.2" cy="9.2" rx="1.2" ry="1.9" transform="rotate(-30 6.2 9.2)"/><ellipse cx="9.8" cy="9.2" rx="1.2" ry="1.9" transform="rotate(30 9.8 9.2)"/></g>`,
  // a flax flower: five blue petals on a thin stem
  flax: `<path d="M8 15V9" stroke="#4f7a3a" stroke-width="1.1" fill="none" stroke-linecap="round"/>
    <g fill="#7c9fd8" stroke="#3f5f99" stroke-width=".6">${[0, 72, 144, 216, 288].map((a) =>
      `<ellipse cx="8" cy="3.4" rx="1.7" ry="2.4" transform="rotate(${a} 8 6)"/>`).join("")}</g>
    <circle cx="8" cy="6" r="1.1" fill="#f0d35a"/>`,
  // a log: the bark and a ringed end
  timber: `<rect x="2.5" y="5" width="10" height="6" rx="1" fill="#8a5a33" stroke="#5a3a1f" stroke-width=".7"/>
    <ellipse cx="12.5" cy="8" rx="2.2" ry="3" fill="#e0b47a" stroke="#5a3a1f" stroke-width=".7"/>
    <ellipse cx="12.5" cy="8" rx="1.1" ry="1.6" fill="none" stroke="#a87a45" stroke-width=".6"/>`,
  // a lump of wet clay
  clay: `<path d="M2 12.5C2 9 4.5 6 8 6s6 3 6 6.5c0 .8-.6 1-1.2 1H3.2c-.6 0-1.2-.2-1.2-1z" fill="#c4744c" stroke="#7f4127" stroke-width=".7"/>
    <path d="M5 9.5c1-.8 2-.9 3-.5" stroke="#e0a07c" stroke-width=".8" fill="none" stroke-linecap="round"/>`,
  // a round loaf with scores
  bread: `<path d="M2 11c0-3.5 2.7-6 6-6s6 2.5 6 6v1.2c0 .5-.4.8-.8.8H2.8c-.4 0-.8-.3-.8-.8z" fill="#d39a55" stroke="#7f5226" stroke-width=".7"/>
    <path d="M5.5 7.5l1.2 1.6M8 7l1.2 1.7M10.5 7.6l1 1.4" stroke="#8f5e2c" stroke-width=".8" stroke-linecap="round"/>`,
  // a folded bolt of cloth
  cloth: `<path d="M3 4h8.5l1.5 1.5V12l-1.5 1.5H3z" fill="#9585c2" stroke="#4f4280" stroke-width=".7"/>
    <path d="M3 6.5h10M3 9h10M3 11.5h10" stroke="#c2b6e6" stroke-width=".6"/>`,
  // three stacked bricks
  bricks: `<g fill="#b9573c" stroke="#6e2c1a" stroke-width=".7"><rect x="1.5" y="9.5" width="6" height="3.5"/><rect x="8.5" y="9.5" width="6" height="3.5"/>
    <rect x="5" y="5.5" width="6" height="3.5"/></g>`,
  // a stool-backed chair
  furniture: `<g fill="none" stroke="#6b4a2e" stroke-width="1.3" stroke-linecap="round"><path d="M5 2.5v11M11 9v4.5M5 9h6.5"/>
    <path d="M5 3h4"/></g><rect x="4.4" y="8.2" width="7.4" height="1.6" rx=".4" fill="#9a6c42"/>`,
  // a coin with a stamped mark
  coin: `<circle cx="8" cy="8" r="5.8" fill="#e2b739" stroke="#8a6512" stroke-width=".8"/>
    <circle cx="8" cy="8" r="3.8" fill="none" stroke="#a87e1c" stroke-width=".6"/><path d="M8 5.6v4.8M6 8h4" stroke="#8a6512" stroke-width=".8"/>`,
};

const svg = (good: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${BODY[good] ?? `<circle cx="8" cy="8" r="5" fill="${GOOD_COLOR[good] ?? "#888"}"/>`}</svg>`;

const urls = new Map<string, string>();
/** The icon as a data URL (cached), for an <img>, a canvas or a three.js texture. */
export function iconUrl(good: string): string {
  let u = urls.get(good);
  if (!u) urls.set(good, (u = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(good))}`));
  return u;
}

export function GoodIcon({ good, size = 16, title }: { good: string; size?: number; title?: string }) {
  return <img class="good-icon" src={iconUrl(good)} width={size} height={size} alt={title ?? good} title={title ?? good} />;
}
