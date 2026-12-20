/**
 * OpenERiDU — Screen-Space Canvas2D Ink Overlay (`stage/ink-overlay.ts`)
 *
 * Sprint 5 Trade-Inspired Calm Signals & Pooled Canvas2D Renderer (Blueprint §2.2, §4, P7, P8):
 *   - Single Canvas2D element at DPR <= 2, z-index 4, pointer-events: none.
 *   - Per-route bow (0.07 to/from landmark, 0.12 seat-to-seat), 40 samples, 16px trim.
 *   - Signals hub port docking (`assignHubPorts`): 22px ring around shared landmark pins,
 *     >= 20° separation (max shift 24°), cut at 34px + straight finish segment.
 *   - Four calm map-maker channel constructions:
 *       Direct: solid 2.5px (blue), circle r 4
 *       Orders: double parallel 1.25px strokes 2.5px apart (umber), square 7
 *       Market: round dots Ø 3.5px pitch 12px (ink), diamond 8
 *       Trader: long dash 14 on / 9 off butt caps 2.5px (teal), triangle 8
 *       Broken: channel's own line in red + cross at reader
 *   - Exactly 1 source marker + 1 Trade notched-dart arrowhead `(0,0),(-10,±4.5),(-7.5,0)`
 *     + at most 1 midpoint dart (9×7 on r 7 plate disc) when `midDart && len > 220px`.
 *   - Focused motion: 1 dart travelling at 48 px/s, pausing 0.6s, max 6 routes moving at once;
 *     overview strictly static; reduced motion shows static midpoint dart.
 *   - Pooled Float32Array buffers + single O(N) forward arc-length walk for Market dots (P8).
 *   - Cached `prefers-reduced-motion` MediaQueryList listener (P7).
 *   - Exports `renderInkLegendSampleSvg(channel, theme)` for pixel-identical Signals legend pills.
 */

import { Matrix4, Vector3, type PerspectiveCamera } from "three";
import type { StagePlateTheme } from "./stage-flatten";
import type { CommDeliveryStatus } from "./stage-network";

export const INK_CURVE_SAMPLES = 40;
export const INK_ENDPOINT_TRIM_PX = 16;
export const INK_BOW_RATIO = 0.12;
export const INK_LANDMARK_BOW_RATIO = 0.07;
export const INK_GROUND_LIFT_Y = 0.5;
export const INK_CASING_EXTRA_PX = 3;
export const INK_ARROW_LEN_PX = 10;
export const INK_ARROW_HALF_W_PX = 4.5;
export const INK_ARROW_NOTCH_PX = 7.5;
export const INK_MID_DART_MIN_LEN_PX = 220;
export const INK_FOCUS_DART_SPEED_PX_PER_SEC = 48;
export const INK_FOCUS_DART_PAUSE_SEC = 0.6;
export const INK_MAX_ANIMATING_ROUTES = 6;
export const INK_HUB_PORT_RING_PX = 22;
export const INK_HUB_PORT_CUT_PX = 34;
export const INK_HUB_PORT_MIN_SEP_DEG = 20;
export const INK_HUB_PORT_MAX_SHIFT_DEG = 24;
export const INK_PICK_TOLERANCE_PX = 6;
export const INK_CITY_HIDE_TIMEOUT_MS = 450;

export type InkStrokeStyle =
  | "solid"
  | "double_2_5"
  | "dotted_round_3_5_12"
  | "long_dash_14_9"
  | "dashed_8_5";

export type InkArrowStyle = "filled" | "hollow" | "cross" | "none";

export type InkMarkerShape = "none" | "circle" | "square" | "diamond" | "triangle" | "ring" | "cross" | "dash";

export type InkColorRole =
  | "neutral"
  | "focus"
  | "destructive"
  | "sig_direct"
  | "sig_orders"
  | "sig_market"
  | "sig_trader";

export interface InkRoute {
  id: string;
  lens: "agents" | "policies" | "signals";
  fromSeat: string;
  toSeat: string;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  /** Per-route curve bow ratio (default 0.12 seat-to-seat, 0.07 to/from landmark). */
  bowRatio?: number;
  /** Stroke width in CSS px (1.25 for context remainder, 1.5/2.5/4 for primary). */
  widthPx: number;
  strokeStyle: InkStrokeStyle;
  colorRole: InkColorRole;
  /** Route opacity multiplier in [0, 1]. */
  alpha: number;
  arrowStyle: InkArrowStyle;
  /** Endpoint marker at source end for Agents delivery state. */
  endMarker?: InkMarkerShape;
  /** Single source marker at route origin (Signals §4.3). */
  sourceMarker?: InkMarkerShape;
  /** Draw at most 1 midpoint notched dart (9×7 on r 7 plate disc) when len > 220px, or 1 moving dart when focused. */
  midDart?: boolean;
  /** Draw a 7px destructive cross at the midpoint (Policies refused §4.4). */
  midpointCross?: boolean;
  /** True for focused/hovered routes (enables 48 px/s single dart travel, max 6 routes). */
  focused?: boolean;
  /** Optional metadata for 2D picking & callouts. */
  pickMeta?: InkRoutePickMeta;
}

export interface InkRoutePickMeta {
  bundleKey?: string;
  kind: "direct" | "broadcast" | "board" | "policies" | "signals";
  fromSeat: string;
  toSeat: string;
  fromName: string;
  toName: string;
  messageIds?: readonly string[];
  byPolicy?: boolean;
  status?: CommDeliveryStatus | string;
  channel?: string;
  volume?: number;
  count?: number;
  broken?: boolean;
  policyDriven?: boolean;
  policyId?: string;
  summary: string;
}

export interface InkPalette {
  plateGroundRgb: string;
  plateGroundHex: string;
  neutralHex: string;
  focusHex: string;
  destructiveHex: string;
  sigDirectHex: string;
  sigOrdersHex: string;
  sigMarketHex: string;
  sigTraderHex: string;
}

export const INK_PALETTES: Readonly<Record<StagePlateTheme, InkPalette>> = {
  light: {
    plateGroundRgb: "221, 210, 189",
    plateGroundHex: "#ddd2bd",
    neutralHex: "#1b2133",
    focusHex: "#a84a36",
    destructiveHex: "#a63128",
    sigDirectHex: "#1a45c2",
    sigOrdersHex: "#8a4900",
    sigMarketHex: "#1b2133",
    sigTraderHex: "#0a5a54",
  },
  dark: {
    plateGroundRgb: "27, 35, 53",
    plateGroundHex: "#1b2335",
    neutralHex: "#f3ede6",
    focusHex: "#f2a679",
    destructiveHex: "#f07c74",
    sigDirectHex: "#8db4f2",
    sigOrdersHex: "#f0a646",
    sigMarketHex: "#f3ede6",
    sigTraderHex: "#5fd0c2",
  },
} as const;

export interface ProjectedInkRoute {
  route: InkRoute;
  /** Trimmed / hub-docked 2D screen polyline: flat [x0, y0, x1, y1, ...]. */
  pts: Float32Array;
  pointCount: number;
  totalLenPx: number;
  midWorld: { x: number; y: number; z: number };
}

export interface InkPickHit {
  route: InkRoute;
  distPx: number;
  midWorld: { x: number; y: number; z: number };
}

export interface HubPortInput {
  id: string;
  approachAngleRad: number;
}

export interface HubPortAssignment {
  id: string;
  angleRad: number;
  x: number;
  y: number;
}

const _projVec = new Vector3();
const _vpMat = new Matrix4();
const DEG2RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;

function isLandmarkId(seat: string): boolean {
  return seat === "castle" || seat === "citadel" || seat === "harbor" || seat === "market";
}

function normalizeAnglePi(a: number): number {
  let r = a % TWO_PI;
  if (r <= -Math.PI) r += TWO_PI;
  else if (r > Math.PI) r -= TWO_PI;
  return r;
}

/**
 * Pure helper (Sprint 5 Blueprint §4.4):
 * Assigns non-overlapping screen-space port coordinates on a `ringRadiusPx` (22 px) ring
 * around a shared landmark hub `(hubX, hubY)`:
 *   - Sorts routes by natural approach angle
 *   - Pushes neighbouring ports apart to at least `minSepDeg` (20°)
 *   - Moves no port more than `maxShiftDeg` (24°) from its natural approach angle
 */
export function assignHubPorts(
  hubX: number,
  hubY: number,
  entries: readonly HubPortInput[],
  ringRadiusPx = INK_HUB_PORT_RING_PX,
  minSepDeg = INK_HUB_PORT_MIN_SEP_DEG,
  maxShiftDeg = INK_HUB_PORT_MAX_SHIFT_DEG,
): Map<string, HubPortAssignment> {
  const out = new Map<string, HubPortAssignment>();
  const n = entries.length;
  if (n === 0) return out;

  if (n === 1) {
    const e = entries[0]!;
    out.set(e.id, {
      id: e.id,
      angleRad: e.approachAngleRad,
      x: hubX + Math.cos(e.approachAngleRad) * ringRadiusPx,
      y: hubY + Math.sin(e.approachAngleRad) * ringRadiusPx,
    });
    return out;
  }

  const minSep = Math.min(minSepDeg * DEG2RAD, TWO_PI / Math.max(2, n));
  const maxShift = maxShiftDeg * DEG2RAD;

  const items = entries
    .map((e) => {
      const a = normalizeAnglePi(e.approachAngleRad);
      return { id: e.id, orig: a, cur: a };
    })
    .sort((a, b) => a.orig - b.orig || a.id.localeCompare(b.id));

  // Iterative symmetric pairwise repulsion with clamped deviation <= maxShift
  for (let iter = 0; iter < 16; iter++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      const a = items[i]!;
      const b = items[(i + 1) % n]!;
      let diff = b.cur - a.cur;
      if (i === n - 1) diff += TWO_PI;
      if (diff < minSep - 1e-4) {
        const push = (minSep - diff) * 0.5;
        const nextA = Math.max(a.orig - maxShift, Math.min(a.orig + maxShift, a.cur - push));
        const nextB = Math.max(b.orig - maxShift, Math.min(b.orig + maxShift, b.cur + push));
        if (Math.abs(nextA - a.cur) > 1e-5 || Math.abs(nextB - b.cur) > 1e-5) {
          a.cur = nextA;
          b.cur = nextB;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  for (let i = 0; i < n; i++) {
    const it = items[i]!;
    const finalAngle = normalizeAnglePi(it.cur);
    out.set(it.id, {
      id: it.id,
      angleRad: finalAngle,
      x: hubX + Math.cos(finalAngle) * ringRadiusPx,
      y: hubY + Math.sin(finalAngle) * ringRadiusPx,
    });
  }

  return out;
}

/** Pure helper: compute world-space quadratic Bézier control point bowed `bowRatio * chord` to the right. */
export function computeRightBowControlPoint(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  bowRatio = INK_BOW_RATIO,
): { x: number; y: number; z: number } {
  const dx = bx - ax;
  const dz = bz - az;
  // Right-hand perpendicular in XZ plane (forward × +Y = (-dz, 0, +dx))
  return {
    x: (ax + bx) * 0.5 - dz * bowRatio,
    y: (ay + by) * 0.5 + INK_GROUND_LIFT_Y,
    z: (az + bz) * 0.5 + dx * bowRatio,
  };
}

/** Pure helper: trim `trimPx` from both start and end of a 2D polyline. */
export function trimPolyline2D(
  rawPts: readonly number[],
  rawCount: number,
  trimPx: number,
  outBuf: Float32Array,
  cumLenScratch?: Float32Array,
): { count: number; totalLen: number } {
  if (rawCount < 2) return { count: 0, totalLen: 0 };
  const cumLen = cumLenScratch && cumLenScratch.length >= rawCount ? cumLenScratch : new Float32Array(rawCount);
  cumLen[0] = 0;
  let total = 0;
  for (let i = 1; i < rawCount; i++) {
    const dx = rawPts[i * 2]! - rawPts[(i - 1) * 2]!;
    const dy = rawPts[i * 2 + 1]! - rawPts[(i - 1) * 2 + 1]!;
    total += Math.hypot(dx, dy);
    cumLen[i] = total;
  }
  if (total <= trimPx * 2 + 2) {
    if (total < 6) return { count: 0, totalLen: 0 };
    const t0 = 0.25;
    const t1 = 0.75;
    const p0 = sampleAtArcLen(rawPts, cumLen, rawCount, total * t0);
    const p1 = sampleAtArcLen(rawPts, cumLen, rawCount, total * t1);
    outBuf[0] = p0.x;
    outBuf[1] = p0.y;
    outBuf[2] = p1.x;
    outBuf[3] = p1.y;
    return { count: 2, totalLen: Math.hypot(p1.x - p0.x, p1.y - p0.y) };
  }

  const startDist = trimPx;
  const endDist = total - trimPx;
  let outN = 0;

  const sp = sampleAtArcLen(rawPts, cumLen, rawCount, startDist);
  outBuf[outN * 2] = sp.x;
  outBuf[outN * 2 + 1] = sp.y;
  outN++;

  for (let i = 1; i < rawCount - 1; i++) {
    const d = cumLen[i]!;
    if (d > startDist + 0.5 && d < endDist - 0.5) {
      outBuf[outN * 2] = rawPts[i * 2]!;
      outBuf[outN * 2 + 1] = rawPts[i * 2 + 1]!;
      outN++;
    }
  }

  const ep = sampleAtArcLen(rawPts, cumLen, rawCount, endDist);
  outBuf[outN * 2] = ep.x;
  outBuf[outN * 2 + 1] = ep.y;
  outN++;

  return { count: outN, totalLen: Math.max(0, endDist - startDist) };
}

function sampleAtArcLen(
  pts: readonly number[],
  cumLen: Float32Array,
  count: number,
  targetDist: number,
): { x: number; y: number } {
  if (targetDist <= 0) return { x: pts[0]!, y: pts[1]! };
  const maxD = cumLen[count - 1]!;
  if (targetDist >= maxD) return { x: pts[(count - 1) * 2]!, y: pts[(count - 1) * 2 + 1]! };
  for (let i = 1; i < count; i++) {
    const d1 = cumLen[i]!;
    if (d1 >= targetDist) {
      const d0 = cumLen[i - 1]!;
      const span = Math.max(1e-6, d1 - d0);
      const t = (targetDist - d0) / span;
      const x0 = pts[(i - 1) * 2]!;
      const y0 = pts[(i - 1) * 2 + 1]!;
      const x1 = pts[i * 2]!;
      const y1 = pts[i * 2 + 1]!;
      return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t };
    }
  }
  return { x: pts[(count - 1) * 2]!, y: pts[(count - 1) * 2 + 1]! };
}

/** Pure point-to-segment distance squared in 2D CSS pixels. */
export function distSqPointToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

function resolveColorHex(role: InkColorRole, pal: InkPalette): string {
  switch (role) {
    case "focus":
      return pal.focusHex;
    case "destructive":
      return pal.destructiveHex;
    case "sig_direct":
      return pal.sigDirectHex;
    case "sig_orders":
      return pal.sigOrdersHex;
    case "sig_market":
      return pal.sigMarketHex;
    case "sig_trader":
      return pal.sigTraderHex;
    default:
      return pal.neutralHex;
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const n = parseInt(clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/**
 * Pure helper (Sprint 5 Blueprint §4.5):
 * Renders a 44 × 12 SVG sample for Signals legend pills using the EXACT same
 * channel construction, marker geometry, notched dart arrowhead and palette as the canvas.
 */
export function renderInkLegendSampleSvg(
  channel: "direct" | "orders" | "order" | "market" | "trader",
  theme: StagePlateTheme = "light",
): string {
  const pal = INK_PALETTES[theme];
  const ch = channel === "order" ? "orders" : channel;
  const col =
    ch === "direct"
      ? pal.sigDirectHex
      : ch === "orders"
        ? pal.sigOrdersHex
        : ch === "market"
          ? pal.sigMarketHex
          : pal.sigTraderHex;

  // Source marker centered at (5, 6)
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

  // 26px line segment from x = 9 to x = 35 at y = 6
  let lineSvg = "";
  if (ch === "direct") {
    lineSvg = `<line x1="9" y1="6" x2="35" y2="6" stroke="${col}" stroke-width="2.5" stroke-linecap="round"/>`;
  } else if (ch === "orders") {
    lineSvg =
      `<line x1="9" y1="4.75" x2="35" y2="4.75" stroke="${col}" stroke-width="1.25"/>` +
      `<line x1="9" y1="7.25" x2="35" y2="7.25" stroke="${col}" stroke-width="1.25"/>`;
  } else if (ch === "market") {
    // Round dots Ø 3.5 (r 1.75) at 12px pitch
    lineSvg =
      `<circle cx="13" cy="6" r="1.75" fill="${col}"/>` +
      `<circle cx="25" cy="6" r="1.75" fill="${col}"/>`;
  } else {
    // Long dash 14 on, 9 off, butt caps, 2.5px
    lineSvg = `<line x1="9" y1="6" x2="35" y2="6" stroke="${col}" stroke-width="2.5" stroke-dasharray="14 9" stroke-linecap="butt"/>`;
  }

  // Trade notched dart arrowhead with tip at (43, 6): (0,0), (-10, ±4.5), (-7.5, 0)
  const arrowSvg = `<polygon points="43,6 33,1.5 35.5,6 33,10.5" fill="${col}"/>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 12" width="44" height="12" aria-hidden="true" focusable="false">` +
    lineSvg +
    markerSvg +
    arrowSvg +
    `</svg>`
  );
}

/** Shared cached prefers-reduced-motion reader (P7 — zero per-frame matchMedia calls). */
function createReducedMotionTracker(): { get: () => boolean; dispose: () => void } {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return { get: () => false, dispose: () => {} };
  }
  const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = mql.matches;
  const onChange = (ev: MediaQueryListEvent) => {
    reduced = ev.matches;
  };
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onChange);
  }
  return {
    get: () => reduced,
    dispose: () => {
      if (typeof mql.removeEventListener === "function") {
        mql.removeEventListener("change", onChange);
      }
    },
  };
}

export interface InkOverlayController {
  readonly canvas: HTMLCanvasElement | null;
  setTheme(theme: StagePlateTheme): void;
  setRoutes(routes: readonly InkRoute[]): void;
  setOpacity(opacity: number, targetIsCity: boolean): void;
  setCurtainSplitPx(splitX: number | null): void;
  /** Redraws only when dirty (camera, routes, theme, opacity, curtain, or focused dart). */
  render(camera: PerspectiveCamera, widthCss: number, heightCss: number, elapsedSec: number): boolean;
  /** 2D distance picking within `tolerancePx` (default 6px). */
  pickRouteAtScreenPx(sx: number, sy: number, tolerancePx?: number): InkPickHit | null;
  /** True when currently visible & active (for capture compositing). */
  isActive(): boolean;
  /** Last redraw wall time in ms (for budget verification < 1.5 ms). */
  getLastDrawMs(): number;
  dispose(): void;
}

const POLYLINE_BUF_FLOATS = (INK_CURVE_SAMPLES + 6) * 2;

export function createInkOverlay(container: HTMLElement | null): InkOverlayController {
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;

  if (container && typeof document !== "undefined") {
    canvas = document.createElement("canvas");
    canvas.className = "eridu-ink-canvas";
    canvas.setAttribute("aria-hidden", "true");
    container.appendChild(canvas);
    ctx = canvas.getContext("2d");
  }

  const reducedMotion = createReducedMotionTracker();

  let theme: StagePlateTheme = "light";
  let routes: readonly InkRoute[] = [];
  let opacity = 0;
  let targetIsCity = true;
  let curtainSplitPx: number | null = null;
  let dirty = true;
  let lastWidthCss = 0;
  let lastHeightCss = 0;
  let lastDpr = 1;
  let lastDrawMs = 0;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let hiddenByDisplay = true;

  const lastVpElements = new Float64Array(16);
  let hasLastVp = false;

  // P8: Pooled Float32Array buffers (zero per-frame heap allocations during camera motion!)
  const bufPool: Float32Array[] = [];
  const projectedRoutes: ProjectedInkRoute[] = [];
  const rawScratch = new Array<number>((INK_CURVE_SAMPLES + 2) * 2);
  const cumLenScratch = new Float32Array(INK_CURVE_SAMPLES + 6);
  const offsetLeftScratch = new Float32Array(POLYLINE_BUF_FLOATS);
  const offsetRightScratch = new Float32Array(POLYLINE_BUF_FLOATS);

  const getPooledBuffer = (index: number): Float32Array => {
    while (bufPool.length <= index) {
      bufPool.push(new Float32Array(POLYLINE_BUF_FLOATS));
    }
    return bufPool[index]!;
  };

  const cancelHideTimer = (): void => {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  const forceHideNow = (): void => {
    cancelHideTimer();
    hiddenByDisplay = true;
    projectedRoutes.length = 0;
    if (canvas) {
      canvas.style.display = "none";
      canvas.style.opacity = "0";
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  };

  const setOpacity = (nextOpacity: number, nextTargetIsCity: boolean): void => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(nextOpacity) ? nextOpacity : 0));
    const wasCity = targetIsCity;
    targetIsCity = nextTargetIsCity;

    if (nextTargetIsCity && !wasCity) {
      cancelHideTimer();
      hideTimer = setTimeout(() => {
        hideTimer = null;
        if (targetIsCity) forceHideNow();
      }, INK_CITY_HIDE_TIMEOUT_MS);
    } else if (!nextTargetIsCity) {
      cancelHideTimer();
    }

    if (nextTargetIsCity && clamped < 0.02) {
      forceHideNow();
      opacity = 0;
      return;
    }

    if (Math.abs(clamped - opacity) > 0.002) {
      opacity = clamped;
      dirty = true;
    }

    if (canvas) {
      if (clamped < 0.02) {
        if (!hiddenByDisplay) forceHideNow();
      } else {
        if (hiddenByDisplay) {
          hiddenByDisplay = false;
          canvas.style.display = "block";
          dirty = true;
        }
        canvas.style.opacity = clamped.toFixed(3);
      }
    }
  };

  const recomputePolylineLen = (pts: Float32Array, count: number): number => {
    let total = 0;
    for (let i = 1; i < count; i++) {
      total += Math.hypot(
        pts[i * 2]! - pts[(i - 1) * 2]!,
        pts[i * 2 + 1]! - pts[(i - 1) * 2 + 1]!,
      );
    }
    return total;
  };

  /**
   * Apply §4.4 Hub Port docking in screen space for Signals routes sharing a landmark endpoint
   * (`castle`/`citadel`, `harbor`, `market`).
   */
  const applySignalsHubPorts = (
    rawEndpoints: readonly {
      projIdx: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
    }[],
  ): void => {
    interface HubRef {
      projIdx: number;
      end: "from" | "to";
      hubX: number;
      hubY: number;
      approachAngleRad: number;
      entryId: string;
    }
    const hubs = new Map<string, HubRef[]>();

    for (let i = 0; i < rawEndpoints.length; i++) {
      const ep = rawEndpoints[i]!;
      const pr = projectedRoutes[ep.projIdx]!;
      const r = pr.route;
      if (r.lens !== "signals" || r.arrowStyle === "none") continue;
      const pts = pr.pts;
      const n = pr.pointCount;
      if (n < 2) continue;

      if (isLandmarkId(r.fromSeat)) {
        const key = r.fromSeat === "citadel" ? "castle" : r.fromSeat;
        // Find first point at or outside cut radius from hub
        let refX = pts[(n - 1) * 2]!;
        let refY = pts[(n - 1) * 2 + 1]!;
        for (let k = 0; k < n; k++) {
          const px = pts[k * 2]!;
          const py = pts[k * 2 + 1]!;
          if (Math.hypot(px - ep.fromX, py - ep.fromY) >= INK_HUB_PORT_CUT_PX) {
            refX = px;
            refY = py;
            break;
          }
        }
        let list = hubs.get(key);
        if (!list) {
          list = [];
          hubs.set(key, list);
        }
        list.push({
          projIdx: ep.projIdx,
          end: "from",
          hubX: ep.fromX,
          hubY: ep.fromY,
          approachAngleRad: Math.atan2(refY - ep.fromY, refX - ep.fromX),
          entryId: `${ep.projIdx}:from`,
        });
      }

      if (isLandmarkId(r.toSeat)) {
        const key = r.toSeat === "citadel" ? "castle" : r.toSeat;
        let refX = pts[0]!;
        let refY = pts[1]!;
        for (let k = n - 1; k >= 0; k--) {
          const px = pts[k * 2]!;
          const py = pts[k * 2 + 1]!;
          if (Math.hypot(px - ep.toX, py - ep.toY) >= INK_HUB_PORT_CUT_PX) {
            refX = px;
            refY = py;
            break;
          }
        }
        let list = hubs.get(key);
        if (!list) {
          list = [];
          hubs.set(key, list);
        }
        list.push({
          projIdx: ep.projIdx,
          end: "to",
          hubX: ep.toX,
          hubY: ep.toY,
          approachAngleRad: Math.atan2(refY - ep.toY, refX - ep.toX),
          entryId: `${ep.projIdx}:to`,
        });
      }
    }

    for (const refs of hubs.values()) {
      if (refs.length < 2) continue;
      const hubX = refs[0]!.hubX;
      const hubY = refs[0]!.hubY;
      const assigned = assignHubPorts(
        hubX,
        hubY,
        refs.map((ref) => ({ id: ref.entryId, approachAngleRad: ref.approachAngleRad })),
        INK_HUB_PORT_RING_PX,
        INK_HUB_PORT_MIN_SEP_DEG,
        INK_HUB_PORT_MAX_SHIFT_DEG,
      );

      for (let i = 0; i < refs.length; i++) {
        const ref = refs[i]!;
        const port = assigned.get(ref.entryId);
        if (!port) continue;
        const pr = projectedRoutes[ref.projIdx]!;
        const pts = pr.pts;
        const n = pr.pointCount;
        if (n < 2) continue;

        if (ref.end === "to") {
          // Cut polyline where it enters 34px of hub, then finish with straight segment to 22px port
          let keepCount = n;
          for (let k = n - 1; k >= 1; k--) {
            if (Math.hypot(pts[k * 2]! - hubX, pts[k * 2 + 1]! - hubY) >= INK_HUB_PORT_CUT_PX) {
              keepCount = k + 1;
              break;
            }
            keepCount = k;
          }
          keepCount = Math.max(1, Math.min(keepCount, (pts.length >> 1) - 1));
          pts[keepCount * 2] = port.x;
          pts[keepCount * 2 + 1] = port.y;
          pr.pointCount = keepCount + 1;
          pr.totalLenPx = recomputePolylineLen(pts, pr.pointCount);
        } else {
          // Cut start inside 34px of hub, start at 22px port then continue to outside point
          let firstKeep = 0;
          for (let k = 0; k < n - 1; k++) {
            if (Math.hypot(pts[k * 2]! - hubX, pts[k * 2 + 1]! - hubY) >= INK_HUB_PORT_CUT_PX) {
              firstKeep = k;
              break;
            }
            firstKeep = k + 1;
          }
          const remain = Math.max(1, n - firstKeep);
          // Shift kept tail right by 1 slot if needed, placing port at slot 0
          for (let k = remain - 1; k >= 0; k--) {
            pts[(k + 1) * 2] = pts[(firstKeep + k) * 2]!;
            pts[(k + 1) * 2 + 1] = pts[(firstKeep + k) * 2 + 1]!;
          }
          pts[0] = port.x;
          pts[1] = port.y;
          pr.pointCount = remain + 1;
          pr.totalLenPx = recomputePolylineLen(pts, pr.pointCount);
        }
      }
    }
  };

  const projectRoutes = (camera: PerspectiveCamera, w: number, h: number): void => {
    projectedRoutes.length = 0;
    if (routes.length === 0 || w <= 0 || h <= 0) return;

    camera.updateMatrixWorld();
    _vpMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    const rawEndpoints: Array<{
      projIdx: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
    }> = [];

    for (let r = 0; r < routes.length; r++) {
      const route = routes[r]!;
      const ax = route.from.x;
      const ay = route.from.y + INK_GROUND_LIFT_Y;
      const az = route.from.z;
      const bx = route.to.x;
      const by = route.to.y + INK_GROUND_LIFT_Y;
      const bz = route.to.z;

      const bowRatio =
        route.bowRatio ??
        (isLandmarkId(route.fromSeat) || isLandmarkId(route.toSeat)
          ? INK_LANDMARK_BOW_RATIO
          : INK_BOW_RATIO);

      const ctrl = computeRightBowControlPoint(
        route.from.x,
        route.from.y,
        route.from.z,
        route.to.x,
        route.to.y,
        route.to.z,
        bowRatio,
      );

      let validCount = 0;
      for (let i = 0; i <= INK_CURVE_SAMPLES; i++) {
        const t = i / INK_CURVE_SAMPLES;
        const inv = 1 - t;
        const wx = inv * inv * ax + 2 * inv * t * ctrl.x + t * t * bx;
        const wy = inv * inv * ay + 2 * inv * t * ctrl.y + t * t * by;
        const wz = inv * inv * az + 2 * inv * t * ctrl.z + t * t * bz;

        _projVec.set(wx, wy, wz).applyMatrix4(_vpMat);
        if (!Number.isFinite(_projVec.x) || !Number.isFinite(_projVec.y) || _projVec.z < -1.2 || _projVec.z > 1.0) {
          continue;
        }
        rawScratch[validCount * 2] = (_projVec.x * 0.5 + 0.5) * w;
        rawScratch[validCount * 2 + 1] = (-_projVec.y * 0.5 + 0.5) * h;
        validCount++;
      }

      if (validCount < 2) continue;

      const fromScreenX = rawScratch[0]!;
      const fromScreenY = rawScratch[1]!;
      const toScreenX = rawScratch[(validCount - 1) * 2]!;
      const toScreenY = rawScratch[(validCount - 1) * 2 + 1]!;

      const outBuf = getPooledBuffer(projectedRoutes.length);
      const trimmed = trimPolyline2D(rawScratch, validCount, INK_ENDPOINT_TRIM_PX, outBuf, cumLenScratch);
      if (trimmed.count < 2) continue;

      const midWorld = {
        x: 0.25 * ax + 0.5 * ctrl.x + 0.25 * bx,
        y: 0.25 * ay + 0.5 * ctrl.y + 0.25 * by,
        z: 0.25 * az + 0.5 * ctrl.z + 0.25 * bz,
      };

      const projIdx = projectedRoutes.length;
      projectedRoutes.push({
        route,
        pts: outBuf,
        pointCount: trimmed.count,
        totalLenPx: trimmed.totalLen,
        midWorld,
      });

      if (route.lens === "signals") {
        rawEndpoints.push({
          projIdx,
          fromX: fromScreenX,
          fromY: fromScreenY,
          toX: toScreenX,
          toY: toScreenY,
        });
      }
    }

    if (rawEndpoints.length >= 2) {
      applySignalsHubPorts(rawEndpoints);
    }
  };

  const tracePolyline = (c: CanvasRenderingContext2D, pts: Float32Array, count: number): void => {
    c.beginPath();
    c.moveTo(pts[0]!, pts[1]!);
    for (let i = 1; i < count; i++) {
      c.lineTo(pts[i * 2]!, pts[i * 2 + 1]!);
    }
  };

  /** Build two parallel polylines offset ±halfSep px along the local 2D normal (Orders double rail). */
  const buildParallelOffsets = (pts: Float32Array, count: number, halfSep: number): void => {
    for (let i = 0; i < count; i++) {
      const iPrev = Math.max(0, i - 1);
      const iNext = Math.min(count - 1, i + 1);
      const tx = pts[iNext * 2]! - pts[iPrev * 2]!;
      const ty = pts[iNext * 2 + 1]! - pts[iPrev * 2 + 1]!;
      const len = Math.hypot(tx, ty);
      const nx = len > 1e-5 ? -ty / len : 0;
      const ny = len > 1e-5 ? tx / len : 1;
      const px = pts[i * 2]!;
      const py = pts[i * 2 + 1]!;
      offsetLeftScratch[i * 2] = px + nx * halfSep;
      offsetLeftScratch[i * 2 + 1] = py + ny * halfSep;
      offsetRightScratch[i * 2] = px - nx * halfSep;
      offsetRightScratch[i * 2 + 1] = py - ny * halfSep;
    }
  };

  const samplePolylinePointAndTangent = (
    pts: Float32Array,
    count: number,
    targetDist: number,
  ): { x: number; y: number; angle: number } | null => {
    if (count < 2) return null;
    let acc = 0;
    for (let i = 1; i < count; i++) {
      const x0 = pts[(i - 1) * 2]!;
      const y0 = pts[(i - 1) * 2 + 1]!;
      const x1 = pts[i * 2]!;
      const y1 = pts[i * 2 + 1]!;
      const segLen = Math.hypot(x1 - x0, y1 - y0);
      if (acc + segLen >= targetDist || i === count - 1) {
        const t = segLen > 1e-5 ? Math.max(0, Math.min(1, (targetDist - acc) / segLen)) : 1;
        return {
          x: x0 + (x1 - x0) * t,
          y: y0 + (y1 - y0) * t,
          angle: Math.atan2(y1 - y0, x1 - x0),
        };
      }
      acc += segLen;
    }
    return null;
  };

  /** Single O(N) forward arc-length walk for Market round dots (P8 — Ø 3.5px, pitch 12px, Ø 6.5px casing). */
  const drawMarketDotsForward = (
    c: CanvasRenderingContext2D,
    pts: Float32Array,
    count: number,
    totalLen: number,
    strokeColor: string,
    casingColor: string,
  ): void => {
    const pitch = 12;
    const dotR = 1.75; // Ø 3.5 px
    const caseR = 3.25; // Ø 6.5 px
    const startOff = 7;
    const endOff = totalLen - 11;
    if (endOff < startOff) return;

    // Pass 1: casing discs, Pass 2: ink dots — single O(N) walk each
    for (let pass = 0; pass < 2; pass++) {
      const r = pass === 0 ? caseR : dotR;
      c.fillStyle = pass === 0 ? casingColor : strokeColor;
      c.beginPath();
      let segIdx = 1;
      let acc = 0;
      let nextD = startOff;
      while (segIdx < count && nextD <= endOff) {
        const x0 = pts[(segIdx - 1) * 2]!;
        const y0 = pts[(segIdx - 1) * 2 + 1]!;
        const x1 = pts[segIdx * 2]!;
        const y1 = pts[segIdx * 2 + 1]!;
        const segLen = Math.hypot(x1 - x0, y1 - y0);
        if (segLen < 1e-5) {
          segIdx++;
          continue;
        }
        while (nextD <= endOff && nextD <= acc + segLen) {
          const t = (nextD - acc) / segLen;
          const dx = x0 + (x1 - x0) * t;
          const dy = y0 + (y1 - y0) * t;
          c.moveTo(dx + r, dy);
          c.arc(dx, dy, r, 0, TWO_PI);
          nextD += pitch;
        }
        acc += segLen;
        segIdx++;
      }
      c.fill();
    }
  };

  const drawMarker = (
    c: CanvasRenderingContext2D,
    shape: InkMarkerShape,
    x: number,
    y: number,
    angle: number,
    color: string,
    casingColor: string,
    plateGroundHex: string,
  ): void => {
    if (shape === "none") return;
    c.save();
    c.translate(x, y);
    if (shape === "circle") {
      // Filled circle r 4 (Ø 8px)
      c.fillStyle = casingColor;
      c.beginPath();
      c.arc(0, 0, 5.5, 0, TWO_PI);
      c.fill();
      c.fillStyle = color;
      c.beginPath();
      c.arc(0, 0, 4.0, 0, TWO_PI);
      c.fill();
    } else if (shape === "square") {
      // Filled square 7×7
      c.fillStyle = casingColor;
      c.fillRect(-5, -5, 10, 10);
      c.fillStyle = color;
      c.fillRect(-3.5, -3.5, 7, 7);
    } else if (shape === "diamond") {
      // Filled diamond 8×8
      c.rotate(Math.PI * 0.25);
      c.fillStyle = casingColor;
      c.fillRect(-4.5, -4.5, 9, 9);
      c.fillStyle = color;
      c.fillRect(-3.2, -3.2, 6.4, 6.4);
    } else if (shape === "triangle") {
      // Filled triangle 8px pointing along tangent
      c.rotate(angle);
      c.fillStyle = casingColor;
      c.beginPath();
      c.moveTo(5.8, 0);
      c.lineTo(-4.8, -5.2);
      c.lineTo(-4.8, 5.2);
      c.closePath();
      c.fill();
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(4.4, 0);
      c.lineTo(-3.6, -3.9);
      c.lineTo(-3.6, 3.9);
      c.closePath();
      c.fill();
    } else if (shape === "ring") {
      c.fillStyle = plateGroundHex;
      c.beginPath();
      c.arc(0, 0, 3.5, 0, TWO_PI);
      c.fill();
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(0, 0, 3.5, 0, TWO_PI);
      c.stroke();
    } else if (shape === "cross") {
      c.strokeStyle = casingColor;
      c.lineWidth = 4.2;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(-3.5, -3.5);
      c.lineTo(3.5, 3.5);
      c.moveTo(3.5, -3.5);
      c.lineTo(-3.5, 3.5);
      c.stroke();
      c.strokeStyle = color;
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(-3.5, -3.5);
      c.lineTo(3.5, 3.5);
      c.moveTo(3.5, -3.5);
      c.lineTo(-3.5, 3.5);
      c.stroke();
    } else if (shape === "dash") {
      c.rotate(angle);
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, -3.5);
      c.lineTo(0, 3.5);
      c.stroke();
    }
    c.restore();
  };

  /** Trade's notched dart arrowhead: tip (0,0), wings (-10, ±4.5), notch (-7.5, 0) (§4.3). */
  const drawNotchedDart = (
    c: CanvasRenderingContext2D,
    style: InkArrowStyle,
    x: number,
    y: number,
    angle: number,
    color: string,
    casingColor: string,
    plateGroundHex: string,
    scale = 1.0,
    withPlateDisc = false,
  ): void => {
    if (style === "none") return;
    if (style === "cross") {
      drawMarker(c, "cross", x, y, angle, color, casingColor, plateGroundHex);
      return;
    }
    const len = INK_ARROW_LEN_PX * scale;
    const halfW = INK_ARROW_HALF_W_PX * scale;
    const notch = INK_ARROW_NOTCH_PX * scale;

    c.save();
    c.translate(x, y);
    if (withPlateDisc) {
      c.fillStyle = plateGroundHex;
      c.beginPath();
      c.arc(0, 0, 7, 0, TWO_PI);
      c.fill();
    }
    c.rotate(angle);
    if (withPlateDisc) {
      // Centre the midpoint dart cleanly on the disc
      c.translate(len * 0.45, 0);
    }

    if (!withPlateDisc) {
      // Plate-ground casing behind endpoint dart
      c.beginPath();
      c.moveTo(1.6, 0);
      c.lineTo(-len - 1.4, -halfW - 1.5);
      c.lineTo(-notch - 1.0, 0);
      c.lineTo(-len - 1.4, halfW + 1.5);
      c.closePath();
      c.fillStyle = casingColor;
      c.fill();
    }

    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(-len, -halfW);
    c.lineTo(-notch, 0);
    c.lineTo(-len, halfW);
    c.closePath();

    if (style === "filled") {
      c.fillStyle = color;
      c.fill();
    } else {
      c.fillStyle = plateGroundHex;
      c.fill();
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.lineJoin = "miter";
      c.stroke();
    }
    c.restore();
  };

  const drawRoutes = (w: number, h: number, elapsedSec: number): void => {
    if (!ctx || !canvas) return;
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (projectedRoutes.length === 0 || opacity < 0.02) {
      lastDrawMs = typeof performance !== "undefined" ? performance.now() - t0 : 0;
      return;
    }

    const pal = INK_PALETTES[theme];
    const casingColor = `rgba(${pal.plateGroundRgb}, 0.90)`;
    const reduced = reducedMotion.get();
    let animatedCount = 0;

    ctx.save();
    if (curtainSplitPx !== null && Number.isFinite(curtainSplitPx)) {
      const sx = Math.max(0, Math.min(w, curtainSplitPx));
      ctx.beginPath();
      ctx.rect(sx, 0, Math.max(0, w - sx), h);
      ctx.clip();
    }

    for (let i = 0; i < projectedRoutes.length; i++) {
      const pr = projectedRoutes[i]!;
      const route = pr.route;
      const pts = pr.pts;
      const n = pr.pointCount;
      if (n < 2) continue;

      const width = Math.max(1.25, route.widthPx);
      const baseHex = resolveColorHex(route.colorRole, pal);
      const strokeColor = hexToRgba(baseHex, route.alpha);

      // 1. Stroke line with plate-ground casing (§4.2)
      if (route.strokeStyle === "dotted_round_3_5_12") {
        drawMarketDotsForward(ctx, pts, n, pr.totalLenPx, strokeColor, casingColor);
      } else if (route.strokeStyle === "double_2_5") {
        // Orders double parallel line: two 1.25px strokes 2.5px apart on a 6.75px casing
        ctx.save();
        ctx.lineJoin = "round";
        ctx.lineCap = "butt";
        ctx.setLineDash([]);
        ctx.strokeStyle = casingColor;
        ctx.lineWidth = 6.75;
        tracePolyline(ctx, pts, n);
        ctx.stroke();

        buildParallelOffsets(pts, n, 1.25);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.25;
        tracePolyline(ctx, offsetLeftScratch, n);
        ctx.stroke();
        tracePolyline(ctx, offsetRightScratch, n);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.save();
        ctx.lineJoin = "round";
        let dash: number[] = [];
        let cap: CanvasLineCap = "round";
        if (route.strokeStyle === "dashed_8_5") {
          dash = [8, 5];
          cap = "butt";
        } else if (route.strokeStyle === "long_dash_14_9") {
          dash = [14, 9];
          cap = "butt";
        }

        // Casing pass (skip casing on ultra-light context remainder lines with no arrow)
        if (route.arrowStyle !== "none") {
          ctx.lineCap = cap;
          ctx.setLineDash([]);
          ctx.strokeStyle = casingColor;
          ctx.lineWidth = width + INK_CASING_EXTRA_PX;
          tracePolyline(ctx, pts, n);
          ctx.stroke();
        }

        ctx.lineCap = cap;
        ctx.setLineDash(dash);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = width;
        tracePolyline(ctx, pts, n);
        ctx.stroke();
        ctx.restore();
      }

      // 2. At most ONE midpoint dart (or 1 focused travelling dart at 48 px/s, pause 0.6s, max 6 routes §4.3)
      if (route.midDart) {
        const canAnimate = Boolean(route.focused) && !reduced && animatedCount < INK_MAX_ANIMATING_ROUTES;
        if (canAnimate && pr.totalLenPx > 44) {
          animatedCount++;
          const travelLen = Math.max(12, pr.totalLenPx - 28);
          const travelSec = travelLen / INK_FOCUS_DART_SPEED_PX_PER_SEC;
          const cycleSec = travelSec + INK_FOCUS_DART_PAUSE_SEC;
          const phaseSec = ((elapsedSec + i * 0.23) % cycleSec + cycleSec) % cycleSec;
          const dist = phaseSec <= travelSec
            ? 14 + phaseSec * INK_FOCUS_DART_SPEED_PX_PER_SEC
            : 14 + travelLen;
          const dp = samplePolylinePointAndTangent(pts, n, dist);
          if (dp) {
            drawNotchedDart(ctx, "filled", dp.x, dp.y, dp.angle, strokeColor, casingColor, pal.plateGroundHex, 0.9, true);
          }
        } else if (pr.totalLenPx > INK_MID_DART_MIN_LEN_PX) {
          // Static midpoint dart (9×7 on r 7 plate disc)
          const mp = samplePolylinePointAndTangent(pts, n, pr.totalLenPx * 0.5);
          if (mp) {
            drawNotchedDart(ctx, "filled", mp.x, mp.y, mp.angle, strokeColor, casingColor, pal.plateGroundHex, 0.9, true);
          }
        }
      }

      // 3. Exactly ONE source marker at route origin (never repeated along the line §4.3)
      if (route.sourceMarker && route.sourceMarker !== "none") {
        const startPt = samplePolylinePointAndTangent(pts, n, 2);
        if (startPt) {
          drawMarker(ctx, route.sourceMarker, startPt.x, startPt.y, startPt.angle, strokeColor, casingColor, pal.plateGroundHex);
        }
      }

      // 4. Midpoint cross (Policies refused §4.4)
      if (route.midpointCross && pr.totalLenPx > 14) {
        const midPt = samplePolylinePointAndTangent(pts, n, pr.totalLenPx * 0.5);
        if (midPt) {
          drawMarker(ctx, "cross", midPt.x, midPt.y, midPt.angle, strokeColor, casingColor, pal.plateGroundHex);
        }
      }

      // 5. Exactly ONE Trade notched-dart arrowhead at destination end
      if (route.arrowStyle !== "none") {
        const endX = pts[(n - 1) * 2]!;
        const endY = pts[(n - 1) * 2 + 1]!;
        const prevX = pts[(n - 2) * 2]!;
        const prevY = pts[(n - 2) * 2 + 1]!;
        const endAngle = Math.atan2(endY - prevY, endX - prevX);
        drawNotchedDart(ctx, route.arrowStyle, endX, endY, endAngle, strokeColor, casingColor, pal.plateGroundHex, 1.0, false);
      }

      if (route.endMarker && route.endMarker !== "none" && route.arrowStyle !== "cross") {
        const startPt = samplePolylinePointAndTangent(pts, n, 2);
        if (startPt) {
          drawMarker(ctx, route.endMarker, startPt.x, startPt.y, startPt.angle, strokeColor, casingColor, pal.plateGroundHex);
        }
      }
    }

    ctx.restore();
    lastDrawMs = typeof performance !== "undefined" ? performance.now() - t0 : 0;
  };

  return {
    canvas,

    setTheme(nextTheme) {
      if (nextTheme !== theme) {
        theme = nextTheme;
        dirty = true;
      }
    },

    setRoutes(nextRoutes) {
      routes = nextRoutes;
      dirty = true;
    },

    setOpacity,

    setCurtainSplitPx(splitX) {
      if (curtainSplitPx !== splitX) {
        curtainSplitPx = splitX;
        dirty = true;
      }
    },

    render(camera, widthCss, heightCss, elapsedSec) {
      if (opacity < 0.02 || hiddenByDisplay) return false;
      const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

      camera.updateMatrixWorld();
      _vpMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      let camChanged = !hasLastVp;
      if (!camChanged) {
        const el = _vpMat.elements;
        for (let i = 0; i < 16; i++) {
          if (Math.abs(el[i]! - lastVpElements[i]!) > 1e-5) {
            camChanged = true;
            break;
          }
        }
      }

      const sizeChanged =
        Math.abs(widthCss - lastWidthCss) > 0.5 ||
        Math.abs(heightCss - lastHeightCss) > 0.5 ||
        dpr !== lastDpr;

      let hasAnimatingFocus = false;
      if (!reducedMotion.get()) {
        for (let i = 0; i < routes.length; i++) {
          if (routes[i]!.focused && routes[i]!.midDart) {
            hasAnimatingFocus = true;
            break;
          }
        }
      }

      if (!dirty && !camChanged && !sizeChanged && !hasAnimatingFocus) {
        return false;
      }

      if (camChanged || dirty || sizeChanged) {
        const el = _vpMat.elements;
        for (let i = 0; i < 16; i++) lastVpElements[i] = el[i]!;
        hasLastVp = true;
        lastWidthCss = widthCss;
        lastHeightCss = heightCss;
        lastDpr = dpr;
        projectRoutes(camera, widthCss, heightCss);
      }

      drawRoutes(widthCss, heightCss, elapsedSec);
      dirty = false;
      return hasAnimatingFocus;
    },

    pickRouteAtScreenPx(sx, sy, tolerancePx = INK_PICK_TOLERANCE_PX) {
      if (opacity < 0.02 || hiddenByDisplay || projectedRoutes.length === 0) return null;
      if (curtainSplitPx !== null && sx < curtainSplitPx) return null;
      const tolSq = tolerancePx * tolerancePx;
      let best: InkPickHit | null = null;
      let bestDistSq = tolSq;

      for (let r = 0; r < projectedRoutes.length; r++) {
        const pr = projectedRoutes[r]!;
        if (pr.route.arrowStyle === "none") continue; // context-only remainder lines don't intercept clicks
        const pts = pr.pts;
        const n = pr.pointCount;
        for (let i = 1; i < n; i++) {
          const dSq = distSqPointToSegment2D(
            sx,
            sy,
            pts[(i - 1) * 2]!,
            pts[(i - 1) * 2 + 1]!,
            pts[i * 2]!,
            pts[i * 2 + 1]!,
          );
          if (dSq <= bestDistSq) {
            bestDistSq = dSq;
            best = {
              route: pr.route,
              distPx: Math.sqrt(dSq),
              midWorld: pr.midWorld,
            };
          }
        }
      }
      return best;
    },

    isActive() {
      return !hiddenByDisplay && opacity >= 0.02;
    },

    getLastDrawMs() {
      return lastDrawMs;
    },

    dispose() {
      cancelHideTimer();
      reducedMotion.dispose();
      projectedRoutes.length = 0;
      if (canvas && canvas.parentElement) {
        canvas.parentElement.removeChild(canvas);
      }
      canvas = null;
      ctx = null;
    },
  };
}
