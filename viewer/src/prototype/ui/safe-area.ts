/**
 * OpenERiDU — Single Shared HUD Safe-Area Model & Publisher (§6.3)
 *
 * One function (`publishSafeArea`) writes the four layout CSS variables on
 * `.obs-shell` (`--topnav-bottom`, `--dock-h`, `--east-w`, `--west-w`) AND
 * pushes the exact same pixel insets to `scene.setHudSafeInsets(...)`.
 *
 * Guarantees the East sheet (Inspector or Conversations rail) always ends at
 * `bottom: calc(var(--dock-h) + 20px)` above the South timeline scrubber,
 * and camera framing / 2D overlay tags / callouts respect both West and East sheets.
 */

import type { HudSafeInsets } from "../types";

export interface SafeAreaInput {
  viewportWidth: number;
  viewportHeight: number;
  topNavBottomPx: number;
  dockHeightPx: number;
  eastSheetOpen: boolean;
  westLegendOpen: boolean;
  /** Optional explicit extra bottom inset (e.g. production tray). */
  extraBottomPx?: number;
  /** Optional explicit extra right inset (e.g. wide studio drawer). */
  extraRightPx?: number;
  /** Optional explicit extra left inset (e.g. legacy hub). */
  extraLeftPx?: number;
  /** Hide all insets in cinema / clean-view mode. */
  cinema?: boolean;
}

export interface PublishedSafeArea {
  topNavBottom: number;
  dockHeight: number;
  eastWidth: number;
  westWidth: number;
  insets: HudSafeInsets;
  isNarrowTray: boolean;
  isCompactDesktop: boolean;
}

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Exact CSS `clamp(340px, 24vw, 384px)` resolved in CSS pixels. */
export function computeEastSheetWidthPx(viewportWidth: number): number {
  return Math.round(clampNum(viewportWidth * 0.24, 340, 384));
}

/** Exact CSS `clamp(270px, 24vw, 336px)` resolved in CSS pixels. */
export function computeWestLegendWidthPx(viewportWidth: number): number {
  return Math.round(clampNum(viewportWidth * 0.24, 270, 336));
}

/** Pure calculation of layout CSS variables and map safe-rectangle insets. */
export function computeSafeArea(input: SafeAreaInput): PublishedSafeArea {
  const vw = Math.max(320, Math.round(input.viewportWidth));
  const vh = Math.max(320, Math.round(input.viewportHeight));
  const topNavBottom = Math.max(14, Math.round(input.topNavBottomPx || 58));
  const dockHeight = Math.max(48, Math.round(input.dockHeightPx || 68));
  const isNarrowTray = vw < 900;
  const isCompactDesktop = vw < 1100;

  if (input.cinema) {
    return {
      topNavBottom,
      dockHeight,
      eastWidth: 0,
      westWidth: 0,
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
      isNarrowTray,
      isCompactDesktop,
    };
  }

  const eastWidth = !isNarrowTray && input.eastSheetOpen ? computeEastSheetWidthPx(vw) : 0;
  const westWidth = !isNarrowTray && input.westLegendOpen ? computeWestLegendWidthPx(vw) : 0;

  const top = topNavBottom + 8;
  const bottom = Math.max(dockHeight + 20, Math.round(input.extraBottomPx ?? 0));
  const right = Math.max(
    eastWidth > 0 ? eastWidth + 24 : 12,
    Math.round(input.extraRightPx ?? 0),
  );
  const left = Math.max(
    westWidth > 0 ? westWidth + 24 : 12,
    Math.round(input.extraLeftPx ?? 0),
  );

  // Guard against degenerate viewports where left + right >= vw or top + bottom >= vh
  const safeLeft = Math.min(left, Math.floor(vw * 0.42));
  const safeRight = Math.min(right, Math.floor(vw * 0.42));
  const safeTop = Math.min(top, Math.floor(vh * 0.25));
  const safeBottom = Math.min(bottom, Math.floor(vh * 0.5));

  return {
    topNavBottom,
    dockHeight,
    eastWidth,
    westWidth,
    insets: {
      top: safeTop,
      right: safeRight,
      bottom: safeBottom,
      left: safeLeft,
    },
    isNarrowTray,
    isCompactDesktop,
  };
}

export interface SafeAreaSceneTarget {
  setHudSafeInsets?: (insets: HudSafeInsets) => void;
  setViewOffsetPx?: (rightInsetPx: number) => void;
}

/**
 * Single publisher: writes `--topnav-bottom`, `--dock-h`, `--east-w`, `--west-w`
 * onto `.obs-shell` AND calls `scene.setHudSafeInsets(...)` with the exact same insets.
 */
export function publishSafeArea(
  shell: HTMLElement | null,
  scene: SafeAreaSceneTarget | null,
  input: SafeAreaInput,
): PublishedSafeArea {
  const result = computeSafeArea(input);

  if (shell) {
    shell.style.setProperty("--topnav-bottom", `${result.topNavBottom}px`);
    shell.style.setProperty("--dock-h", `${result.dockHeight}px`);
    shell.style.setProperty("--east-w", `${result.eastWidth}px`);
    shell.style.setProperty("--west-w", `${result.westWidth}px`);
  }

  scene?.setHudSafeInsets?.(result.insets);
  // Keep legacy camera view-offset synced to the exact published east sheet width (0 on narrow trays / closed)
  scene?.setViewOffsetPx?.(result.eastWidth > 0 ? result.eastWidth + 12 : 0);

  return result;
}
