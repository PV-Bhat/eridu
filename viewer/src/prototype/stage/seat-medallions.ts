/**
 * OpenERiDU — Optically Centred Single-SVG Seat Medallions, Landmark Pins & Tags
 * (`stage/seat-medallions.ts`)
 *
 * Sprint 5 Blueprint §2.2, §3.4, §4.4, §5, P6:
 *   - ONE `32×32` SVG (`viewBox="-16 -16 32 32"`, `48×48` coarse) per medallion containing
 *     `m-ground`, `m-disc`, `m-emblem` (`scale(0.6667) translate(-12 -12)`), `m-policy-track`,
 *     `m-policy-fill` (green `--eridu-plate-fired`), `m-select` (coral).
 *   - True disc-colour cutouts via `renderHouseEmblemGroup(spec)`.
 *   - Device-pixel snapped transforms (`Math.round(pos * dpr) / dpr`).
 *   - Per-node write-on-change DOM cache + MutationObserver-only theme sync (P6).
 *   - At most 2 badges mirrored BELOW the disc at `(±11.5, +11.5)` (broadcast left, queued/self right).
 *     Sleep crescent badge removed (hollow disc already says asleep); Signals self-signal badge
 *     shown ONLY on hovered or selected seat.
 *   - Landmark pin occlusion guard & AABB collision de-overlap inside `HudSafeInsets`.
 */

import { Matrix4, Vector3, type PerspectiveCamera } from "three";
import { agentEmblemPath } from "../agent-palette";
import { resolvePublicUrl } from "../run-adapter";
import { getHouseEmblem, renderHouseEmblemGroup } from "./house-emblems";
import { maybeMountEmblemsQaSheet } from "./emblems-qa";
import type { StagePlateTheme } from "./stage-flatten";
import type { HudSafeInsets, InfoView } from "../types";

export const MEDALLION_COLLISION_DIST_PX = 26;
export const MEDALLION_MAX_NUDGE_PX = 10;
export const MEDALLION_CITY_HIDE_TIMEOUT_MS = 450;

export interface MedallionSeatInput {
  seat: string;
  seatIndex: number;
  nickname: string;
  colorHex: string;
  x: number;
  y: number;
  z: number;
  awake: boolean;
  sleepUntil?: number | string | null;
  selected: boolean;
  dimmed: boolean;
  activityScore: number;
  /** Agents lens */
  sentToday: number;
  queuedCount: number;
  broadcastCount: number;
  /** Policies lens (full policy list, never capped at 12) */
  policiesFiredToday: number;
  policiesTotal: number;
  /** Signals lens */
  signalsReads: number;
  signalsReadBy: number;
  selfSignalCount: number;
  /** Optional explicit override tag (e.g. Agents thread focus recipient status or sender summary). */
  focusTagText?: string | null;
  focusTagIsSummary?: boolean;
  /** True for top-3 senders at Agents overview (shows name-only tag automatically). */
  autoOverviewTag?: boolean;
}

export interface LandmarkPinInput {
  id: "citadel" | "harbor" | "market" | "board";
  label: string;
  x: number;
  y: number;
  z: number;
  countBadge?: number | null;
}

export interface MedallionRenderContext {
  lens: InfoView;
  sleepWakeOn: boolean;
  messagesOn: boolean;
  showPolicyRing: boolean;
  threadFocusActive: boolean;
  seats: readonly MedallionSeatInput[];
  landmarks: readonly LandmarkPinInput[];
}

export interface NudgedPoint2D {
  x: number;
  y: number;
  zIndex: number;
}

export interface PlacedLandmarkPin {
  id: LandmarkPinInput["id"];
  x: number;
  y: number;
  width: number;
  height: number;
  flipped: boolean;
}

const MEGAPHONE_SVG =
  `<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M2 5h2.5L9.5 2.5v7L4.5 7H2V5Z"/>` +
  `<path d="M3.5 7v2.5"/>` +
  `</svg>`;

const SELF_LOOP_SVG =
  `<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M9.5 6a3.5 3.5 0 1 1-1.1-2.55"/>` +
  `<path d="M8.8 1.8v2.2H6.6"/>` +
  `</svg>`;

const LANDMARK_SVGS: Record<LandmarkPinInput["id"], string> = {
  citadel:
    `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="M2 12V5h2V3h2v2h2V3h2v2h2v7H2Z"/>` +
    `<path d="M5.5 12V8.5h3V12"/>` +
    `</svg>`,
  harbor:
    `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<circle cx="7" cy="3.2" r="1.4"/>` +
    `<path d="M7 4.6v6.9M4.5 6.4h5M3 8.8c.5 1.8 2 2.7 4 2.7s3.5-.9 4-2.7"/>` +
    `</svg>`,
  market:
    `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="M2 5.5 3 2.5h8l1 3H2Z"/>` +
    `<path d="M3 5.5v6h8v-6"/>` +
    `<path d="M5.5 11.5V8h3v3.5"/>` +
    `</svg>`,
  board:
    `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<rect x="2.2" y="2.2" width="9.6" height="9.6" rx="1"/>` +
    `<path d="M4.5 5.2h5M4.5 7.5h5M4.5 9.8h3.2"/>` +
    `</svg>`,
};

/** Pure helper: nudge medallions closer than 26px apart by up to 10px along the joining line. */
export function resolveMedallionCollisions(
  items: readonly { x: number; y: number; priority: number }[],
  minDistPx = MEDALLION_COLLISION_DIST_PX,
  maxNudgePx = MEDALLION_MAX_NUDGE_PX,
): NudgedPoint2D[] {
  const n = items.length;
  const out: NudgedPoint2D[] = items.map((it, idx) => ({
    x: it.x,
    y: it.y,
    zIndex: 10 + Math.round(it.priority * 10) + (n - idx),
  }));
  const dispX = new Float64Array(n);
  const dispY = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = out[j]!.x - out[i]!.x;
      const dy = out[j]!.y - out[i]!.y;
      const d = Math.hypot(dx, dy);
      if (d < minDistPx) {
        const push = (minDistPx - d) * 0.5;
        const ux = d > 1e-4 ? dx / d : Math.cos((i * 1.7 + j * 2.3) % (Math.PI * 2));
        const uy = d > 1e-4 ? dy / d : Math.sin((i * 1.7 + j * 2.3) % (Math.PI * 2));
        dispX[i] = dispX[i]! - ux * push;
        dispY[i] = dispY[i]! - uy * push;
        dispX[j] = dispX[j]! + ux * push;
        dispY[j] = dispY[j]! + uy * push;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const mag = Math.hypot(dispX[i]!, dispY[i]!);
    if (mag > 1e-4) {
      const clamped = Math.min(maxNudgePx, mag);
      const scale = clamped / mag;
      out[i]!.x += dispX[i]! * scale;
      out[i]!.y += dispY[i]! * scale;
    }
  }
  return out;
}

/** Pure helper: snap CSS px coordinate to exact device pixel boundary (§5.2). */
export function snapDevicePx(val: number, dpr: number): number {
  const r = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Math.round(val * r) / r;
}

/** Pure helper: humanize raw sleep wake reasons (e.g. `wake_policy` -> `policy wakes`) into plain English. */
export function formatSleepUntilClause(sleepUntil: number | string | null | undefined): string {
  if (sleepUntil === null || sleepUntil === undefined) return "asleep";
  if (typeof sleepUntil === "number") {
    return Number.isFinite(sleepUntil) ? `asleep until D${Math.round(sleepUntil)}` : "asleep";
  }
  const raw = String(sleepUntil).trim();
  if (!raw) return "asleep";
  if (/^\d+$/.test(raw)) return `asleep until D${raw}`;
  const dayMatch = /^[dD](\d+)$/.exec(raw);
  if (dayMatch) return `asleep until D${dayMatch[1]}`;
  const lower = raw.toLowerCase();
  if (lower === "wake_policy" || lower === "wake_rule" || lower === "policy") {
    return "asleep until policy wakes";
  }
  if (lower.startsWith("wake_policy:signal:")) {
    const sig = raw.slice("wake_policy:signal:".length).replace(/[_]+/g, " ").trim();
    return sig ? `asleep until signal (${sig})` : "asleep until signal";
  }
  if (lower.startsWith("wake_policy:message:")) {
    const sender = raw.slice("wake_policy:message:".length).replace(/[_]+/g, " ").trim();
    return sender ? `asleep until message from ${sender}` : "asleep until message";
  }
  if (lower === "wake_on_message" || lower === "message") return "asleep until message";
  if (lower === "wake_on_signal" || lower === "signal") return "asleep until signal";
  if (lower === "until_woken" || lower === "indefinite" || lower === "forever" || lower === "never") {
    return "asleep until woken";
  }
  const humanized = raw.replace(/[_:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!humanized) return "asleep";
  if (/[_:]/.test(raw)) {
    return `asleep (${humanized.toLowerCase()})`;
  }
  return `asleep until ${humanized}`;
}

/** Pure helper: format the plain sentence-case seat tag for a lens (§2.3). */
export function formatSeatTagText(
  seat: MedallionSeatInput,
  lens: InfoView,
  overviewNameOnly = false,
): string {
  if (seat.focusTagText) return seat.focusTagText;
  if (overviewNameOnly) return seat.nickname;

  if (lens === "agents") {
    const parts = [seat.nickname, `${seat.sentToday} sent`];
    if (seat.queuedCount > 0) parts.push(`${seat.queuedCount} queued`);
    return parts.join(" · ");
  }
  if (lens === "policies") {
    return `${seat.nickname} · ${seat.policiesFiredToday} of ${seat.policiesTotal} fired today`;
  }
  if (lens === "signals") {
    const base = `${seat.nickname} · reads ${seat.signalsReads} · read by ${seat.signalsReadBy}`;
    return seat.selfSignalCount > 0 ? `${base} · ${seat.selfSignalCount} self` : base;
  }
  if (!seat.awake) {
    return `${seat.nickname} · ${formatSleepUntilClause(seat.sleepUntil)}`;
  }
  return seat.nickname;
}

/** Pure helper: clamp a tag box strictly inside `HudSafeInsets`. */
export function clampTagToSafeRect(
  anchorX: number,
  anchorY: number,
  tagWidth: number,
  tagHeight: number,
  viewportW: number,
  viewportH: number,
  insets: Readonly<HudSafeInsets>,
): { x: number; y: number } {
  const pad = 12;
  const minX = Math.max(pad, insets.left + pad);
  const maxX = Math.max(minX, viewportW - insets.right - pad - tagWidth);
  const minY = Math.max(pad, insets.top + pad);
  const maxY = Math.max(minY, viewportH - insets.bottom - pad - tagHeight);

  let x = anchorX + 18;
  if (x > maxX) {
    x = anchorX - 18 - tagWidth;
  }
  x = Math.max(minX, Math.min(maxX, x));
  const y = Math.max(minY, Math.min(maxY, anchorY - tagHeight * 0.5));
  return { x: Math.round(x), y: Math.round(y) };
}

/**
 * Pure helper: returns true when a landmark's true projected anchor lies behind the East sheet,
 * West legend, top bar, or south dock so we hide it instead of clamping it far onto another district.
 */
export function isLandmarkOccludedBySafeInsets(
  rawX: number,
  rawY: number,
  viewportW: number,
  viewportH: number,
  insets: Readonly<HudSafeInsets>,
): boolean {
  if (rawX > viewportW - insets.right - 8 || rawX < insets.left) return true;
  if (rawY < insets.top || rawY > viewportH - insets.bottom) return true;
  return false;
}

/** Pure helper: clamp a landmark pin (20px square box + label) strictly inside `HudSafeInsets`. */
export function clampLandmarkPinToSafeRect(
  anchorX: number,
  anchorY: number,
  pinWidth: number,
  pinHeight: number,
  viewportW: number,
  viewportH: number,
  insets: Readonly<HudSafeInsets>,
): { x: number; y: number; flipped: boolean } {
  const pad = 12;
  const boxHalf = 10;
  const minX = Math.max(pad, insets.left + pad);
  const maxRightEdge = Math.max(minX + pinWidth, viewportW - insets.right - pad);
  const maxX = Math.max(minX, maxRightEdge - pinWidth);
  const minY = Math.max(pad, insets.top + pad);
  const maxY = Math.max(minY, viewportH - insets.bottom - pad - pinHeight);

  let x = anchorX - boxHalf;
  let flipped = false;
  if (x + pinWidth > maxRightEdge) {
    flipped = true;
    x = anchorX + boxHalf - pinWidth;
  }
  x = Math.max(minX, Math.min(maxX, x));
  const y = Math.max(minY, Math.min(maxY, anchorY - pinHeight * 0.5));
  return { x: Math.round(x), y: Math.round(y), flipped };
}

const LANDMARK_PRIORITY: Record<LandmarkPinInput["id"], number> = {
  citadel: 4,
  harbor: 3,
  market: 2,
  board: 1,
};

function boxesOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  gap: number,
): boolean {
  return ax < bx + bw + gap && ax + aw + gap > bx && ay < by + bh + gap && ay + ah + gap > by;
}

/** Pure helper: de-overlap all landmark pin bounding boxes strictly inside `HudSafeInsets`. */
export function resolveLandmarkPinCollisions(
  pins: readonly PlacedLandmarkPin[],
  viewportW: number,
  viewportH: number,
  insets: Readonly<HudSafeInsets>,
  gapPx = 6,
): PlacedLandmarkPin[] {
  if (pins.length <= 1) return pins.map((p) => ({ ...p }));

  const pad = 12;
  const minX = Math.max(pad, insets.left + pad);
  const maxRightEdge = Math.max(minX + 60, viewportW - insets.right - pad);
  const minY = Math.max(pad, insets.top + pad);
  const maxBottomEdge = Math.max(minY + 24, viewportH - insets.bottom - pad);

  const sortedIndices = pins
    .map((_, idx) => idx)
    .sort((a, b) => LANDMARK_PRIORITY[pins[b]!.id] - LANDMARK_PRIORITY[pins[a]!.id] || a - b);

  const placed: PlacedLandmarkPin[] = [];
  const result = new Array<PlacedLandmarkPin>(pins.length);

  for (let si = 0; si < sortedIndices.length; si++) {
    const idx = sortedIndices[si]!;
    const orig = pins[idx]!;
    const maxX = Math.max(minX, maxRightEdge - orig.width);
    const maxY = Math.max(minY, maxBottomEdge - orig.height);

    const clampXY = (x: number, y: number) => ({
      x: Math.round(Math.max(minX, Math.min(maxX, x))),
      y: Math.round(Math.max(minY, Math.min(maxY, y))),
    });

    const hasCollision = (x: number, y: number): boolean => {
      for (let p = 0; p < placed.length; p++) {
        const other = placed[p]!;
        if (boxesOverlap(x, y, orig.width, orig.height, other.x, other.y, other.width, other.height, gapPx)) {
          return true;
        }
      }
      return false;
    };

    let best: PlacedLandmarkPin = {
      ...orig,
      ...clampXY(orig.x, orig.y),
    };

    if (hasCollision(best.x, best.y)) {
      const candidates: Array<{ x: number; y: number; flipped: boolean }> = [];
      const stepY = orig.height + gapPx;
      for (let ring = 1; ring <= 4; ring++) {
        candidates.push({ x: orig.x, y: orig.y + stepY * ring, flipped: orig.flipped });
        candidates.push({ x: orig.x, y: orig.y - stepY * ring, flipped: orig.flipped });
      }
      const flippedX = orig.flipped ? orig.x + orig.width - 20 : orig.x - orig.width + 20;
      candidates.push({ x: flippedX, y: orig.y, flipped: !orig.flipped });
      for (let ring = 1; ring <= 3; ring++) {
        candidates.push({ x: flippedX, y: orig.y + stepY * ring, flipped: !orig.flipped });
        candidates.push({ x: flippedX, y: orig.y - stepY * ring, flipped: !orig.flipped });
      }
      for (let p = 0; p < placed.length; p++) {
        const other = placed[p]!;
        candidates.push({ x: orig.x, y: other.y + other.height + gapPx, flipped: orig.flipped });
        candidates.push({ x: orig.x, y: other.y - orig.height - gapPx, flipped: orig.flipped });
        candidates.push({ x: other.x - orig.width - gapPx, y: orig.y, flipped: true });
        candidates.push({ x: other.x + other.width + gapPx, y: orig.y, flipped: false });
      }

      let foundClean = false;
      let bestDistSq = Infinity;
      for (let c = 0; c < candidates.length; c++) {
        const cand = candidates[c]!;
        const clamped = clampXY(cand.x, cand.y);
        if (!hasCollision(clamped.x, clamped.y)) {
          const dx = clamped.x - orig.x;
          const dy = clamped.y - orig.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            best = { ...orig, x: clamped.x, y: clamped.y, flipped: cand.flipped };
            foundClean = true;
          }
        }
      }
      if (!foundClean) {
        let lowestY = minY;
        for (let p = 0; p < placed.length; p++) {
          lowestY = Math.max(lowestY, placed[p]!.y + placed[p]!.height + gapPx);
        }
        const clamped = clampXY(orig.x, lowestY);
        best = { ...orig, x: clamped.x, y: clamped.y };
      }
    }

    placed.push(best);
    result[idx] = best;
  }

  return result;
}

/** Detect theme (`light` | `dark`) from closest `.obs-shell` `data-theme` attribute. */
export function readShellTheme(el: HTMLElement | null): StagePlateTheme {
  if (!el || typeof document === "undefined") return "light";
  const shell = el.closest?.(".obs-shell") ?? document.querySelector(".obs-shell");
  const attr = shell?.getAttribute("data-theme") ?? document.documentElement?.getAttribute("data-theme");
  return attr === "dark" ? "dark" : "light";
}

export interface SeatMedallionsController {
  readonly element: HTMLDivElement | null;
  getTheme(): StagePlateTheme;
  setSafeInsets(insets: HudSafeInsets): void;
  setOpacity(opacity: number, targetIsCity: boolean): void;
  setCurtainSplitPx(splitX: number | null): void;
  getHoveredSeat(): string | null;
  update(
    ctx: MedallionRenderContext,
    camera: PerspectiveCamera,
    widthCss: number,
    heightCss: number,
  ): void;
  dispose(): void;
}

/** Per-node write-on-change cache (P6 — eliminates ~14 unconditional DOM writes/frame per seat). */
interface SeatDomNode {
  button: HTMLButtonElement;
  emblemGroup: SVGGElement;
  policyFill: SVGCircleElement;
  queuedBadge: HTMLSpanElement;
  selfBadge: HTMLSpanElement;
  bcastBadge: HTMLSpanElement;
  bcastCountSpan: HTMLSpanElement;
  // Cached values
  visible: boolean;
  transform: string;
  zIndex: number;
  seatColor: string;
  isAsleep: boolean;
  isSelected: boolean;
  isDimmed: boolean;
  hasPolicyRing: boolean;
  policyDash: string;
  ariaLabel: string;
  queuedText: string;
  selfVisible: boolean;
  bcastText: string;
  emblemKey: string;
}

interface LandmarkDomNode {
  root: HTMLDivElement;
  countEl: HTMLSpanElement;
  labelEl: HTMLSpanElement;
  visible: boolean;
  transform: string;
  flipped: boolean;
  label: string;
  countText: string;
}

interface TagDomNode {
  el: HTMLDivElement;
  visible: boolean;
  text: string;
  isSummary: boolean;
  transform: string;
}

const _proj = new Vector3();
const _vp = new Matrix4();
const POLICY_RING_RADIUS = 15;
const POLICY_RING_CIRC = 2 * Math.PI * POLICY_RING_RADIUS;
const SVG_NS = "http://www.w3.org/2000/svg";

export function createSeatMedallions(opts: {
  container: HTMLElement | null;
  onSelectSeat?: (seat: string) => void;
  onHoverSeat?: (seat: string | null) => void;
  onThemeChange?: (theme: StagePlateTheme) => void;
}): SeatMedallionsController {
  const { container, onSelectSeat, onHoverSeat, onThemeChange } = opts;

  let rootEl: HTMLDivElement | null = null;
  let theme: StagePlateTheme = readShellTheme(container);
  let observer: MutationObserver | null = null;

  maybeMountEmblemsQaSheet();

  if (container && typeof document !== "undefined") {
    rootEl = document.createElement("div");
    rootEl.className = "eridu-medallion-layer";
    rootEl.setAttribute("data-plate-theme", theme);
    rootEl.setAttribute("aria-label", "Seat medallions");
    container.appendChild(rootEl);

    const shell = container.closest?.(".obs-shell") ?? document.querySelector(".obs-shell");
    if (shell && typeof MutationObserver !== "undefined") {
      observer = new MutationObserver(() => {
        const next = readShellTheme(container);
        if (next !== theme) {
          theme = next;
          rootEl?.setAttribute("data-plate-theme", theme);
          onThemeChange?.(theme);
        }
      });
      observer.observe(shell, { attributes: true, attributeFilter: ["data-theme"] });
    }
  }

  let safeInsets: HudSafeInsets = { top: 66, right: 12, bottom: 88, left: 12 };
  let opacity = 0;
  let targetIsCity = true;
  let curtainSplitPx: number | null = null;
  let hoveredSeat: string | null = null;
  let focusedSeatDom: string | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let hiddenByDisplay = true;

  const seatNodes = new Map<string, SeatDomNode>();
  const landmarkNodes = new Map<string, LandmarkDomNode>();
  const tagPool: TagDomNode[] = [];

  const cancelHideTimer = (): void => {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  const forceHideNow = (): void => {
    cancelHideTimer();
    hiddenByDisplay = true;
    hoveredSeat = null;
    focusedSeatDom = null;
    if (rootEl) {
      rootEl.style.display = "none";
      rootEl.style.opacity = "0";
      rootEl.classList.add("is-city-closing");
    }
  };

  const setOpacity = (nextOpacity: number, nextTargetIsCity: boolean): void => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(nextOpacity) ? nextOpacity : 0));
    const wasCity = targetIsCity;
    targetIsCity = nextTargetIsCity;

    if (nextTargetIsCity) {
      rootEl?.classList.add("is-city-closing");
      if (!wasCity) {
        cancelHideTimer();
        hideTimer = setTimeout(() => {
          hideTimer = null;
          if (targetIsCity) forceHideNow();
        }, MEDALLION_CITY_HIDE_TIMEOUT_MS);
      }
    } else {
      cancelHideTimer();
      rootEl?.classList.remove("is-city-closing");
    }

    if (nextTargetIsCity && clamped < 0.02) {
      forceHideNow();
      opacity = 0;
      return;
    }

    opacity = clamped;
    if (rootEl) {
      if (clamped < 0.02) {
        if (!hiddenByDisplay) forceHideNow();
      } else {
        if (hiddenByDisplay) {
          hiddenByDisplay = false;
          rootEl.style.display = "block";
        }
        rootEl.style.opacity = clamped.toFixed(3);
      }
    }
  };

  const getOrCreateSeatNode = (seat: string): SeatDomNode | null => {
    if (!rootEl || typeof document === "undefined") return null;
    const existing = seatNodes.get(seat);
    if (existing) return existing;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "eridu-seat-medallion";
    button.setAttribute("data-seat", seat);

    // Single optically centred 32×32 SVG (`viewBox="-16 -16 32 32"`, Sprint 5 §5.2)
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "eridu-seat-medallion-svg");
    svg.setAttribute("viewBox", "-16 -16 32 32");
    svg.setAttribute("width", "32");
    svg.setAttribute("height", "32");
    svg.setAttribute("overflow", "visible");
    svg.setAttribute("aria-hidden", "true");

    const groundCircle = document.createElementNS(SVG_NS, "circle");
    groundCircle.setAttribute("r", "14");
    groundCircle.setAttribute("class", "m-ground");

    const discCircle = document.createElementNS(SVG_NS, "circle");
    discCircle.setAttribute("r", "11.25");
    discCircle.setAttribute("class", "m-disc");

    const emblemGroup = document.createElementNS(SVG_NS, "g");
    emblemGroup.setAttribute("class", "m-emblem");
    emblemGroup.setAttribute("transform", "scale(0.6667) translate(-12 -12)");

    const policyTrack = document.createElementNS(SVG_NS, "circle");
    policyTrack.setAttribute("r", String(POLICY_RING_RADIUS));
    policyTrack.setAttribute("class", "m-policy-track");

    const policyFill = document.createElementNS(SVG_NS, "circle");
    policyFill.setAttribute("r", String(POLICY_RING_RADIUS));
    policyFill.setAttribute("class", "m-policy-fill");
    policyFill.setAttribute("transform", "rotate(-90)");
    policyFill.setAttribute("stroke-dasharray", `0 ${POLICY_RING_CIRC.toFixed(2)}`);

    const selectRing = document.createElementNS(SVG_NS, "circle");
    selectRing.setAttribute("r", "17.5");
    selectRing.setAttribute("class", "m-select");

    svg.appendChild(groundCircle);
    svg.appendChild(discCircle);
    svg.appendChild(emblemGroup);
    svg.appendChild(policyTrack);
    svg.appendChild(policyFill);
    svg.appendChild(selectRing);
    button.appendChild(svg);

    // Badges: at most 2, mirrored below the disc at (±11.5, +11.5); zero sleep crescent (§5.2)
    const bcastBadge = document.createElement("span");
    bcastBadge.className = "eridu-medallion-badge eridu-medallion-badge--broadcast";
    bcastBadge.style.display = "none";
    bcastBadge.innerHTML = MEGAPHONE_SVG;
    const bcastCountSpan = document.createElement("span");
    bcastBadge.appendChild(bcastCountSpan);
    button.appendChild(bcastBadge);

    const queuedBadge = document.createElement("span");
    queuedBadge.className = "eridu-medallion-badge eridu-medallion-badge--queued";
    queuedBadge.style.display = "none";
    button.appendChild(queuedBadge);

    const selfBadge = document.createElement("span");
    selfBadge.className = "eridu-medallion-badge eridu-medallion-badge--self";
    selfBadge.innerHTML = SELF_LOOP_SVG;
    selfBadge.style.display = "none";
    button.appendChild(selfBadge);

    button.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onSelectSeat?.(seat);
    });
    button.addEventListener("pointerenter", () => {
      if (hoveredSeat !== seat) {
        hoveredSeat = seat;
        onHoverSeat?.(seat);
      }
    });
    button.addEventListener("pointerleave", () => {
      if (hoveredSeat === seat) {
        hoveredSeat = null;
        onHoverSeat?.(null);
      }
    });
    button.addEventListener("focus", () => {
      if (focusedSeatDom !== seat) {
        focusedSeatDom = seat;
        onHoverSeat?.(seat);
      }
    });
    button.addEventListener("blur", () => {
      if (focusedSeatDom === seat) {
        focusedSeatDom = null;
        onHoverSeat?.(hoveredSeat);
      }
    });

    rootEl.appendChild(button);
    const node: SeatDomNode = {
      button,
      emblemGroup,
      policyFill,
      queuedBadge,
      selfBadge,
      bcastBadge,
      bcastCountSpan,
      visible: true,
      transform: "",
      zIndex: -1,
      seatColor: "",
      isAsleep: false,
      isSelected: false,
      isDimmed: false,
      hasPolicyRing: false,
      policyDash: "",
      ariaLabel: "",
      queuedText: "",
      selfVisible: false,
      bcastText: "",
      emblemKey: "",
    };
    seatNodes.set(seat, node);
    return node;
  };

  const getOrCreateLandmarkNode = (id: LandmarkPinInput["id"]): LandmarkDomNode | null => {
    if (!rootEl || typeof document === "undefined") return null;
    const existing = landmarkNodes.get(id);
    if (existing) return existing;

    const root = document.createElement("div");
    root.className = "eridu-landmark-pin";
    root.setAttribute("data-landmark", id);

    const box = document.createElement("span");
    box.className = "eridu-landmark-pin-box";
    box.innerHTML = LANDMARK_SVGS[id];

    const countEl = document.createElement("span");
    countEl.className = "eridu-landmark-pin-count";
    countEl.style.display = "none";
    box.appendChild(countEl);

    const labelEl = document.createElement("span");
    labelEl.className = "eridu-landmark-pin-label";

    root.appendChild(box);
    root.appendChild(labelEl);
    rootEl.appendChild(root);

    const node: LandmarkDomNode = {
      root,
      countEl,
      labelEl,
      visible: true,
      transform: "",
      flipped: false,
      label: "",
      countText: "",
    };
    landmarkNodes.set(id, node);
    return node;
  };

  const ensureTagCount = (needed: number): void => {
    if (!rootEl || typeof document === "undefined") return;
    while (tagPool.length < needed) {
      const el = document.createElement("div");
      el.className = "eridu-seat-tag";
      el.style.display = "none";
      rootEl.appendChild(el);
      tagPool.push({
        el,
        visible: false,
        text: "",
        isSummary: false,
        transform: "",
      });
    }
  };

  return {
    element: rootEl,

    getTheme() {
      return theme;
    },

    setSafeInsets(insets) {
      safeInsets = {
        top: Math.max(0, insets.top || 0),
        right: Math.max(0, insets.right || 0),
        bottom: Math.max(0, insets.bottom || 0),
        left: Math.max(0, insets.left || 0),
      };
    },

    setOpacity,

    setCurtainSplitPx(splitX) {
      if (curtainSplitPx === splitX) return;
      curtainSplitPx = splitX;
      if (rootEl) {
        if (splitX !== null && Number.isFinite(splitX)) {
          rootEl.style.clipPath = `inset(0 0 0 ${Math.max(0, Math.round(splitX))}px)`;
        } else {
          rootEl.style.clipPath = "";
        }
      }
    },

    getHoveredSeat() {
      return hoveredSeat ?? focusedSeatDom;
    },

    update(ctx, camera, widthCss, heightCss) {
      if (!rootEl || hiddenByDisplay || opacity < 0.02 || widthCss <= 0 || heightCss <= 0) {
        return;
      }

      camera.updateMatrixWorld();
      _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

      const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
      const activeHovered = hoveredSeat ?? focusedSeatDom;

      // 1. Project visible seat medallions
      interface ProjectedSeat {
        input: MedallionSeatInput;
        rawX: number;
        rawY: number;
      }
      const visibleSeats: ProjectedSeat[] = [];
      const seenSeatIds = new Set<string>();

      for (let i = 0; i < ctx.seats.length; i++) {
        const s = ctx.seats[i]!;
        _proj.set(s.x, s.y + 0.5, s.z).applyMatrix4(_vp);
        if (!Number.isFinite(_proj.x) || !Number.isFinite(_proj.y) || _proj.z < -1 || _proj.z > 1) {
          continue;
        }
        const sx = (_proj.x * 0.5 + 0.5) * widthCss;
        const sy = (-_proj.y * 0.5 + 0.5) * heightCss;
        if (sx < -32 || sx > widthCss + 32 || sy < -32 || sy > heightCss + 32) {
          continue;
        }
        visibleSeats.push({ input: s, rawX: sx, rawY: sy });
        seenSeatIds.add(s.seat);
      }

      // 2. Collision nudge (< 26px nudge apart up to 10px)
      const nudged = resolveMedallionCollisions(
        visibleSeats.map((vs) => ({
          x: vs.rawX,
          y: vs.rawY,
          priority: (vs.input.selected ? 100 : 0) + (vs.input.seat === activeHovered ? 50 : 0) + vs.input.activityScore,
        })),
      );

      // Hide unused seats (write-on-change)
      for (const [seatId, node] of seatNodes) {
        if (!seenSeatIds.has(seatId) && node.visible) {
          node.visible = false;
          node.button.style.display = "none";
        }
      }

      // 3. Position & style each seat medallion (strict write-on-change cache, P6)
      interface TagCandidate {
        seat: MedallionSeatInput;
        x: number;
        y: number;
        text: string;
        isSummary: boolean;
        priority: number;
      }
      const tagCandidates: TagCandidate[] = [];

      for (let i = 0; i < visibleSeats.length; i++) {
        const vs = visibleSeats[i]!;
        const s = vs.input;
        const pos = nudged[i]!;
        const node = getOrCreateSeatNode(s.seat);
        if (!node) continue;

        if (!node.visible) {
          node.visible = true;
          node.button.style.display = "flex";
        }

        const snappedX = snapDevicePx(pos.x, dpr);
        const snappedY = snapDevicePx(pos.y, dpr);
        const xform = `translate3d(${snappedX}px, ${snappedY}px, 0)`;
        if (node.transform !== xform) {
          node.transform = xform;
          node.button.style.transform = xform;
        }
        if (node.zIndex !== pos.zIndex) {
          node.zIndex = pos.zIndex;
          node.button.style.zIndex = String(pos.zIndex);
        }
        if (node.seatColor !== s.colorHex) {
          node.seatColor = s.colorHex;
          node.button.style.setProperty("--seat-color", s.colorHex);
        }

        const showAsleep = ctx.sleepWakeOn && !s.awake;
        if (node.isAsleep !== showAsleep) {
          node.isAsleep = showAsleep;
          node.button.classList.toggle("is-asleep", showAsleep);
        }
        if (node.isSelected !== s.selected) {
          node.isSelected = s.selected;
          node.button.classList.toggle("is-selected", s.selected);
          node.button.setAttribute("aria-pressed", s.selected ? "true" : "false");
        }
        if (node.isDimmed !== s.dimmed) {
          node.isDimmed = s.dimmed;
          node.button.classList.toggle("is-dimmed", s.dimmed);
        }

        const aria = `${s.nickname} (${s.seat}), ${showAsleep ? formatSleepUntilClause(s.sleepUntil) : "awake"}`;
        if (node.ariaLabel !== aria) {
          node.ariaLabel = aria;
          node.button.setAttribute("aria-label", aria);
        }

        const emblemKey = `${s.seat}:${s.seatIndex}`;
        if (node.emblemKey !== emblemKey) {
          node.emblemKey = emblemKey;
          const spec = getHouseEmblem(s.seat, s.seatIndex);
          const pebbleHref = resolvePublicUrl(agentEmblemPath(s.seatIndex));
          node.emblemGroup.innerHTML =
            renderHouseEmblemGroup(spec) +
            `<image class="m-emblem-pebble" href="${pebbleHref}" x="-5.25" y="-5.25" width="34.5" height="34.5" preserveAspectRatio="xMidYMid meet" />`;
        }

        // Policies lens green fired/total arc ring (full policy list)
        const hasPolRing = ctx.showPolicyRing && s.policiesTotal > 0;
        if (node.hasPolicyRing !== hasPolRing) {
          node.hasPolicyRing = hasPolRing;
          node.button.classList.toggle("has-policy-ring", hasPolRing);
        }
        if (hasPolRing) {
          const ratio = Math.max(0, Math.min(1, s.policiesFiredToday / s.policiesTotal));
          const dashOn = ratio * POLICY_RING_CIRC;
          const dashStr = `${dashOn.toFixed(2)} ${(POLICY_RING_CIRC - dashOn).toFixed(2)}`;
          if (node.policyDash !== dashStr) {
            node.policyDash = dashStr;
            node.policyFill.setAttribute("stroke-dasharray", dashStr);
          }
        }

        const isHoveredOrFocused = activeHovered === s.seat;

        // Badges: at most 2, mirrored below disc at (±11.5, +11.5), zero sleep crescent (§5.2, §4.4)
        const bcastStr =
          ctx.lens === "agents" && ctx.messagesOn && s.broadcastCount > 0 ? String(s.broadcastCount) : "";
        if (node.bcastText !== bcastStr) {
          node.bcastText = bcastStr;
          if (bcastStr) {
            node.bcastCountSpan.textContent = bcastStr;
            node.bcastBadge.style.display = "flex";
          } else {
            node.bcastBadge.style.display = "none";
          }
        }

        const queuedStr =
          ctx.lens === "agents" && ctx.messagesOn && s.queuedCount > 0 ? String(s.queuedCount) : "";
        if (node.queuedText !== queuedStr) {
          node.queuedText = queuedStr;
          if (queuedStr) {
            node.queuedBadge.textContent = queuedStr;
            node.queuedBadge.style.display = "flex";
          } else {
            node.queuedBadge.style.display = "none";
          }
        }

        // Signals: self-signal loop badge ONLY on hovered or selected seat (§4.4)
        const showSelf =
          ctx.lens === "signals" &&
          s.selfSignalCount > 0 &&
          (s.selected || isHoveredOrFocused) &&
          !queuedStr;
        if (node.selfVisible !== showSelf) {
          node.selfVisible = showSelf;
          node.selfBadge.style.display = showSelf ? "flex" : "none";
        }

        // Collect tag candidates
        if (s.focusTagText) {
          tagCandidates.push({
            seat: s,
            x: snappedX,
            y: snappedY,
            text: s.focusTagText,
            isSummary: Boolean(s.focusTagIsSummary),
            priority: s.focusTagIsSummary ? 200 : 120,
          });
        } else if (isHoveredOrFocused) {
          tagCandidates.push({
            seat: s,
            x: snappedX,
            y: snappedY,
            text: formatSeatTagText(s, ctx.lens, false),
            isSummary: false,
            priority: 180,
          });
        } else if (s.selected) {
          tagCandidates.push({
            seat: s,
            x: snappedX,
            y: snappedY,
            text: formatSeatTagText(s, ctx.lens, false),
            isSummary: false,
            priority: 160,
          });
        } else if (s.autoOverviewTag && !ctx.threadFocusActive) {
          tagCandidates.push({
            seat: s,
            x: snappedX,
            y: snappedY,
            text: formatSeatTagText(s, ctx.lens, ctx.lens === "agents"),
            isSummary: false,
            priority: 50 + s.activityScore,
          });
        }
      }

      // 4. Landmark pins (Citadel, Harbor, Market, Board) — occluded guard + AABB de-overlap + write-on-change
      const seenLandmarks = new Set<string>();
      const visibleLandmarks: Array<{ input: LandmarkPinInput; node: LandmarkDomNode; initial: PlacedLandmarkPin }> = [];
      for (let i = 0; i < ctx.landmarks.length; i++) {
        const lm = ctx.landmarks[i]!;
        _proj.set(lm.x, lm.y + 0.5, lm.z).applyMatrix4(_vp);
        if (!Number.isFinite(_proj.x) || !Number.isFinite(_proj.y) || _proj.z < -1 || _proj.z > 1) {
          continue;
        }
        const sx = (_proj.x * 0.5 + 0.5) * widthCss;
        const sy = (-_proj.y * 0.5 + 0.5) * heightCss;
        if (
          sx < -40 ||
          sx > widthCss + 40 ||
          sy < -40 ||
          sy > heightCss + 40 ||
          isLandmarkOccludedBySafeInsets(sx, sy, widthCss, heightCss, safeInsets)
        ) {
          continue;
        }
        const node = getOrCreateLandmarkNode(lm.id);
        if (!node) continue;
        seenLandmarks.add(lm.id);
        const estLabelW = Math.max(42, Math.round(lm.label.length * 6.8 + 14));
        const estPinW = 20 + 5 + estLabelW;
        const clamped = clampLandmarkPinToSafeRect(sx, sy, estPinW, 22, widthCss, heightCss, safeInsets);
        visibleLandmarks.push({
          input: lm,
          node,
          initial: {
            id: lm.id,
            x: clamped.x,
            y: clamped.y,
            width: estPinW,
            height: 22,
            flipped: clamped.flipped,
          },
        });
      }

      const resolvedLandmarks = resolveLandmarkPinCollisions(
        visibleLandmarks.map((v) => v.initial),
        widthCss,
        heightCss,
        safeInsets,
      );

      for (let i = 0; i < visibleLandmarks.length; i++) {
        const vl = visibleLandmarks[i]!;
        const pos = resolvedLandmarks[i]!;
        const node = vl.node;
        if (!node.visible) {
          node.visible = true;
          node.root.style.display = "flex";
        }
        if (node.label !== vl.input.label) {
          node.label = vl.input.label;
          node.labelEl.textContent = vl.input.label;
        }
        if (node.flipped !== pos.flipped) {
          node.flipped = pos.flipped;
          node.root.classList.toggle("is-flipped", pos.flipped);
        }
        const xform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
        if (node.transform !== xform) {
          node.transform = xform;
          node.root.style.transform = xform;
        }
        const countStr = typeof vl.input.countBadge === "number" && vl.input.countBadge > 0
          ? String(vl.input.countBadge)
          : "";
        if (node.countText !== countStr) {
          node.countText = countStr;
          if (countStr) {
            node.countEl.textContent = countStr;
            node.countEl.style.display = "flex";
          } else {
            node.countEl.style.display = "none";
          }
        }
      }
      for (const [id, node] of landmarkNodes) {
        if (!seenLandmarks.has(id) && node.visible) {
          node.visible = false;
          node.root.style.display = "none";
        }
      }

      // 5. Render tags strictly inside safe rectangle (write-on-change)
      tagCandidates.sort((a, b) => b.priority - a.priority);
      const maxTags = ctx.threadFocusActive ? 8 : 3;
      const chosen = tagCandidates.slice(0, maxTags);
      ensureTagCount(chosen.length);

      for (let i = 0; i < tagPool.length; i++) {
        const slot = tagPool[i]!;
        if (i >= chosen.length) {
          if (slot.visible) {
            slot.visible = false;
            slot.el.style.display = "none";
          }
          continue;
        }
        const tc = chosen[i]!;
        if (!slot.visible) {
          slot.visible = true;
          slot.el.style.display = "block";
        }
        if (slot.text !== tc.text) {
          slot.text = tc.text;
          slot.el.textContent = tc.text;
        }
        if (slot.isSummary !== tc.isSummary) {
          slot.isSummary = tc.isSummary;
          slot.el.classList.toggle("eridu-seat-tag--summary", tc.isSummary);
        }
        const estW = Math.max(54, Math.min(340, Math.round(tc.text.length * 7.1 + 18)));
        const pos = clampTagToSafeRect(tc.x, tc.y, estW, 26, widthCss, heightCss, safeInsets);
        const xform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
        if (slot.transform !== xform) {
          slot.transform = xform;
          slot.el.style.transform = xform;
        }
      }
    },

    dispose() {
      cancelHideTimer();
      observer?.disconnect();
      observer = null;
      seatNodes.clear();
      landmarkNodes.clear();
      tagPool.length = 0;
      if (rootEl && rootEl.parentElement) {
        rootEl.parentElement.removeChild(rootEl);
      }
      rootEl = null;
    },
  };
}
