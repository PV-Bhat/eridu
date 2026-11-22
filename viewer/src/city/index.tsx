// The City view (docs/viewer-design.md, sections C and F). It draws exported facts only: the day's snapshot, its
// events and its phase state. Positions are decoration (decision E2) and come from `layout.ts`.

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ObserverEvent } from "../events.gen";
import type { Run } from "../load";
import type { Snapshot } from "../types";
import "./city.css";
import { dayFlows, FLOW_KINDS } from "./flows";
import { cityFrame } from "./frame";
import { bounds, emptyLayout, extendLayout, type CityLayout } from "./layout";
import { css, FAMILY_COLOR, FAMILY_LABEL, ITEM_COLOR, type Family } from "./looks";
import { CityScene, type ZoomMode } from "./scene";

const SECONDS_PER_PHASE = 2.5;
const STEP = 1 / 60; // the playback clock moves in fixed steps, so a state is a function of the cursor only

type CityDay =
  | { status: "loading"; day: number }
  | { status: "missing"; day: number; message: string }
  | { status: "ok"; day: number; snapshot: Snapshot; events: ObserverEvent[]; layout: CityLayout; notes: string[] };

const dayFile = (kind: "snapshots" | "events", day: number) =>
  `observer/${kind}/day-${String(day).padStart(3, "0")}.${kind === "events" ? "jsonl" : "json"}`;

// Layouts by run and day. The layout of a day is the layout of the day before, extended.
const layouts = new WeakMap<Run, Map<number, CityLayout>>();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

async function loadDay(run: Run, day: number): Promise<CityDay> {
  const seats = run.manifest.seats;
  if (!Array.isArray(seats) || !seats.length) {
    return { status: "missing", day, message: "The run manifest lists no seats, so there are no districts to draw." };
  }
  let snapshot: Snapshot;
  try {
    snapshot = await run.snapshot(day);
  } catch {
    return { status: "missing", day, message: `The snapshot of day ${day} could not be read (${dayFile("snapshots", day)}), so the city of this day cannot be drawn.` };
  }
  if (!isRecord(snapshot) || !isRecord(snapshot.buildings) || !isRecord(snapshot.seats) || !isRecord(snapshot.orders)) {
    return { status: "missing", day, message: `The snapshot of day ${day} is incomplete (it needs seats, buildings and orders), so the city of this day cannot be drawn.` };
  }
  const notes: string[] = [];
  const cache = layouts.get(run) ?? layouts.set(run, new Map()).get(run)!;
  let from = day;
  while (from >= 0 && !cache.has(from)) from--;
  let layout = from >= 0 ? cache.get(from)! : emptyLayout(seats);
  const gaps: number[] = [];
  for (let d = from + 1; d <= day; d++) {
    try {
      const s = d === day ? snapshot : await run.snapshot(d);
      layout = extendLayout(layout, Object.values(s.buildings));
      if (!gaps.length) cache.set(d, layout);
    } catch {
      gaps.push(d);
    }
  }
  if (gaps.length) {
    notes.push(`The snapshots of day ${gaps.join(", ")} could not be read. Plots are assigned from the days that could, so a building may stand on a different plot than in a complete export.`);
  }
  let events: ObserverEvent[] = [];
  if (day >= 1) {
    events = (await run.dayEvents(day)).filter((e) => e.day === day);
    if (run.missing.includes(dayFile("events", day))) {
      notes.push(`The events of day ${day} could not be read (${dayFile("events", day)}): no flows and no construction steps are shown.`);
    }
    if (!snapshot.phases) notes.push("This snapshot has no phase state: the district totals are the day's close in every phase.");
  }
  return { status: "ok", day, snapshot, events, layout, notes };
}

function useCityDay(run: Run, day: number): CityDay {
  const [state, setState] = useState<CityDay>({ status: "loading", day });
  useEffect(() => {
    let live = true;
    setState({ status: "loading", day });
    loadDay(run, day).then((s) => { if (live) setState(s); },
      (err: unknown) => { if (live) setState({ status: "missing", day, message: `Day ${day} could not be loaded: ${String(err)}` }); });
    return () => { live = false; };
  }, [run, day]);
  return state;
}

const list = (counts: Record<string, number>) =>
  Object.entries(counts).sort().map(([k, v]) => `${k.replace("_", " ")} ${v}`).join(", ");

export function CityView({ run, day }: { run: Run; day: number }) {
  const m = run.manifest;
  const phases = useMemo(() => (Array.isArray(m.phases) ? m.phases : []), [m]);
  const [follow, setFollow] = useState(true);
  const [ownDay, setOwnDay] = useState(day);
  const shown = follow ? day : ownDay;
  const [clock, setClock] = useState(0);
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
  const ok = data.status === "ok" ? data : null;
  const frame = useMemo(() => ok && cityFrame({ layout: ok.layout, snapshot: ok.snapshot, events: ok.events, phases, phase }),
    [ok, phases, phase]);
  // Flows end on the buildings as they stand at the day's close, when every building of the day is in place.
  const flows = useMemo(() => {
    if (!ok) return null;
    const close = cityFrame({ layout: ok.layout, snapshot: ok.snapshot, events: ok.events, phases, phase: Math.max(0, phases.length - 1) });
    return dayFlows(ok.events, phases, close);
  }, [ok, phases]);

  useEffect(() => {
    if (!host.current) return;
    try {
      scene.current = new CityScene(host.current, { onError: setSceneNote, onMode: setMode });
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
    if (!scene.current || !frame || !ok) return;
    const b = bounds(ok.layout);
    const key = `${m.run_id}:${b.minX},${b.maxX},${b.minZ},${b.maxZ}`;
    scene.current.setFrame(frame, b, key !== lastBounds.current);
    lastBounds.current = key;
  }, [frame]);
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
      <h2>City · day {shown}{shown >= 1 && phases.length > 0 ? ` · ${phases[phase]}` : ""}</h2>
      <div class="city-controls">
        <button type="button" onClick={toggle} disabled={!canPlay} aria-pressed={playing}>{playing ? "Pause" : "Play phases"}</button>
        <label class="city-scrub">
          <span>Phase</span>
          <input type="range" min={0} max={Math.max(1, phases.length)} step={0.01} value={clock} disabled={!canPlay}
            aria-valuetext={phases[phase] ?? "none"}
            onInput={(e) => { setPlaying(false); setClock(Number((e.target as HTMLInputElement).value)); }} />
        </label>
        <span class="city-phases" aria-hidden="true">
          {phases.map((p, i) => (
            <button type="button" class={i === phase && canPlay ? "on" : ""} disabled={!canPlay} tabIndex={-1}
              onClick={() => { setPlaying(false); setClock(i); }}>{p}</button>
          ))}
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
          <div class="city-badge">{mode === "far" ? "Zoomed out: districts as blocks. Zoom in for the buildings."
            : "Drag to pan, scroll to zoom."}</div>
        )}
      </div>
      {ok && frame && (
        <p class="muted city-facts" data-city-day={shown}>
          {frame.counts.buildings} buildings drawn
          {frame.counts.constructing > 0 && `, ${frame.counts.constructing} under construction`}
          {frame.counts.hidden > 0 && `, ${frame.counts.hidden} not placed yet in this phase`}.{" "}
          {shown < 1 ? "Day 0 is the start: it has no phases and no flows."
            : flows && drawnTotal + Object.keys(flows.notAnimated).length === 0 ? "This day has no resource flows in the export."
            : flows && <>Flows animated: {list(flows.drawn) || "none"}. Not animated: {list(flows.notAnimated) || "none"}.</>}
        </p>
      )}
      <Legend />
      <p class="muted">The game has no space: where a district or a building stands is decoration, set by seat order and
        build order. Roads, cars and plaza furniture are decoration too. A building keeps its plot for the whole run.</p>
      <p class="muted">Models: KayKit City Builder Bits by Kay Lousberg (CC0)</p>
    </section>
  );
}

function Legend() {
  const families = (Object.keys(FAMILY_COLOR) as Family[]).filter((f) => f !== "housing");
  return (
    <div class="city-legend" aria-label="Legend">
      <div>
        <h3>Goods (flow particles)</h3>
        <ul>{Object.entries(ITEM_COLOR).map(([item, c]) => <li><i class="dot" style={`background:${css(c)}`} />{item}</li>)}</ul>
      </div>
      <div>
        <h3>Flow motion</h3>
        <ul class="col">{FLOW_KINDS.map((k) => <li>{k.label}</li>)}</ul>
      </div>
      <div>
        <h3>Buildings</h3>
        <ul class="col">
          <li><i class="sq" style="background:#d9d4c8" />houses (pack colours), taller by level</li>
          {families.map((f) => <li><i class="sq" style={`background:${css(FAMILY_COLOR[f])}`} />{FAMILY_LABEL[f]}</li>)}
          <li>shops with awnings process; planted or stacked lots extract (three pieces per level)</li>
          <li><i class="sq ghost" />translucent with an orange frame: being built; orange frame alone: being upgraded</li>
          <li><i class="sq" style="background:#8d8d8d" />greyed: a house at active level 0, or a building with no workers</li>
          <li><i class="dot" style="background:#fff6d8" />pale dots over a building: its workers</li>
          <li><i class="sq" style="background:#ffd66b" />crates on the plaza: commissions (gold open, green settled, grey expired)</li>
        </ul>
      </div>
    </div>
  );
}
