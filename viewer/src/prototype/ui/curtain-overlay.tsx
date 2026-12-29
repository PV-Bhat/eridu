/**
 * Project ERiDU — Pixel-Synced Full-Screen Draggable Curtain Overlay (Sprint 5 §2.2)
 *
 * One number, one clock:
 * - Zero internal `requestAnimationFrame` and zero DOM writes in `pointermove`.
 * - `pointerdown` caches the container rect; `pointermove` clamps ratio to `[MIN, MAX]`
 *   (`MIN = max(0.04, 28 / rect.width)`, `MAX = 1 - MIN`) and calls `onDragRatio(ratio)`
 *   -> `scene.setCurtainSplitLive(ratio)` directly.
 * - Straight after `presentFrame`, `scene` invokes `callbacks.onCurtainPresented(splitPx, ratio)`
 *   which calls `curtainRef.current.setLivePx(splitPx, ratio)`: sets
 *   `translate3d(${splitPx - 1}px, 0, 0)` on the 2px hairline and
 *   `translate3d(${splitPx - 22}px, 0, 0)` on the 44px grip/hit box, plus readout & ARIA.
 * - `pointerup` commits once via `onCommitRatio(ratio)`.
 */

import { memo } from "preact/compat";
import { useEffect, useRef } from "preact/hooks";
import type { InfoView } from "../types";
import { formatAct2CurtainLabels } from "../corpus-facts";
import { Button, Separator, cn } from "./primitives";
import "./curtain-overlay.css";

export const CURTAIN_SNAP_RATIOS: readonly number[] = [0.25, 0.5, 0.75] as const;

export const CURTAIN_LENS_OPTIONS: readonly { id: InfoView; label: string }[] = [
  { id: "city", label: "City" },
  { id: "agents", label: "Agents" },
  { id: "policies", label: "Policies" },
  { id: "signals", label: "Signals" },
  { id: "trade", label: "Trade" },
  { id: "awake", label: "Awake" },
  { id: "score", label: "Score" },
  { id: "custom", label: "Custom" },
] as const;

export const CURTAIN_HANDLE_HALF_WIDTH_PX = 22;
export const CURTAIN_EDGE_GUARD_PX = 28;
export const CURTAIN_MIN_RATIO_FLOOR = 0.04;
export const CURTAIN_LABEL_MIN_VISIBLE_RATIO = 0.06;
export const CURTAIN_LABEL_MAX_VISIBLE_RATIO = 0.94;

/** Compute interactive safe bounds: `MIN = max(0.04, 28 / width)`, `MAX = 1 - MIN`. */
export function computeCurtainBounds(viewportWidth: number): { min: number; max: number } {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const min = Math.min(0.45, Math.max(CURTAIN_MIN_RATIO_FLOOR, CURTAIN_EDGE_GUARD_PX / safeW));
  return { min, max: 1 - min };
}

/** Clamp a curtain split ratio into `[0, 1]` (full programmatic cinema range). */
export function clampCurtainRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  if (ratio <= 0) return 0;
  if (ratio >= 1) return 1;
  return ratio;
}

/** Clamp an interactive curtain split ratio into `[MIN, MAX]` for safe dragging & keyboard steps. */
export function clampInteractiveCurtainRatio(ratio: number, viewportWidth = 1280): number {
  if (!Number.isFinite(ratio)) return 0.5;
  const { min, max } = computeCurtainBounds(viewportWidth);
  if (ratio <= min) return min;
  if (ratio >= max) return max;
  return ratio;
}

/** Pure pointer-X -> `[MIN, MAX]` ratio mapping for interactive drag handlers. */
export function ratioFromPointerClientX(
  clientX: number,
  containerLeft: number,
  containerWidth: number,
): number {
  if (!(containerWidth > 0) || !Number.isFinite(clientX) || !Number.isFinite(containerLeft)) {
    return 0.5;
  }
  return clampInteractiveCurtainRatio((clientX - containerLeft) / containerWidth, containerWidth);
}

/**
 * Pure keyboard step math for vertical curtain separator within `[MIN, MAX]`.
 * - `ArrowLeft` / `ArrowRight`: `±0.01` (1 percentage point)
 * - `Shift + ArrowLeft` / `ArrowRight`: `±0.10`
 * - `Home`: `MIN`, `End`: `MAX`
 */
export function stepCurtainRatioByKey(
  ratio: number,
  key: string,
  shiftKey = false,
  viewportWidth = 1280,
): number | null {
  const bounds = computeCurtainBounds(viewportWidth);
  const current = clampInteractiveCurtainRatio(ratio, viewportWidth);
  const step = shiftKey ? 0.1 : 0.01;
  if (key === "ArrowLeft") return clampInteractiveCurtainRatio(Number((current - step).toFixed(4)), viewportWidth);
  if (key === "ArrowRight") return clampInteractiveCurtainRatio(Number((current + step).toFixed(4)), viewportWidth);
  if (key === "Home") return bounds.min;
  if (key === "End") return bounds.max;
  return null;
}

export interface CurtainLayout {
  ratio: number;
  percent: number;
  /** Exact integer CSS pixel split (`Math.round(ratio * viewportWidth)`). */
  splitPx: number;
  /** Exact hairline left position in percent (`0..100`). */
  lineLeftPct: number;
  /** Grip handle center X in pixels (matches `splitPx`). */
  handleCenterPx: number;
  /** Whether the grip tab is anchored near the left or right viewport edge. */
  handleEdgeSide: "left" | "center" | "right";
  /** Gracefully hides left label below ~6% so text never clips off-screen. */
  showLeftLabel: boolean;
  /** Gracefully hides right label above ~94% so text never clips off-screen. */
  showRightLabel: boolean;
  leftPanePct: number;
  rightPanePct: number;
}

/** Compute exact integer pixel split, handle center, and smart label visibility. */
export function computeCurtainLayout(ratio: number, viewportWidth: number): CurtainLayout {
  const clamped = clampCurtainRatio(ratio);
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const splitPx = Math.round(clamped * safeW);
  const half = Math.min(CURTAIN_HANDLE_HALF_WIDTH_PX, safeW / 2);

  let handleEdgeSide: "left" | "center" | "right" = "center";
  if (splitPx <= half + 0.5) handleEdgeSide = "left";
  else if (splitPx >= safeW - half - 0.5) handleEdgeSide = "right";

  return {
    ratio: clamped,
    percent: Math.round(clamped * 100),
    splitPx,
    lineLeftPct: clamped * 100,
    handleCenterPx: splitPx,
    handleEdgeSide,
    showLeftLabel: clamped >= CURTAIN_LABEL_MIN_VISIBLE_RATIO,
    showRightLabel: clamped <= CURTAIN_LABEL_MAX_VISIBLE_RATIO,
    leftPanePct: clamped * 100,
    rightPanePct: (1 - clamped) * 100,
  };
}

export interface CurtainOverlayHandle {
  /** Pixel-exact sync written straight after `presentFrame` via `callbacks.onCurtainPresented`. */
  setLivePx: (splitCssPx: number, ratio01: number) => void;
  /** Programmatic ratio helper (cinema sweeps); computes integer CSS px from container width. */
  setLiveRatio: (ratio: number) => void;
}

export interface CurtainOverlayProps {
  ratio: number;
  /** Backwards-compatible ratio change callback (used as fallback when `onCommitRatio` is omitted). */
  onRatioChange?: (nextRatio: number) => void;
  /** Direct pointermove ratio stream -> `scene.setCurtainSplitLive(ratio)` (no DOM writes in pointermove). */
  onDragRatio?: (liveRatio: number) => void;
  /** Committed ratio callback fired on pointer release, keyboard step, double-click, or snap click. */
  onCommitRatio?: (finalRatio: number) => void;
  leftLabel?: string;
  rightLabel: string;
  activeRightView: InfoView;
  /** Sprint 7 (§8.2): When true, labels both curtain sides honestly as the Day 100 record. */
  act2?: boolean;
  /** The day of Act II on the screen. Only the Score lens has a record of it. */
  act2Day?: number | null;
  onSelectRightView: (view: InfoView) => void;
  onExit: () => void;
  /** When true, hides toolbar/controls for clean 4K cinema capture. */
  cinemaMode?: boolean;
  /** Controls visibility of the 2px ink hairline in `cinemaMode` (default `true`). */
  hairline?: boolean;
  showLabels?: boolean;
  containerRef?: { current: HTMLElement | null };
  /** Imperative ref driven by `callbacks.onCurtainPresented(splitCssPx, ratio01)` & cinema sweeps. */
  curtainRef?: { current: CurtainOverlayHandle | null };
  className?: string;
}

/** Apply pixel-exact split transform directly to DOM nodes via refs — zero Preact re-renders. */
function applySplitPxToDom(
  overlay: HTMLDivElement | null,
  hairlineEl: HTMLDivElement | null,
  hit: HTMLDivElement | null,
  readout: HTMLSpanElement | null,
  leftLbl: HTMLDivElement | null,
  rightLbl: HTMLDivElement | null,
  splitCssPx: number,
  ratio01: number,
): number {
  const clamped = clampCurtainRatio(ratio01);
  const px = Math.round(Number.isFinite(splitCssPx) ? splitCssPx : 0);
  const rounded = Math.round(clamped * 100);

  if (overlay) {
    overlay.dataset.ratio = clamped.toFixed(4);
    overlay.dataset.splitPx = String(px);
  }
  if (hairlineEl) {
    hairlineEl.style.transform = `translate3d(${px - 1}px, 0, 0)`;
  }
  if (hit) {
    hit.style.transform = `translate3d(${px - CURTAIN_HANDLE_HALF_WIDTH_PX}px, 0, 0)`;
    hit.setAttribute("aria-valuenow", String(rounded));
  }
  if (readout) {
    readout.textContent = `${rounded}%`;
  }
  if (leftLbl) {
    leftLbl.classList.toggle("is-hidden", clamped < CURTAIN_LABEL_MIN_VISIBLE_RATIO);
  }
  if (rightLbl) {
    rightLbl.classList.toggle("is-hidden", clamped > CURTAIN_LABEL_MAX_VISIBLE_RATIO);
  }
  return clamped;
}

/** Resolve left/right curtain labels with Act II Day 100 honesty when `act2` is active (Sprint 7 §8.2). */
export function resolveCurtainLabels(opts: {
  leftLabel?: string;
  rightLabel: string;
  activeRightView: InfoView;
  act2?: boolean;
  act2Day?: number | null;
}): { left: string; right: string } {
  if (opts.act2) {
    const lensOpt = CURTAIN_LENS_OPTIONS.find((o) => o.id === opts.activeRightView);
    const lensLabel = lensOpt?.label ?? opts.rightLabel.replace(/\s*·.*$/, "").trim();
    const record = formatAct2CurtainLabels(lensLabel || "Lens");
    if (opts.act2Day == null) return record;
    // Days 101 to 400 record the score only, so every other lens still shows Day 100.
    return {
      left: opts.leftLabel ?? record.left,
      right: opts.activeRightView === "score" ? `${lensLabel} · Day ${opts.act2Day}` : record.right,
    };
  }
  return {
    left: opts.leftLabel ?? "City",
    right: opts.rightLabel,
  };
}

export const CurtainOverlay = memo(function CurtainOverlay({
  ratio,
  onRatioChange,
  onDragRatio,
  onCommitRatio,
  leftLabel = "City",
  rightLabel,
  activeRightView,
  act2 = false,
  act2Day,
  onSelectRightView,
  onExit,
  cinemaMode = false,
  hairline = true,
  showLabels = true,
  containerRef,
  curtainRef,
  className,
}: CurtainOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const hairlineRef = useRef<HTMLDivElement | null>(null);
  const hitRef = useRef<HTMLDivElement | null>(null);
  const readoutRef = useRef<HTMLSpanElement | null>(null);
  const leftLabelRef = useRef<HTMLDivElement | null>(null);
  const rightLabelRef = useRef<HTMLDivElement | null>(null);

  const draggingRef = useRef(false);
  const dragRectRef = useRef<{ left: number; width: number } | null>(null);
  const liveRatioRef = useRef(clampCurtainRatio(ratio));
  const activePointerIdRef = useRef<number | null>(null);
  const lastMoveEventRef = useRef<Event | null>(null);
  const windowDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      windowDragCleanupRef.current?.();
      windowDragCleanupRef.current = null;
    };
  }, []);

  const commitFn = onCommitRatio ?? onRatioChange;

  const measureRect = () => {
    const el = containerRef?.current ?? overlayRef.current;
    if (el && typeof el.getBoundingClientRect === "function") {
      const r = el.getBoundingClientRect();
      if (r.width > 0) return { left: r.left, width: r.width };
    }
    const w = typeof window !== "undefined" && window.innerWidth > 0 ? window.innerWidth : 1280;
    return { left: 0, width: w };
  };

  // Keep DOM synchronized with incoming committed prop & viewport resize when not actively dragging
  useEffect(() => {
    const syncFromRatio = () => {
      if (draggingRef.current) return;
      const r = measureRect();
      const clamped = clampCurtainRatio(ratio);
      liveRatioRef.current = applySplitPxToDom(
        overlayRef.current,
        hairlineRef.current,
        hitRef.current,
        readoutRef.current,
        leftLabelRef.current,
        rightLabelRef.current,
        Math.round(clamped * r.width),
        clamped,
      );
    };
    syncFromRatio();
    if (typeof window !== "undefined") {
      window.addEventListener("resize", syncFromRatio);
      return () => window.removeEventListener("resize", syncFromRatio);
    }
    return undefined;
  }, [ratio]);

  // Expose pixel-driven imperative handle for `callbacks.onCurtainPresented` & cinema sweeps
  useEffect(() => {
    if (!curtainRef) return;
    curtainRef.current = {
      setLivePx: (splitCssPx: number, ratio01: number) => {
        liveRatioRef.current = applySplitPxToDom(
          overlayRef.current,
          hairlineRef.current,
          hitRef.current,
          readoutRef.current,
          leftLabelRef.current,
          rightLabelRef.current,
          splitCssPx,
          ratio01,
        );
      },
      setLiveRatio: (next: number) => {
        const clamped = clampCurtainRatio(next);
        const r = measureRect();
        liveRatioRef.current = applySplitPxToDom(
          overlayRef.current,
          hairlineRef.current,
          hitRef.current,
          readoutRef.current,
          leftLabelRef.current,
          rightLabelRef.current,
          Math.round(clamped * r.width),
          clamped,
        );
      },
    };
    return () => {
      curtainRef.current = null;
    };
  }, [curtainRef]);

  const initialRatio = clampCurtainRatio(ratio);
  const initialRounded = Math.round(initialRatio * 100);
  const initialW = typeof window !== "undefined" && window.innerWidth > 0 ? window.innerWidth : 1280;
  const initialPx = Math.round(initialRatio * initialW);

  const emitLiveRatio = (next: number, width: number) => {
    liveRatioRef.current = next;
    if (onDragRatio) {
      // Scene's tick + onCurtainPresented writes the pixel transform straight after presentFrame
      onDragRatio(next);
    } else {
      applySplitPxToDom(
        overlayRef.current,
        hairlineRef.current,
        hitRef.current,
        readoutRef.current,
        leftLabelRef.current,
        rightLabelRef.current,
        Math.round(next * width),
        next,
      );
      if (!onCommitRatio && onRatioChange) onRatioChange(next);
    }
  };

  const finishDrag = (pointerId?: number) => {
    if (!draggingRef.current) return;
    windowDragCleanupRef.current?.();
    windowDragCleanupRef.current = null;
    const pid = pointerId ?? activePointerIdRef.current;
    activePointerIdRef.current = null;
    lastMoveEventRef.current = null;
    const hitEl = hitRef.current;
    if (hitEl && pid != null && typeof hitEl.releasePointerCapture === "function") {
      try {
        hitEl.releasePointerCapture(pid);
      } catch {
        // Already released or never captured
      }
    }
    draggingRef.current = false;
    dragRectRef.current = null;
    overlayRef.current?.classList.remove("is-dragging");
    commitFn?.(liveRatioRef.current);
  };

  const processDragMove = (e: PointerEvent) => {
    if (!draggingRef.current || cinemaMode) return;
    if (lastMoveEventRef.current === e) return;
    lastMoveEventRef.current = e;
    e.preventDefault();
    const rect = dragRectRef.current ?? measureRect();
    const next = ratioFromPointerClientX(e.clientX, rect.left, rect.width);
    emitLiveRatio(next, rect.width);
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (cinemaMode) return;
    e.preventDefault();
    e.stopPropagation();
    windowDragCleanupRef.current?.();
    windowDragCleanupRef.current = null;
    const target = e.currentTarget as HTMLElement | null;
    activePointerIdRef.current = e.pointerId;
    if (target && typeof target.setPointerCapture === "function") {
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic event without active pointer
      }
    }
    draggingRef.current = true;
    overlayRef.current?.classList.add("is-dragging");
    const rect = measureRect();
    dragRectRef.current = rect;
    const next = ratioFromPointerClientX(e.clientX, rect.left, rect.width);
    emitLiveRatio(next, rect.width);

    if (typeof window !== "undefined") {
      const onWinMove = (we: PointerEvent) => processDragMove(we);
      const onWinEnd = (we: PointerEvent) => finishDrag(we.pointerId);
      window.addEventListener("pointermove", onWinMove);
      window.addEventListener("pointerup", onWinEnd);
      window.addEventListener("pointercancel", onWinEnd);
      windowDragCleanupRef.current = () => {
        window.removeEventListener("pointermove", onWinMove);
        window.removeEventListener("pointerup", onWinEnd);
        window.removeEventListener("pointercancel", onWinEnd);
      };
    }
  };

  const handlePointerMove = (e: PointerEvent) => {
    processDragMove(e);
  };

  const endDrag = (e: PointerEvent) => {
    finishDrag(e.pointerId);
  };

  const handleDoubleClick = () => {
    if (cinemaMode) return;
    const rect = measureRect();
    emitLiveRatio(0.5, rect.width);
    commitFn?.(0.5);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (cinemaMode) return;
    const rect = measureRect();
    const next = stepCurtainRatioByKey(liveRatioRef.current, e.key, e.shiftKey, rect.width);
    if (next === null) return;
    e.preventDefault();
    emitLiveRatio(next, rect.width);
    commitFn?.(next);
  };

  const handleSnapClick = (snap: number) => {
    const rect = measureRect();
    const clamped = clampInteractiveCurtainRatio(snap, rect.width);
    emitLiveRatio(clamped, rect.width);
    commitFn?.(clamped);
  };

  const showHairline = !cinemaMode || hairline;
  const resolvedLabels = resolveCurtainLabels({ leftLabel, rightLabel, activeRightView, act2, act2Day });
  const displayLeftLabel = resolvedLabels.left;
  const displayRightLabel = resolvedLabels.right;

  return (
    <div
      ref={overlayRef}
      class={cn("eridu-curtain-overlay", cinemaMode && "is-cinema", className)}
      data-slot="curtain-overlay"
      data-ratio={initialRatio.toFixed(4)}
      data-split-px={String(initialPx)}
    >
      {/* Crisp Archival Ink Hairline */}
      {showHairline && (
        <div
          ref={hairlineRef}
          class="eridu-curtain-hairline"
          style={{ transform: `translate3d(${initialPx - 1}px, 0, 0)` }}
          aria-hidden="true"
        />
      )}

      {/* Interactive Draggable Separator Hit Target + Grip Tab */}
      {!cinemaMode && (
        <div
          ref={hitRef}
          role="separator"
          aria-orientation="vertical"
          aria-label="Drag curtain divider"
          aria-valuemin={4}
          aria-valuemax={96}
          aria-valuenow={initialRounded}
          tabIndex={0}
          class="eridu-curtain-hit"
          style={{ transform: `translate3d(${initialPx - CURTAIN_HANDLE_HALF_WIDTH_PX}px, 0, 0)` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onDblClick={handleDoubleClick}
          onKeyDown={handleKeyDown}
        >
          <span class="eridu-curtain-grip" aria-hidden="true">
            <span class="eridu-curtain-grip-bars" />
          </span>
          <span ref={readoutRef} class="eridu-curtain-readout" aria-hidden="true">
            {initialRounded}%
          </span>
        </div>
      )}

      {/* Edge-Safe Side Labels */}
      {showLabels && (
        <>
          <div
            ref={leftLabelRef}
            class={cn(
              "eridu-curtain-label eridu-curtain-label--left",
              initialRatio < CURTAIN_LABEL_MIN_VISIBLE_RATIO && "is-hidden",
            )}
            aria-hidden="true"
          >
            {displayLeftLabel}
          </div>
          <div
            ref={rightLabelRef}
            class={cn(
              "eridu-curtain-label eridu-curtain-label--right",
              initialRatio > CURTAIN_LABEL_MAX_VISIBLE_RATIO && "is-hidden",
            )}
            aria-hidden="true"
          >
            {displayRightLabel}
          </div>
        </>
      )}

      {/* Compact Top-Center Curtain Toolbar (hidden in cinemaMode) */}
      {!cinemaMode && (
        <div class="eridu-curtain-toolbar" role="toolbar" aria-label="Curtain comparison controls">
          <div class="eridu-curtain-tb-group">
            <span class="eridu-curtain-tb-kicker">Left</span>
            <span class="eridu-curtain-tb-static">{displayLeftLabel}</span>
          </div>

          <Separator orientation="vertical" />

          <div class="eridu-curtain-tb-group" role="group" aria-label="Right curtain lens">
            <span class="eridu-curtain-tb-kicker">Right</span>
            <div class="eridu-curtain-lenses">
              {CURTAIN_LENS_OPTIONS.map((opt) => {
                const active = activeRightView === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active ? "true" : "false"}
                    class={cn("eridu-curtain-lens-btn", active && "is-active")}
                    onClick={() => onSelectRightView(opt.id)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <Separator orientation="vertical" />

          <div class="eridu-curtain-tb-group" role="group" aria-label="Curtain snap positions">
            {CURTAIN_SNAP_RATIOS.map((snap) => {
              const pct = Math.round(snap * 100);
              const active = Math.abs(initialRatio - snap) < 0.015;
              return (
                <button
                  key={pct}
                  type="button"
                  aria-pressed={active ? "true" : "false"}
                  class={cn("eridu-curtain-snap-btn", active && "is-active")}
                  onClick={() => handleSnapClick(snap)}
                  title={`Snap curtain to ${pct}%`}
                >
                  {pct}%
                </button>
              );
            })}
          </div>

          <Separator orientation="vertical" />

          <Button
            variant="ghost"
            size="xs"
            onClick={onExit}
            title="Exit curtain compare view"
            aria-label="Exit curtain view"
          >
            × Exit
          </Button>
        </div>
      )}
    </div>
  );
});
