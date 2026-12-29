import { lazy, Suspense } from "preact/compat";
import { useEffect, useRef, useState } from "preact/hooks";
import type { InfoView, RunOption, ResearchDayFrame } from "../types";
import type { MountedObservatoryScene } from "../scene";
import type { FindingsModalProps } from "../findings-modal";
import { OpenEriduWordmark } from "../platform/brand-logos";
import type { Navigate } from "../platform/screens";
import { applyPlatformSeoToDocument, DEFAULT_SITE_URL, PLATFORM_VERSION, resolvePlatformSeo } from "../platform-seo";
import { Overtake, ParityPlate } from "../platform/open-eridu-landing";
import { GITHUB_URL, HEADCOUNT_TOTALS } from "../platform/headcount-bench-data";
import { loadPlatformDay, SOLO_EQUIVALENT_N20, VERSION } from "../platform/platform-manifest";
import { CORPUS_FACTS } from "../corpus-facts";
import { isCorpusOnlyRun } from "../run-adapter";
import { soundscape } from "../soundscape";
import { MODEL_CARDS_DATA } from "./model-cards-data";
import {
  DOCUMENTARY_CHAPTERS,
  DOCUMENTARY_LENSES,
  beatAt,
  beatForFinding,
  findBeat,
  stepBeat,
  type BeatPosition,
  type CameraMotion,
  type DocumentaryBeat,
  type DocumentaryLens,
} from "./documentary-chapters";
import { DocumentaryDeck } from "./documentary-deck";
import {
  ACT2_HONESTY_CAVEAT,
  FINDINGS_CATALOG,
  getFindingById,
  type FindingBinding,
} from "./findings-catalog";
import "./research-screen.css";
const RunDiffView = lazy(() => import("./diff/run-diff-view").then((m) => ({ default: m.RunDiffView })));
const SeedVarianceView = lazy(() =>
  import("./diff/seed-variance-view").then((m) => ({ default: m.SeedVarianceView })),
);
const RegimeScatterSvg = lazy(() =>
  import("./figures/regime-scatter-svg").then((m) => ({ default: m.RegimeScatterSvg })),
);
const ScalingCurveSvg = lazy(() =>
  import("./figures/scaling-curve-svg").then((m) => ({ default: m.ScalingCurveSvg })),
);
const SleepEconomyChart = lazy(() =>
  import("./figures/sleep-economy-chart").then((m) => ({ default: m.SleepEconomyChart })),
);
const NetworkDivergenceView = lazy(() =>
  import("./network-lens/network-divergence-view").then((m) => ({
    default: m.NetworkDivergenceView,
  })),
);
const RegimeExplorer = lazy(() => import("./regime-explorer").then((m) => ({ default: m.RegimeExplorer })));

const tabs = ["Documentary", "Findings", "Scaling", "Models", "After Day 100", "Compare", "Networks", "Data"];

/** Where to open Research. With nothing set it opens the documentary from the start. */
export interface ResearchRoute {
  finding?: string | null;
  tab?: string | null;
  chapter?: string | null;
  /** 1-based beat inside the chapter. */
  part?: number;
  autoplay?: boolean;
  /** The exact city to restore, for views that have no finding id. */
  binding?: FindingBinding;
}
/** The place in Research that a visitor left when they dived into a city. */
export interface ResearchReturn extends ResearchRoute {
  label: string;
}
export type ResearchCity = FindingBinding & {
  readonly curtain?: { readonly rightView: InfoView; readonly ratio: number };
};

interface Props {
  route: ResearchRoute;
  theme: "light" | "dark";
  runs: RunOption[];
  settled: boolean;
  scene: MountedObservatoryScene | null;
  presented: ResearchDayFrame | null;
  error?: string | null;
  retry: () => void;
  reloadCatalog: () => void;
  load: (binding: FindingBinding) => boolean;
  openPlay: (city: ResearchCity, from: ResearchReturn) => void;
  navigate: Navigate;
  lens: InfoView;
  setLens: (v: InfoView) => void;
  split: boolean;
  splitRatio: number;
  setCurtain: (curtain: { ratio: number; view: InfoView } | null) => void;
  /** Plays the Day 100 shutdown on the open city, or restores its lights. */
  setLightsOut: (on: boolean) => void;
  helpers: FindingsModalProps["helpers"];
  series: FindingsModalProps["sharedSeriesMap"];
  failures: FindingsModalProps["sharedFailedMap"];
}
function bindingFor(id: string): FindingBinding {
  // The hub claim behind old `talk-trade` links was withdrawn. They open what survived instead.
  const match = getFindingById(id === "talk-trade" ? "institutionalization" : id);
  if (match) return match;
  const bar = SOLO_EQUIVALENT_N20.find((b) => "parity-" + b.id === id);
  if (bar)
    return {
      ...FINDINGS_CATALOG[0]!,
      id,
      runId: bar.runId,
      metric: { label: bar.modelName, value: bar.score + " of 20" },
    };
  return FINDINGS_CATALOG[0]!;
}

interface Framing {
  target: readonly [number, number, number];
  distance: number;
  yawDeg: number;
  pitchDeg: number;
}

function framingFor(scene: MountedObservatoryScene, camera: FindingBinding["camera"]): Framing | null {
  if ("seat" in camera) {
    const home = scene.getSeatAnchor?.(camera.seat);
    if (!home) return null;
    const distance = Math.max(66, Math.min(110, home.radius * 4.4));
    return { target: [home.pos[0], Math.max(4, home.pos[1] + 4), home.pos[2]], distance, yawDeg: 38, pitchDeg: 30 };
  }
  const p = camera.preset;
  if (p === "overview") {
    const a = scene.resolveAnchor("overview") ?? scene.getCastleAnchor?.();
    const radius = a && a.radius > 40 ? a.radius : 170;
    return { target: [a?.pos[0] ?? 0, 4, a?.pos[2] ?? 0], distance: radius * 1.32, yawDeg: 20.6, pitchDeg: 42 };
  }
  if (p === "industrial") {
    const site = scene.locateSite({ role: "warehouse" }) ?? scene.locateSite({ role: "kiln" });
    return site && { target: site.pos, distance: 56, yawDeg: 36, pitchDeg: 23 };
  }
  const a = scene.resolveAnchor(p === "harbor" ? "harbor" : "castle");
  if (!a) return null;
  const skyline = p === "skyline";
  return {
    target: [a.pos[0], skyline ? 40 : p === "citadel" ? 48 : 4, a.pos[2]],
    distance: skyline ? 340 : p === "harbor" ? 115 : 265,
    yawDeg: skyline ? 22 : 31,
    pitchDeg: skyline ? 13 : 21,
  };
}

/** Findings cut across quickly and hold still. Documentary beats glide in and keep drifting. */
function flight(scene: MountedObservatoryScene, camera: FindingBinding["camera"], motion?: CameraMotion) {
  const framing = "seat" in camera && !motion ? null : framingFor(scene, camera);
  if (!framing || !scene.directShot) {
    if ("seat" in camera) scene.focusSeat(camera.seat);
    else scene.setCameraPreset(camera.preset);
    return;
  }
  void scene.directShot({
    ...framing,
    distance: framing.distance * (motion?.distanceScale ?? 1),
    yawDeg: framing.yawDeg + (motion?.yawOffsetDeg ?? 0),
    durationMs: motion ? 2400 : 900,
    ease: "glide",
    orbitDegPerSec: motion?.orbitDegPerSec ?? 0,
  });
}

/** A curtain that opens straight away starts from the plain skyline, so the wipe has something to pull back. */
const openingLens = (beat: DocumentaryBeat): DocumentaryLens =>
  beat.curtain && !beat.curtain.holdSec ? "city" : beat.lens;

function beatBinding(beat: DocumentaryBeat): FindingBinding {
  return {
    id: "film-" + beat.id,
    claim: beat.title,
    runId: beat.runId,
    compareRunId: beat.compareRunId,
    day: beat.day,
    era: beat.era,
    lens: openingLens(beat),
    camera: beat.camera,
    metric: beat.metric,
    role: "subject",
  };
}

function startOf(route: ResearchRoute): { tab: string; at: BeatPosition } {
  const named = tabs.find((t) => t.toLowerCase() === route.tab);
  const film = named === "Documentary";
  const beat = findBeat(route.chapter, route.part) ?? (film ? beatForFinding(route.finding) : null);
  const at = beat ?? { chapter: 0, beat: 0 };
  if (beat && (film || !named)) return { tab: "Documentary", at };
  if (named && !(film && route.finding)) return { tab: named, at };
  return { tab: route.finding || route.binding ? "Findings" : "Documentary", at };
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const lensLabel = (lens: InfoView) => DOCUMENTARY_LENSES.find((l) => l.id === lens)?.label ?? "Custom";

/** The five numbers a leaderboard entry reports, with the notation each one is published under. */
const LEADERBOARD_PROFILE = [
  ["Log Solo Wealth", "N=1"],
  ["Growth-Rate Retention", "r_team / r_solo"],
  ["Effective Work Score / 1k", "W_eff"],
  ["True-Horizon Capital", "IVA"],
  ["Passive-Floor Agency Value", "AV_N"],
] as const;

function KaggleBrief() {
  const totals = HEADCOUNT_TOTALS;
  return (
    <article class="kaggle-brief" aria-labelledby="kaggle-brief-title" data-testid="kaggle-brief">
      <h3 id="kaggle-brief-title">Kaggle $5M Benchmark Fund &amp; Harbor Adapter Brief</h3>
      <dl class="brief-counts">
        <div>
          <dt>Audited trajectories, Dec 23 release</dt>
          <dd>
            <b>{totals.trajectories}</b>
            {totals.frontierRuns} frontier + {totals.compactRuns} compact 9B
          </dd>
        </div>
        <div>
          <dt>Interactive 3D worlds, frozen archive</dt>
          <dd>
            <b>{totals.interactiveCities}</b>
            Open in Project ERiDU
          </dd>
        </div>
      </dl>

      <h4>Five-Number Leaderboard Profile</h4>
      <ol class="brief-profile">
        {LEADERBOARD_PROFILE.map(([name, notation]) => (
          <li key={notation}>
            <span>{name}</span>
            <code>{notation}</code>
          </li>
        ))}
      </ol>

      <div class="brief-pair">
        <div>
          <h4>3-Layer Anti-Contamination Protocol</h4>
          <ol>
            <li>Salted rule tables</li>
            <li>
              Randomized horizons, <code>T ~ U[70, 130]</code>
            </li>
            <li>Isomorphic industrial supply-chain second skin</li>
          </ol>
        </div>
        <div>
          <h4>
            Harbor Adapter, <code>openeridu-task/</code>
          </h4>
          <ul>
            <li>CPU-only zero-residual verifier</li>
            <li>
              Mandatory reference controls: passive <code>606 / 2,424</code> and <code>StewardCastle</code>
            </li>
          </ul>
        </div>
      </div>

      <nav aria-label="Benchmark brief files">
        <a href="./llms.txt">Benchmark summary (llms.txt)</a>
        <a href="./llms-full.txt">Full benchmark reference (llms-full.txt)</a>
        <a href="./corpus/eridu-all-runs-corpus.json">{totals.interactiveCities}-city corpus (JSON)</a>
        <a href={GITHUB_URL} target="_blank" rel="noopener">
          Source code on GitHub ↗
        </a>
      </nav>
    </article>
  );
}

function Data({ runs, helpers, series, failures }: Props) {
  const [message, setMessage] = useState("");
  const cities = helpers.countRuns(
    runs.filter((r) => !r.isCommunityCity && r.kind !== "synthetic"),
  ).aiLabRuns;
  function download(format: "csv" | "json") {
    const rows = cities.map((r) => {
      const s = series?.get(r.name),
        error = failures?.get(r.name);
      const reason = helpers.computePublicationExclusionReason(r, s, error);
      return format === "csv"
        ? helpers.buildFindingsCsvRow(r, reason, s, error)
        : helpers.buildFindingsJsonRecord(r, reason, s, error);
    });
    const text =
      format === "csv"
        ? [helpers.csvHeader, ...rows].join("\n")
        : JSON.stringify(
            {
              version: VERSION,
              generatedAt: new Date().toISOString(),
              datasetScope: "viewer_catalog",
              benchmarkCorpusVersion: CORPUS_FACTS.schemaVersion,
              benchmarkCompleteRuns: CORPUS_FACTS.totalCompleteRuns,
              findings: FINDINGS_CATALOG,
              runs: rows,
            },
            null,
            2,
          );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([text], { type: format === "csv" ? "text/csv;charset=utf-8" : "application/json" }),
    );
    link.download = "eridu-empirical-findings." + format;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <section class="research-data">
      <h2>Code and data</h2>
      <p>
        The frozen corpus includes {CORPUS_FACTS.totalCompleteRuns} complete cities from{" "}
        {CORPUS_FACTS.modelCount} models across {CORPUS_FACTS.labCount} labs.{" "}
        {CORPUS_FACTS.totalContinuations} cities have a continuation. The corpus excludes{" "}
        {CORPUS_FACTS.excludedIncompleteRuns} incomplete runs.
      </p>
      <p>
        Downloads reflect the current archive catalog of {cities.length} AI lab runs (all{" "}
        {CORPUS_FACTS.totalCompleteRuns} frozen benchmark worlds plus additional recorded lab runs).
        Missing continuations and exclusions are marked in each record.
      </p>
      <button onClick={() => download("csv")}>Download CSV</button>
      <button onClick={() => download("json")}>Download JSON</button>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(helpers.buildBibtexCitation());
            setMessage("Citation copied");
          } catch {
            setMessage(helpers.buildBibtexCitation());
          }
        }}
      >
        Copy BibTeX
      </button>
      <output>{message}</output>
      <KaggleBrief />
    </section>
  );
}

export function ResearchScreen(props: Props) {
  const { route, theme, scene, presented, runs, settled, load, navigate, lens, setLens, split, splitRatio, setCurtain } =
    props;
  const [start] = useState(() => startOf(route));
  const [tab, setTab] = useState(start.tab);
  const [at, setAt] = useState(start.at);
  const [playing, setPlaying] = useState(() => route.autoplay !== false && !calm());
  const [ended, setEnded] = useState(false);
  // The visitor picked a lens or moved the curtain, so this beat's own choreography stops.
  const [manual, setManual] = useState(false);
  /** Slider position in percent while it is being dragged. */
  const [dragged, setDragged] = useState<number | null>(null);
  const [active, setActive] = useState<FindingBinding>(() =>
    start.tab === "Documentary" ? beatBinding(beatAt(start.at)) : (route.binding ?? bindingFor(route.finding ?? "parity")),
  );
  const film = tab === "Documentary";
  const beat = beatAt(at);
  const [expanded, setExpanded] = useState(false);
  const [seq, setSeq] = useState(0);
  const [landed, setLanded] = useState(-1);
  const [missing, setMissing] = useState(false);
  const [copy, setCopy] = useState("Copy link");
  const [details, setDetails] = useState(false);
  const [fault, setFault] = useState("");
  const inspectSeqRef = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const run = runs.find((r) => r.name === active.runId);
  const waiting = landed !== seq;
  function setAddress(params: Record<string, string>) {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set("screen", "research");
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    history.replaceState(null, "", url);
    const siteUrl = (import.meta.env?.VITE_SITE_URL ?? "").trim() || DEFAULT_SITE_URL;
    const finding = params.finding && params.finding !== "city" ? params.finding : null;
    applyPlatformSeoToDocument(
      resolvePlatformSeo({ screen: "research", finding }, { siteUrl, version: PLATFORM_VERSION }),
      document,
    );
  }
  function show(b: FindingBinding, address: Record<string, string>, retry = false) {
    const token = ++inspectSeqRef.current;
    setActive(b);
    setSeq(token);
    setCopy("Copy link");
    setFault("");
    setDetails(false);
    setAddress(address);
    props.setLightsOut(false);
    if (!settled) return;
    const available = load(b);
    setMissing(!available);
    if (retry && available) props.retry();
  }
  function addressOf(b: FindingBinding, section = tab): Record<string, string> {
    const params: Record<string, string> = {};
    if (section !== "Findings") params.tab = section.toLowerCase();
    if (b.id.startsWith("film-")) return { ...params, tab: section.toLowerCase() };
    params.finding = b.id;
    if (b.id === "city") {
      params.subject = b.runId;
      params.day = String(b.day);
      params.lens = b.lens;
      if (b.compareRunId) params.against = b.compareRunId;
      if ("seat" in b.camera) params.seat = b.camera.seat;
    }
    return params;
  }
  function inspect(b: FindingBinding, section = tab) {
    show(b, addressOf(b, section));
  }
  function seek(next: BeatPosition, options: { quiet?: boolean; retry?: boolean } = {}) {
    const to = beatAt(next);
    if (!options.quiet) {
      const opening = openingLens(to);
      if (opening !== lens || split) soundscape.playLensSwitch(opening);
      else soundscape.playDayChange();
    }
    setAt(next);
    setManual(false);
    setEnded(false);
    const address: Record<string, string> = { chapter: DOCUMENTARY_CHAPTERS[next.chapter]!.id };
    if (next.beat) address.part = String(next.beat + 1);
    show(beatBinding(to), address, options.retry);
  }
  function togglePlaying() {
    soundscape.playUiClick("tap");
    if (ended) seek({ chapter: 0, beat: 0 }, { quiet: true });
    setPlaying(ended || !playing);
  }
  function finishBeat() {
    const next = stepBeat(at, 1);
    if (next) seek(next);
    else {
      setPlaying(false);
      setEnded(true);
    }
  }
  function openTab(next: string) {
    if (next === tab) return;
    soundscape.playUiClick("tab");
    setTab(next);
    list.current?.scrollTo(0, 0);
    if (next === "Documentary") {
      seek(at, { quiet: true });
      return;
    }
    if (film) {
      setPlaying(false);
      props.setLightsOut(false);
      if (split) setCurtain(null);
    }
    setAddress(addressOf(active, next));
  }
  function switchLens(next: DocumentaryLens) {
    setManual(true);
    soundscape.playLensSwitch(next);
    setLens(next);
  }
  function toggleCurtain() {
    setManual(true);
    soundscape.playCurtainWipe(split ? "close" : "open");
    setCurtain(split ? null : { ratio: 0.5, view: lens === "city" ? "policies" : lens });
  }
  function commitCurtain(input: HTMLInputElement) {
    const ratio = Number(input.value) / 100;
    setDragged(null);
    if (!split || Math.abs(ratio - splitRatio) < 0.005) return;
    soundscape.playCurtainWipe(ratio > splitRatio ? "right" : "left");
    setCurtain({ ratio, view: lens });
  }
  function dive() {
    const scripted = film && !manual;
    const curtain = scripted ? beat.curtain : split ? { rightView: lens, ratio: splitRatio } : undefined;
    const chapter = DOCUMENTARY_CHAPTERS[at.chapter]!;
    props.openPlay(
      { ...active, lens: scripted ? beat.lens : lens, curtain },
      film
        ? { tab: "documentary", chapter: chapter.id, part: at.beat + 1, autoplay: false, label: chapter.title }
        : {
            tab: tab.toLowerCase(),
            binding: active,
            autoplay: false,
            label: active.id === "city" ? active.runId : active.claim,
          },
    );
  }
  function city(runId: string, day = 100, view: InfoView = "score", seat?: string, compareRunId?: string) {
    const meta = runs.find((r) => r.name === runId);
    if (meta?.kind === "synthetic") return;
    inspect({
      id: "city",
      runId,
      claim: "Recorded city",
      day,
      era: day > 100 ? "act2" : "act1",
      lens: view,
      camera: seat ? { seat } : { preset: "overview" },
      compareRunId,
      role: "subject",
      metric: { label: "Day 100 score", value: meta?.finalScore?.toLocaleString("en-US") ?? "Unavailable" },
    });
  }
  useEffect(() => {
    if (!settled) return;
    if (film) {
      seek(at, { quiet: true });
      return;
    }
    const q = new URLSearchParams(location.search);
    if (
      !route.binding &&
      route.finding === "city" &&
      q.get("subject") &&
      runs.some((r) => r.name === q.get("subject") && r.kind === "real")
    ) {
      const requested = q.get("lens") ?? "score";
      city(
        q.get("subject")!,
        Math.max(1, Math.min(400, Number(q.get("day")) || 100)),
        DOCUMENTARY_LENSES.find((l) => l.id === requested)?.id ?? "score",
        q.get("seat") ?? undefined,
        q.get("against") ?? undefined,
      );
    } else inspect(active);
  }, [settled]);
  useEffect(() => {
    if (!seq || !settled || missing || seq !== inspectSeqRef.current) return;
    setFault(props.error ?? "");
    if (props.error) return;
    if (!scene || presented?.runName !== active.runId || presented.day !== Math.min(active.day, 100)) return;
    flight(scene, active.camera, film ? beat.camera : undefined);
    const id = window.setTimeout(() => {
      if (seq === inspectSeqRef.current) setLanded(seq);
    }, 900);
    return () => window.clearTimeout(id);
  }, [seq, scene, presented?.runName, presented?.day, props.error, settled, missing]);
  // Dragging or zooming the city means the visitor is looking around, so the film waits.
  useEffect(() => (film ? scene?.onUserCameraInput?.(() => setPlaying(false)) : undefined), [film, scene]);
  useEffect(() => {
    if (film && !waiting && beat.cue === "shutoff") props.setLightsOut(true);
  }, [film, seq, waiting]);
  useEffect(() => {
    const cut = beat.curtain;
    if (!film || waiting || manual || !cut) return;
    let sweep = 0;
    const hold = window.setTimeout(
      () => {
        const from = openingLens(beat) === "city" ? 1 : 0;
        const still = calm();
        soundscape.playCurtainWipe("right");
        setCurtain({ ratio: still ? cut.ratio : from, view: cut.rightView });
        if (still) return;
        const began = performance.now();
        const move = (now: number) => {
          const p = Math.min(1, Math.max(0, now - began) / 1200);
          if (p === 1) {
            setCurtain({ ratio: cut.ratio, view: cut.rightView });
            return;
          }
          scene?.setCurtainSplitLive(from + (cut.ratio - from) * p * p * (3 - 2 * p));
          sweep = requestAnimationFrame(move);
        };
        sweep = requestAnimationFrame(move);
      },
      1000 * (cut.holdSec ?? 0),
    );
    return () => {
      window.clearTimeout(hold);
      cancelAnimationFrame(sweep);
    };
  }, [film, seq, waiting, manual]);
  // Fetch the next city while this beat plays, so the cut lands on time.
  useEffect(() => {
    const next = film && playing && !waiting ? stepBeat(at, 1) : null;
    if (!next) return;
    const to = beatAt(next);
    const meta = runs.find((r) => r.name === to.runId);
    if (!meta || isCorpusOnlyRun(meta)) return;
    void loadPlatformDay(meta, meta.id, Math.min(to.day, 100), undefined, false).catch(() => {
      // The beat itself reports a failed load and offers Retry.
    });
  }, [film, playing, seq, waiting]);
  useEffect(() => {
    if (tab === "Findings")
      list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [tab, active.id]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const target = e.target instanceof Element ? e.target : null;
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        target?.closest("input,textarea,select,[contenteditable=true]")
      )
        return;
      const pressed = e.key.toLowerCase();
      const dir = pressed === "j" ? 1 : pressed === "k" ? -1 : 0;
      if (film) {
        const step = dir || (pressed === "arrowright" ? 1 : pressed === "arrowleft" ? -1 : 0);
        if (pressed === " " && !target?.closest("button,a")) {
          e.preventDefault();
          if (!e.repeat) togglePlaying();
        } else if (step) {
          e.preventDefault();
          const next = stepBeat(at, step);
          if (next) seek(next);
        }
        return;
      }
      if (!dir) return;
      e.preventDefault();
      const n = FINDINGS_CATALOG.length;
      const b = FINDINGS_CATALOG[(Math.max(0, FINDINGS_CATALOG.indexOf(active)) + dir + n) % n]!;
      setTab("Findings");
      inspect(b, "Findings");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const chart = {
    theme,
    expanded,
    onToggleExpand: () => setExpanded(!expanded),
    onOpenRun: (id: string) => city(id),
  };
  const issue = missing ? "This city is unavailable in this catalog." : fault;
  const wipe = film && !manual && beat.curtain ? beat.curtain.label : `City | ${lensLabel(lens)}`;
  const telemetry = (split ? `Split wipe: ${wipe}` : `Live lens: ${lensLabel(lens)}`).toUpperCase();
  return (
    <div class="research-desk" data-mode={film ? "film" : "notebook"}>
      {!issue && (presented?.runName !== active.runId || presented.day !== Math.min(active.day,100)) &&
        <div class="research-opening" role="status">Opening {active.runId}, Day {active.day}</div>}
      <header class="room-bar">
        <button onClick={() => navigate("home")} aria-label="Open ERiDU">
          <OpenEriduWordmark height={36} />
        </button>
        <span aria-current="page">Research</span>
        <button onClick={() => navigate("explore")}>ERiDU Explorer</button>
        <small>{VERSION}</small>
      </header>
      <main class="notebook">
        <nav aria-label="Research sections">
          {tabs.map((t) => (
            <button
              key={t}
              aria-current={tab === t}
              onClick={() => openTab(t)}
            >
              {t}
            </button>
          ))}
        </nav>
        {film && (
          <DocumentaryDeck
            at={at}
            take={seq}
            playing={playing}
            waiting={waiting && !issue}
            telemetry={telemetry}
            canDive={!missing}
            seek={(to) => seek(to)}
            toggle={togglePlaying}
            finish={finishBeat}
            dive={dive}
          />
        )}
        <div ref={list} class="notebook-pages" hidden={film}>
          <Suspense fallback={<p role="status">Opening {tab}…</p>}>
            {tab === "Findings" && (
              <>
                <div class="research-heading">
                  <h1>Findings</h1>
                  <small>J / K · Next / previous</small>
                </div>
                {FINDINGS_CATALOG.map((b, i) => (
                  <button
                    key={b.id}
                    class="finding-row"
                    data-finding-id={b.id}
                    aria-current={active.id === b.id}
                    onClick={() => inspect(b)}
                  >
                    <small>{String(i + 1).padStart(2, "0")}</small>
                    <div>
                      <strong>{b.claim}</strong>
                      <div>
                        {b.metric.label} · <b>{b.metric.value}</b>
                        {b.role === "example" && <em>Example city</em>}
                      </div>
                      {b.caveat && <p>{b.caveat}</p>}
                    </div>
                  </button>
                ))}
              </>
            )}
            {tab === "Scaling" && (
              <>
                <h2>Team size and output</h2>
                <ParityPlate inspect={(id) => inspect(bindingFor(id))} />
                <ScalingCurveSvg {...chart} />
                <RegimeScatterSvg {...chart} />
                <SleepEconomyChart {...chart} />
              </>
            )}
            {tab === "Models" && (
              <>
                <h2>Best Day 100 score by model</h2>
                {MODEL_CARDS_DATA.map((m) => (
                  <button key={m.modelKey} class="model-row" onClick={() => city(m.bestDay100.runId)}>
                    <div>
                      <strong>{m.displayName}</strong>
                      <p>
                        {m.labName} · {m.runCount} cities
                      </p>
                    </div>
                    <b>{m.bestDay100.score.toLocaleString("en-US")}</b>
                  </button>
                ))}
              </>
            )}
            {tab === "After Day 100" && (
              <>
                <h2>{`After the agents leave · ${CORPUS_FACTS.totalContinuations} runs`}</h2>
                <Overtake open={() => inspect(bindingFor("overtake"))} />
                <button
                  type="button"
                  class="research-overtake-focus"
                  onClick={() => inspect(bindingFor("overtake"))}
                >
                  Focus Day 167 overtake in 3D →
                </button>
                <RegimeExplorer theme={theme} onOpenAct2Run={(id, d) => city(id, d)} />
              </>
            )}
            {tab === "Compare" && (
              <>
                <RunDiffView
                  key={active.runId}
                  initialRunA={active.runId}
                  initialRunB={
                    active.compareRunId ??
                    (active.runId === "astra-castle-n20-01" ? "astra-castle-n20-02" : "astra-castle-n20-01")
                  }
                  theme={theme}
                  onOpenComparison={(a, b, d) => city(a, d, "score", undefined, b)}
                />
                <SeedVarianceView theme={theme} onOpenPair={(a, b) => city(a, 100, "score", undefined, b)} />
              </>
            )}
            {tab === "Networks" && (
              <NetworkDivergenceView onOpenDayLens={(id, d, l, s) => city(id, d, l, s)} />
            )}
            {tab === "Data" && <Data {...props} />}
          </Suspense>
        </div>
      </main>
      <aside
        class="evidence"
        data-expanded={details || !!issue}
        data-testid="evidence-strip"
        data-run={active.runId}
        data-day={active.day}
        data-lens={lens}
        aria-busy={waiting && !issue}
      >
        <button class="evidence-more" aria-expanded={details} onClick={() => setDetails(!details)}>
          {details ? "Less" : "Details"}
        </button>
        <div class="evidence-actions">
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(location.href);
                setCopy("Copied");
              } catch {
                setCopy("Copy unavailable");
              }
            }}
          >
            {copy}
          </button>
          <button class="desk-dive" disabled={missing} onClick={dive}>
            Dive in &amp; Explore →
          </button>
        </div>
        <div class="evidence-metric" data-day={active.day}>
          {active.metric.label} ·{" "}
          <output key={landed} class={waiting ? "" : "landed"}>
            {active.metric.value}
          </output>
          {active.compareRunId && <small> · Compare {active.compareRunId}</small>}
        </div>
        <div class="evidence-name">
          <b>{active.runId}</b> · {run?.modelName ?? run?.modelId} · {run?.agents} {run?.agents === 1 ? "agent" : "agents"} · Seed{" "}
          {run?.seed ?? "unknown"} · Day {active.day}
        </div>
        {(active.day > 100 || active.era === "act2") && <p>{ACT2_HONESTY_CAVEAT}</p>}
        {issue && (
          <div role="alert">
            {issue}{" "}
            <button
              onClick={() => {
                if (missing) props.reloadCatalog();
                else if (film) seek(at, { quiet: true, retry: true });
                else show(active, addressOf(active), true);
              }}
            >
              Retry
            </button>
          </div>
        )}
        <nav aria-label="City lens and curtain">
          {DOCUMENTARY_LENSES.map((v) => (
            <button key={v.id} aria-pressed={lens === v.id} onClick={() => switchLens(v.id)}>
              {v.label}
            </button>
          ))}
          <span class="evidence-curtain">
            <button aria-pressed={split} onClick={toggleCurtain}>
              Curtain
            </button>
            <input
              type="range"
              min="4"
              max="96"
              aria-label="Curtain position"
              disabled={!split}
              value={dragged ?? Math.round(splitRatio * 100)}
              onInput={(e) => {
                const value = Number(e.currentTarget.value);
                setManual(true);
                setDragged(value);
                scene?.setCurtainSplitLive(value / 100);
              }}
              onPointerUp={(e) => commitCurtain(e.currentTarget)}
              onKeyUp={(e) => commitCurtain(e.currentTarget)}
            />
          </span>
        </nav>
      </aside>
    </div>
  );
}
