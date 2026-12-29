/**
 * ResearchExplorerView: every registry run as a live 3D city, through seven lenses, day by day, with the findings beside it.
 *
 * Mounted inside ERiDU Explorer (`/explore?mode=research`) via lazy dynamic import so `/research` itself stays 100% editorial
 * and zero-3D. This module holds no 3D code either: the city arrives in its own bundle through `../research-stage-boot`.
 */
import type { VNode } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { useBenchRegistry } from "../../bench/use-bench-registry";
import { FLAGSHIP_FINDINGS, type FlagshipFinding } from "../../prototype/research/findings-catalog";
import { resolvePublicUrl } from "../../public-url";
import type { ResearchStage, StageAnchors, StageBuilding, StageCamera, StageShown } from "../research-stage-boot";
import type { CityMap as CityMapType } from "./city-map";
import { lensById, type LensId } from "./lenses";
import { Key, Marks } from "./marks";
import { Evidence, Findings, Icon, Lenses, Picker, Rail } from "./panels";
import { findingById, readView, runLabel, sceneOf, viewQuery, type ViewState } from "./runs";
import { loadDetail, readDay, type DetailSlice } from "./slice";
import { presentedScene, trackAt } from "./stage-sync";
import { stillsOf } from "./stills";
import { screenHref } from "../routes";
import { SUNRISE_MARK } from "../shell/sunrise-veil";
import { IntradayClock, MAX_FRAC, phaseLabel, splitDayTime } from "../../prototype/ui/intraday-clock";
import "./research.css";

export interface DiveTarget {
  runId: string;
  day?: number;
  lens?: string;
  returnTo?: string;
}

export interface ResearchExplorerViewProps {
  onDiveToExplore: (target: DiveTarget) => void;
  onBackToHub?: () => void;
  initialFindingId?: string;
  initialRunId?: string;
}

/** A visitor who dives into Explore comes back to the Research Explorer, so the last view is kept for the session. */
const SAVED = "eridu.research.view";
/** The camera and the open panels at the moment of the dive, for the same view only. */
const SAVED_STAGE = "eridu.research.stage";
const DAY_MS = 700;
const PHONE = "(max-width: 860px)";

/** The 3D city, requested once while the page draws its first frame. A failed download is asked for again next time. */
let stageModule: Promise<typeof import("../research-stage-boot")> | null = null;
function loadStage() {
  if (!stageModule) {
    stageModule = import("../research-stage-boot");
    stageModule.catch(() => (stageModule = null));
  }
  return stageModule;
}

/** A phone, a small device or a metered or slow connection downloads only the city on the screen. */
function roomToPrefetch(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  const link = nav.connection;
  return !link?.saveData && !/2g/.test(link?.effectiveType ?? "") && (nav.deviceMemory ?? 8) >= 4 && !matchMedia("(pointer: coarse)").matches;
}

/** The findings a visitor is likely to open next: the first one, and the two after the open one. */
function nextFindings(current: string | null): FlagshipFinding[] {
  const all = FLAGSHIP_FINDINGS;
  const at = Math.max(0, all.findIndex((f) => f.id === current));
  const picks = [all[0]!, all[(at + 1) % all.length]!, all[(at + 2) % all.length]!];
  return picks.filter((f, i) => f.id !== current && picks.findIndex((g) => g.runId === f.runId && g.day === f.day) === i);
}

interface SavedStage {
  readonly query: string;
  readonly pose: readonly number[];
  readonly left: boolean;
  readonly right: boolean;
}

function readSaved(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null; // Storage is blocked. The view opens on the first finding.
  }
}
function save(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Storage is blocked. The address still holds the view.
  }
}

function openingView({ initialFindingId, initialRunId }: ResearchExplorerViewProps): ViewState {
  // The address comes first: it also holds a day, a lens or a run that differs from the scene of the finding.
  const linked = readView(location.search);
  if (linked) return linked;
  const finding = findingById(initialFindingId);
  if (finding) return sceneOf(finding);
  if (initialRunId) return { finding: null, runId: initialRunId, day: 100, lens: "city" };
  return readView(readSaved(SAVED) ?? "") ?? sceneOf(FLAGSHIP_FINDINGS[0]!);
}

function savedStage(view: ViewState): SavedStage | null {
  try {
    const saved = JSON.parse(readSaved(SAVED_STAGE) ?? "null") as SavedStage | null;
    return saved?.query === viewQuery(view) && saved.pose.length === 6 ? saved : null;
  } catch {
    return null;
  }
}

/** A lens is about the whole city. The plain city opens on the closer view that the renderer chooses. */
const cameraOf = (view: ViewState): StageCamera | null =>
  findingById(view.finding)?.camera ?? (view.lens === "city" ? null : { preset: "overview" });

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const change = () => setOn(list.matches);
    change();
    list.addEventListener("change", change);
    return () => list.removeEventListener("change", change);
  }, [query]);
  return on;
}

/** The daily record of a run. Returns error state with retry hook when fetch fails. */
function useDetail(runId: string): { slice: DetailSlice | null; error: boolean; retry: () => void } {
  const [loaded, setLoaded] = useState<DetailSlice | null>(null);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let live = true;
    setError(false);
    loadDetail(runId).then(
      (s) => {
        if (live) {
          setLoaded(s);
          setError(false);
        }
      },
      () => {
        if (live) setError(true);
      },
    );
    return () => {
      live = false;
    };
  }, [runId, nonce]);
  return {
    slice: loaded?.id === runId ? loaded : null,
    error,
    retry: () => setNonce((n) => n + 1),
  };
}

/** A folded map with a compass needle over it. */
function CompassMap() {
  return (
    <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 7.500 4 10.500v16l8-3 8 3 8-3V18M12 7.500v16M20 20v6.500M12 7.500l2 .75" />
      <circle cx="22" cy="10" r="7" />
      <path d="m25 7-1.900 4.100L19 13l1.900-4.100z" fill="currentColor" stroke-width="1" />
    </svg>
  );
}

/** Opens the city on the screen in Explore. While another run loads there is nothing certain to open, so it waits. */
function Dive({ target, dive }: { target: StageShown | null; dive: () => void }) {
  return (
    <button type="button" class="rv-dive" disabled={!target} aria-busy={!target} onClick={dive}>
      <CompassMap />
      <span>
        <b>Dive into ERiDU Explorer</b>
        <small>{target ? `Day ${target.day}, ${lensById(target.lens).label}` : "Loading scene..."}</small>
      </span>
    </button>
  );
}

function Timeline({ days, day, frac, shownDay, mark, locked, playing, speed, scrub, progress, toggle, setSpeed }: {
  days: number;
  day: number;
  frac: number;
  shownDay: number;
  mark: number | null;
  locked: boolean;
  playing: boolean;
  speed: number;
  scrub: (time: number, drag: boolean) => void;
  progress: (time: number, settled: boolean) => void;
  toggle: () => void;
  setSpeed: (speed: number) => void;
}) {
  const at = (d: number) => trackAt(d, days);
  const time = day + frac;
  return (
    <div class="rv-time" data-locked={locked}>
      <button type="button" class="rv-play" aria-label={playing ? "Pause" : "Play the days"} onClick={toggle}>
        <svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d={playing ? "M5 4h3.500v12H5zM11.500 4H15v12h-3.500z" : "M6 3.500v13l10.500-6.500z"} />
        </svg>
      </button>
      <div class="rv-clock">
        <IntradayClock
          time={time}
          minDay={1}
          maxDay={days}
          playing={playing}
          beatMs={DAY_MS / speed}
          disabled={locked}
          onScrub={(t, phase) => scrub(t, phase === "down" || phase === "move")}
          onProgress={progress}
        />
        <p>Day <b>{shownDay}</b> / {days}</p>
      </div>
      <div class="rv-track">
        <span style={{ width: at(shownDay + (shownDay === day ? frac : 0)) }} />
        {mark !== null && mark <= days && <u style={{ left: at(mark) }} />}
        <i style={{ left: at(time) }} />
        <input
          type="range"
          min="1"
          max={days + MAX_FRAC}
          step="0.01"
          value={time}
          disabled={locked}
          aria-label="Day"
          aria-valuetext={`Day ${day} of ${days}, ${phaseLabel(frac)}`}
          onInput={(e) => scrub(Number(e.currentTarget.value), true)}
          onChange={(e) => scrub(Number(e.currentTarget.value), false)}
        />
      </div>
      <button type="button" class="rv-speed" aria-label={`Speed ${speed}x`} onClick={() => setSpeed(speed === 1 ? 2 : 1)}>{speed}x</button>
    </div>
  );
}

/** The address that opens this view again. It never depends on the current query, which another writer can replace. */
export const researchExplorerUrl = (state: ViewState, pathname = location.pathname): string =>
  `${screenHref("explore", pathname)}?mode=research&${viewQuery(state)}`;

function syncExplorerUrl(state: ViewState): void {
  history.replaceState(history.state, "", researchExplorerUrl(state));
}

export function ResearchExplorerView(props: ResearchExplorerViewProps): VNode {
  const registry = useBenchRegistry();
  const runs = registry.data?.runs ?? null;
  const phone = useMedia(PHONE);
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  const scrubRafRef = useRef<number | null>(null);
  const pendingScrubRef = useRef<{ runId: string; day: number; frac: number } | null>(null);
  const theme = useTheme();
  const [state, setState] = useState<ViewState>(() => openingView(props));
  const opened = useRef(savedStage(state)).current;
  const [left, setLeft] = useState(opened?.left ?? true);
  // The view settings open folded into their strip of icons, so the city takes the width of the window.
  const [right, setRight] = useState(opened?.right ?? false);
  const stageBoot = useMemo(loadStage, []);
  const [sheet, setSheet] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [attempt, setAttempt] = useState(0);

  const run = runs?.find((r) => r.id === state.runId) ?? null;
  const days = run?.days ?? 100;
  const day = Math.min(state.day, days);
  const [intraday, setIntraday] = useState<{ runId: string; day: number; frac: number } | null>(null);
  const frac = intraday && intraday.runId === state.runId && intraday.day === day ? intraday.frac : 0;

  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<ResearchStage | null>(null);
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState<StageShown | null>(null);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState<{ runId: string | null; stalled: boolean } | null>(null);
  const [anchors, setAnchors] = useState<StageAnchors | null>(null);
  const [veil, setVeil] = useState(false);
  useEffect(() => setVeil(true), []);
  const [hovered, setHovered] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ seat: string | null; building: StageBuilding | null }>({ seat: null, building: null });
  const camera = useRef<StageCamera | null>(opened ? { pose: opened.pose } : cameraOf(state));
  const [move, setMove] = useState(0);
  const dragging = useRef(false);
  const [allRoutes, setAllRoutes] = useState(false);

  const flat = failed !== null && (failed.runId === null || failed.runId === state.runId);
  const scene = presentedScene({
    requested: { runId: state.runId, day, lens: state.lens },
    requestedDays: days,
    shown,
    shownDays: shown ? runs?.find((r) => r.id === shown.runId)?.days : null,
    flat,
  });
  const at: StageShown = { runId: scene.runId, day: scene.day, lens: scene.lens };
  const waiting = scene.pending;
  const switchingRun = waiting && shown !== null;
  const shownRun = runs?.find((r) => r.id === at.runId) ?? null;
  const detail = useDetail(at.runId);
  const slice = detail.slice;
  const view = useMemo(() => (slice ? readDay(slice, at.day) : null), [slice, at.day]);
  const seatIndex = picked.seat && slice ? slice.seats.indexOf(picked.seat) : -1;
  const seat = seatIndex >= 0 ? seatIndex : null;
  const poster = shown || flat ? null : stillsOf(state.runId).find((s) => s.day === day);

  useEffect(() => {
    if (runs && !run) setState(sceneOf(FLAGSHIP_FINDINGS[0]!));
  }, [runs, run]);

  const first = useRef<{ id: string; packPath: string; day: number } | null>(null);
  first.current = run ? { id: run.id, packPath: run.packPath, day } : null;
  useEffect(() => {
    if (!run || ready) return;
    let live = true;
    stageBoot.then(({ prefetchStageDay }) => live && prefetchStageDay(run.id, run.packPath, day), () => {});
    return () => {
      live = false;
    };
  }, [run?.id]);

  useEffect(() => {
    let live = true;
    stageBoot.then(({ bootResearchStage, prefetchStageDay }) => {
      if (!live || !canvas.current) return;
      if (first.current) prefetchStageDay(first.current.id, first.current.packPath, first.current.day);
      stage.current = bootResearchStage(canvas.current, state.lens, {
        onShown: (next) => {
          setShown(next);
          setFailed(null);
        },
        onProgress: setProgress,
        onError: setFailed,
        onSelect: (nextSeat, building) => {
          setPicked({ seat: nextSeat, building });
          if (nextSeat) {
            setLeft(true);
            if (phoneRef.current) setSheet(true);
          }
        },
        onAnchors: setAnchors,
      });
      setReady(true);
    }).catch((error) => {
      console.warn("The 3D city did not start", error);
      if (live) setFailed({ runId: null, stalled: false });
    });
    return () => {
      live = false;
      stage.current?.dispose();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !run) return;
    if (shown?.runId !== run.id) setProgress(0);
    stage.current!.show(
      { runId: run.id, day, packPath: run.packPath, finalScore: run.activeScore, playing },
      { drag: dragging.current, ...(camera.current ? { camera: camera.current } : null) },
    );
    camera.current = null;
  }, [ready, run, day, playing, move, attempt]);
  useEffect(() => stage.current?.setDayProgress(frac, false), [frac, ready]);
  useEffect(() => stage.current?.setLens(state.lens), [state.lens, ready]);

  const standing = shown !== null;
  // Neighboring-finding speculative prefetch removed (saves 5.55 MB on untouched Research;
  // exact-day EntryPacketV1 payloads load on click instead).
  void standing;

  useEffect(() => {
    save(SAVED, viewQuery(state));
    const timer = setTimeout(() => syncExplorerUrl(state), 250);
    return () => clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    if (!playing || at.runId !== state.runId || at.day !== day) return;
    if (day >= days) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setState((s) => ({ ...s, day: day + 1 })), DAY_MS / speed);
    return () => clearTimeout(timer);
  }, [playing, speed, at.runId, at.day, state.runId, day, days]);

  const [Plan, setPlan] = useState<{ Map: typeof CityMapType } | null>(null);
  useEffect(() => {
    if (flat && !Plan) void import("./city-map").then(({ CityMap }) => setPlan({ Map: CityMap }));
  }, [flat, Plan]);

  const show = (next: ViewState, nextCam: StageCamera | null) => {
    dragging.current = false;
    camera.current = nextCam;
    setPlaying(false);
    setSheet(false);
    setState(next);
    setMove((n) => n + 1);
  };
  const open = (f: FlagshipFinding) => show(sceneOf(f), f.camera);
  const setLens = (lens: LensId) => {
    stage.current?.setLens(lens);
    setState((s) => ({ ...s, lens }));
  };
  const clear = () => {
    setPicked({ seat: null, building: null });
    stage.current?.clearSelection();
  };
  const dive = () => {
    const target = scene.dive;
    if (!target) return;
    const now: ViewState = { ...state, finding: state.runId === target.runId ? state.finding : null, ...target };
    const query = viewQuery(now);
    save(SAVED, query);
    save(SAVED_STAGE, JSON.stringify({ query, pose: stage.current?.pose() ?? [], left, right } satisfies SavedStage));
    syncExplorerUrl(now);
    props.onDiveToExplore({ ...target, returnTo: "research" });
  };

  const finding = findingById(state.finding);
  const retry = <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>;
  const picker = runs && run ? (
    <Picker runs={runs} run={run} pick={(r) => {
      const next: ViewState = { finding: null, runId: r.id, day: r.days, lens: state.lens };
      show(next, cameraOf(next));
    }} />
  ) : registry.error ? (
    <p class="rv-notice" role="alert">The list of runs did not load. <button type="button" onClick={() => location.reload()}>Try again</button></p>
  ) : (
    <div class="rv-picker" aria-busy="true" />
  );
  const lenses = <Lenses lens={state.lens} setLens={setLens} folded={!phone && !right} />;
  const reset = (
    <button type="button" class="rv-reset" disabled={flat || !shown} onClick={() => stage.current?.moveCamera(finding?.camera ?? { preset: "overview" })}>
      <Icon name="reset" /> <span>Reset the camera</span>
    </button>
  );
  const findings = (fold: VNode | null) => (
    <Findings
      active={state}
      runs={runs}
      open={open}
      close={() => setState((s) => ({ ...s, finding: null }))}
      compare={(id) => show({ ...state, runId: id }, cameraOf(state))}
      loading={switchingRun ? (run ? `${run.model}, ${runLabel(run)}` : "the city") : null}
      onBackToHub={props.onBackToHub}
    >
      {fold}
    </Findings>
  );
  const evidence = <Evidence shown={at} run={shownRun} slice={slice} view={view} seat={seat} building={picked.building} clear={clear} stale={switchingRun} />;
  const diveButton = shownRun && <Dive target={scene.dive} dive={dive} />;

  return (
    <div
      class="rv"
      data-left={left}
      data-right={right}
      data-phone={phone}
      data-embedded={props.onBackToHub ? "true" : undefined}
      style={{ "--rv-sun-url": `url("${resolvePublicUrl("/brand/open-eridu-sun-mark.svg")}")` } as Record<string, string>}
    >
      {!phone && left && (
        <aside class="rv-panel rv-left">
          {findings(<button type="button" class="rv-square rv-fold" aria-label="Hide research" onClick={() => setLeft(false)}><Icon name="left" /></button>)}
          {evidence}
        </aside>
      )}

      <div class="rv-stage obs-shell" data-theme={theme} data-lens={at.lens} onPointerOver={(e) => setHovered((e.target as Element).closest("[data-seat]")?.getAttribute("data-seat") ?? null)}>
        <canvas ref={canvas} data-flat={flat} aria-label={`3D city of ${shownRun?.model ?? at.runId}, Day ${at.day}. ${lensById(at.lens).look}`} role="img" />
        {poster && <img class="rv-poster" src={poster.url} alt="" />}
        {!flat && (
          <div
            class="sunrise-veil rv-veil"
            data-on={String(veil && !shown)}
            data-poster={poster ? "" : undefined}
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: `${SUNRISE_MARK}<span class="sv-status">${state.finding ? "Preparing the recorded finding" : "Preparing the recorded city"}</span>` }}
          />
        )}
        {flat && Plan && (
          <Plan.Map
            seats={slice?.seats.length ?? run?.seats ?? 5}
            slice={slice}
            view={view}
            lens={at.lens}
            selected={seat}
            onSelect={(i) => setPicked({ seat: i === null ? null : slice!.seats[i]!, building: null })}
            label={`Plan of the city, Day ${at.day}. ${lensById(at.lens).look}`}
          />
        )}
        {!flat && shown && anchors && slice && view && <Marks lens={at.lens} anchors={anchors} names={slice.seats} view={view} named={hovered ?? picked.seat} phone={phone} />}
        {waiting && (
          <div class="rv-loading" role="status">
            <span class={shown || !poster ? undefined : "rv-sr"}>Opening {run ? `${run.model}, ${runLabel(run)}` : "the city"}</span>
            <i style={{ transform: `scaleX(${Math.max(0.04, progress)})` }} />
          </div>
        )}
        {detail.error && !flat && (
          <p class="rv-notice" role="alert">
            Daily detail figures did not load. <button type="button" onClick={detail.retry}>Retry</button>
          </p>
        )}
        {flat && (
          <p class="rv-notice" role="alert">
            {failed.runId === null ? "The 3D city did not start in this browser. The plan shows the same day." : failed.stalled ? "The 3D city is slow to arrive. The plan shows the same day." : <>The 3D city of this run did not load. The plan shows the same day. {retry}</>}
          </p>
        )}
        {!flat && shown && (
          <Key
            lens={at.lens}
            lines={anchors?.lines ?? null}
            goods={anchors?.goods}
            allRoutes={allRoutes}
            focus={picked.seat}
            setAllRoutes={(all) => {
              setAllRoutes(all);
              stage.current?.setAllRoutes(all);
            }}
          />
        )}
        {!phone && !left && <button type="button" class="rv-open rv-open-left" onClick={() => setLeft(true)}>Research <Icon name="right" size={16} /></button>}
        {phone && (
          <div class="rv-corner">
            {reset}
            {diveButton}
          </div>
        )}
      </div>

      {!phone && (
        <Rail open={right} setOpen={setRight}>
          {right && picker}
          {lenses}
          <div class="rv-rail-foot">
            {reset}
            {diveButton}
          </div>
        </Rail>
      )}

      {phone && lenses}

      <Timeline
        days={scene.days}
        day={switchingRun ? scene.day : day}
        frac={switchingRun ? 0 : frac}
        shownDay={switchingRun ? scene.day : day}
        mark={finding?.runId === scene.runId ? finding.day : null}
        locked={switchingRun}
        playing={playing}
        speed={speed}
        scrub={(t, drag) => {
          const next = splitDayTime(t, 1, days);
          dragging.current = drag;
          setPlaying(false);
          stage.current?.setDayProgress(next.frac, true);
          pendingScrubRef.current = { runId: state.runId, day: next.day, frac: next.frac };
          if (!drag) {
            if (scrubRafRef.current !== null) { cancelAnimationFrame(scrubRafRef.current); scrubRafRef.current = null; }
            setIntraday(pendingScrubRef.current);
            pendingScrubRef.current = null;
          } else if (scrubRafRef.current === null) {
            scrubRafRef.current = requestAnimationFrame(() => {
              scrubRafRef.current = null;
              if (pendingScrubRef.current) {
                setIntraday(pendingScrubRef.current);
                pendingScrubRef.current = null;
              }
            });
          }
          if (next.day !== day) setState((s) => ({ ...s, day: next.day }));
        }}
        progress={(t, settled) => {
          const next = splitDayTime(t, 1, days);
          stage.current?.setDayProgress(next.frac, false);
          if (settled && next.day === day) setIntraday({ runId: state.runId, day: next.day, frac: next.frac });
        }}
        toggle={() => {
          dragging.current = false;
          if (!playing && day >= days) setState((s) => ({ ...s, day: 1 }));
          setPlaying(!playing);
        }}
        setSpeed={setSpeed}
      />

      {phone && (
        <section class="rv-sheet" data-open={sheet}>
          <button type="button" class="rv-peek" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>
            <span><b>{!sheet && finding ? finding.claim : "Research"}</b></span>
            <Icon name={sheet ? "down" : "up"} />
          </button>
          {sheet && (
            <div>
              {findings(null)}
              {evidence}
              {picker}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** The site theme, for the ground color of the lenses. */
function useTheme(): string {
  const root = document.documentElement;
  const [theme, setTheme] = useState(root.dataset.theme);
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme(root.dataset.theme));
    watch.observe(root, { attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return theme ?? "light";
}
