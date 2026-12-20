import { useEffect, useState } from "preact/hooks";
import { EpisodePlayer, EpisodeResumePill, bindEpisodeEngineProps } from "../episode/episode-player";
import { EpisodeShelf } from "../episode/episode-shelf";
import { resolvePublicUrl } from "../run-adapter";
import type { EpisodeEngine } from "../episode/episode-engine";
import type { AfterlifeSeries } from "../types";
import type { useEpisodeRoom } from "./screens";
import { ScreenIcon } from "../assets/icons";
import { CORPUS_FACTS } from "../corpus-facts";
import { plural } from "../ui/kit";
import { FEATURE } from "./platform-manifest";
import type { Navigate } from "./screens";
import "./platform.css";

function EpisodeTitle() {
  return <>
    <h2>Episode {FEATURE.episode} · {FEATURE.title}</h2>
    <p class="episode-facts">{FEATURE.facts}</p>
  </>;
}

export interface HomeWorldCard {
  id: string;
  title: string;
  subtitle: string;
  detail: string;
  accentHex: string;
}

export function HomeDoor({
  open,
  navigate,
  atlas,
  liveStat,
  poolTotal,
  featuredWorlds = [],
  onDiveWorld,
}: {
  open: boolean;
  navigate: Navigate;
  atlas: () => void;
  liveStat?: string;
  poolTotal?: number;
  featuredWorlds?: readonly HomeWorldCard[];
  onDiveWorld?: (runId: string) => void;
}) {
  const [leaving, setLeaving] = useState(open);
  useEffect(() => {
    if (open) { setLeaving(true); return; }
    const timer = window.setTimeout(() => setLeaving(false), 240);
    return () => window.clearTimeout(timer);
  }, [open]);
  if (!open && !leaving) return null;
  const worldCount =
    typeof poolTotal === "number" && Number.isFinite(poolTotal) && poolTotal > 0
      ? poolTotal
      : CORPUS_FACTS.totalCompleteRuns;
  return <aside class={"door-sheet home-door" + (open ? "" : " leaving")} inert={!open} aria-label="Project ERiDU">
    <div class="door-brand-head">
      <h1>
        <svg
        class="door-lockup"
        viewBox="36 -22 952 440"
        fill="currentColor"
        role="img"
        aria-label="Project ERiDU"
      >
        <defs>
          <clipPath id="welcome-above-horizon">
            <rect x="0" y="-22" width="1024" height="285" />
          </clipPath>
          <radialGradient id="welcome-sun-grad" cx="50%" cy="46%" r="56%">
            <stop offset="0%" stop-color="#ffd9a3" />
            <stop offset="56%" stop-color="#f08a45" />
            <stop offset="100%" stop-color="#e0703a" />
          </radialGradient>
        </defs>
        <g fill-rule="evenodd" opacity="0.9" transform="translate(224.3 9.3) scale(0.84)">
          <path d="M51 14H64.4V26.1A46 44.5 0 1 1 64.4 88.9V129H51ZM64.4 57.5A32.6 31.1 0 1 0 129.6 57.5A32.6 31.1 0 1 0 64.4 57.5Z" />
          <path d="M158 14H171.4V23.7A40 40 0 0 1 198 13.6H206V27H198A26.6 26.6 0 0 0 171.4 53.6V102H158Z" />
          <path d="M263 13A47 44.5 0 1 1 263 102A47 44.5 0 1 1 263 13ZM263 26.4A33.6 31.1 0 1 0 263 88.6A33.6 31.1 0 1 0 263 26.4Z" />
          <path d="M334.3 -14.3A7.8 7.8 0 1 1 334.3 1.3A7.8 7.8 0 1 1 334.3 -14.3ZM327.6 14H341V102A27 27 0 0 1 314 129H308V115.6H314A13.6 13.6 0 0 0 327.6 102Z" />
          <path d="M448.8 61.2H370.6A32.6 31.1 0 0 0 428.4 77H444.4A46 44.5 0 1 1 448.8 61.2ZM371.8 48.6H434.2A32.6 31.1 0 0 0 371.8 48.6Z" />
          <path d="M550.3 36H533.6A32.6 31.1 0 1 0 533.6 79H550.3A46 44.5 0 1 1 550.3 36Z" />
          <path d="M576 -10H589.4V14H610V27H589.4V75A13.6 13.6 0 0 0 603 88.6H614V102H603A27 27 0 0 1 576 75V27H562V14H576Z" />
        </g>
        <g clip-path="url(#welcome-above-horizon)">
          <g fill="var(--dawn-orange)">
            <path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z" />
            <path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z" />
            <path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z" />
            <path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z" />
            <path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z" />
          </g>
          <circle cx="505.14" cy="207.86" r="39.82" fill="url(#welcome-sun-grad)" />
        </g>
        <g fill-rule="evenodd">
          <path d="M51 209.2H240V253.2L105 253.4L103 254L102.9 280L104 281.2H230L230.8 283V323L230 323.7L104 323.8L103 325L102.9 351L103.3 352L105 352.4L242 352.6V405.2L50.5 405L50.3 210Z" />
          <path d="M255 209.5L256 209.1H381L391 210L401 211.8L412 215.8L421 220.7L429.9 228L435.4 234L439.4 240L444.1 250L446 256L447.9 266L448.2 275L448 287L447 293.2L445 301L442.3 308L436.1 318L426 328.2L420 332.4L409 337.5L408 339L458.3 405H395L351 343.2L305 342.9L304 343.4L303.7 345L303.5 405L255 405.1ZM303.7 255V294L303.8 295L305 295.5L383 295.4L389 293.3L393.6 290L397.4 285L399.4 280L399.5 271L397.3 265L392 258.8L386 255.6L380 254.5H305Z" />
          <path d="M476 263.3L533 263.1L534.4 264L534 405.2L475.7 405Z" />
          <path d="M564 209.2L669 209.1L687 210.9L696 212.8L712 218.5L727 227L737 235L748.2 248L753.3 256L756.2 262L761.7 278L764.6 296L764.5 316L762.6 329L760.6 337L758 345L754.1 354L748.2 364L741.4 373L732 382.4L724 388.5L717 392.7L702 399.4L692 402.5L683 404.4L674 405.4L564 405.3L563.6 404V210ZM612 256V352L612.5 353L671 353.2L680 351.2L687 348.4L695 343.5L700.1 339L706.5 331L711.5 320L713.5 312V297L711.5 288L708.5 281L705.7 276L699 268L694 264.1L686 259.7L677 256.5L672 255.6L613 255.4Z" />
          <path d="M773 209.3L825 209.2L825.4 313L826.5 320L828.3 326L834.4 337L842 344.6L846 347.5L853 351L859 353.2L864 354.2L873 354.8L882 354.2L887 353L892 351.4L900 347.3L907 341.8L912.2 336L915.4 331L918.3 324L920.2 315V210L921 209.1L973 209.4L973.3 326L972.3 335L969.5 348L964.5 361L958.5 372L951.5 381L946 386.4L938 392.6L928 398.4L919 402.4L910 405.4L897 408.2L889 409.2L875 409.7L856 409.1L844 407.3L832 404.2L822 400.5L814 396.3L803 389.2L798.6 385L788.9 374L781.8 362L776.1 346L773.4 331L772.5 314V210Z" />
        </g>
      </svg>
      </h1>
      <p class="door-tagline">A hundred days of intelligence. Three hundred days of consequence.</p>
    </div>

    <div class="door-episode">
      <div class="door-section-head">
        <EpisodeTitle/>
        {liveStat && <p class="door-live-stat" aria-label="Featured world stats">{liveStat}</p>}
      </div>
      <div class="door-mode-row">
        <button class="door-primary" type="button" onClick={() => navigate("watch")} title="Guided cinematic story: Watch Episode 1">
          <ScreenIcon screen="watch" size={18}/>
          <span>Episode mode</span>
        </button>
        <button class="door-secondary" type="button" onClick={atlas} title="Browse all recorded worlds in Explore mode">
          <ScreenIcon screen="explore" size={17}/>
          <span>Explore · {plural(worldCount, "world")}</span>
        </button>
      </div>
    </div>

    {featuredWorlds.length > 0 && onDiveWorld && (
      <div class="door-worlds">
        <div class="door-worlds-head">
          <span class="door-worlds-title">Dive into a world</span>
          <span class="door-worlds-hint">Opens in Explore · Day 1</span>
        </div>
        <div class="door-worlds-grid" role="group" aria-label="Featured worlds starting at Day 1">
          {featuredWorlds.slice(0, 4).map((w) => (
            <button
              key={w.id}
              type="button"
              class="door-world-card"
              style={`--world-accent:${w.accentHex}`}
              onClick={() => onDiveWorld(w.id)}
              title={`Open ${w.title} in Explore mode from Day 1`}
            >
              <div class="door-world-top">
                <span class="door-world-name">{w.title}</span>
                <span class="door-world-day">Day 1 →</span>
              </div>
              <span class="door-world-sub">{w.subtitle}</span>
              <span class="door-world-detail">{w.detail}</span>
            </button>
          ))}
        </div>
      </div>
    )}
  </aside>;
}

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

function ScoreTrace({ series, day }: { series: AfterlifeSeries; day: number }) {
  const point = series.points.find(p => p.day === day);
  if (!point || series.runName !== FEATURE.run || series.lastScore <= 0 || series.lastDay <= FEATURE.day) return null;
  const x = (n: number) => 2 + 196 * (n - FEATURE.day) / (series.lastDay - FEATURE.day);
  const y = (score: number) => 24 - 21 * score / series.lastScore;
  const path = series.points.filter(p => p.day <= day).map(p => x(p.day).toFixed(2) + "," + y(p.score).toFixed(2)).join(" ");
  return <div class="episode-score-trace">
    <svg viewBox="0 0 200 27" aria-hidden="true">
      <path d="M2 24H198" stroke="currentColor" opacity=".3"/>
      <polyline fill="none" stroke="currentColor" stroke-width="1.5" points={path}/>
      <circle cx={x(day)} cy={y(point.score)} r="2.5" fill="currentColor"/>
    </svg>
    <span>Score {point.score.toLocaleString("en-US")}</span>
  </div>;
}

function Playback({ engine, room, muted, sharing, toggleSound, navigate, atlas }: WatchProps & { engine: EpisodeEngine }) {
  const [state, setState] = useState(() => engine.getState());
  useEffect(() => {
    setState(engine.getState());
    return engine.subscribe(setState);
  }, [engine]);
  return <EpisodePlayer {...bindEpisodeEngineProps(engine, {
    onStepInside: room.step, onClose: () => navigate("home"),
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
      if (entry.number !== FEATURE.episode) return;
      setShelf(false);
      if (room.active) engine?.play();
    }}
    onExploreCity={entry => { setShelf(false); exploreCity(entry.runId); }}
    onClose={() => setShelf(false)}/>;
  if (engine && (room.active || room.retracting)) return <>
    <Playback {...props} engine={engine}/>
    {room.active && room.context.chapter === 6 && props.series && props.day < props.series.lastDay &&
      <ScoreTrace series={props.series} day={props.day}/>}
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

  return <aside class="door-sheet watch-preview" aria-label="Episode 1">
    <EpisodeTitle/>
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
