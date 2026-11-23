// The City view (docs/viewer-design.md, sections C and F). It draws exported facts only: the previous day's
// snapshot, this day's events and this day's snapshot. Positions are decoration (decision E2) and come from
// `layout.ts`.

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ObserverEvent } from "../events.gen";
import type { Run } from "../load";
import type { Snapshot } from "../types";
import "./city.css";
import { appliedAt, dayFlows, endClock, FLOW_KINDS, particleSize, phaseClock } from "./flows";
import { BLOCK_PER_WORKER, cityAnchors, cityFrame, STARVED, staticFrame, viewBounds } from "./frame";
import { emptyLayout, extendLayout, type CityLayout } from "./layout";
import { css, FAMILY_COLOR, FAMILY_LABEL, ITEM_COLOR, type Family } from "./looks";
import { CityScene, type ZoomMode } from "./scene";
import { dayState, visitsIn, type Visit } from "./state";

const SECONDS_PER_PHASE = 2.5;
const STEP = 1 / 60; // the playback clock moves in fixed steps, so a state is a function of the cursor only

type CityDay =
  | { status: "loading"; day: number }
  | { status: "missing"; day: number; message: string }
  | { status: "ok"; day: number; snapshot: Snapshot; prev: Snapshot | null; events: ObserverEvent[];
      eventsBefore?: ObserverEvent[]; visits: Visit[]; layout: CityLayout; notes: string[] };
type OkDay = Extract<CityDay, { status: "ok" }>;

const dayFile = (kind: "snapshots" | "events", day: number) =>
  `observer/${kind}/day-${String(day).padStart(3, "0")}.${kind === "events" ? "jsonl" : "json"}`;

// Per run: the layout of each day (the layout of the day before, extended).
const layouts = new WeakMap<Run, Map<number, CityLayout>>();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const usable = (s: unknown): s is Snapshot => isRecord(s) && isRecord(s.buildings) && isRecord(s.seats) && isRecord(s.orders);

async function loadDay(run: Run, day: number): Promise<CityDay> {
  const seats = run.manifest.seats;
  if (!Array.isArray(seats) || !seats.length) {
    return { status: "missing", day, message: "The run manifest lists no seats, so there are no districts to draw." };
  }
  const cache = layouts.get(run) ?? layouts.set(run, new Map()).get(run)!;
  let from = day;
  while (from >= 0 && !cache.has(from)) from--;
  // Every file the day needs is asked for at once: this day's snapshot, the one before it, the snapshots of the
  // days whose layout is not folded yet, and the events of this day and the day before.
  const asked = new Map<number, Promise<Snapshot | null>>();
  const get = (d: number) => asked.get(d) ?? asked.set(d, run.snapshot(d).then((s) => (usable(s) ? s : null), () => null)).get(d)!;
  for (let d = from + 1; d <= day; d++) void get(d);
  const [snapshot, prev, events, eventsBefore] = await Promise.all([get(day), day ? get(day - 1) : null,
    day ? run.dayEvents(day) : [], day > 1 ? run.dayEvents(day - 1) : undefined]);
  if (!snapshot) {
    return { status: "missing", day, message: `The snapshot of day ${day} could not be read or is incomplete (${dayFile("snapshots", day)}; it needs seats, buildings and orders), so the city of this day cannot be drawn.` };
  }
  const notes: string[] = [];
  let layout = from >= 0 ? cache.get(from)! : emptyLayout(seats);
  const gaps: number[] = [];
  for (let d = from + 1; d <= day; d++) {
    const s = await get(d);
    if (!s) gaps.push(d);
    else {
      layout = extendLayout(layout, Object.values(s.buildings));
      if (!gaps.length) cache.set(d, layout);
    }
  }
  if (gaps.length) {
    notes.push(`The snapshots of day ${gaps.join(", ")} could not be read. Plots are assigned from the days that could, so a building may stand on a different plot than in a complete export.`);
  }
  if (day >= 1) {
    if (run.missing.includes(dayFile("events", day))) {
      notes.push(`The events of day ${day} could not be read (${dayFile("events", day)}): no flows are shown, and the city does not change through the day.`);
    }
    if (!prev) notes.push(`The snapshot of day ${day - 1} could not be read: the city shows this day's close in every phase.`);
    if (!snapshot.phases) notes.push("This snapshot has no phase state: after the first phase, the district totals are the day's close.");
  }
  // Exports from before draft 3 have no `traders` in their snapshots: the visits come from the earlier events.
  let visits: Visit[] = [];
  if (day > 1 && !(prev ?? snapshot).traders) {
    const earlier = await Promise.all(Array.from({ length: day - 1 }, (_, i) => run.dayEvents(i + 1)));
    visits = earlier.flatMap(visitsIn);
  }
  return { status: "ok", day, snapshot, prev, events: events.filter((e) => e.day === day), eventsBefore, visits, layout, notes };
}

function useCityDay(run: Run, day: number): CityDay {
  const [state, setState] = useState<CityDay>({ status: "loading", day });
  useEffect(() => {
    let live = true;
    setState({ status: "loading", day });
    loadDay(run, day).then((s) => { if (live) setState(s); }, (err: unknown) => { if (live) setState({ status: "missing", day, message: `Day ${day} could not be loaded: ${String(err)}` }); });
    return () => { live = false; };
  }, [run, day]);
  return state;
}

/** The city after the first `applied` phases of the day. Without a phase table it is the day's close. */
const stateAt = (d: OkDay, phases: readonly string[], applied: number) => dayState({ day: d.day, prev: phases.length ? d.prev : null,
  snapshot: d.snapshot, events: d.events, eventsBefore: d.eventsBefore, visits: d.visits, phases, applied });

const list = (counts: Record<string, number>) =>
  Object.entries(counts).sort().map(([k, v]) => `${k.replace("_", " ")} ${v}`).join(", ");

export function CityView({ run, day }: { run: Run; day: number }) {
  const m = run.manifest;
  const phases = useMemo(() => (Array.isArray(m.phases) ? m.phases : []), [m]);
  const [follow, setFollow] = useState(true);
  const [ownDay, setOwnDay] = useState(day);
  const shown = follow ? day : ownDay;
  const [clock, setClock] = useState(endClock(phases.length));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [glError, setGlError] = useState<string | null>(null);
  const [sceneNote, setSceneNote] = useState<string | null>(null);
  const [mode, setMode] = useState<ZoomMode>("near");
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<CityScene | null>(null);
  const lastBounds = useRef("");
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const data = useCityDay(run, shown);

  const phase = Math.max(0, Math.min(phases.length - 1, Math.floor(clock)));
  // The city shows a phase's results once its flows have landed, late in the phase. Before that it shows the state
  // the phase started from.
  const applied = appliedAt(clock, phases.length);
  const ended = clock >= phases.length;
  // A day opened while paused shows its close, like every other view of that day.
  useEffect(() => { if (!playing) setClock(endClock(phases.length)); }, [run, shown]);
  const ok = data.status === "ok" ? data : null;
  const layout = ok?.layout;
  const fixed = useMemo(() => layout && staticFrame(layout), [layout]);
  const anchors = useMemo(() => ok && cityAnchors(ok.layout, stateAt(ok, phases, 0), stateAt(ok, phases, phases.length)), [ok, phases]);
  const frame = useMemo(() => ok && anchors && cityFrame({ layout: ok.layout, anchors, state: stateAt(ok, phases, applied) }),
    [ok, anchors, phases, applied]);
  const flows = useMemo(() => ok && anchors && dayFlows(ok.events, phases, anchors, m.reference_prices), [ok, anchors, phases, m]);

  useEffect(() => {
    if (!host.current) return;
    try {
      scene.current = new CityScene(host.current, { onError: setSceneNote, onMode: setMode });
      if (import.meta.env.DEV) (window as unknown as { cityScene?: CityScene }).cityScene = scene.current; // for performance checks
    } catch (err) {
      setGlError(`WebGL is not available in this browser, so the city cannot be drawn. (${String(err instanceof Error ? err.message : err)})`);
      return;
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    if (!scene.current || !fixed || !layout) return;
    const b = viewBounds(layout);
    const key = `${m.run_id}:${b.minX},${b.maxX},${b.minZ},${b.maxZ}`;
    scene.current.setStatic(fixed, b, key !== lastBounds.current);
    lastBounds.current = key;
  }, [fixed]);
  useEffect(() => { if (frame) scene.current?.setFrame(frame); }, [frame]);
  useEffect(() => { scene.current?.setFlows(flows); }, [flows]);
  useEffect(() => { scene.current?.setClock(clock, phases.length); }, [clock, phases]);

  const canPlay = !!ok && shown >= 1 && phases.length > 0;
  useEffect(() => {
    if (!playing) return;
    if (!canPlay) {
      setPlaying(false);
      return;
    }
    let raf = 0, last = performance.now(), owed = 0;
    const tick = (now: number) => {
      owed = Math.min(owed + (now - last) / 1000, 5 * STEP);
      last = now;
      const steps = Math.floor(owed / STEP);
      owed -= steps * STEP;
      if (steps) {
        const next = Math.round((clockRef.current + (steps * STEP * speed) / SECONDS_PER_PHASE) * 1e6) / 1e6;
        clockRef.current = Math.min(next, phases.length);
        if (next < phases.length) setClock(next);
        else {
          setClock(phases.length);
          setPlaying(false);
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, canPlay, phases]);

  const toggle = () => {
    if (!playing && clock >= phases.length) setClock(0);
    setPlaying(!playing);
  };
  const notes = [...(ok?.notes ?? []), ...(frame?.warnings ?? [])];
  if (flows?.unplaced) notes.push(`${flows.unplaced} flows of this day name a building, seat or phase that is not in the export's layout and are not drawn.`);
  if (sceneNote) notes.push(sceneNote);
  if (!phases.length) notes.push("The run manifest has no phase table: phases cannot be played.");
  const drawnTotal = flows ? Object.values(flows.drawn).reduce((a, b) => a + b, 0) : 0;

  return (
    <section class="city">
      <h2>City · day {shown}{shown >= 1 && phases.length > 0 ? ` · ${ended ? "end of day" : phases[phase]}` : ""}</h2>
      <div class="city-controls">
        <button type="button" onClick={toggle} disabled={!canPlay} aria-pressed={playing}>{playing ? "Pause" : "Play phases"}</button>
        <label class="city-scrub">
          <span>Phase</span>
          <input type="range" min={0} max={Math.max(1, phases.length)} step={0.01} value={clock} disabled={!canPlay}
            aria-valuetext={ended ? "end of day" : phases[phase] ?? "none"}
            onInput={(e) => { setPlaying(false); setClock(Number((e.target as HTMLInputElement).value)); }} />
        </label>
        <span class="city-phases" aria-hidden="true">
          {phases.map((p, i) => (
            <button type="button" class={i === phase && !ended && canPlay ? "on" : ""} disabled={!canPlay} tabIndex={-1}
              title={`Early in ${p}: its flows in flight, the city as ${p} found it`}
              onClick={() => { setPlaying(false); setClock(phaseClock(i)); }}>{p}</button>
          ))}
          <button type="button" class={ended && canPlay ? "on" : ""} disabled={!canPlay} tabIndex={-1} title="The day's close"
            onClick={() => { setPlaying(false); setClock(endClock(phases.length)); }}>end</button>
        </span>
        <label>Speed{" "}
          <select value={speed} onChange={(e) => setSpeed(Number((e.target as HTMLSelectElement).value))}>
            {[0.5, 1, 2, 4].map((s) => <option value={s}>{s}×</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={follow}
          onChange={(e) => { setOwnDay(shown); setFollow((e.target as HTMLInputElement).checked); }} /> Follow day</label>
        {!follow && (
          <label>City day{" "}
            <input type="number" min={0} max={m.committed_days} value={ownDay} style="width: 5em"
              onInput={(e) => {
                const v = Math.round(Number((e.target as HTMLInputElement).value));
                if (Number.isFinite(v)) setOwnDay(Math.max(0, Math.min(m.committed_days, v)));
              }} />
            <span class="muted"> (the app's cursor is on day {day})</span>
          </label>
        )}
        <button type="button" onClick={() => scene.current?.resetView()} disabled={!!glError}>Reset view</button>
      </div>
      {notes.map((n) => <p class="city-note" role="status">{n}</p>)}
      <div class="city-stage">
        <div class="city-host" ref={host} />
        {glError && <div class="city-message" role="alert">{glError}</div>}
        {!glError && data.status === "missing" && <div class="city-message" role="alert">{data.message}</div>}
        {!glError && data.status === "loading" && <div class="city-badge" role="status">Loading day {data.day}…</div>}
        {!glError && ok && (
          <div class="city-badge">{mode === "far"
            ? "Zoomed out: districts as blocks, flows as ribbons. Point at a district for its totals. Zoom in for the buildings."
            : "Drag to pan, scroll to zoom. Point at a commission, or click it, for its label."}</div>
        )}
      </div>
      {ok && frame && (
        <p class="muted city-facts" data-city-day={shown} data-city-applied={applied}>
          {frame.counts.buildings} buildings drawn
          {frame.counts.constructing > 0 && `, ${frame.counts.constructing} under construction`}
          {frame.counts.idle > 0 && `, ${frame.counts.idle} idle`}
          {frame.counts.starved > 0 && `, ${frame.counts.starved} starved`}.{" "}
          {shown >= 1 && phases.length > 0
            && (ended ? `The city is as day ${shown} closed. `
              : `${applied > phase ? "End" : "Start"} of ${phases[phase]}: the city is as ${applied === 0 ? `day ${shown - 1} closed` : `it was after ${phases[applied - 1]}`}. `)}
          {shown < 1 ? "Day 0 is the start: it has no phases and no flows."
            : flows && drawnTotal + Object.keys(flows.notAnimated).length === 0 ? "This day has no resource flows in the export."
            : flows && <>Flows animated: {list(flows.drawn) || "none"}. Not animated: {list(flows.notAnimated) || "none"}.
              {flows.ribbonMax > 0 && ` The widest ribbon of the day is worth ${flows.ribbonMax} at reference prices.`}</>}
        </p>
      )}
      <Legend />
      <p class="muted">The game has no space: where a district, a building or the trader's gate stands is decoration, set by
        seat order and build order. Roads, cars and plaza furniture are decoration too. A building keeps its plot for the
        whole run.</p>
      <p class="muted">Models: KayKit City Builder Bits by Kay Lousberg (CC0)</p>
    </section>
  );
}

function Legend() {
  const families = (Object.keys(FAMILY_COLOR) as Family[]).filter((f) => f !== "housing");
  return (
    <div class="city-legend" aria-label="Legend">
      <div>
        <h3>Goods (colour of dots and ribbons)</h3>
        <ul>{Object.entries(ITEM_COLOR).map(([item, c]) => <li><i class="dot" style={`background:${css(c)}`} />{item}</li>)}</ul>
        <h3>Quantity (size of a dot)</h3>
        <ul>
          {[1, 10, 100, 1000].map((q) => <li><i class="dot" style={`width:${7 * particleSize(q)}px;height:${7 * particleSize(q)}px`} />{q}</li>)}
          <li>one dot per flow; it grows by half a dot for each tenfold, with no upper limit</li>
        </ul>
      </div>
      <div>
        <h3>Flow motion (zoomed in)</h3>
        <ul class="col">
          {FLOW_KINDS.map((k) => <li><i class={k.kind === "auto_gift" ? "dot diamond" : "dot"} />{k.label}</li>)}
        </ul>
        <h3>Zoomed out</h3>
        <ul class="col">
          <li>block height: the district's workers ({BLOCK_PER_WORKER * 10} units per 10 workers)</li>
          <li>block colour: the seat's colour, greyer the more of its buildings are idle or starved</li>
          <li>ribbon: all goods one place sent another in the phase; wide at the sender, a point at the receiver; its width
            grows with the square root of its value at reference prices</li>
        </ul>
      </div>
      <div>
        <h3>Buildings</h3>
        <ul class="col">
          <li><i class="sq" style="background:#d9d4c8" />houses (pack colours), taller by level</li>
          {families.map((f) => <li><i class="sq" style={`background:${css(FAMILY_COLOR[f])}`} />{FAMILY_LABEL[f]}</li>)}
          <li>shops with awnings process; planted or stacked lots extract (three pieces per level)</li>
          <li><i class="sq ghost" />translucent with an orange frame: being built; orange frame alone: being upgraded</li>
          <li><i class="sq" style="background:#8d8d8d" />greyed: a house at active level 0, or a building with no workers</li>
          <li><i class="sq" style={`background:${css(STARVED)}`} />red: starved, it had workers but made nothing in its last
            production phase</li>
          <li><i class="dot" style="background:#fff6d8" />pale dots over a building: its workers</li>
          <li><i class="sq" style="background:#ffd66b" />crates on the plaza: commissions (gold open, green settled, grey expired)</li>
          <li>wagon at the gate: a trader visit (translucent: announced, not open yet)</li>
        </ul>
      </div>
    </div>
  );
}
