/**
 * Pure, dependency-free SVG legend sample renderer for the Signals lens.
 * Extracted from `ink-overlay.ts` so `prototype/index.tsx` never pulls the full
 * Canvas2D ink renderer into the initial Explorer bundle.
 */
import type { StagePlateTheme } from "./stage-flatten";

export const INK_LEGEND_HEX: Readonly<
  Record<
    StagePlateTheme,
    {
      sigDirectHex: string;
      sigOrdersHex: string;
      sigMarketHex: string;
      sigTraderHex: string;
    }
  >
> = {
  light: {
    sigDirectHex: "#1a45c2",
    sigOrdersHex: "#8a4900",
    sigMarketHex: "#1b2133",
    sigTraderHex: "#0a5a54",
  },
  dark: {
    sigDirectHex: "#8db4f2",
    sigOrdersHex: "#f0a646",
    sigMarketHex: "#f3ede6",
    sigTraderHex: "#5fd0c2",
  },
} as const;

export function renderInkLegendSampleSvg(
  channel: "direct" | "orders" | "order" | "market" | "trader",
  theme: StagePlateTheme = "light",
): string {
  const pal = INK_LEGEND_HEX[theme];
  const ch = channel === "order" ? "orders" : channel;
  const col =
    ch === "direct"
      ? pal.sigDirectHex
      : ch === "orders"
        ? pal.sigOrdersHex
        : ch === "market"
          ? pal.sigMarketHex
          : pal.sigTraderHex;

  let markerSvg = "";
  if (ch === "direct") {
    markerSvg = `<circle cx="5" cy="6" r="4" fill="${col}"/>`;
  } else if (ch === "orders") {
    markerSvg = `<rect x="1.5" y="2.5" width="7" height="7" fill="${col}"/>`;
  } else if (ch === "market") {
    markerSvg = `<polygon points="5,1.5 9.5,6 5,10.5 0.5,6" fill="${col}"/>`;
  } else {
    markerSvg = `<polygon points="9.4,6 1.4,2.1 1.4,9.9" fill="${col}"/>`;
  }

  let lineSvg = "";
  if (ch === "direct") {
    lineSvg = `<line x1="9" y1="6" x2="35" y2="6" stroke="${col}" stroke-width="2.5" stroke-linecap="round"/>`;
  } else if (ch === "orders") {
    lineSvg =
      `<line x1="9" y1="4.75" x2="35" y2="4.75" stroke="${col}" stroke-width="1.25"/>` +
      `<line x1="9" y1="7.25" x2="35" y2="7.25" stroke="${col}" stroke-width="1.25"/>`;
  } else if (ch === "market") {
    lineSvg =
      `<circle cx="13" cy="6" r="1.75" fill="${col}"/>` +
      `<circle cx="25" cy="6" r="1.75" fill="${col}"/>`;
  } else {
    lineSvg = `<line x1="9" y1="6" x2="35" y2="6" stroke="${col}" stroke-width="2.5" stroke-dasharray="14 9" stroke-linecap="butt"/>`;
  }

  const arrowSvg = `<polygon points="43,6 33,1.5 35.5,6 33,10.5" fill="${col}"/>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 12" width="44" height="12" aria-hidden="true" focusable="false">` +
    lineSvg +
    markerSvg +
    arrowSvg +
    `</svg>`
  );
}
