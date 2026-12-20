/**
 * OpenERiDU — Single Shared HUD Safe-Area Model & Publisher (§6.3)
 *
 * One function (`publishSafeArea`) writes the five canonical HUD zone tokens on
 * `.obs-shell` (`--nav-h`, `--dock-h`, `--stage-h`, `--east-w`, `--west-w`, plus
 * legacy `--topnav-bottom`) AND pushes the exact same pixel insets to
 * `scene.setHudSafeInsets(...)`.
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
  /** Optional explicit north bar height (`--nav-h`, defaults to 44px or derived from topNavBottomPx). */
  navHeightPx?: number;
  dockHeightPx: number;
  /** Optional south production drawer height (`--stage-h`, 0 when closed). */
  stageHeightPx?: number;
  eastSheetOpen: boolean;
  westLegendOpen: boolean;
  /** Optional explicit extra bottom inset (e.g. production tray). */
  extraBottomPx?: number;
  /** Optional explicit extra right inset (e.g. wide studio drawer). */
  extraRightPx?: number;
  /** Optional explicit extra left inset (e.g. legacy hub). */
  extraLeftPx?: number;
  /** Optional explicit measured east inspector width in CSS pixels (overrides formula when wider). */
  measuredEastWidthPx?: number;
  /** Optional explicit measured bottom-left west legend height in CSS pixels (0 when closed). */
  westLegendHeightPx?: number;
  /** Hide all insets in cinema / clean-view mode. */
  cinema?: boolean;
}

export interface PublishedSafeArea {
  navHeight: number;
  topNavBottom: number;
  dockHeight: number;
  stageHeight: number;
  eastWidth: number;
  westWidth: number;
  westLegendHeight: number;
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
  const navHeight =
    input.navHeightPx !== undefined && Number.isFinite(input.navHeightPx)
      ? Math.max(0, Math.round(input.navHeightPx))
      : Math.max(44, topNavBottom - 10);
  const dockHeight = Math.max(48, Math.round(input.dockHeightPx || 68));
  const stageHeight =
    input.stageHeightPx !== undefined && Number.isFinite(input.stageHeightPx)
      ? Math.max(0, Math.round(input.stageHeightPx))
      : 0;
  const isNarrowTray = vw < 900;
  const isCompactDesktop = vw < 1100;

  if (input.cinema) {
    return {
      navHeight: 0,
      topNavBottom,
      dockHeight,
      stageHeight: 0,
      eastWidth: 0,
      westWidth: 0,
      westLegendHeight: 0,
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
      isNarrowTray,
      isCompactDesktop,
    };
  }

  const measuredEast =
    input.measuredEastWidthPx !== undefined && Number.isFinite(input.measuredEastWidthPx)
      ? Math.max(0, Math.round(input.measuredEastWidthPx))
      : 0;
  const eastWidth = !isNarrowTray && (input.eastSheetOpen || measuredEast > 0)
    ? Math.max(computeEastSheetWidthPx(vw), measuredEast)
    : 0;
  const westWidth = !isNarrowTray && input.westLegendOpen ? computeWestLegendWidthPx(vw) : 0;
  const westLegendHeight =
    !isNarrowTray && input.westLegendHeightPx !== undefined && Number.isFinite(input.westLegendHeightPx)
      ? Math.max(0, Math.round(input.westLegendHeightPx))
      : 0;

  const top = topNavBottom + 8;
  const bottom = Math.max(dockHeight + stageHeight + 20, Math.round(input.extraBottomPx ?? 0));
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
    navHeight,
    topNavBottom,
    dockHeight,
    stageHeight,
    eastWidth,
    westWidth,
    westLegendHeight,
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
 * Single publisher: writes `--nav-h`, `--topnav-bottom`, `--dock-h`, `--stage-h`,
 * `--east-w`, `--west-w`, and `--west-legend-h` onto `.obs-shell` (and `:root`
 * so fixed/portal overlays inherit live values) AND calls `scene.setHudSafeInsets(...)`.
 */
export function publishSafeArea(
  shell: HTMLElement | null,
  scene: SafeAreaSceneTarget | null,
  input: SafeAreaInput,
): PublishedSafeArea {
  const result = computeSafeArea(input);

  const targets: HTMLElement[] = [];
  if (shell) targets.push(shell);
  if (typeof document !== "undefined" && document.documentElement && document.documentElement !== shell) {
    targets.push(document.documentElement);
  }
  for (const el of targets) {
    el.style.setProperty("--nav-h", `${result.navHeight}px`);
    el.style.setProperty("--topnav-bottom", `${result.topNavBottom}px`);
    el.style.setProperty("--dock-h", `${result.dockHeight}px`);
    el.style.setProperty("--stage-h", `${result.stageHeight}px`);
    el.style.setProperty("--east-w", `${result.eastWidth}px`);
    el.style.setProperty("--west-w", `${result.westWidth}px`);
    el.style.setProperty("--west-legend-h", `${result.westLegendHeight}px`);
  }

  scene?.setHudSafeInsets?.(result.insets);
  // Keep legacy camera view-offset synced to the exact published east sheet width (0 on narrow trays / closed)
  scene?.setViewOffsetPx?.(result.eastWidth > 0 ? result.eastWidth + 12 : 0);

  return result;
}
