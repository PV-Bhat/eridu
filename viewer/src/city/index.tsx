// The City view (docs/viewer-design.md, sections C and F). It draws exported facts only: the previous day's
// snapshot, this day's events and this day's snapshot. Positions are decoration (decision E2) and come from
// `layout.ts`. It fills the app's stage. The app owns the day, the clock and playback; this view owns the camera,
// the key and the entity/character/signal cards.

import type { JSX } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ObserverEvent } from "../events.gen";
import { GOOD_COLOR, GoodIcon } from "../icons";
import { naturalSort, type Run } from "../load";
import { agentName, agentNames } from "../names";
import { loadAll, type RunData } from "../story";
import type { Snapshot } from "../types";
import { CastleCard, FlowCard, HexCard, MessageCard, MonumentCard, OrderCard, PathCard, SignalTowerCard, StockCard, TraderCard, type Rules } from "./cards";
import { CharacterCard } from "./character-card";
import "./city.css";
import { appliedAt, dayFlows, extractCitySignals, goldStep, type Carts, type DayFlows, type Particle } from "./flows";
import { cityAnchors, cityFrame, fitPoints, seatRoof, shipTracks, staticFrame, viewBounds } from "./frame";
import { addTrades, copyTrades, landscape, marketHex, pathTiles, route, seaDirection, seedOf, shipyardHex, type Trades } from "./land";
import { emptyLayout, extendLayout, hexPosition, planDistricts, type CityLayout, type DistrictPlan } from "./layout";
import { CART_OF, GOLD, HORSE_OF, LANDMARK_LOOKS, MEEPLE_MODEL, TREASURY_WAGON } from "./looks";
import { CityScene, type CameraState } from "./scene";
import { bubblesAt, saidOn } from "./speech";
import { dayState, visitsIn, type Visit } from "./state";

export type { CameraState };

/** Imperative camera endpoint exposed by CityView to SplitView's CameraLockController. */
export interface CameraEndpoint {
  getState: () => CameraState;
  setState: (state: CameraState) => void;
  reset: () => void;
}

/** Synchronous bidirectional lock bridge between CityView and SplitView (zero React state lag). */
export interface CameraLockBridge {
  attach: (side: "a" | "b", endpoint: CameraEndpoint | null) => void;
  onPaneReady: (side: "a" | "b") => void;
  onUserMove: (side: "a" | "b", state: CameraState) => void;
  onUserReset: () => void;
}

/** Relative camera delta (kept exported for compatibility). */
export interface CameraDelta {
  dx: number;
  dz: number;
  zoomRatio: number;
  reset?: boolean;
  seq: number;
}

export type ClockListener = (day: number, clock: number, phasesLen: number) => void;

/**
 * Imperative 60Hz playback clock broadcaster.
 * Drives WebGL scenes and the timeline playhead directly at 60fps with zero Preact re-renders,
 * while React state (`setClock`) only flushes at ~10Hz or immediately on discrete phase/beat/day boundaries.
 */
export class ClockBus {
  private listeners = new Set<ClockListener>();
  liveDay = 0;
  liveClock = 0;
  livePhases = 0;

  subscribe(fn: ClockListener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  emit(day: number, clock: number, phasesLen: number) {
    this.liveDay = day;
    this.liveClock = clock;
    this.livePhases = phasesLen;
    for (const fn of this.listeners) fn(day, clock, phasesLen);
  }
}

/** Pure flush-policy predicate: returns true only on discrete phase/beat boundaries or when throttle interval elapses. */
export function shouldFlushClock(
  prevClock: number,
  nextClock: number,
  phasesLen: number,
  elapsedMs: number,
  throttleMs = 100,
): boolean {
  if (appliedAt(nextClock, phasesLen) !== appliedAt(prevClock, phasesLen)) return true;
  if (Math.floor(nextClock) !== Math.floor(prevClock)) return true;
  return elapsedMs >= throttleMs;
}

const SECONDS_PER_PHASE = 4; // the owner found carts too fast at 2.5
const STEP = 1 / 60; // the playback clock moves in fixed steps, so a state is a function of the cursor only
const CLOCK_FLUSH_MS = 100; // ~10 Hz React state sync between discrete phase boundaries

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
const plans = new Map<string, Promise<DistrictPlan>>();
function planOf(run: Run): Promise<DistrictPlan> {
  const asked = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get("spacing")) : 0;
  const landmarks = !run.manifest.switches?.castle;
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

const BRIDGE_DECK = 0.22;
const tradeTotals = new WeakMap<Run, Map<number, Trades>>();

async function tradesThrough(run: Run, day: number): Promise<Trades> {
  const cache = tradeTotals.get(run) ?? tradeTotals.set(run, new Map([[0, new Map()]])).get(run)!;
  let from = Math.max(0, day);
  while (!cache.has(from)) from--;
  for (let d = from + 1; d <= day; d++) cache.set(d, addTrades(copyTrades(cache.get(d - 1)!), await run.dayEvents(d)));
  return cache.get(Math.max(0, day))!;
}

function bareHexes(layout: CityLayout, seed: number): Set<string> {
  const yard = shipyardHex(layout, seed), market = marketHex(layout, seed);
  return new Set([...landscape(layout, seed).riverKeys, ...[yard, market].flatMap((h) => (h ? [`${h[0]},${h[1]}`] : []))]);
}

async function startLayout(run: Run): Promise<CityLayout> {
  return emptyLayout(run.manifest.seats, seaDirection(seedOf(String(run.manifest.run_id))), await planOf(run));
}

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

const stateAt = (d: OkDay, phases: readonly string[], applied: number) => dayState({ day: d.day, prev: phases.length ? d.prev : null,
  snapshot: d.snapshot, events: d.events, eventsBefore: d.eventsBefore, visits: d.visits, phases, applied });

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
  /** Optional already-loaded RunData to avoid redundant state waits across tabs/Split Viewer. */
  data?: RunData | null;
  /** When false (secondary Split Viewer pane), this view renders the shared clock without running a duplicate RAF loop. */
  driveClock?: boolean;
  /** Imperative 60Hz clock bus shared with Timeline and secondary Split Viewer panes. */
  clockBus?: ClockBus | null;
  /** Split Viewer Lock Camera: imperative controller bridge + pane identity ("a" | "b"). */
  cameraLock?: CameraLockBridge | null;
  cameraSide?: "a" | "b";
  /** Compact layout for Split Viewer panes. */
  compact?: boolean;
}): JSX.Element {
  const { run, day, clock, playing, speed, advanced = false, driveClock = true, clockBus = null, compact = false } = props;
  const m = run.manifest;
  const phases = useMemo(() => (Array.isArray(m.phases) ? m.phases : []), [m]);
  const [glError, setGlError] = useState<string | null>(null);
  const [sceneNote, setSceneNote] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const part = (prefix: string) => (selected?.startsWith(prefix) ? selected.slice(prefix.length) : null);
  const seat = part("district:") ?? part("pawn:");
  const beaconSeat = part("beacon:"), receiverSeat = part("receiver:");
  const signalSeat = beaconSeat ?? receiverSeat;
  const signalFocus: "beacon" | "receiver" = receiverSeat ? "receiver" : "beacon";
  const speaker = part("bubble:"), hexAt = part("hex:"), order = part("order:"), trader = part("trader:");
  const [carted, setCarted] = useState<Particle | null>(null);
  const [loadedTalk, setLoadedTalk] = useState<RunData | null>(props.data ?? null);
  const talk = props.data ?? loadedTalk;
  useEffect(() => {
    if (props.data) { setLoadedTalk(props.data); return; }
    let live = true;
    setLoadedTalk(null);
    loadAll(run).then((d) => { if (live) setLoadedTalk(d); }, () => undefined);
    return () => { live = false; };
  }, [run, props.data]);
  const flowsRef = useRef<DayFlows | null>(null);
  const stockOf = part("yard:") ?? part("pile:")?.split(":")[0] ?? null;
  const pathAt = part("path:");
  const monument = part("monument:"), monumentKind = monument?.slice(0, monument.lastIndexOf(":")) ?? null;
  const monumentCopy = monument ? Number(monument.slice(monument.lastIndexOf(":") + 1)) : 0;
  const [keyOpen, setKeyOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<CityScene | null>(null);
  const suppressCam = useRef(false);
  const lastBounds = useRef("");
  const lastEmittedClock = useRef<number | null>(null);
  const clockRef = useRef(clock);
  const live = useRef(props);
  live.current = props;
  if (import.meta.env.DEV) (window as unknown as { cityClock?: (c: number) => void }).cityClock = (c) => live.current.setClock(c);
  const loaded = useCityDay(run, day);
  const ok = loaded.status === "ok" && loaded.day === day ? loaded : null;
  const kept = useRef<OkDay | null>(null);
  if (ok) kept.current = ok;
  else if (loaded.status === "missing") kept.current = null;
  const shown = ok ?? kept.current;
  const at = ok ? Math.max(0, Math.min(phases.length, clock)) : phases.length;

  const applied = appliedAt(at, phases.length);
  const layout = shown?.layout;
  const seed = useMemo(() => seedOf(String(m.run_id)), [m]);
  const fixed = useMemo(() => layout && staticFrame(layout, seed), [layout, seed]);
  const trades = useMemo(() => shown && addTrades(copyTrades(shown.tradesBefore), shown.events, phases, applied), [shown, phases, applied]);
  const paths = useMemo(() => shown && trades && pathTiles(shown.layout, trades, seed), [shown, trades, seed]);
  if (import.meta.env.DEV) Object.assign(window, { cityPaths: paths, cityLayout: shown?.layout, citySeed: seed });
  const woken = useMemo(() => new Set((shown?.events ?? []).filter((e) => e.type === "wake_gate" && e.data.woke && e.seat
    && phases.indexOf(e.phase) < applied).map((e) => e.seat!)), [shown, phases, applied]);
  const failed = useMemo(() => new Set(applied > phases.indexOf("actions") ? run.summary.find((d) => d.day === shown?.day)?.failed_seats ?? [] : []),
    [run, shown, phases, applied]);
  const asleep = useMemo(() => (shown ? sleepers(shown.snapshot) : new Set<string>()), [shown]);
  const state = useMemo(() => shown && stateAt(shown, phases, applied), [shown, phases, applied]);
  const anchors = useMemo(() => shown && cityAnchors(shown.layout, stateAt(shown, phases, 0), stateAt(shown, phases, phases.length), seed), [shown, phases, seed]);
  const holdings = useMemo(() => shown && state && Object.fromEntries(shown.layout.seats.map((s) =>
    [s, { ...stockAt(shown, phases, applied, s), coin: state.seats[s]?.money ?? 0 }])), [shown, state, phases, applied]);
  const made = useMemo(() => madeBy(shown?.eventsBefore), [shown]);
  const said = useMemo(() => (shown ? saidOn(shown.snapshot, shown.prev, shown.events) : []), [shown]);
  const beat = ok ? Math.min(phases.length, Math.floor(at)) : phases.length;
  const bubbles = useMemo(() => bubblesAt(said, phases, beat), [said, phases, beat]);

  const signals = useMemo(() => (shown ? extractCitySignals(shown.snapshot, shown.events, phases) : undefined), [shown, phases]);
  const bare = useMemo(() => (layout ? bareHexes(layout, seed) : undefined), [layout, seed]);

  const frame = useMemo(() => shown && anchors && state && holdings && paths && bare
    && cityFrame({ layout: shown.layout, anchors, state, asleep, plain: !advanced, holdings, paths, woken, failed, bubbles,
      bare, made, seed, ...(signals ? { signals } : {}) } as Parameters<typeof cityFrame>[0]),
    [shown, anchors, state, holdings, paths, asleep, advanced, woken, failed, bubbles, bare, made, seed, signals]);

  const coin = talk?.summary.coin;
  const flows = useMemo(() => {
    if (!shown || !anchors) return null;
    const carts = cartsFor(shown, coin);
    const before = shown.eventsBefore ? dayFlows(shown.eventsBefore, phases, anchors, m.reference_prices, carts).carriedOut : [];
    return dayFlows(shown.events, phases, anchors, m.reference_prices, carts, before, signals);
  }, [shown, anchors, phases, m, coin, seed, signals]);

  function cartsFor(shown: OkDay, coin: RunData["summary"]["coin"] | undefined) {
    const lay = shown.layout;
    const roof = (seat: string) => seatRoof(lay, seat)?.roof ?? "red";
    const today = { sale: [] as number[], payout: [] as number[], order: [] as number[] };
    const wet = landscape(lay, seed).riverKeys;
    if (!coin) for (const e of shown.events)
      if (e.type === "resource_flow" && e.data.item === "coin" && e.data.qty > 0 && (e.data.cause === "sale" || e.data.cause === "payout"))
        today[e.data.cause].push(e.data.qty);
    return {
      way: (from: string, to: string) => {
        const hexes = route(lay, from, to, seed);
        if (!hexes) return null;
        const points = hexes.map((h) => { const p = hexPosition(h[0], h[1]); return [p.x, wet.has(`${h[0]},${h[1]}`) ? BRIDGE_DECK : 0, p.z] as const; });
        return from < to ? points : points.reverse();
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
      const sc = new CityScene(host.current, {
        onError: setSceneNote,
        onSelect: (key: string | null) => {
          const flow = key?.startsWith("flow:") ? flowsRef.current?.particles[Number(key.slice(5))] : undefined;
          setCarted(flow?.told ? flow : null);
          setSelected(flow ? null : key);
        },
        onCameraChange: (next: CameraState) => {
          if (suppressCam.current) return;
          const lock = live.current.cameraLock;
          const side = live.current.cameraSide;
          if (lock && side) lock.onUserMove(side, next);
        },
      });
      scene.current = sc;
      if (live.current.cameraLock && live.current.cameraSide) {
        live.current.cameraLock.attach(live.current.cameraSide, {
          getState: () => sc.getCameraState(),
          setState: (st: CameraState) => {
            suppressCam.current = true;
            try { sc.setCameraState(st); } finally { suppressCam.current = false; }
          },
          reset: () => {
            suppressCam.current = true;
            try { sc.resetView(); } finally { suppressCam.current = false; }
          },
        });
      }
      if (import.meta.env.DEV) (window as unknown as { cityScene?: CityScene }).cityScene = sc;
    } catch (err) {
      setGlError(`WebGL is not available in this browser, so the city cannot be drawn. (${String(err instanceof Error ? err.message : err)})`);
      return;
    }
    return () => {
      if (live.current.cameraLock && live.current.cameraSide) live.current.cameraLock.attach(live.current.cameraSide, null);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  // Keep cameraLock endpoint registered if bridge/side props change
  useEffect(() => {
    const sc = scene.current;
    const lock = props.cameraLock, side = props.cameraSide;
    if (!sc || !lock || !side) return;
    lock.attach(side, {
      getState: () => sc.getCameraState(),
      setState: (st: CameraState) => {
        suppressCam.current = true;
        try { sc.setCameraState(st); } finally { suppressCam.current = false; }
      },
      reset: () => {
        suppressCam.current = true;
        try { sc.resetView(); } finally { suppressCam.current = false; }
      },
    });
    return () => lock.attach(side, null);
  }, [props.cameraLock, props.cameraSide]);

  useEffect(() => {
    if (!scene.current || !fixed || !layout) return;
    const b = viewBounds(layout);
    const key = `${m.run_id}:${b.minX},${b.maxX},${b.minZ},${b.maxZ}`;
    const refit = key !== lastBounds.current;
    suppressCam.current = true;
    try {
      scene.current.setStatic(fixed, b, fitPoints(layout, seed), refit);
    } finally {
      suppressCam.current = false;
    }
    lastBounds.current = key;
    if (refit && live.current.cameraLock && live.current.cameraSide) {
      live.current.cameraLock.onPaneReady(live.current.cameraSide);
    }
  }, [fixed]);
  useEffect(() => { if (frame) scene.current?.setFrame(frame); }, [frame]);
  useEffect(() => { scene.current?.setFlows(flows); }, [flows]);
  const ships = useMemo(() => {
    if (!shown || !anchors) return [];
    const seen = new Map([...stateAt(shown, phases, 0).visits, ...stateAt(shown, phases, phases.length).visits].map((v) => [v.visit.id, v.visit]));
    return shipTracks(anchors, [...seen.values()], shown.day, phases.length);
  }, [shown, anchors, phases]);
  useEffect(() => { scene.current?.setShips(ships); }, [ships]);
  useEffect(() => { scene.current?.setRings(advanced); }, [advanced]);
  useEffect(() => {
    if (!playing) lastEmittedClock.current = null;
  }, [playing]);
  useEffect(() => {
    // When actively playing, the 60Hz rAF loop (or clockBus subscriber for secondary split panes) drives
    // scene.setClock imperatively; skip stale 10Hz React prop echoes so the scene never snaps backwards.
    if (playing && driveClock && lastEmittedClock.current !== null && Math.abs(at - lastEmittedClock.current) <= 1e-9) {
      return;
    }
    if (playing && !driveClock && clockBus && ok) return;
    clockRef.current = at;
    scene.current?.setClock(at, phases.length);
  }, [at, phases, playing, driveClock, clockBus, ok]);

  // Secondary Split Viewer pane subscribes directly to the 60Hz ClockBus with zero React re-renders.
  useEffect(() => {
    if (driveClock || !clockBus || !playing) return;
    return clockBus.subscribe((d, c) => {
      if (!ok || d !== day || !phases.length) return;
      const clamped = Math.max(0, Math.min(phases.length, c));
      clockRef.current = clamped;
      scene.current?.setClock(clamped, phases.length);
    });
  }, [driveClock, clockBus, playing, ok, day, phases]);

  const canPlay = !!ok && day >= 1 && phases.length > 0;
  const skip = loaded.status === "missing" || (!!ok && !canPlay);
  useEffect(() => {
    if (!playing || !driveClock) return;
    if (skip) {
      const t = setTimeout(() => live.current.onDayDone(), 600);
      return () => clearTimeout(t);
    }
    if (!canPlay) return;
    let raf = 0;
    let last = performance.now();
    let owed = 0;
    let cursor = live.current.clock;
    let lastFlushedClock = cursor;
    let lastFlushMs = last;
    lastEmittedClock.current = cursor;
    clockRef.current = cursor;
    const tick = (now: number) => {
      owed = Math.min(owed + (now - last) / 1000, 5 * STEP);
      last = now;
      const steps = Math.floor(owed / STEP);
      owed -= steps * STEP;
      if (steps) {
        // Detect an external scrub or jump (parent clock differs from our last emitted flush).
        if (lastEmittedClock.current !== null && Math.abs(live.current.clock - lastEmittedClock.current) > 1e-9) {
          cursor = live.current.clock;
          lastFlushedClock = cursor;
          lastEmittedClock.current = cursor;
        }
        cursor = Math.round((cursor + (steps * STEP * speed) / SECONDS_PER_PHASE) * 1e6) / 1e6;
        if (cursor >= phases.length) {
          clockRef.current = phases.length;
          scene.current?.setClock(phases.length, phases.length);
          live.current.clockBus?.emit(day, phases.length, phases.length);
          lastEmittedClock.current = phases.length;
          live.current.setClock(phases.length);
          live.current.onDayDone();
          return;
        }
        // Drive 3D WebGL scene + secondary panes + timeline playhead imperatively at full 60fps.
        clockRef.current = cursor;
        scene.current?.setClock(cursor, phases.length);
        live.current.clockBus?.emit(day, cursor, phases.length);
        // Flush React state only on discrete phase/beat transitions or every ~100ms (~10 Hz).
        if (shouldFlushClock(lastFlushedClock, cursor, phases.length, now - lastFlushMs, CLOCK_FLUSH_MS)) {
          lastFlushedClock = cursor;
          lastFlushMs = now;
          lastEmittedClock.current = cursor;
          live.current.setClock(cursor);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, driveClock, speed, canPlay, skip, phases, day]);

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

  const handleReset = () => {
    if (live.current.cameraLock && live.current.cameraSide) {
      live.current.cameraLock.onUserReset();
      return;
    }
    scene.current?.resetView();
  };

  const close = () => { setCarted(null); pick(null); };
  flowsRef.current = flows;
  useEffect(() => { setCarted(null); }, [run, day]);
  const noted = useMemo(() => {
    const notes = [...(shown?.notes ?? []), ...(frame?.warnings ?? [])];
    if (flows?.unplaced) notes.push(`${flows.unplaced} flows of this day name a building, seat or phase that is not in the export's layout and are not drawn.`);
    if (sceneNote) notes.push(sceneNote);
    if (!phases.length) notes.push("The run manifest has no phase table: phases cannot be played.");
    return notes.map(agentNames);
  }, [shown, frame, flows, sceneNote, phases]);
  const seats = useMemo(() => naturalSort(layout?.seats ?? []), [layout?.seats]);
  const buildingsList = useMemo(() => (state ? [...state.buildings.values()] : []), [state]);
  const seatStock = useMemo(() => (seat && shown ? stockAt(shown, phases, applied, seat) : undefined), [seat, shown, phases, applied]);
  const yardStock = useMemo(() => (stockOf && shown ? stockAt(shown, phases, applied, stockOf) : undefined), [stockOf, shown, phases, applied]);
  const speakerSaid = useMemo(
    () => (speaker && shown
      ? said.filter((m) => m.from === speaker && (m.phase === null || Math.abs(phases.indexOf(m.phase) - beat + 0.5) <= 1))
      : []),
    [speaker, shown, said, phases, beat],
  );

  return (
    <div class={`city${compact ? " compact" : ""}`} data-city-day={day} data-city-applied={applied}>
      <div class="city-host" ref={host} />
      {glError && <div class="city-message" role="alert">{glError}</div>}
      {!glError && loaded.status === "missing" && <div class="city-message" role="alert">{loaded.message}</div>}
      {!glError && !ok && loaded.status === "loading" && <div class="city-loading" role="status">Day {loaded.day}</div>}
      {noted.length > 0 && (
        <div class={`city-notes${notesOpen ? " open" : ""}`} role="status">
          <button type="button" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)} title={said.join("\n")}>
            <b>{noted.length === 1 ? "1 note" : `${noted.length} notes`}</b>
            {!notesOpen && <span>{noted[0]}</span>}
          </button>
          {notesOpen && <ul>{noted.map((n) => <li>{n}</li>)}</ul>}
        </div>
      )}
      <nav class="city-seats" aria-label="Districts">
        {seats.map((s) => <button type="button" data-seat={s} onFocus={() => pick(s)} onClick={() => pick(s)}>{agentName(s)}</button>)}
      </nav>
      {!glError && (
        <div class="city-tools">
          <button type="button" aria-expanded={keyOpen} onClick={() => setKeyOpen(!keyOpen)}>Key</button>
          <button type="button" class="icon" aria-label="Reset view" title="Reset view" onClick={handleReset}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" fill="none" stroke="currentColor" stroke-width="1.5" />
            </svg>
          </button>
          {keyOpen && <CityKey advanced={advanced} landmarks={!m.switches?.castle} onClose={() => setKeyOpen(false)} />}
        </div>
      )}
      {seat && shown && state && (
        <CharacterCard
          seat={seat}
          day={shown.day}
          snapshot={shown.snapshot}
          prevSnapshot={shown.prev}
          data={talk}
          events={shown.events}
          stock={seatStock}
          money={state.seats[seat]?.money ?? null}
          swatch={seatRoof(shown.layout, seat)?.swatch}
          buildings={buildingsList}
          asleep={asleep.has(seat)}
          woken={woken.has(seat)}
          failed={failed.has(seat)}
          onClose={() => pick(null)}
          onPickSeat={(s) => pick(s)}
        />
      )}
      {signalSeat && shown && (
        <SignalTowerCard
          seat={signalSeat}
          focus={signalFocus}
          day={shown.day}
          snapshot={shown.snapshot}
          layout={shown.layout}
          signals={signals}
          data={talk}
          onClose={close}
          onOpenCharacter={(s) => pick(s)}
        />
      )}
      {speaker && shown && (
        <MessageCard seat={speaker} layout={shown.layout} day={shown.day} onClose={close} said={speakerSaid} />
      )}
      {hexAt && shown && state && frame?.hexes.get(`hex:${hexAt}`) && (
        <HexCard hex={frame.hexes.get(`hex:${hexAt}`)!} state={state} layout={shown.layout} rules={m.rules as Rules} events={shown.events}
          eventsBefore={shown.eventsBefore} phases={phases} applied={applied} prev={shown.prev} onClose={close} />
      )}
      {selected === "plaza" && state?.castle && <CastleCard state={state} seats={shown?.layout.seats ?? []} rules={m.rules as Rules} onClose={close} />}
      {monumentKind && state && shown && (
        <MonumentCard kind={monumentKind} k={monumentCopy} state={state} layout={shown.layout} rules={m.rules as Rules} onClose={close} />
      )}
      {stockOf && shown && state && yardStock && (
        <StockCard seat={stockOf} layout={shown.layout} stock={yardStock} money={state.seats[stockOf]?.money ?? null}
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

function stockAt(d: OkDay, phases: readonly string[], applied: number, seat: string): Record<string, number> {
  if (applied === 0 && d.prev && phases.length) return d.prev.seats[seat]?.stock ?? {};
  const after = applied > 0 ? d.snapshot.phases?.[phases[Math.min(applied, phases.length) - 1] ?? ""]?.[seat] : undefined;
  return after?.stock ?? d.snapshot.seats[seat]?.stock ?? {};
}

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
        <li><i class="k-meeple" />meeple: the agent, on its stand (click for Character Sheet)</li>
        <li><i class="k-flag" />beacons & receivers: click a tower for its signals & beams</li>
        <li><i class="k-block" />zoomed out: stepped district plinth; taller: more workers; faded: asleep; red: starved</li>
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
