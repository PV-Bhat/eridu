// The City view (docs/viewer-design.md, sections C and F). It draws exported facts only: the previous day's
// snapshot, this day's events and this day's snapshot. Positions are decoration (decision E2) and come from
// `layout.ts`. It fills the app's stage. The app owns the day, the clock and playback; this view owns the camera,
// the key and the district card.

import type { JSX } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ObserverEvent } from "../events.gen";
import { GOOD_COLOR, GoodIcon } from "../icons";
import { agentName, agentNames } from "../names";
import { loadAll, type RunData } from "../story";
import { AgentMind } from "../compute";
import { Conversation } from "../talk";
import { CastleCard, FlowCard, HexCard, MessageCard, MonumentCard, OrderCard, PathCard, StockCard, TraderCard, type Rules } from "./cards";
import { bubblesAt, saidOn } from "./speech";
import type { Run } from "../load";
import type { Snapshot } from "../types";
import "./city.css";
import { appliedAt, dayFlows, goldStep, type Carts, type DayFlows, type Particle } from "./flows";
import { cityAnchors, cityFrame, fitPoints, seatRoof, shipTracks, staticFrame, viewBounds } from "./frame";
import { addTrades, copyTrades, landscape, marketHex, pathTiles, route, seaDirection, seedOf, shipyardHex, type Trades } from "./land";
import { emptyLayout, extendLayout, hexPosition, planDistricts, type CityLayout, type DistrictPlan } from "./layout";
import { CART_OF, GOLD, HORSE_OF, LANDMARK_LOOKS, MEEPLE_MODEL, TREASURY_WAGON } from "./looks";
import { CityScene } from "./scene";
import { dayState, visitsIn, type DayState, type Visit } from "./state";

const SECONDS_PER_PHASE = 4; // the owner found carts too fast at 2.5
const STEP = 1 / 60; // the playback clock moves in fixed steps, so a state is a function of the cursor only

type CityDay =
  | { status: "loading"; day: number }
  | { status: "missing"; day: number; message: string }
  | { status: "ok"; day: number; snapshot: Snapshot; prev: Snapshot | null; events: ObserverEvent[];
      eventsBefore?: ObserverEvent[]; visits: Visit[]; layout: CityLayout; notes: string[];
      /** Goods moved between places on the days before this one: the paths worn so far. */
      tradesBefore: Trades };
type OkDay = Extract<CityDay, { status: "ok" }>;

const dayFile = (kind: "snapshots" | "events", day: number) =>
  `observer/${kind}/day-${String(day).padStart(3, "0")}.${kind === "events" ? "jsonl" : "json"}`;

// Per run: the layout of each day (the layout of the day before, extended).
const layouts = new WeakMap<Run, Map<number, CityLayout>>();
// Per run: the size of its districts' cores, from every day of the run (fixed for the run, so the map never jumps). A
// run in progress is opened again with each new day: its plan is kept (by run id) for as long as the page is open.
const plans = new Map<string, Promise<DistrictPlan>>();
function planOf(run: Run): Promise<DistrictPlan> {
  // For checks in development only: ?spacing=4 or 5 gives every district a room of that many rings (a core of 1 or 2).
  const asked = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get("spacing")) : 0;
  const landmarks = !run.manifest.switches?.castle; // with the castle, landmarks are real monuments
  if (asked >= 4) return Promise.resolve({ core: Math.min(2, asked - 3), ...(landmarks ? {} : { landmarks: false as const }) });
  const m = run.manifest, live = m.status === "in progress", k = `${m.run_id}|${live ? "live" : m.status}|${m.seats.join(",")}`;
  let p = plans.get(k);
  if (!p) {
    const last = m.committed_days;
    p = Promise.all(Array.from({ length: last + 1 }, (_, d) => run.snapshot(d).then((s) => s.buildings, () => ({}))))
      .then((days) => planDistricts(m.seats, days, live ? { now: last, last: m.days } : undefined, landmarks));
    plans.set(k, p);
  }
  return p;
}

const BRIDGE_DECK = 0.22; // the height of a bridge's deck, where carts drive over the river

// Per run: the trades of every day up to and including a day.
const tradeTotals = new WeakMap<Run, Map<number, Trades>>();

async function tradesThrough(run: Run, day: number): Promise<Trades> {
  const cache = tradeTotals.get(run) ?? tradeTotals.set(run, new Map([[0, new Map()]])).get(run)!;
  let from = Math.max(0, day);
  while (!cache.has(from)) from--;
  for (let d = from + 1; d <= day; d++) cache.set(d, addTrades(copyTrades(cache.get(d - 1)!), await run.dayEvents(d)));
  return cache.get(Math.max(0, day))!;
}

/** Hexes of the city's ground that carry no grass: the river's, the shipyard's and the trader market's. */
function bareHexes(layout: CityLayout, seed: number): Set<string> {
  const yard = shipyardHex(layout, seed), market = marketHex(layout, seed);
  return new Set([...landscape(layout, seed).riverKeys, ...[yard, market].flatMap((h) => (h ? [`${h[0]},${h[1]}`] : []))]);
}

/** A run's city on day 0: every district's room, planned for the whole run. */
async function startLayout(run: Run): Promise<CityLayout> {
  return emptyLayout(run.manifest.seats, seaDirection(seedOf(String(run.manifest.run_id))), await planOf(run));
}

/** What each building made on some days, by good: its `production` flows. */
function madeBy(events: readonly ObserverEvent[] | undefined): Map<string, Record<string, number>> {
  const out = new Map<string, Record<string, number>>();
  for (const e of events ?? []) {
    if (e.type !== "resource_flow" || e.data.cause !== "production" || !e.data.building || e.data.qty <= 0) continue;
    const goods = out.get(e.data.building) ?? out.set(e.data.building, {}).get(e.data.building)!;
    goods[e.data.item] = (goods[e.data.item] ?? 0) + e.data.qty;
  }
  return out;
}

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
  let layout = from >= 0 ? cache.get(from)! : await startLayout(run);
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
  const tradesBefore = await tradesThrough(run, day - 1);
  return { status: "ok", day, snapshot, prev, events: events.filter((e) => e.day === day), eventsBefore, visits, layout, notes,
    tradesBefore };
}

function useCityDay(run: Run, day: number): CityDay {
  const [state, setState] = useState<CityDay>({ status: "loading", day });
  useEffect(() => {
    let live = true, tries = 0;
    // A run in progress is exported again every few seconds: a read that lands while its files are swapped fails, so
    // a failed day of a live run is tried again a few times before the failure is shown.
    const again = () => run.manifest.status === "in progress" && tries++ < 5 && (setTimeout(attempt, 3000), true);
    const attempt = () => loadDay(run, day).then(
      (s) => { if (live && !(s.status === "missing" && again())) setState(s); },
      (err: unknown) => { if (live && !again()) setState({ status: "missing", day, message: `Day ${day} could not be loaded: ${String(err)}` }); });
    setState({ status: "loading", day });
    void attempt();
    return () => { live = false; };
  }, [run, day]);
  return state;
}

/** The city after the first `applied` phases of the day. Without a phase table it is the day's close. */
const stateAt = (d: OkDay, phases: readonly string[], applied: number) => dayState({ day: d.day, prev: phases.length ? d.prev : null,
  snapshot: d.snapshot, events: d.events, eventsBefore: d.eventsBefore, visits: d.visits, phases, applied });

/** The seats that sleep on a day, from that day's snapshot. */
function sleepers(snapshot: Snapshot): Set<string> {
  const out = new Set<string>();
  for (const [seat, s] of Object.entries(snapshot.seats)) if (s.auto && (s.auto.sleep !== null || s.auto.awake === false)) out.add(seat);
  return out;
}

export function CityView(props: {
  run: Run; day: number;
  /** 0 to the number of phases; the number of phases is the end of the day (the close). */
  clock: number;
  setClock: (c: number) => void;
  playing: boolean; speed: number;
  /** Called once when playing reaches the end of the day's phases. */
  onDayDone: () => void;
  /** Show the cues the main view leaves out: worker pips, idle buildings in grey, a ring on policy gifts. */
  advanced?: boolean;
}): JSX.Element {
  const { run, day, clock, playing, speed, advanced = false } = props;
  const m = run.manifest;
  const phases = useMemo(() => (Array.isArray(m.phases) ? m.phases : []), [m]);
  const [glError, setGlError] = useState<string | null>(null);
  const [sceneNote, setSceneNote] = useState<string | null>(null);
  // What is selected: the key of a district, a building, a commission or a trader. Its card is open.
  const [selected, setSelected] = useState<string | null>(null);
  const part = (prefix: string) => (selected?.startsWith(prefix) ? selected.slice(prefix.length) : null);
  const seat = part("district:") ?? part("pawn:"), speaker = part("bubble:"), hexAt = part("hex:"), order = part("order:"), trader = part("trader:");
  const [carted, setCarted] = useState<Particle | null>(null);
  // Every snapshot of the run, for the messages on a seat's card (loaded once per run, shared with the other lenses).
  const [talk, setTalk] = useState<RunData | null>(null);
  useEffect(() => {
    let live = true;
    setTalk(null);
    loadAll(run).then((d) => { if (live) setTalk(d); }, () => undefined);
    return () => { live = false; };
  }, [run]);
  const flowsRef = useRef<DayFlows | null>(null);
  const stockOf = part("yard:") ?? part("pile:")?.split(":")[0] ?? null; // a yard or one of its piles: that agent's stock
  const pathAt = part("path:");
  const monument = part("monument:"), monumentKind = monument?.slice(0, monument.lastIndexOf(":")) ?? null;
  const monumentCopy = monument ? Number(monument.slice(monument.lastIndexOf(":") + 1)) : 0;
  const [keyOpen, setKeyOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<CityScene | null>(null);
  const lastBounds = useRef("");
  const live = useRef(props);
  live.current = props;
  // For checks from the console: move the app's clock without playing.
  if (import.meta.env.DEV) (window as unknown as { cityClock?: (c: number) => void }).cityClock = (c) => live.current.setClock(c);
  const loaded = useCityDay(run, day);
  // While the next day loads, the day before stays on the stage; it is never drawn with the new day's clock.
  const ok = loaded.status === "ok" && loaded.day === day ? loaded : null;
  const kept = useRef<OkDay | null>(null);
  if (ok) kept.current = ok;
  else if (loaded.status === "missing") kept.current = null;
  const shown = ok ?? kept.current;
  const at = ok ? Math.max(0, Math.min(phases.length, clock)) : phases.length;

  // The city shows a phase's results once its flows have landed, late in the phase. Before that it shows the state
  // the phase started from.
  const applied = appliedAt(at, phases.length);
  const layout = shown?.layout;
  const seed = useMemo(() => seedOf(String(m.run_id)), [m]);
  const fixed = useMemo(() => layout && staticFrame(layout, seed), [layout, seed]);
  // Paths: worn by the trades of earlier days, and by today's as its phases happen. They only ever appear.
  const trades = useMemo(() => shown && addTrades(copyTrades(shown.tradesBefore), shown.events, phases, applied), [shown, phases, applied]);
  const paths = useMemo(() => shown && trades && pathTiles(shown.layout, trades, seed), [shown, trades, seed]);
  if (import.meta.env.DEV) Object.assign(window, { cityPaths: paths, cityLayout: shown?.layout, citySeed: seed }); // console checks
  // Who a policy or a message woke today, and whose turn failed today, once the phase it happened in has passed.
  const woken = useMemo(() => new Set((shown?.events ?? []).filter((e) => e.type === "wake_gate" && e.data.woke && e.seat
    && phases.indexOf(e.phase) < applied).map((e) => e.seat!)), [shown, phases, applied]);
  const failed = useMemo(() => new Set(applied > phases.indexOf("actions") ? run.summary.find((d) => d.day === shown?.day)?.failed_seats ?? [] : []),
    [run, shown, phases, applied]);
  const asleep = useMemo(() => (shown ? sleepers(shown.snapshot) : new Set<string>()), [shown]);
  const state = useMemo(() => shown && stateAt(shown, phases, applied), [shown, phases, applied]);
  const anchors = useMemo(() => shown && cityAnchors(shown.layout, stateAt(shown, phases, 0), stateAt(shown, phases, phases.length), seed), [shown, phases, seed]);
  // What each seat holds at this moment: its goods from the phase state, and its coin. The piles show it.
  const holdings = useMemo(() => shown && state && Object.fromEntries(shown.layout.seats.map((s) =>
    [s, { ...stockAt(shown, phases, applied, s), coin: state.seats[s]?.money ?? 0 }])), [shown, state, phases, applied]);
  // What each building made the day before: the cards on its hex say it.
  const made = useMemo(() => madeBy(shown?.eventsBefore), [shown]);
  // What was said today, and the speech bubbles of the phase now running and the one before it.
  const said = useMemo(() => (shown ? saidOn(shown.snapshot, shown.prev, shown.events) : []), [shown]);
  const beat = ok ? Math.min(phases.length, Math.floor(at)) : phases.length;
  const bubbles = useMemo(() => bubblesAt(said, phases, beat), [said, phases, beat]);
  const frame = useMemo(() => shown && anchors && state && holdings && paths
    && cityFrame({ layout: shown.layout, anchors, state, asleep, plain: !advanced, holdings, paths, woken, failed, bubbles,
      bare: bareHexes(shown.layout, seed), made, seed }),
    [shown, anchors, state, holdings, paths, asleep, advanced, woken, failed, bubbles, seed, made]);
  // Goods a seat sends ride a cart along the path between the two places, in the sender's colour; so do the goods it
  // sells, and its cart comes back from the docks with gold. Coin it gives goes by a rider in its colour; an order's
  // payout leaves the castle on the treasury wagon. Gold is sized against the run's own amounts, in four steps.
  const coin = talk?.summary.coin;
  const flows = useMemo(() => {
    if (!shown || !anchors) return null;
    const carts = cartsFor(shown, coin);
    // Trips still on the road at the end of the day before (a payout wagon in its close) finish in this day's first phases.
    const before = shown.eventsBefore ? dayFlows(shown.eventsBefore, phases, anchors, m.reference_prices, carts).carriedOut : [];
    return dayFlows(shown.events, phases, anchors, m.reference_prices, carts, before);
  }, [shown, anchors, phases, m, coin, seed]);
  /** The roads, carts, horses and gold of a day. */
  function cartsFor(shown: OkDay, coin: RunData["summary"]["coin"] | undefined) {
    const lay = shown.layout;
    const roof = (seat: string) => seatRoof(lay, seat)?.roof ?? "red";
    const today = { sale: [] as number[], payout: [] as number[], order: [] as number[] };
    const wet = landscape(lay, seed).riverKeys;             // a cart crosses the river on a bridge's deck
    if (!coin) for (const e of shown.events)        // until the whole run is read: the day's own amounts
      if (e.type === "resource_flow" && e.data.item === "coin" && e.data.qty > 0 && (e.data.cause === "sale" || e.data.cause === "payout"))
        today[e.data.cause].push(e.data.qty);
    return {
      way: (from: string, to: string) => {
        const hexes = route(lay, from, to, seed);
        if (!hexes) return null;
        const points = hexes.map((h) => { const p = hexPosition(h[0], h[1]); return [p.x, wet.has(`${h[0]},${h[1]}`) ? BRIDGE_DECK : 0, p.z] as const; });
        return from < to ? points : points.reverse(); // a route starts at the place whose name sorts first
      },
      cart: (from: string) => CART_OF(roof(from)),
      horse: (seat: string) => HORSE_OF(roof(seat)),
      pawn: (seat: string) => MEEPLE_MODEL(roof(seat)),
      gold: (kind: "sale" | "payout" | "order", amount: number) => GOLD[goldStep(amount, (coin ?? today)[kind])]!,
      wagon: TREASURY_WAGON,
    } satisfies Carts;
  }

  useEffect(() => {
    if (!host.current) return;
    try {
      scene.current = new CityScene(host.current, { onError: setSceneNote,
        onSelect: (key) => {
          // A cart: keep the flow itself, so its card stays when the cart has arrived or the clock has moved on.
          const flow = key?.startsWith("flow:") ? flowsRef.current?.particles[Number(key.slice(5))] : undefined;
          setCarted(flow?.told ? flow : null);
          setSelected(flow ? null : key);
        } });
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
    scene.current.setStatic(fixed, b, fitPoints(layout, seed), key !== lastBounds.current);
    lastBounds.current = key;
  }, [fixed]);
  useEffect(() => { if (frame) scene.current?.setFrame(frame); }, [frame]);
  useEffect(() => { scene.current?.setFlows(flows); }, [flows]);
  // The day's trader ships: every visit announced or open at its start or its end.
  const ships = useMemo(() => {
    if (!shown || !anchors) return [];
    const seen = new Map([...stateAt(shown, phases, 0).visits, ...stateAt(shown, phases, phases.length).visits].map((v) => [v.visit.id, v.visit]));
    return shipTracks(anchors, [...seen.values()], shown.day, phases.length);
  }, [shown, anchors, phases]);
  useEffect(() => { scene.current?.setShips(ships); }, [ships]);
  useEffect(() => { scene.current?.setRings(advanced); }, [advanced]);
  useEffect(() => { scene.current?.setClock(at, phases.length); }, [at, phases]);

  // Playback: a fixed-step clock, so a state is a function of the cursor only. The app owns the clock and the day.
  const canPlay = !!ok && day >= 1 && phases.length > 0;
  const skip = loaded.status === "missing" || (!!ok && !canPlay); // a day with nothing to play is passed over
  useEffect(() => {
    if (!playing) return;
    if (skip) {
      const t = setTimeout(() => live.current.onDayDone(), 600);
      return () => clearTimeout(t);
    }
    if (!canPlay) return; // the day is loading
    let raf = 0, last = performance.now(), owed = 0, cursor = live.current.clock;
    const tick = (now: number) => {
      owed = Math.min(owed + (now - last) / 1000, 5 * STEP);
      last = now;
      const steps = Math.floor(owed / STEP);
      owed -= steps * STEP;
      if (steps) {
        if (Math.abs(live.current.clock - cursor) > 1e-9) cursor = live.current.clock; // the app moved the clock
        cursor = Math.round((cursor + (steps * STEP * speed) / SECONDS_PER_PHASE) * 1e6) / 1e6;
        if (cursor >= phases.length) {
          live.current.setClock(phases.length);
          live.current.onDayDone();
          return;
        }
        live.current.setClock(cursor);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, canPlay, skip, phases, day]);

  const pick = (s: string | null) => {
    setSelected(s ? `district:${s}` : null);
    scene.current?.select(s ? `district:${s}` : null);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setKeyOpen(false);
      setNotesOpen(false);
      setCarted(null);
      pick(null);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  const close = () => { setCarted(null); pick(null); };
  flowsRef.current = flows;
  useEffect(() => { setCarted(null); }, [run, day]); // a flow's card belongs to its day
  const notes = [...(shown?.notes ?? []), ...(frame?.warnings ?? [])];
  if (flows?.unplaced) notes.push(`${flows.unplaced} flows of this day name a building, seat or phase that is not in the export's layout and are not drawn.`);
  if (sceneNote) notes.push(sceneNote);
  if (!phases.length) notes.push("The run manifest has no phase table: phases cannot be played.");
  const seats = layout?.seats ?? [];
  const noted = notes.map(agentNames); // the notes name seats as the main views do

  return (
    <div class="city" data-city-day={day} data-city-applied={applied}>
      <div class="city-host" ref={host} />
      {glError && <div class="city-message" role="alert">{glError}</div>}
      {!glError && loaded.status === "missing" && <div class="city-message" role="alert">{loaded.message}</div>}
      {!glError && !ok && loaded.status === "loading" && <div class="city-loading" role="status">Day {loaded.day}</div>}
      {notes.length > 0 && (
        <div class={`city-notes${notesOpen ? " open" : ""}`} role="status">
          <button type="button" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)} title={said.join("\n")}>
            <b>{notes.length === 1 ? "1 note" : `${notes.length} notes`}</b>
            {!notesOpen && <span>{noted[0]}</span>}
          </button>
          {notesOpen && <ul>{noted.map((n) => <li>{n}</li>)}</ul>}
        </div>
      )}
      {/* Every district, for the keyboard: focus opens its card. */}
      <nav class="city-seats" aria-label="Districts">
        {seats.map((s) => <button type="button" data-seat={s} onFocus={() => pick(s)} onClick={() => pick(s)}>{agentName(s)}</button>)}
      </nav>
      {!glError && (
        <div class="city-tools">
          <button type="button" aria-expanded={keyOpen} onClick={() => setKeyOpen(!keyOpen)}>Key</button>
          <button type="button" class="icon" aria-label="Reset view" title="Reset view" onClick={() => scene.current?.resetView()}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" fill="none" stroke="currentColor" stroke-width="1.5" />
            </svg>
          </button>
          {keyOpen && <CityKey advanced={advanced} landmarks={!m.switches?.castle} onClose={() => setKeyOpen(false)} />}
        </div>
      )}
      {seat && shown && state && (
        <SeatCard seat={seat} day={shown} state={state} stock={stockAt(shown, phases, applied, seat)} asleep={asleep.has(seat)}
          talk={talk} onClose={() => pick(null)} />
      )}
      {speaker && shown && (
        <MessageCard seat={speaker} layout={shown.layout} day={shown.day} onClose={close}
          said={said.filter((m) => m.from === speaker && (m.phase === null || Math.abs(phases.indexOf(m.phase) - Math.floor(at) + 0.5) <= 1))} />
      )}
      {hexAt && shown && state && frame?.hexes.get(`hex:${hexAt}`) && (
        <HexCard hex={frame.hexes.get(`hex:${hexAt}`)!} state={state} layout={shown.layout} rules={m.rules as Rules} events={shown.events}
          eventsBefore={shown.eventsBefore} phases={phases} applied={applied} prev={shown.prev} onClose={close} />
      )}
      {selected === "plaza" && state?.castle && <CastleCard state={state} seats={shown?.layout.seats ?? []} rules={m.rules as Rules} onClose={close} />}
      {monumentKind && state && shown && (
        <MonumentCard kind={monumentKind} k={monumentCopy} state={state} layout={shown.layout} rules={m.rules as Rules} onClose={close} />
      )}
      {stockOf && shown && state && (
        <StockCard seat={stockOf} layout={shown.layout} stock={stockAt(shown, phases, applied, stockOf)} money={state.seats[stockOf]?.money ?? null}
          onClose={close} />
      )}
      {pathAt && trades && paths?.some((p) => `${p.q},${p.r}` === pathAt) && (
        <PathCard pairs={paths.find((p) => `${p.q},${p.r}` === pathAt)!.pairs} trades={trades} onClose={close} />
      )}
      {carted?.told && <FlowCard item={carted.item} qty={carted.qty} told={carted.told} onClose={close} />}
      {order && state && <OrderCard id={order} state={state} onClose={close} />}
      {trader && state && <TraderCard id={trader} state={state} onClose={close} />}
    </div>
  );
}

/** A seat's goods after the first `applied` phases: the exported phase state, or the nearest snapshot without one. */
function stockAt(d: OkDay, phases: readonly string[], applied: number, seat: string): Record<string, number> {
  if (applied === 0 && d.prev && phases.length) return d.prev.seats[seat]?.stock ?? {};
  const after = applied > 0 ? d.snapshot.phases?.[phases[Math.min(applied, phases.length) - 1] ?? ""]?.[seat] : undefined;
  return after?.stock ?? d.snapshot.seats[seat]?.stock ?? {};
}

function SeatCard({ seat, day, state, stock, asleep, talk, onClose }: { seat: string; day: OkDay; state: DayState;
  stock: Record<string, number>; asleep: boolean; talk: RunData | null; onClose: () => void }) {
  const s = state.seats[seat];
  const types = new Map<string, number>();
  for (const b of state.buildings.values()) if (b.owner === seat) types.set(b.type, (types.get(b.type) ?? 0) + 1);
  const goods = Object.entries(stock).filter(([, q]) => q > 0)
    .sort(([a], [b]) => (a in GOOD_COLOR ? 0 : 1) - (b in GOOD_COLOR ? 0 : 1) || (a < b ? -1 : 1));
  const hasAuto = !!day.snapshot.seats[seat]?.auto;
  const roof = seatRoof(day.layout, seat);
  return (
    <aside class="city-card talks" data-seat={seat} aria-label={`District of ${agentName(seat)}`}>
      <header>
        {roof && <i style={`background:#${roof.swatch.toString(16).padStart(6, "0")}`} title="roof colour" />}
        <h3>{agentName(seat)}</h3>
        {hasAuto && asleep && <GoodIcon good="asleep" size={16} title="" />}
        {hasAuto && <span class={asleep ? "asleep" : ""}>{asleep ? "asleep" : "awake"}</span>}
        <button type="button" aria-label="Close" onClick={onClose}>×</button>
      </header>
      {/* The agent's model, effort and compute, as the Network's card shows them. */}
      {talk && <AgentMind data={talk} day={day.day} seat={seat} />}
      {!s ? <p class="none">no seat data</p> : (
        <>
          <div class="coin" title="coin minus debt"><GoodIcon good="coin" size={18} /><b>{s.money === null ? "?" : Math.round(s.money).toLocaleString("en-US")}</b></div>
          <ul class="stock">
            {goods.map(([g, q]) => <li><GoodIcon good={g} size={18} /><b>{Math.round(q).toLocaleString("en-US")}</b></li>)}
            {!goods.length && <li class="none">no stock</li>}
          </ul>
          <ul class="types">
            {[...types].sort(([a], [b]) => (a < b ? -1 : 1)).map(([t, n]) => <li><span>{t}</span><b>{n}</b></li>)}
            {!types.size && <li class="none">no buildings</li>}
          </ul>
          {/* What it said and heard today: the same list the Network's card shows. It scrolls on its own. */}
          {talk && <div class="said"><Conversation data={talk} day={day.day} seat={seat} /></div>}
        </>
      )}
    </aside>
  );
}

/** The key: the few cues of the main view, and three more in the advanced one. */
function CityKey({ advanced, landmarks, onClose }: { advanced: boolean; landmarks: boolean; onClose: () => void }) {
  const mark = (name: string) => <GoodIcon good={name} size={18} title="" />;
  return (
    <div class="city-key" role="dialog" aria-label="Key">
      <button type="button" class="x" aria-label="Close key" onClick={onClose}>×</button>
      <ul>
        <li class="goods">{Object.keys(GOOD_COLOR).map((g) => <GoodIcon good={g} size={18} />)}<span>goods</span></li>
        <li><i class="k-grow"><u /><u /><u /></i>bigger: higher level; piles: stock</li>
        <li>{mark("building")}scaffold: being built</li>
        <li>{mark("asleep")}asleep</li>
        <li>{mark("starved")}red: starved</li>
        <li>{mark("trader")}ship: a trader (out at sea: on its way)</li>
        <li>{mark("commission")}crates in the castle: what it asks for</li>
        <li><i class="k-path" />road: darker where more goods went</li>
        <li><b class="k-count">×3</b>three buildings of one kind on a hex</li>
        {!landmarks && <li><i class="k-castle" />castle: bigger with each level; level 2 adds great towers at its gate</li>}
        {!landmarks && <li>{mark("monument")}near the castle: monuments the agents build together; a site in scaffolding: one under way</li>}
        {landmarks && <li><i class="k-landmark" />{Object.values(LANDMARK_LOOKS).map((l) => l.name.toLowerCase()).join(", ")}: landmarks a district earns</li>}
        <li>{mark("wine")}barrels: wine (in a yard, on a cart, at a winery and the tavern)</li>
        <li><i class="k-cart" />cart: goods on the way (point at it)</li>
        <li><i class="k-cart" />a cart back from the docks: gold from a sale</li>
        <li><i class="k-cart" />covered wagon from the castle: an order's payout, gold left in each yard</li>
        <li><i class="k-cart" />a rider with a sack: coin one agent gives another</li>
        <li><i class="k-meeple" />meeple: the agent, on its stand; lying down: asleep</li>
        <li><i class="k-flag" />flag and tokens beside it: the agent's own hex, in its colour</li>
        <li><i class="k-block" />zoomed out: one block per agent; taller: more workers; faded: asleep; red: starved</li>
        <li><i class="k-wedge" />zoomed out: goods sent, wide at the sender and pointing at the receiver, in the colour of the main good</li>
        {advanced && <li><i class="k-pips" />dots: workers</li>}
        {advanced && <li><i class="k-idle" />grey: idle</li>}
        {advanced && <li><i class="k-ring" />ring: policy gift</li>}
      </ul>
      <p>Layout and landscape are decoration: the game has no space.</p>
      <p>Models: KayKit (CC0)</p>
    </div>
  );
}
