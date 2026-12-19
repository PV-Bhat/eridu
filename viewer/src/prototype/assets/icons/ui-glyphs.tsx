/**
 * Project ERiDU — Platform & Agent State Glyphs (`assets/icons/ui-glyphs.tsx`)
 *
 * Crisp 24x24, 1.5px-stroke monochrome Preact SVGs matching the visual grammar
 * of `stage/house-emblems.ts` and `goods-icons.tsx`.
 */

import type { JSX } from "preact";

export type AgentCardState = "awake" | "automated" | "asleep" | "removed";

export type PlatformScreenId = "home" | "watch" | "explore" | "research" | "studio";

export interface StateGlyphProps {
  state: AgentCardState;
  size?: number;
  className?: string;
}

export interface ScreenIconProps {
  screen: Exclude<PlatformScreenId, "home">;
  size?: number;
  className?: string;
}

const FILL_OPACITY = 0.12;

function renderStatePaths(state: AgentCardState): JSX.Element {
  switch (state) {
    case "awake":
      return (
        <g>
          {/* Dawn sun core */}
          <circle
            cx="12"
            cy="12"
            r="4.2"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Eight symmetric radial rays */}
          <path d="M12 3.8v2" />
          <path d="M12 18.2v2" />
          <path d="M3.8 12h2" />
          <path d="M18.2 12h2" />
          <path d="M6.2 6.2 7.6 7.6" />
          <path d="M16.4 16.4 17.8 17.8" />
          <path d="M17.8 6.2 16.4 7.6" />
          <path d="M7.6 16.4 6.2 17.8" />
        </g>
      );

    case "automated":
      return (
        <g>
          {/* Crisp 8-tooth architectural cog */}
          <path
            d="M10.4 3.8h3.2l.4 2.1c.6.2 1.1.4 1.6.8l1.8-1.1 2.2 2.2-1.1 1.8c.3.5.6 1 .8 1.6l2.1.4v3.2l-2.1.4c-.2.6-.4 1.1-.8 1.6l1.1 1.8-2.2 2.2-1.8-1.1c-.5.3-1 .6-1.6.8l-.4 2.1h-3.2l-.4-2.1c-.6-.2-1.1-.4-1.6-.8l-1.8 1.1-2.2-2.2 1.1-1.8c-.3-.5-.6-1-.8-1.6l-2.1-.4v-3.2l2.1-.4c.2-.6.4-1.1.8-1.6L4.4 7.8l2.2-2.2 1.8 1.1c.5-.3 1-.6 1.6-.8l.4-2.1Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <circle cx="12" cy="12" r="2.8" />
        </g>
      );

    case "asleep":
      return (
        <g>
          {/* Balanced crescent moon */}
          <path
            d="M18.6 14.8A7.2 7.2 0 1 1 9.2 5.4a5.8 5.8 0 0 0 9.4 9.4Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Subtle quiet star dot */}
          <circle cx="16.4" cy="7.6" r="0.9" fill="currentColor" stroke="none" />
        </g>
      );

    case "removed":
      return (
        <g>
          {/* Quiet-rules emblem: calm circular seal with horizontal resting bar */}
          <circle
            cx="12"
            cy="12"
            r="7.8"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          <path d="M8.2 12h7.6" />
        </g>
      );
  }
}

function renderScreenPaths(screen: Exclude<PlatformScreenId, "home">): JSX.Element {
  switch (screen) {
    case "watch":
      return (
        <g>
          {/* Cinema film frame */}
          <rect
            x="3.5"
            y="5.5"
            width="17"
            height="13"
            rx="1.8"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Minimal sprocket side rails */}
          <path d="M7.2 5.5v13" />
          <path d="M16.8 5.5v13" />
          {/* Play triangle */}
          <path
            d="M10.4 9.4 14.8 12l-4.4 2.6V9.4Z"
            fill="currentColor"
            fillOpacity={0.28}
          />
        </g>
      );

    case "explore":
      return (
        <g>
          {/* Compass bezel */}
          <circle
            cx="12"
            cy="12"
            r="8.2"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Cardinal ticks */}
          <path d="M12 3.8v1.5" />
          <path d="M12 18.7v1.5" />
          <path d="M3.8 12h1.5" />
          <path d="M18.7 12h1.5" />
          {/* Diagonal compass needle */}
          <path
            d="M15.4 8.6 13.3 13.3 8.6 15.4l2.1-4.7 4.7-2.1Z"
            fill="currentColor"
            fillOpacity={0.28}
          />
          <circle cx="12" cy="12" r="0.8" fill="currentColor" stroke="none" />
        </g>
      );

    case "research":
      return (
        <g>
          {/* Monograph chart frame */}
          <rect
            x="4.2"
            y="4.2"
            width="15.6"
            height="15.6"
            rx="1.6"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Ruled baseline and rising curve */}
          <path d="M7.2 16.4h9.6" />
          <path d="M7.6 14 10.6 11.2 13 12.6 16.4 8.2" />
          <circle cx="16.4" cy="8.2" r="1.1" fill="currentColor" />
        </g>
      );

    case "studio":
      return (
        <g>
          {/* Architect's drafting set-square */}
          <path
            d="M5 19V5l14 14H5Z"
            fill="currentColor"
            fillOpacity={FILL_OPACITY}
          />
          {/* Inner cutout right triangle */}
          <path d="M8.5 15.5v-4.2l4.2 4.2H8.5Z" />
          {/* Fine ruler graduation ticks along bottom edge */}
          <path d="M9.5 19v-1.4" />
          <path d="M12.5 19v-1.4" />
          <path d="M15.5 19v-1.4" />
        </g>
      );
  }
}

export function StateGlyph({ state, size = 24, className }: StateGlyphProps): JSX.Element {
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
      {renderStatePaths(state)}
    </svg>
  );
}

export function ScreenIcon({ screen, size = 24, className }: ScreenIconProps): JSX.Element {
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
      {renderScreenPaths(screen)}
    </svg>
  );
}
