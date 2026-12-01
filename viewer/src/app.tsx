import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { CityView, ClockBus } from "./city";
import { endClock, phaseClock } from "./city/flows";
import { ComputeView } from "./compute";
import { health, type Health, type Status } from "./health";
import { naturalCompare, registerRun, type FetchText, type Run } from "./load";
import { agentName } from "./names";
import { NetworkView } from "./network";
import { LiveNetwork } from "./network/live";
import { ProgramsView } from "./programs";
import { SplitView } from "./split";
import { loadAll, story, type Line, type RunData } from "./story";
import { Talk } from "./talk";
import { CommunicationView, EconomyView, HealthView, InspectorView } from "./views";

const LENSES = ["City", "Network", "Split", "Advanced"] as const;
type Lens = (typeof LENSES)[number];
const ADVANCED = ["Network detail", "City detail", "Programs", "Audit", "Economy", "Communication", "Compute", "Agents"] as const;
type Advanced = (typeof ADVANCED)[number];
const DAY_SECONDS = 1.6;
export const SPEEDS = [0.5, 1, 2, 4, 10, 25];

/** One openable run, from the dev server's /runs.json (newest first, a run in progress first). */
export interface RunEntry { base: string; name: string; live: boolean; status: string; committed_days: number; days: number }

/** Filter out blank/invalid run entries and sort cleanly (live runs first, then natural numeric order). */
export function validSortedRuns(runs: readonly RunEntry[] | undefined): RunEntry[] {
  if (!Array.isArray(runs)) return [];
  return runs
    .filter((r): r is RunEntry => !!r && typeof r.base === "string" && r.base.trim().length > 0 && typeof r.name === "string" && r.name.trim().length > 0)
    .sort((a, b) => {
      const aLive = a.live || a.status === "in progress" ? 0 : 1;
      const bLive = b.live || b.status === "in progress" ? 0 : 1;
      return aLive - bLive || naturalCompare(a.name, b.name);
    });
}

export function App({ run, fetchText, runs, base }: { run: Run; fetchText: FetchText; runs?: RunEntry[]; base?: string }) {
  const m = run.manifest;
  const phases = Array.isArray(m.phases) ? m.phases : [];
  const end = endClock(phases.length);
  const last = m.committed_days;
  const [h, setH] = useState<Health | null>(null);
  const [data, setData] = useState<RunData | null>(null);
  const [lens, setLens] = useState<Lens>("City");
  const [adv, setAdv] = useState<Advanced>("Network detail");
  const [inspectSeat, setInspectSeat] = useState<string | null>(null);
  const [day, setDay] = useState(last);
  const [clock, setClock] = useState(end);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [cinema, setCinema] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const cleanRuns = useMemo(() => validSortedRuns(runs), [runs]);
  const clockBus = useMemo(() => new ClockBus(), []);

  useEffect(() => { if (base) registerRun(base, run); }, [base, run]);
  useEffect(() => { health(run).then(setH); }, [run]);
  const seen = useRef(last);
  useEffect(() => {
    const before = seen.current;
    seen.current = last;
    if (last > before && day === before && !playing) { setDay(before + 1); setClock(0); setPlaying(true); }
  }, [last]);
  useEffect(() => { loadAll(run).then(setData, () => undefined); }, [run]);

  const city = lens === "City" || lens === "Split" || (lens === "Advanced" && adv === "City detail");
  useEffect(() => {
    if (!playing || city) return;
    const t = setInterval(() => setDay((d) => {
      if (d >= last) { setPlaying(false); return d; }
      return d + 1;
    }), (DAY_SECONDS * 1000) / speed);
    return () => clearInterval(t);
  }, [playing, city, speed, last]);
  const dayDone = () => {
    if (day >= last) { setPlaying(false); return; }
    const nextDay = day + 1;
    clockBus.emit(nextDay, 0, phases.length);
    setDay(nextDay);
    setClock(0);
  };
  const play = () => {
    if (playing) {
      setPlaying(false);
      // Sync React clock state to exact imperative 60Hz frame when pausing mid-throttle.
      if (city && clockBus.liveDay === day) setClock(clockBus.liveClock);
      return;
    }
    if (!city) setClock(end);
    if (day >= last && (!city || clock >= end)) {
      const d0 = Math.min(1, last);
      clockBus.emit(d0, 0, phases.length);
      setDay(d0);
      setClock(0);
    } else if (clock >= end) {
      clockBus.emit(day, 0, phases.length);
      setClock(0);
    }
    setPlaying(true);
  };
  const pick = (d: number) => {
    setPlaying(false);
    clockBus.emit(d, end, phases.length);
    setDay(d);
    setClock(end);
  };
  const pickPhase = (i: number | null) => {
    setPlaying(false);
    const next = i === null ? end : phaseClock(i);
    clockBus.emit(day, next, phases.length);
    setClock(next);
  };
  const scrub = (d: number, c: number) => {
    setPlaying(false);
    const next = d < 1 ? end : c;
    clockBus.emit(d, next, phases.length);
    setDay(d);
    setClock(next);
  };
  const cycleSpeed = () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : document.body;
      if (t.closest("input, select, textarea, .spine")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === " " && !t.closest("button, [role=button]")) { e.preventDefault(); play(); }
      else if (e.key === "ArrowRight") pick(Math.min(last, day + 1));
      else if (e.key === "ArrowLeft") pick(Math.max(0, day - 1));
      else if (e.key === "c" || e.key === "C") { e.preventDefault(); setCinema((v) => !v); }
      else if (e.key === "1") { setCinema(false); setLens("City"); }
      else if (e.key === "2") { setCinema(false); setLens("Network"); }
      else if (e.key === "3") { setCinema(false); setLens("Split"); }
      else if (e.key === "4") { setCinema(false); setLens("Advanced"); }
      else if (e.key === "?") { e.preventDefault(); setHelpOpen((v) => !v); }
      else if (e.key === "Escape" && helpOpen) setHelpOpen(false);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const dayWealth = useMemo(() => run.summary.find((s) => s.day === day)?.wealth, [run.summary, day]);
  const storyLines = useMemo(() => (data ? story(data, day) : []), [data, day]);

  return (
    <div class={`shell${cinema ? " cinema" : ""}`}>
      {!cinema && (
        <header class="top">
          <div class="brand">
            <h1>Eridu</h1>
            {cleanRuns.length > 1 ? (
              <select class="run" aria-label="Run" value={base}
                onChange={(e) => { location.search = `?run=${(e.currentTarget as HTMLSelectElement).value}`; }}>
                {base && !cleanRuns.some((r) => r.base === base) && <option value={base}>{m.run_id}</option>}
                {cleanRuns.map((r) => (
                  <option value={r.base}>
                    {r.name} · {r.status === "in progress" ? `live, day ${r.committed_days} of ${r.days}` : `${r.days} days`}
                  </option>
                ))}
              </select>
            ) : <span class="run">{m.run_id} · {m.n} agents{m.status !== "complete" ? ` · ${m.status}` : ""}</span>}
          </div>
          <div class="lens" role="tablist" aria-label="View">
            {LENSES.map((l, idx) => (
              <button role="tab" aria-selected={lens === l} class={l === "Advanced" ? "adv" : ""} title={`${l} (${idx + 1})`}
                onClick={() => setLens(l)}>{l}</button>
            ))}
          </div>
          <div class="tools">
            <a class="proto-pill" href="/?prototype=1" title="Open Project Eridu Research Observatory Prototype">Observatory Prototype</a>
            <button type="button" class="help-btn" aria-expanded={helpOpen} onClick={() => setHelpOpen((v) => !v)} title="Keyboard shortcuts (?)">?</button>
            <button type="button" class="cinema-btn" aria-pressed={cinema} onClick={() => setCinema(true)} title="Cinema / Time-lapse mode (C)">
              Cinema
            </button>
            <AuditMark h={h} onOpen={() => { setLens("Advanced"); setAdv("Audit"); }} />
          </div>
        </header>
      )}
      {run.breaks.length > 0 && (
        <div class="banner" role="alert">
          {run.breaks.length} events break the contract and are not shown. First: {run.breaks[0]!.file} line{" "}
          {run.breaks[0]!.line}: {run.breaks[0]!.problems.join("; ")}
        </div>
      )}
      {m.status === "stopped" && <div class="banner" role="alert">The run stopped: {m.stop_reason}</div>}

      {lens === "Advanced" && !cinema ? (
        <main class="advanced">
          <nav class="adv-tabs" role="tablist">
            {ADVANCED.map((a) => <button role="tab" aria-selected={adv === a} onClick={() => setAdv(a)}>{a}</button>)}
          </nav>
          {adv === "City detail" ? (
            <div class="stage adv-stage">
              <CityView run={run} data={data} day={day} clock={clock} setClock={setClock} playing={playing} speed={speed}
                onDayDone={dayDone} clockBus={clockBus} advanced />
            </div>
          ) : (
            <div class="adv-body">
              {adv === "Network detail" && <NetworkView run={run} day={day} onDay={pick} />}
              {adv === "Programs" && <ProgramsView run={run} day={day} onDay={pick} />}
              {adv === "Audit" && <HealthView run={run} h={h} />}
              {adv === "Economy" && <EconomyView run={run} day={day} />}
              {adv === "Communication" && <CommunicationView run={run} day={day} />}
              {adv === "Compute" && (
                <ComputeView run={run} day={day} onDay={pick}
                  onInspect={(seat, d) => { pick(d); setInspectSeat(seat); setAdv("Agents"); }} />
              )}
              {adv === "Agents" && <InspectorView run={run} day={day} fetchText={fetchText} initialSeat={inspectSeat} />}
            </div>
          )}
        </main>
      ) : lens === "Split" ? (
        <main class="stage">
          <SplitView run={run} data={data} runs={cleanRuns} base={base} day={day} clock={clock} setClock={setClock}
            playing={playing} speed={speed} onDayDone={dayDone} clockBus={clockBus} />
        </main>
      ) : (
        <main class="stage">
          {(lens === "City" || (lens === "Advanced" && cinema)) && (
            <CityView run={run} data={data} day={day} clock={clock} setClock={setClock} playing={playing}
              speed={speed} onDayDone={dayDone} clockBus={clockBus} />
          )}
          {lens === "Network" && <LiveNetwork run={run} data={data} day={day} />}
          {!cinema && data && <Story lines={storyLines} />}
          {!cinema && data && <Talk data={data} day={day} />}
        </main>
      )}

      {helpOpen && (
        <div class="shortcut-popover" role="dialog" aria-label="Keyboard shortcuts">
          <header>
            <h3>Keyboard Shortcuts</h3>
            <button type="button" class="icon-btn close" aria-label="Close" onClick={() => setHelpOpen(false)}>×</button>
          </header>
          <dl>
            <dt><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></dt><dd>Switch City / Network / Split / Advanced</dd>
            <dt><kbd>Space</kbd></dt><dd>Play / Pause playback</dd>
            <dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Previous / Next day</dd>
            <dt><kbd>C</kbd></dt><dd>Toggle Cinema / Time-lapse mode</dd>
            <dt><kbd>0</kbd> / <kbd>+</kbd> <kbd>-</kbd></dt><dd>Reset view / Zoom in City canvas</dd>
            <dt><kbd>Esc</kbd></dt><dd>Close open card or popover</dd>
            <dt><kbd>?</kbd></dt><dd>Toggle this shortcut sheet</dd>
          </dl>
        </div>
      )}

      {cinema ? (
        <div class="cinema-hud" role="region" aria-label="Cinema overlay">
          <div class="cinema-info">
            <strong class="cinema-title">Eridu</strong>
            <span class="cinema-run">{m.run_id}</span>
            <span class="cinema-sep">·</span>
            <span class="cinema-day">Day {day} / {last}</span>
            <span class="cinema-sep">·</span>
            <span class="cinema-wealth">{dayWealth === undefined ? "–" : Math.round(dayWealth).toLocaleString("en-US")} wealth</span>
            <AuditMark h={h} onOpen={() => { setCinema(false); setLens("Advanced"); setAdv("Audit"); }} />
          </div>
          <div class="cinema-controls">
            <button type="button" onClick={play} aria-label={playing ? "Pause" : "Play"}>{playing ? "Pause" : "Play"}</button>
            <button type="button" onClick={cycleSpeed} title="Playback speed">{speed}×</button>
            <button type="button" onClick={() => setCinema(false)} title="Exit Cinema mode (C)">Exit (C)</button>
          </div>
        </div>
      ) : (
        <Timeline run={run} data={data} day={day} playing={playing} city={city} clockBus={clockBus}
          onPlay={play} onDay={pick} onScrub={scrub} allPhases={phases}
          pos={(city || !playing) && day >= 1 && clock < end ? day - 1 + clock / Math.max(1, end) : day}
          glide={playing && !city ? (DAY_SECONDS * 1000) / speed : 0}
          phases={lens === "Advanced" && adv === "City detail" && day >= 1 ? phases : []} clock={clock} onPhase={pickPhase}
          speed={speed} onSpeed={cycleSpeed} />
      )}
    </div>
  );
}

function Story({ lines }: { lines: Line[] }) {
  return (
    <div class="story" aria-live="polite">
      {lines.map((l) => (
        <p class={l.tone}>{l.parts.map((p) => (typeof p === "string" ? p : <b>{agentName(p.seat)}</b>))}</p>
      ))}
    </div>
  );
}

function AuditMark({ h, onOpen }: { h: Health | null; onOpen: () => void }) {
  if (!h) return <button class="audit" onClick={onOpen}>Checking…</button>;
  const count = (s: Status) => h.items.filter((i) => i.status === s).length;
  const parts = ([["fail", "failed"], ["unproved", "unproved"], ["warn", "warning"]] as const)
    .map(([s, word]) => [s, count(s), word] as const).filter(([, n]) => n > 0);
  return (
    <button class={`audit ${parts.length ? `bad s-${parts[0]![0]}` : "good"}`} onClick={onOpen}
      title={h.items.map((i) => `${i.label}: ${i.status}. ${i.detail}`).join("\n")}>
      {parts.length ? parts.map(([s, n, word]) => <span class={`n-${s}`}>{n} {word}{n > 1 && word === "warning" ? "s" : ""}</span>)
        : "Verified"}
    </button>
  );
}

function ActionBar({ data, days, W, x, onDay }: { data: RunData; days: number; W: number; x: (d: number) => number;
  onDay: (d: number) => void }) {
  const { per, most } = useMemo(() => {
    const acts = data.summary.programs?.actions ?? {};
    const rows = Array.from({ length: days + 1 }, (_, d) => {
      let hand = 0, pol = 0, only = 0;
      for (const a of Object.values(acts)) {
        const u = a[d];
        if (!u) continue;
        hand += u.manual;
        pol += u.sharedByPolicy;
        only += u.onlyUsed + u.hallUsed;
      }
      return { hand, pol, only };
    });
    return { per: rows, most: Math.max(...rows.slice(1).map((p) => p.hand + p.pol + p.only), 0) };
  }, [data, days]);
  if (!most) return null;
  const H = 12, w = Math.max(2, (W / Math.max(1, days)) * 0.55);
  const h = (n: number) => (n / most) * H;
  return (
    <svg class="act-bar" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Actions by hand and by policies, per day">
      {per.map((p, d) => {
        if (!d || p.hand + p.pol + p.only === 0) return null;
        const x0 = x(d - 0.5) - w / 2;
        return (
          <g onClick={() => onDay(d)}>
            <title>{`day ${d}: ${p.hand} actions by hand, ${p.pol + p.only} by policies${p.only ? ` (${p.only} of them policy-only)` : ""}`}</title>
            <rect class="b-hand" x={x0} width={w} y={H - h(p.hand)} height={h(p.hand)} />
            <rect class="b-pol" x={x0} width={w} y={H - h(p.hand + p.pol)} height={h(p.pol)} />
            <rect class="b-only" x={x0} width={w} y={H - h(p.hand + p.pol + p.only)} height={h(p.only)} />
          </g>
        );
      })}
    </svg>
  );
}

interface Mark { day: number; kind: "trader" | "commission" | "failed" | "aborted"; title: string }

function Timeline({ run, data, day, pos, glide, playing, city, clockBus, onPlay, onDay, onScrub, allPhases, phases, clock, onPhase, speed, onSpeed }: {
  run: Run; data: RunData | null; day: number; pos: number; glide: number; playing: boolean; city: boolean; clockBus: ClockBus;
  onPlay: () => void; onDay: (d: number) => void;
  onScrub: (day: number, clock: number) => void; allPhases: readonly string[];
  phases: readonly string[]; clock: number; onPhase: (i: number | null) => void; speed: number; onSpeed: () => void }) {
  const m = run.manifest;
  const days = m.committed_days;
  const [traders, setTraders] = useState<Mark[]>([]);
  const [frac, setFrac] = useState(0);
  const cursorLineRef = useRef<SVGLineElement>(null);
  const dragRef = useRef<number | null>(null);
  useEffect(() => {
    setFrac(0);
    if (!glide || day >= days) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => { setFrac(Math.min(1, (now - t0) / glide)); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [glide, day, days]);
  const end = Math.max(1, allPhases.length);
  const W = 1000, H = 48, TOP = 12;
  // Imperatively move the scrubber playhead at 60fps during City/Split playback with zero Preact re-renders.
  useEffect(() => {
    if (!playing || !city || !days) return;
    return clockBus.subscribe((d, c, pLen) => {
      if (dragRef.current !== null || !cursorLineRef.current || d < 1) return;
      const t = Math.min(days, d - 1 + c / Math.max(1, pLen || end));
      const cx = ((t / days) * W).toFixed(2);
      cursorLineRef.current.setAttribute("x1", cx);
      cursorLineRef.current.setAttribute("x2", cx);
    });
  }, [playing, city, clockBus, days, end]);
  const toTime = (d: number, c: number) => (d < 1 ? 0 : d - 1 + Math.min(end, Math.max(0, c)) / end);
  const fromTime = (t: number): [number, number] => {
    const T = Math.max(0, Math.min(days, t));
    if (T <= 1e-6) return [0, end];
    const d = Math.ceil(T - 1e-9);
    const c = (T - (d - 1)) * end;
    return [d, c > end - 1e-3 ? end : c];
  };
  const phaseName = (c: number) => (c >= end ? "close of day" : allPhases[Math.min(end - 1, Math.floor(c))] ?? "");
  const [drag, setDrag] = useState<number | null>(null);
  dragRef.current = drag;
  const [hover, setHover] = useState<number | null>(null);
  const pending = useRef<number | null>(null), frame = useRef(0);
  const spine = useRef<SVGSVGElement>(null);
  const [px, setPx] = useState(600);
  useLayoutEffect(() => {
    if (!spine.current) return;
    const ro = new ResizeObserver(([e]) => e && setPx(e.contentRect.width));
    ro.observe(spine.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const timeAt = (ev: PointerEvent) => {
    const r = spine.current!.getBoundingClientRect();
    return ((ev.clientX - r.left) / Math.max(1, r.width)) * days;
  };
  const apply = (t: number) => {
    pending.current = t;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (pending.current !== null) onScrub(...fromTime(pending.current));
    });
  };
  const onKey = (ev: KeyboardEvent) => {
    const stops = allPhases.map((_, i) => phaseClock(i)).concat(end);
    let next: [number, number] | null = null;
    if (ev.key === "ArrowRight" && ev.shiftKey) next = [Math.min(days, day + 1), clock];
    else if (ev.key === "ArrowLeft" && ev.shiftKey) next = [Math.max(0, day - 1), clock];
    else if (ev.key === "ArrowRight") {
      const s = day < 1 ? undefined : stops.find((x) => x > clock + 1e-6);
      next = s !== undefined ? [day, s] : day < days ? [day + 1, stops[0]!] : null;
    } else if (ev.key === "ArrowLeft") {
      const s = [...stops].reverse().find((x) => x < clock - 1e-6);
      next = s !== undefined && day >= 1 ? [day, s] : day > 0 ? [day - 1, end] : null;
    } else if (ev.key === "Home") next = [Math.min(1, days), stops[0]!];
    else if (ev.key === "End") next = [days, end];
    else if (ev.key === " ") { ev.preventDefault(); ev.stopPropagation(); onPlay(); return; }
    else return;
    ev.preventDefault();
    ev.stopPropagation();
    if (next) onScrub(next[0], next[0] < 1 ? end : next[1]);
  };
  const at = drag ?? Math.min(days, glide ? day + frac : pos);
  const shownAt = drag ?? hover;
  const label = shownAt === null ? null : (() => {
    const [d, c] = fromTime(shownAt);
    return d < 1 ? "Day 0 · the start" : `Day ${d} · ${phaseName(c)}`;
  })();
  useEffect(() => {
    let live = true;
    run.snapshot(days).then((s) => {
      if (!live || !s.traders) return;
      setTraders(Object.values(s.traders).filter((t) => t.open <= days)
        .map((t) => ({ day: t.open, kind: "trader" as const, title: `a trader arrives (open to day ${t.close})` })));
    }, () => undefined);
    return () => { live = false; };
  }, [run]);
  const x = (d: number) => (days ? (d / days) * W : 0);
  const { series, runs, marks } = useMemo(() => {
    const byDay = new Map(run.summary.map((s) => [s.day, s]));
    const ser = Array.from({ length: days + 1 }, (_, d) => byDay.get(d)?.wealth ?? null);
    const known = ser.filter((v): v is number => v !== null);
    const lo = Math.min(...known), hi = Math.max(...known);
    const y = (v: number) => H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 6 - TOP);
    const segs: string[] = [];
    let cur: string[] = [];
    ser.forEach((v, d) => {
      if (v === null) { if (cur.length) segs.push(cur.join(" ")); cur = []; return; }
      cur.push(`${x(d).toFixed(1)},${y(v).toFixed(1)}`);
    });
    if (cur.length) segs.push(cur.join(" "));
    const mk: Mark[] = [
      ...traders,
      ...run.summary.filter((s) => s.orders_settled > 0)
        .map((s) => ({ day: s.day, kind: "commission" as const, title: `the castle took ${s.orders_settled} order${s.orders_settled > 1 ? "s" : ""}` })),
      ...run.summary.filter((s) => s.failed_seats.length)
        .map((s) => ({ day: s.day, kind: "failed" as const, title: `failed turns: ${s.failed_seats.map(agentName).join(", ")}` })),
      ...m.aborted_tries.map((a) => ({ day: a.day, kind: "aborted" as const, title: `a day was replayed: ${a.reason}` })),
    ];
    return { series: ser, runs: segs, marks: mk };
  }, [run.summary, days, traders, m.aborted_tries]);
  const phase = Math.min(phases.length - 1, Math.floor(clock));
  const ended = clock >= phases.length;
  const value = series[day];
  return (
    <footer class="timeline-bar">
      <button class="play" onClick={onPlay} aria-label={playing ? "Pause" : "Play"} aria-pressed={playing}>
        {playing ? <svg viewBox="0 0 16 16"><rect x="3" y="2" width="3.5" height="12" /><rect x="9.5" y="2" width="3.5" height="12" /></svg>
          : <svg viewBox="0 0 16 16"><path d="M4 2l10 6-10 6z" /></svg>}
      </button>
      <div class="when">
        <span class="day-num">Day {day}<span class="of"> / {days}</span></span>
        <span class="phases" role="group" aria-label="Phase">
          {phases.map((p, i) => (
            <button class={!ended && i === phase ? "on" : i < phase || ended ? "past" : ""} title={p}
              aria-label={p} onClick={() => onPhase(i)} />
          ))}
          {phases.length > 0 && <>
            <button class={`close-seg${ended ? " on" : ""}`} title="close" aria-label="close" onClick={() => onPhase(null)} />
            <span class="phase-name">{ended ? "close" : phases[phase]}</span>
          </>}
          <button class="speed" onClick={onSpeed} title="Playback speed">{speed}×</button>
        </span>
      </div>
      <div class="spine-wrap">
      {label && <span class="scrub-label" style={`left:${((shownAt ?? 0) / Math.max(1, days)) * 100}%`}>{label}</span>}
      <svg ref={spine} class={`spine${drag !== null ? " dragging" : ""}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none"
        role="slider" aria-label="Day and phase" aria-valuemin={0} aria-valuemax={days} aria-valuenow={+toTime(day, clock).toFixed(3)}
        aria-valuetext={day < 1 ? "Day 0" : `Day ${day}, ${phaseName(clock)}`} tabIndex={0} onKeyDown={onKey}
        onPointerDown={(ev) => {
          if (ev.button !== 0) return;
          (ev.currentTarget as SVGSVGElement).setPointerCapture(ev.pointerId);
          (ev.currentTarget as SVGSVGElement).focus();
          const t = timeAt(ev);
          setDrag(t);
          apply(t);
        }}
        onPointerMove={(ev) => {
          const t = Math.max(0, Math.min(days, timeAt(ev)));
          setHover(t);
          if (drag !== null) { setDrag(t); apply(t); }
        }}
        onPointerUp={(ev) => { if (drag !== null) { apply(Math.max(0, Math.min(days, timeAt(ev)))); setDrag(null); } }}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setHover(null)}>
        {runs.map((pts) => {
          const first = pts.split(" ")[0]!.split(",")[0], lastX = pts.split(" ").at(-1)!.split(",")[0];
          return <polygon class="spine-fill" points={`${first},${H} ${pts} ${lastX},${H}`} />;
        })}
        {runs.map((pts) => <polyline class="spine-line" points={pts} vector-effect="non-scaling-stroke" />)}
        {Array.from({ length: days + 1 }, (_, d) => (
          <line class={`tick${d % 5 === 0 ? " major" : ""}`} x1={x(d)} x2={x(d)} y1={H - (d % 5 === 0 ? 6 : 3)} y2={H}
            vector-effect="non-scaling-stroke" />
        ))}
        {px / Math.max(1, days) >= end * 4.5 && Array.from({ length: days }, (_, i) => Array.from({ length: end - 1 }, (_, k) => (
          <line class="ptick" x1={x(i + (k + 1) / end)} x2={x(i + (k + 1) / end)} y1={H - 3} y2={H} vector-effect="non-scaling-stroke" />
        )))}
        {marks.map((k) => (
          <line class={`mark m-${k.kind}`} x1={x(k.day)} x2={x(k.day)} y1={0} y2={TOP - 3} vector-effect="non-scaling-stroke">
            <title>{`day ${k.day}: ${k.title}`}</title>
          </line>
        ))}
        <line ref={cursorLineRef} class="cursor-line" x1={x(at)} x2={x(at)} y1={0} y2={H} vector-effect="non-scaling-stroke" />
      </svg>
      {data && <ActionBar data={data} days={days} W={W} x={x} onDay={onDay} />}
      </div>
      <div class="wealth">
        <span class="label">city wealth</span>
        <span class="value">{value === null || value === undefined ? "–" : Math.round(value).toLocaleString("en-US")}</span>
      </div>
    </footer>
  );
}
