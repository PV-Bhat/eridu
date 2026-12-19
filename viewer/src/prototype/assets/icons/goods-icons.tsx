/**
 * Project ERiDU — Bespoke Goods Icon Kit (`assets/icons/goods-icons.tsx`)
 *
 * Crisp 24x24, 1.5px-stroke monochrome Preact SVGs crafted to match the
 * optical centering, geometric restraint, and line weight of
 * `stage/house-emblems.ts`. Zero text, zero initials, zero numerals.
 */

import type { JSX } from "preact";

export const GOOD_ORDER = [
  "grain",
  "bread",
  "flax",
  "cloth",
  "timber",
  "furniture",
  "clay",
  "bricks",
  "wine",
  "coin",
] as const;

export type GoodId = (typeof GOOD_ORDER)[number];

export const GOOD_LABELS: Record<GoodId, string> = {
  grain: "Grain",
  bread: "Bread",
  flax: "Flax",
  cloth: "Cloth",
  timber: "Timber",
  furniture: "Furniture",
  clay: "Clay",
  bricks: "Bricks",
  wine: "Wine",
  coin: "Coin",
};

export interface GoodIconProps {
  good: GoodId;
  size?: number;
  className?: string;
}

const FILL_OPACITY = 0.12;

function renderGoodPaths(good: GoodId): JSX.Element {
  switch (good) {
    case "grain":
      return (
        <g>
          {/* Central stalk and base */}
          <path d="M12 20.5V5" />
          <path d="M9.2 15.5h5.6" />
          <path d="M10.4 20.5 12 15.5l1.6 5" />
          {/* Left and right paired wheat ears */}
          <path
            d="M12 12.2c-2.2-.2-3.8-1.4-4-3.3 1.9.1 3.5 1.3 4 3.3Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path
            d="M12 12.2c2.2-.2 3.8-1.4 4-3.3-1.9.1-3.5 1.3-4 3.3Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path
            d="M12 9c-1.8-.3-3-1.5-3.1-3.1 1.6.2 2.8 1.4 3.1 3.1Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path
            d="M12 9c1.8-.3 3-1.5 3.1-3.1-1.6.2-2.8 1.4-3.1 3.1Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path
            d="M12 5.4c-1-1-1-2.1 0-2.6 1 .5 1 1.6 0 2.6Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Subtle outer sheaf stems */}
          <path d="M7.6 19.5c.8-2.2 1.2-3.6 1.6-4" />
          <path d="M16.4 19.5c-.8-2.2-1.2-3.6-1.6-4" />
        </g>
      );

    case "bread":
      return (
        <g>
          {/* Scored domed hearth loaf */}
          <path
            d="M4.2 16.2c0-4.3 3.4-7.7 7.8-7.7s7.8 3.4 7.8 7.7v1.1a1.2 1.2 0 0 1-1.2 1.2H5.4a1.2 1.2 0 0 1-1.2-1.2v-1.1Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Crust base hairline */}
          <path d="M5.5 16h13" />
          {/* Three diagonal scoring slashes */}
          <path d="M8.6 11.2 10.2 13" />
          <path d="M11.6 10.2 13.2 12.4" />
          <path d="M14.7 11.2 16.1 13" />
        </g>
      );

    case "flax":
      return (
        <g>
          {/* Slender upright stem */}
          <path d="M12 20.5V9.2" />
          {/* Paired narrow lanceolate leaves */}
          <path
            d="M12 17.5c-2.6-.1-4.3-1.4-4.7-3.4 2.1.1 3.9 1.3 4.7 3.4Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path
            d="M12 15.2c2.6-.1 4.3-1.4 4.7-3.4-2.1.1-3.9 1.3-4.7 3.4Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Five-petal geometric flax blossom */}
          <path
            d="M12 3.5c1.1 0 1.9.9 1.8 2-.1 1-1.8 2-1.8 2s-1.7-1-1.8-2c-.1-1.1.7-2 1.8-2Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path
            d="M15.6 5.9c.7.9.4 2.1-.6 2.6-.9.5-2.6-.1-2.6-.1s-.1-1.8.8-2.4c.9-.6 1.8-.8 2.4-.1Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path
            d="M8.4 5.9c-.7.9-.4 2.1.6 2.6.9.5 2.6-.1 2.6-.1s.1-1.8-.8-2.4c-.9-.6-1.8-.8-2.4-.1Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Center seed dot */}
          <circle cx="12" cy="7.4" r="1.05" fill="currentColor" />
        </g>
      );

    case "cloth":
      return (
        <g>
          {/* Rolled bolt body */}
          <path
            d="M7.5 6.5h9a3 3 0 0 1 0 6H7.5"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Draped woven flap hanging from the bolt */}
          <path
            d="M10.5 12.5v5.8a1.2 1.2 0 0 0 1.2 1.2h6.8a1 1 0 0 0 1-1v-4.2"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path d="M10.5 12.5h9" />
          {/* Left spiral end-cap */}
          <ellipse cx="7.5" cy="9.5" rx="3" ry="3" fill="currentColor" fillOpacity={FILL_OPACITY} />
          <path d="M7.5 8.2a1.3 1.3 0 1 1-1.3 1.3" />
          {/* Subtle weft texture line */}
          <path d="M13 15.8h4" />
        </g>
      );

    case "timber":
      return (
        <g>
          {/* Top stacked log */}
          <path
            d="M8.5 7h7.6a2.6 2.6 0 0 1 0 5.2H8.5"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <circle cx="8.5" cy="9.6" r="2.6" fill="currentColor" fillOpacity={FILL_OPACITY} />
          <circle cx="8.5" cy="9.6" r="0.7" fill="currentColor" />
          {/* Bottom front log */}
          <path
            d="M7.2 12.8h9.6a2.8 2.8 0 0 1 0 5.6H7.2"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <circle cx="7.2" cy="15.6" r="2.8" fill="currentColor" fillOpacity={FILL_OPACITY} />
          <circle cx="7.2" cy="15.6" r="0.8" fill="currentColor" />
          {/* Bark grain lines */}
          <path d="M12.2 15.2h3.2" />
          <path d="M12.6 9.3h2.1" />
        </g>
      );

    case "furniture":
      return (
        <g>
          {/* Architectural timber chair back frame */}
          <path
            d="M7.5 4.8h9a1 1 0 0 1 1 1v7.2h-11V5.8a1 1 0 0 1 1-1Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Inner backrest slat */}
          <path d="M7 8.4h10" />
          {/* Seat plank */}
          <path
            d="M5.5 13h13v2.2h-13Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Tapered legs and stretcher */}
          <path d="M7.2 15.2 6.8 19.8" />
          <path d="M16.8 15.2l.4 4.6" />
          <path d="M7.1 17.6h9.8" />
        </g>
      );

    case "clay":
      return (
        <g>
          {/* Stratified mound of raw alluvial clay */}
          <path
            d="M4.2 18.2c.6-4.2 2.9-7.2 5.4-8.4.8-.4 1.6-1.8 2.4-1.8s1.6 1.4 2.4 1.8c2.5 1.2 4.8 4.2 5.4 8.4H4.2Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Ground datum line */}
          <path d="M3.5 18.2h17" />
          {/* Layered damp earth contour arcs */}
          <path d="M7.6 15.2c1.4-.9 3-1.2 4.4-1.2s3 .3 4.4 1.2" />
          <path d="M9.6 12.2c.8-.4 1.6-.6 2.4-.6s1.6.2 2.4.6" />
          {/* Subtle upper crest highlight */}
          <path d="M10.4 5.5c.8-.5 1.4-1 1.6-1.5" />
          <path d="M13.6 5.5c-.4-.3-.7-.6-.9-.9" />
        </g>
      );

    case "bricks":
      return (
        <g>
          {/* Bottom course: two kiln bricks */}
          <rect
            x="3.5"
            y="14"
            width="8.5"
            height="4.8"
            rx="0.6"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <rect
            x="12"
            y="14"
            width="8.5"
            height="4.8"
            rx="0.6"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Middle course: running-bond centered brick */}
          <rect
            x="7.75"
            y="9.2"
            width="8.5"
            height="4.8"
            rx="0.6"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Top kiln cap brick */}
          <rect
            x="9.5"
            y="5.2"
            width="5"
            height="4"
            rx="0.6"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
        </g>
      );

    case "wine":
      return (
        <g>
          {/* Two-handled Mesopotamian wine amphora */}
          <path
            d="M9.6 4.5h4.8"
          />
          <path
            d="M10.4 4.5v3.2c0 .8-.5 1.5-1.2 2-1.8 1.3-2.9 3.2-2.9 5.3 0 2.9 2.3 5 5.7 5s5.7-2.1 5.7-5c0-2.1-1.1-4-2.9-5.3-.7-.5-1.2-1.2-1.2-2V4.5"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Curved twin handles */}
          <path d="M10.2 6.8C8 6.8 6.8 8 6.8 9.6c0 1.2.6 2 1.6 2.4" />
          <path d="M13.8 6.8c2.2 0 3.4 1.2 3.4 2.8 0 1.2-.6 2-1.6 2.4" />
          {/* Wine level band across the belly */}
          <path d="M6.8 14.4h10.4" />
          {/* Subtle foot rim */}
          <path d="M9.4 20h5.2" />
        </g>
      );

    case "coin":
      return (
        <g>
          {/* Outer stamped disc */}
          <circle
            cx="12"
            cy="12"
            r="8.2"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Inner engraved ring */}
          <circle cx="12" cy="12" r="5.6" />
          {/* Centered geometric four-point mint mark */}
          <path
            d="M12 8.8 13.1 10.9 15.2 12 13.1 13.1 12 15.2 10.9 13.1 8.8 12 10.9 10.9Z"
            fill="currentColor"
            fillOpacity={0.28}
          />
        </g>
      );
  }
}

export function GoodIcon({ good, size = 24, className }: GoodIconProps): JSX.Element {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {renderGoodPaths(good)}
    </svg>
  );
}
