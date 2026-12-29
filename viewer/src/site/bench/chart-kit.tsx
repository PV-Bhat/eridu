import type { ComponentChildren, RefObject } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { loadLensSlice, type BenchLensSlice, type BenchRun, type RulesCohort } from "../../bench/registry";
import { resolvePublicUrl } from "../../public-url";
import { ModelLogo } from "../../prototype/platform/headcount-explorer";
import { screenHref } from "../routes";
import { LOGOS, SHAPES, type ModelStyle, type Shape } from "./models";
import { toCsv } from "./series";

/** Below this width the readout stands under the plot, because a box over it would hide the data. */
export const SMALL = 640;

export function useWidth(): readonly [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** True once the element has come near the screen. The daily files load only then. */
export function useNear(ref: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry!.isIntersecting && setNear(true), { rootMargin: "600px" });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return near;
}

const slices = new Map<string, BenchLensSlice>();
const asked = new Map<string, Promise<void>>();

/** The daily files of these runs, or null until all of them are here. Each file loads once. */
export function useSlices(runs: readonly BenchRun[] | null): {
  slices: ReadonlyMap<string, BenchLensSlice> | null;
  failed: boolean;
  retry: () => void;
} {
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState(false);
  const key = runs?.map((r) => r.id).join(" ") ?? "";
  const load = () => {
    let live = true;
    setFailed(false);
    const jobs = (runs ?? []).map((run) => {
      let job = asked.get(run.id);
      if (!job) {
        job = loadLensSlice(run, resolvePublicUrl).then((slice) => {
          if (!slice) throw new Error(run.id + " has no daily file");
          slices.set(run.id, slice);
        });
        job.catch(() => asked.delete(run.id));
        asked.set(run.id, job);
      }
      return job;
    });
    Promise.all(jobs).then(
      () => live && redraw((n) => n + 1),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  };
  useEffect(load, [key]);
  return { slices: runs?.every((r) => slices.has(r.id)) ? slices : null, failed, retry: load };
}

export interface Option<T> {
  readonly id: T;
  readonly label: string;
}

/** One choice out of a few. */
export function Choice<T extends string | number>({
  label, options, value, set, disabled,
}: {
  label: string;
  options: readonly Option<T>[];
  value: T;
  set: (id: T) => void;
  disabled?: (id: T) => boolean;
}) {
  return (
    <div class="hb-filter" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} disabled={disabled?.(o.id)} onClick={() => set(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const COHORTS: readonly Option<RulesCohort>[] = [
  { id: "published", label: "All published runs" },
  { id: "same-rules", label: "Same rules only" },
];
export const SCALES = [
  { id: "linear", label: "Linear" },
  { id: "log", label: "Log" },
] as const;

export function Marker({ shape, x = 0, y = 0, scale = 1, pip }: { shape: Shape; x?: number; y?: number; scale?: number; pip?: boolean }) {
  const { d, turn } = SHAPES[shape];
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
      <path class="ch-mark" d={d} transform={`scale(${scale})${turn ? ` rotate(${turn})` : ""}`} />
      {pip && <circle class="ch-pip" r={1.7 * scale} />}
    </g>
  );
}

/** The legend. Each key shows or hides one model. */
export function ModelKeys({
  models, shown, toggle, hover, missing,
}: {
  models: readonly ModelStyle[];
  shown: ReadonlySet<string>;
  toggle: (model: string) => void;
  hover?: (model: string | null) => void;
  /** Why a model has no line, or null when it has one. */
  missing?: (model: string) => string | null;
}) {
  return (
    <div class="hb-keys ch-keys" role="group" aria-label="Models shown">
      {models.map((m) => {
        const why = missing?.(m.model) ?? null;
        return (
          <button
            key={m.model}
            type="button"
            aria-pressed={shown.has(m.model) && !why}
            disabled={!!why}
            title={why ?? undefined}
            style={{ "--c": `var(--m-${m.key})` }}
            onClick={() => toggle(m.model)}
            onPointerEnter={(e) => e.pointerType === "mouse" && hover?.(m.model)}
            onPointerLeave={() => hover?.(null)}
          >
            <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
              <Marker shape={m.shape} />
            </svg>
            <ModelLogo logo={LOGOS[m.labId]} labId={m.labId} size={15} />
            {m.short}
          </button>
        );
      })}
    </div>
  );
}

export interface ReadoutRow {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly shape?: Shape;
  readonly value: string;
  readonly detail?: string;
  readonly href?: string;
}

/** The values under the cursor: beside it on a wide screen, below the plot on a phone. */
export function Readout({
  title, rows, active, x, width, foot, oneLine,
}: {
  title: string;
  /** The detail stands behind the value instead of below the name. */
  oneLine?: boolean;
  rows: readonly ReadoutRow[];
  active?: string | null;
  /** The cursor in the plot, or null for the fixed box below it. */
  x: number | null;
  width: number;
  foot?: string;
}) {
  const side = x === null ? undefined : x > width / 2 ? { right: `${width - x + 16}px` } : { left: `${x + 16}px` };
  return (
    <div class="ch-readout" data-float={x !== null} data-one-line={oneLine} style={side}>
      <b>{title}</b>
      <ul>
        {rows.map((r) => (
          <li key={r.id} data-active={active === r.id} style={{ "--c": r.color }}>
            <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
              <Marker shape={r.shape ?? "circle"} />
            </svg>
            {r.href && x === null ? <a href={r.href}>{r.name}</a> : <span>{r.name}</span>}
            <strong>{r.value}</strong>
            {r.detail && <small>{r.detail}</small>}
          </li>
        ))}
      </ul>
      {foot && <p>{foot}</p>}
    </div>
  );
}

/**
 * Moves a cursor over `stops` (pixels from the left) with the pointer and the arrow keys. A touch leaves it where it is,
 * and so does a click, until the next click or Escape.
 */
export function useCursor(stops: readonly number[], onEnter?: (index: number) => void) {
  const [index, setIndex] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const nearest = (e: PointerEvent) => {
    const x = e.clientX - (e.currentTarget as Element).getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < stops.length; i++) if (Math.abs(stops[i]! - x) < Math.abs(stops[best]! - x)) best = i;
    return best;
  };
  const last = stops.length - 1;
  return {
    /** Null when there is no cursor. */
    index: index === null || last < 0 ? null : Math.min(index, last),
    pinned,
    clear: () => {
      setIndex(null);
      setPinned(false);
    },
    on: {
      onPointerMove: (e: PointerEvent) => {
        if (!pinned || e.pointerType !== "mouse") setIndex(nearest(e));
      },
      onPointerDown: (e: PointerEvent) => {
        setIndex(nearest(e));
        if (e.pointerType === "mouse") setPinned(!pinned);
      },
      onPointerLeave: (e: PointerEvent) => {
        if (e.pointerType === "mouse" && !pinned) setIndex(null);
      },
      onKeyDown: (e: KeyboardEvent) => {
        const at = index ?? last;
        const far = e.shiftKey ? 10 : 1;
        const next = { ArrowLeft: index === null ? last : at - far, ArrowRight: index === null ? 0 : at + far, Home: 0, End: last }[e.key];
        if (next !== undefined) setIndex(Math.min(last, Math.max(0, next)));
        else if (e.key === "Escape") {
          setIndex(null);
          setPinned(false);
        } else if (e.key === "Enter" && index !== null && onEnter) onEnter(index);
        else return;
        e.preventDefault();
      },
      onBlur: () => {
        if (!pinned) setIndex(null);
      },
    },
  };
}

/** The part that takes the keyboard. `spoken` is read out when the cursor moves. */
export function Plot({
  label, spoken, height, on, children, plotRef, busy,
}: {
  label: string;
  spoken: string;
  height: number;
  on: ReturnType<typeof useCursor>["on"];
  children: ComponentChildren;
  plotRef: RefObject<HTMLDivElement | null>;
  busy?: boolean;
}) {
  return (
    <div
      ref={plotRef}
      class="ch-plot"
      style={{ height: `${height}px` }}
      role="group"
      aria-roledescription="chart"
      aria-label={label + " Use the arrow keys to read the values."}
      aria-busy={busy}
      tabIndex={0}
      {...on}
    >
      {children}
      <span class="hb-sr" aria-live="polite">
        {spoken}
      </span>
    </div>
  );
}

/** The file name of the plotted numbers, for the view on the screen. */
export const csvName = (name: string) => `headcount-bench-${name}.csv`;

/**
 * The plotted numbers as a file, always in sight, and as a table behind a disclosure. `rows` describes the view on the
 * screen and runs only on a click or when the table opens.
 */
export function PlotData({ name, head, rows }: { name: string; head: readonly string[]; rows: () => (string | number)[][] }) {
  const [open, setOpen] = useState(false);
  const all = open ? rows() : [];
  const save = () => {
    const href = URL.createObjectURL(new Blob([toCsv(head, rows())], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href, download: csvName(name) }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return (
    <div class="ch-data-wrap">
      <details class="ch-data" onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Plotted data</summary>
        {open && (
          <div class="ch-table" tabIndex={0} role="region" aria-label="Plotted data">
            <table class="hb-mini">
              <thead>
                <tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr>
              </thead>
              <tbody>
                {all.map((row, i) => (
                  <tr key={i}>{row.map((cell, k) => <td key={k}>{typeof cell === "number" ? cell.toLocaleString("en-US") : cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
      {/* Beside the summary, outside the disclosure, so the file is one click away under every figure. */}
      <button type="button" class="ch-csv" onClick={save} title={csvName(name)}>
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M8 2.500v7.500M4.800 7 8 10.200 11.200 7M3 13h10" />
        </svg>
        Download CSV
      </button>
    </div>
  );
}

export function Waiting({ failed, retry }: { failed: boolean; retry: () => void }) {
  return (
    <p class="ch-wait" role={failed ? "alert" : undefined}>
      {failed ? (
        <>
          The daily scores did not load.{" "}
          <button type="button" class="hb-link" onClick={retry}>
            Try again
          </button>
        </>
      ) : (
        "Loading the daily scores"
      )}
    </p>
  );
}

export const linePath = (points: readonly (readonly [number, number])[]) =>
  points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** Opens the 3D city of a run in ERiDU Explorer. `/research` is the editorial page and reads no run. */
export const researchHref = (run: BenchRun, lens = "score", day = run.days) =>
  `${screenHref("explore")}?run=${run.id}&day=${day}&lens=${lens}`;
