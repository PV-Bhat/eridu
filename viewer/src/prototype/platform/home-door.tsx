import { useEffect, useState } from "preact/hooks";
import { EpisodePlayer, EpisodeResumePill, bindEpisodeEngineProps } from "../episode/episode-player";
import { EpisodeShelf } from "../episode/episode-shelf";
import { resolvePublicUrl } from "../run-adapter";
import type { EpisodeEngine } from "../episode/episode-engine";
import type { AfterlifeSeries } from "../types";
import type { useEpisodeRoom } from "./screens";
import { ScreenIcon } from "../assets/icons";
import { getEpisodeById, type EpisodeManifestEntry } from "./episode-registry";
import type { Navigate } from "./screens";
import "./platform.css";
export { OpenEriduLanding, type OpenCityRunOptions } from "./open-eridu-landing";

interface WatchProps {
  room: ReturnType<typeof useEpisodeRoom>;
  navigate: Navigate;
  atlas: () => void;
  exploreCity: (run: string) => void;
  muted: boolean;
  toggleSound: () => void;
  dark: boolean;
  sharing: boolean;
  available: boolean;
  series: AfterlifeSeries | null;
  day: number;
}

function ScoreTrace({ series, day, story }: { story: EpisodeManifestEntry; series: AfterlifeSeries; day: number }) {
  const point = series.points.find(p => p.day === day);
  if (!point || series.runName !== story.runId || series.lastScore <= 0 || series.lastDay <= story.day) return null;
  const x = (n: number) => 2 + 196 * (n - story.day) / (series.lastDay - story.day);
  const y = (score: number) => 24 - 21 * score / series.lastScore;
  const path = series.points.filter(p => p.day <= day).map(p => x(p.day).toFixed(2) + "," + y(p.score).toFixed(2)).join(" ");
  return <div class="episode-score-trace">
    <svg viewBox="0 0 200 27" aria-hidden="true">
      <path d="M2 24H198" stroke="currentColor" opacity=".3"/>
      <polyline fill="none" stroke="currentColor" stroke-width="1.5" points={path}/>
      <circle cx={x(day)} cy={y(point.score)} r="2.5" fill="currentColor"/>
    </svg>
    <span>Zero AI · Day {day} · {point.score.toLocaleString("en-US")}</span>
  </div>;
}

function Playback({ engine, room, muted, sharing, toggleSound, navigate, atlas }: WatchProps & { engine: EpisodeEngine }) {
  const [state, setState] = useState(() => engine.getState());
  useEffect(() => {
    setState(engine.getState());
    return engine.subscribe(setState);
  }, [engine]);
  return <EpisodePlayer {...bindEpisodeEngineProps(engine, {
    onStepInside: room.step, onClose: () => navigate("play"),
    onSeeAllWorlds: atlas, onToggleMute: toggleSound,
  })} state={room.displayDay(state.day) === state.day ? state : { ...state, day: room.displayDay(state.day) }}
    muted={muted} keyboardEnabled={room.active && !sharing && !room.shelf}/>;
}

export function WatchRoom(props: WatchProps) {
  const { room, dark, available, exploreCity, sharing, atlas } = props;
  const { engine, shelf, setShelf, loadState } = room;

  if (shelf) return <EpisodeShelf catalogUrl={resolvePublicUrl("/episodes/catalog.json")} isDark={dark}
    keyboardEnabled={!sharing} activeEpisodeId={engine?.manifest.id}
    onWatchEpisode={entry => {
      if (getEpisodeById(entry.number)?.status !== "playable" || entry.number !== room.story.number) return;
      setShelf(false);
      if (room.active) engine?.play();
    }}
    onExploreCity={entry => { setShelf(false); exploreCity(entry.runId); }}
    onClose={() => setShelf(false)}/>;
  if (engine && (room.active || room.retracting)) return <>
    <Playback {...props} engine={engine}/>
    {room.active && room.context.chapter === 6 && props.series && props.day < props.series.lastDay &&
      <ScoreTrace story={room.story} series={props.series} day={props.day}/>}
  </>;

  const handlePreviewPlay = () => {
    if (engine) {
      engine.play();
      return;
    }
    room.retry();
  };

  const hasFraction = typeof loadState.fraction === "number" && Number.isFinite(loadState.fraction);
  const pct = hasFraction ? Math.round(Math.max(0, Math.min(1, loadState.fraction!)) * 100) : null;
  const statusLabel =
    loadState.phase === "fetching"
      ? "Fetching episode"
      : pct !== null
        ? `Loading day ${loadState.day} · ${pct}%`
        : `Loading day ${loadState.day}`;

  return <aside class="door-sheet watch-preview" aria-label={room.story.title}>
    <h2>Episode {room.story.number} · {room.story.title}</h2><p>{room.story.facts}</p>
    {room.error ? (
      <>
        <p role="status">{room.error}</p>
        <button class="door-primary" type="button" onClick={room.retry}>Retry episode</button>
      </>
    ) : !available ? (
      <p role="status">The featured run is unavailable in this archive.</p>
    ) : loadState.phase === "ready" && engine ? (
      <button class="door-primary" type="button" onClick={handlePreviewPlay}>
        <ScreenIcon screen="watch" size={18}/>Play
      </button>
    ) : (
      <div class="watch-loading-state">
        <div
          class={"watch-progress" + (pct === null ? " is-indeterminate" : "")}
          role="progressbar"
          aria-label={statusLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct ?? undefined}
        >
          <div class="watch-progress-fill" style={pct !== null ? { width: `${pct}%` } : undefined}/>
        </div>
        <p class="watch-loading-label" role="status">{statusLabel}</p>
      </div>
    )}
    <button class="door-secondary" type="button" onClick={atlas}>
      <ScreenIcon screen="explore" size={19}/>Explore a city
    </button>
  </aside>;
}

export function ResumeEpisode({ room, navigate }: Pick<WatchProps, "room" | "navigate">) {
  return <EpisodeResumePill visible={!!room.inside} steppedInside={room.inside}
    onResume={() => { room.resume(); navigate("watch"); }} onDismiss={room.dismiss}/>;
}
