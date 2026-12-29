/**
 * The intraday clock: one recorded day as a disc that a radial cut eats clockwise from 12 o'clock.
 *
 * Even days start Sunlit Gold over a Twilight Indigo disc; odd days start Twilight Indigo over a Sunlit Gold disc. The
 * colour the cut leaves behind on one day is the colour the next day starts eating, so the rollover at 12 o'clock never
 * flashes. Shared by Explore (timeline deck) and Research (bottom timeline). No 3D code, so both route bundles stay small.
 */
import type { VNode } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import "./intraday-clock.css";

/** The last fraction a day can hold. Time never reaches the next integer day by clamping. */
export const MAX_FRAC = 0.999;
/** One hour of a day, the keyboard step on the dial. */
export const HOUR_FRAC = 1 / 24;

export const SUNLIT_GOLD = "gold" as const;
export const TWILIGHT_INDIGO = "indigo" as const;
export type ClockTone = typeof SUNLIT_GOLD | typeof TWILIGHT_INDIGO;

export interface DayTime {
  /** The clamped continuous time, `day + frac`. */
  readonly time: number;
  readonly day: number;
  /** `0 <= frac <= MAX_FRAC`. */
  readonly frac: number;
}

const finite = (n: number, fallback: number) => (Number.isFinite(n) ? n : fallback);

/** Splits continuous time into its integer day and fraction, clamped to `[minDay, maxDay + MAX_FRAC]`. Never NaN. */
export function splitDayTime(time: number, minDay: number, maxDay: number): DayTime {
  const lo = Math.floor(finite(minDay, 0));
  const hi = Math.max(lo, Math.floor(finite(maxDay, lo)));
  const raw = finite(time, lo);
  // The top is exact: `(hi + MAX_FRAC) - hi` is not quite MAX_FRAC in floating point.
  if (raw >= hi + MAX_FRAC) return { time: hi + MAX_FRAC, day: hi, frac: MAX_FRAC };
  const t = Math.max(lo, raw);
  const day = Math.floor(t);
  const frac = Math.min(MAX_FRAC, Math.max(0, t - day));
  return { time: day + frac, day, frac };
}

/** The disc colour and the colour of the slice still to be eaten, for a day. */
export function clockTones(day: number): { readonly base: ClockTone; readonly wedge: ClockTone } {
  const even = Math.abs(Math.floor(finite(day, 0))) % 2 === 0;
  return even ? { base: TWILIGHT_INDIGO, wedge: SUNLIT_GOLD } : { base: SUNLIT_GOLD, wedge: TWILIGHT_INDIGO };
}

/** The colour showing at an angle of the disc. The eaten part shows the base; the rest shows the wedge. */
export function toneAt(day: number, frac: number, angleDeg: number): ClockTone {
  const t = clockTones(day);
  return ((angleDeg % 360) + 360) % 360 < sweepAngle(frac) ? t.base : t.wedge;
}

/** The angle of the cut, clockwise from 12 o'clock, in degrees `[0, 360)`. */
export function sweepAngle(frac: number): number {
  return Math.min(MAX_FRAC, Math.max(0, finite(frac, 0))) * 360;
}

/** A point on a circle at an angle clockwise from 12 o'clock. */
export function polar(cx: number, cy: number, r: number, angleDeg: number): readonly [number, number] {
  const a = (angleDeg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}

const fmt = (n: number) => (Math.abs(n) < 1e-9 ? "0" : n.toFixed(3));

/**
 * The slice still to be eaten: from the cut at `frac * 360°` clockwise round to 12 o'clock. A whole disc at `frac = 0`
 * is drawn as two half arcs, because one SVG arc cannot close on its own start.
 */
export function wedgePath(frac: number, cx: number, cy: number, r: number): string {
  const f = Math.min(MAX_FRAC, Math.max(0, finite(frac, 0)));
  if (f <= 0) {
    return `M${fmt(cx)} ${fmt(cy - r)}A${r} ${r} 0 1 1 ${fmt(cx)} ${fmt(cy + r)}A${r} ${r} 0 1 1 ${fmt(cx)} ${fmt(cy - r)}Z`;
  }
  const [x, y] = polar(cx, cy, r, f * 360);
  const large = 360 - f * 360 > 180 ? 1 : 0;
  return `M${fmt(cx)} ${fmt(cy)}L${fmt(x)} ${fmt(y)}A${r} ${r} 0 ${large} 1 ${fmt(cx)} ${fmt(cy - r)}Z`;
}

/** The part of the day, by quarter: Dawn, Noon, Twilight, Night. */
export function phaseLabel(frac: number): "Dawn" | "Noon" | "Twilight" | "Night" {
  const f = Math.min(MAX_FRAC, Math.max(0, finite(frac, 0)));
  return f < 0.25 ? "Dawn" : f < 0.5 ? "Noon" : f < 0.75 ? "Twilight" : "Night";
}

/** The fraction of a turn a pointer sits at around the centre, clockwise from 12 o'clock, `[0, 1)`. */
export function fracFromPointer(dx: number, dy: number): number {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return 0;
  const turn = Math.atan2(dx, -dy) / (2 * Math.PI);
  return turn < 0 ? turn + 1 : turn >= 1 ? 0 : turn;
}

/**
 * The time a drag on the dial asks for. Crossing 12 o'clock clockwise rolls into the next day, counter-clockwise into
 * the previous one, so spinning the dial walks through the days.
 */
export function dialScrubTime(prevTime: number, pointerFrac: number, minDay: number, maxDay: number): number {
  const prev = splitDayTime(prevTime, minDay, maxDay);
  const f = Math.min(MAX_FRAC, Math.max(0, finite(pointerFrac, 0)));
  const delta = f - prev.frac;
  const day = delta < -0.5 ? prev.day + 1 : delta > 0.5 ? prev.day - 1 : prev.day;
  return splitDayTime(day + f, minDay, maxDay).time;
}

/** The dial position while a beat of playback runs: `beatDays` full turns over `beatMs`, never quite reaching the end. */
export function playbackSpin(elapsedMs: number, beatMs: number, beatDays = 1): number {
  const turns = Math.max(1, Math.round(finite(beatDays, 1)));
  if (!(beatMs > 0)) return 0;
  return Math.min(turns - (1 - MAX_FRAC), Math.max(0, finite(elapsedMs, 0) / beatMs) * turns);
}

export type ClockScrubPhase = "down" | "move" | "up" | "key";

export interface IntradayClockProps {
  /** Continuous time, `day + frac`. */
  time: number;
  minDay: number;
  maxDay: number;
  playing?: boolean;
  /** How long one playback beat lasts in ms. The dial sweeps through `beatDays` turns across it. */
  beatMs?: number;
  /** Days one playback beat advances (2 at 8x in long Explore runs). */
  beatDays?: number;
  disabled?: boolean;
  /** Called on every drag step and key press on the dial. */
  onScrub?: (time: number, phase: ClockScrubPhase) => void;
  /** Called on each playback frame with the time the dial shows, and once with `settled` when playback stops. */
  onProgress?: (time: number, settled: boolean) => void;
  class?: string;
}

const CX = 24;
const CY = 24;
const R = 20.5;

export function IntradayClock(props: IntradayClockProps): VNode {
  const { time, minDay, maxDay, playing = false, beatMs = 0, beatDays = 1, disabled = false, onScrub, onProgress } = props;
  const base = splitDayTime(time, minDay, maxDay);
  /** The spin playback adds to the integer day. Held after a pause until the visitor scrubs or the day changes. */
  const [spin, setSpin] = useState<{ day: number; spin: number } | null>(null);
  const [drag, setDragState] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null);
  const setDrag = (t: number | null) => {
    dragRef.current = t;
    setDragState(t);
  };
  const el = useRef<HTMLDivElement | null>(null);
  const discRef = useRef<SVGSVGElement | null>(null);
  const centerRef = useRef<{ cx: number; cy: number } | null>(null);
  const shownRef = useRef(base.time);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const playingRef = useRef(playing);
  playingRef.current = playing && !disabled;

  const shownTime = drag ?? (spin && spin.day === base.day ? spin.day + spin.spin : base.time);
  shownRef.current = shownTime;
  // The dial may turn past the last day while the final beat plays. It reads only as angle and colour.
  const visDay = Math.floor(shownTime);
  const visFrac = Math.min(MAX_FRAC, Math.max(0, shownTime - visDay));

  // A scrub or a jump while paused replaces whatever playback left on the dial.
  useEffect(() => {
    if (!playing) setSpin(null);
  }, [time]);

  // Playback: the dial sweeps continuously through the beat, unless the visitor is dragging it.
  useEffect(() => {
    if (!playing || !(beatMs > 0) || disabled || drag !== null) return;
    const turns = Math.max(1, Math.round(beatDays));
    const startSpin = Math.max(0, Math.min(MAX_FRAC, shownRef.current - base.day));
    const t0 = performance.now() - (startSpin / turns) * beatMs;
    let raf = 0;
    let last = startSpin;
    const frame = () => {
      if (dragRef.current !== null) return;
      last = playbackSpin(performance.now() - t0, beatMs, turns);
      setSpin({ day: base.day, spin: last });
      onProgressRef.current?.(base.day + last, false);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      // Playback stopped on this day (not just moved to the next): leave the dial where it stands.
      if (!playingRef.current) onProgressRef.current?.(base.day + last, true);
    };
  }, [playing, beatMs, beatDays, base.day, disabled, drag]);

  // Each rollover pulses the rim once without tearing down or recreating the <svg> or its <defs>.
  const lastDay = useRef(visDay);
  useEffect(() => {
    if (visDay !== lastDay.current) {
      lastDay.current = visDay;
      const svg = discRef.current;
      if (svg) {
        svg.removeAttribute("data-pulse");
        void svg.clientWidth;
        svg.setAttribute("data-pulse", "");
      }
    }
  }, [visDay]);

  const pointerFrac = (e: { readonly clientX: number; readonly clientY: number }): number => {
    const c = centerRef.current;
    if (c) return fracFromPointer(e.clientX - c.cx, e.clientY - c.cy);
    const r = el.current?.getBoundingClientRect();
    if (!r) return visFrac;
    return fracFromPointer(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
  };
  const emit = (t: number, phase: ClockScrubPhase) => {
    const next = splitDayTime(t, minDay, maxDay).time;
    onScrub?.(next, phase);
    return next;
  };

  const endDrag = () => {
    centerRef.current = null;
    const cur = dragRef.current;
    if (cur === null) return;
    setDrag(null);
    emit(cur, "up");
  };

  const tones = clockTones(visDay);
  const [hx, hy] = polar(CX, CY, R, sweepAngle(visFrac));
  const label = `${phaseLabel(visFrac)}`;
  const readout = `${visDay}.${Math.floor(visFrac * 10)}`;
  const interactive = !disabled && Boolean(onScrub);

  return (
    <div
      ref={el}
      class={`idc${drag !== null ? " is-dragging" : ""}${playing ? " is-playing" : ""}${props.class ? ` ${props.class}` : ""}`}
      data-tone={tones.wedge}
      role="slider"
      tabIndex={interactive ? 0 : -1}
      aria-label="Time of day"
      aria-disabled={interactive ? undefined : "true"}
      aria-valuemin={Math.floor(minDay)}
      aria-valuemax={Math.floor(maxDay) + MAX_FRAC}
      aria-valuenow={Math.round(shownTime * 100) / 100}
      aria-valuetext={`Day ${visDay}, ${label}`}
      onPointerDown={(e) => {
        if (!interactive || e.button !== 0) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        centerRef.current = { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
        e.currentTarget.setPointerCapture(e.pointerId);
        // A press lands on the same day; only a drag across 12 o'clock rolls the day.
        const next = emit(Math.floor(shownRef.current) + pointerFrac(e), "down");
        setDrag(next);
      }}
      onPointerMove={(e) => {
        const cur = dragRef.current;
        if (cur === null || (e.buttons & 1) === 0) return;
        const next = dialScrubTime(cur, pointerFrac(e), minDay, maxDay);
        if (Math.abs(next - cur) < 1e-4) return;
        setDrag(emit(next, "move"));
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        endDrag();
      }}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={(e) => {
        if (!interactive) return;
        const cur = shownRef.current;
        const big = 0.25;
        let next: number | null = null;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") next = cur + (e.shiftKey ? big : HOUR_FRAC);
        else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = cur - (e.shiftKey ? big : HOUR_FRAC);
        else if (e.key === "PageUp") next = cur + big;
        else if (e.key === "PageDown") next = cur - big;
        else if (e.key === "Home") next = Math.floor(cur);
        else if (e.key === "End") next = Math.floor(cur) + MAX_FRAC;
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        emit(next, "key");
      }}
    >
      <svg ref={discRef} class="idc-disc" viewBox="0 0 48 48" aria-hidden="true">
        <defs>
          <radialGradient id="idc-gold" cx="42%" cy="36%" r="72%">
            <stop offset="0%" stop-color="#cdb17b" />
            <stop offset="100%" stop-color="#a8844c" />
          </radialGradient>
          <radialGradient id="idc-indigo" cx="42%" cy="36%" r="72%">
            <stop offset="0%" stop-color="#27324a" />
            <stop offset="100%" stop-color="#171f31" />
          </radialGradient>
        </defs>
        <circle class="idc-base" cx={CX} cy={CY} r={R} fill={`url(#idc-${tones.base})`} />
        <path class="idc-wedge" d={wedgePath(visFrac, CX, CY, R)} fill={`url(#idc-${tones.wedge})`} />
        <g class="idc-ticks">
          <line x1={CX} y1={CY - R} x2={CX} y2={CY - R + 3.4} />
          <line x1={CX + R} y1={CY} x2={CX + R - 3.4} y2={CY} />
          <line x1={CX} y1={CY + R} x2={CX} y2={CY + R - 3.4} />
          <line x1={CX - R} y1={CY} x2={CX - R + 3.4} y2={CY} />
        </g>
        <line class="idc-hand" x1={CX} y1={CY} x2={hx.toFixed(3)} y2={hy.toFixed(3)} />
        <circle class="idc-rim" cx={CX} cy={CY} r={R + 0.6} />
        <circle class="idc-pivot" cx={CX} cy={CY} r="1.7" />
      </svg>
      <span class="idc-tip" aria-hidden="true">
        <b>{readout}</b> {label}
      </span>
    </div>
  );
}
