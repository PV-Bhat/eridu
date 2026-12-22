/**
 * Project ERiDU — Studio Room Screen (`studio/studio-screen.tsx`, Sprint 8 §III-E)
 *
 * Single header ("Studio") + one plain shot line (raw export path behind Details),
 * single exit ("Return to Explore"), and 5 clean tabs:
 *   Shot · Blueprints · Moment cards · Episodes · Audio
 */

import type { JSX } from "preact";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CoastalAmbienceAct } from "../ambient-city-sfx";
import { ScreenIcon } from "../assets/icons";
import type { EpisodeChapter, EpisodeManifestV1, StepInsideTarget } from "../episode/episode-manifest";
import type { StoryCardMomentInput, StoryCardQuote } from "../episode/story-cards-export";
import { atmospherePalette, resolveAtmospherePreset } from "../living-city";
import type { SoundscapeMode } from "../soundscape";
import { CameraMenu, type ShowcaseCameraPreset } from "../ui/camera-menu";
import "./studio-screen.css";

const DirectorCueStrip = lazy(() =>
  import("../episode/director-cue-strip").then((m) => ({ default: m.DirectorCueStrip })),
);
const StoryCardsExport = lazy(() =>
  import("../episode/story-cards-export-panel").then((m) => ({ default: m.StoryCardsExport })),
);
const DawnAudioDock = lazy(() =>
  import("../ui/dawn-audio-dock").then((m) => ({ default: m.DawnAudioDock })),
);

function StudioLazyFallback({ label }: { label: string }) {
  return (
    <p class="st-empty-note" role="status" aria-live="polite">
      Loading {label}…
    </p>
  );
}

const STUDIO_EPISODE_PATHS = [
  "episodes/ep1.json",
  "episodes/ep2.json",
  "episodes/ep3.json",
  "episodes/trailer-90s.json",
] as const;

let studioEpisodesCache: EpisodeManifestV1[] | null = null;

async function loadStudioEpisodes(signal?: AbortSignal): Promise<EpisodeManifestV1[]> {
  if (studioEpisodesCache) return studioEpisodesCache;
  const base = (import.meta.env?.BASE_URL ?? "/").replace(/\/?$/, "/");
  const loaded: EpisodeManifestV1[] = [];
  for (const rel of STUDIO_EPISODE_PATHS) {
    try {
      const res = await fetch(`${base}${rel}`, { signal });
      if (!res.ok) continue;
      const data = (await res.json()) as EpisodeManifestV1;
      if (data && typeof data.id === "string" && Array.isArray(data.chapters)) {
        loaded.push(data);
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }
  if (loaded.length > 0) studioEpisodesCache = loaded;
  return loaded;
}

export type StudioTabId = "shot" | "blueprints" | "cards" | "episodes" | "audio" | "tools" | "cues";
type CanonicalStudioTabId = "shot" | "blueprints" | "cards" | "episodes" | "audio";

function normalizeStudioTab(tab?: StudioTabId): CanonicalStudioTabId {
  if (tab === "blueprints" || tab === "cards" || tab === "audio" || tab === "episodes" || tab === "shot") {
    return tab;
  }
  if (tab === "cues") return "episodes";
  return "shot";
}

export interface StudioAudioBindings {
  muted: boolean;
  musicVolume: number;
  ambienceVolume: number;
  mode?: SoundscapeMode;
  act?: CoastalAmbienceAct;
  onToggleMute: () => void;
  onMusicVolumeChange: (volume: number) => void;
  onAmbienceVolumeChange: (volume: number) => void;
}

export interface StudioPlaybackBindings {
  playing: boolean;
  speed: number;
  day: number;
  totalDays: number;
  onTogglePlay: () => void;
  onSetSpeed: (speed: number) => void;
  onStepDay: (delta: number) => void;
  onReplayFromStart: () => void;
}

export interface StudioShotReadout {
  /** Active city / run display title (e.g. "astra-castle-n20-02"). */
  cityLabel?: string;
  /** Canonical run identifier or export path (e.g. "runs/astra-castle-n20-02/export"). */
  runId?: string;
  /** Current day number (e.g. 100). */
  day?: number;
  /** Current era label or code ("act1" | "act2" | "Act I" | "Act II" | "swarm" | "machine"). */
  era?: string;
  /** Active atmosphere preset id or label. */
  atmosphere?: string;
  /** Active camera preset name. */
  cameraPreset?: string;
  /** Live camera azimuth / yaw in degrees. */
  cameraYawDeg?: number;
  /** Live camera elevation / pitch in degrees. */
  cameraPitchDeg?: number;
  /** Live camera distance from target in world meters. */
  cameraDistance?: number;
  /** Active lens name (e.g. "City", "Policies", "Trade"). */
  lens?: string;
  /** Optional alias for active lens name. */
  activeLens?: string;
  /** Currently selected agent seat or display label. */
  selectedAgent?: string | null;
  /** Currently followed agent seat or display label. */
  followedAgent?: string | null;
  /** Optional human-readable display name for the selected/followed agent. */
  selectedAgentLabel?: string | null;
  /** Optional model display name for inherited Moment Card provenance. */
  modelDisplay?: string;
  /** Optional lab name for inherited Moment Card provenance. */
  labName?: string;
  /** Optional verbatim quote inherited into Moment Cards. */
  quote?: StoryCardQuote | null;
}

export type StudioShotContext = StudioShotReadout;

export interface StudioScreenProps {
  /** Legacy prop preserved for compatibility with frozen `index.tsx` callers. */
  onOpenDirector?: () => void;
  onOpenBlueprint: () => void;
  onOpenCityCraft: () => void;
  onOpenPhotoMode: () => void;
  onOpenNewRun: () => void;
  /** Explicit callback to return straight to the Explore room. */
  onReturnToExplore?: () => void;
  /** Alias callback matching Explore navigation naming. */
  onOpenExplore?: () => void;
  onClose?: () => void;
  /** Live camera and atmosphere state for the shot readout & sub-tab inheritance. */
  shot?: StudioShotReadout;
  /** Initial Studio workspace tab (defaults to `"shot"`). */
  initialTab?: StudioTabId;
  /** Episode manifests shown in Episodes & Moment cards tabs. */
  episodeManifests?: readonly EpisodeManifestV1[];
  /** Chapter jump callback from the Episodes cue sheet. */
  onJumpEpisodeChapter?: (manifest: EpisodeManifestV1, chapterIndex: number, startSec: number) => void;
  /** Evidence deep-link callback from the Episodes cue sheet. */
  onOpenEvidence?: (target: StepInsideTarget, chapter: EpisodeChapter) => void;
  /** Live Dawn audio bindings for the Audio tab. */
  audio?: StudioAudioBindings;
  /** Live playback & speed controls so Studio runs without pausing the city. */
  playback?: StudioPlaybackBindings;
  /** Toggle clean-frame hide-UI mode (also bound to H). */
  onToggleCleanFrame?: () => void;
  /** Live 3D WebGL frame capture callback (`scene.captureDataUrl()`) for Moment cards. */
  onCaptureFrame?: () => string | null;
  /** Camera preset selector for shared `CameraMenu` inside Shot tab. */
  onSelectCameraPreset?: (preset: ShowcaseCameraPreset) => void;
  /** Reset to free orbit for shared `CameraMenu`. */
  onResetFreeOrbit?: () => void;
  /** Open a ready-made side-by-side run comparison (e.g. solo vs 10-agent Astra pair). */
  onOpenRunPair?: (runA: string, runB: string) => void;
}

type StudioToolId = "citycraft" | "photo" | "newrun";

interface StudioToolItem {
  id: StudioToolId;
  title: string;
  description: string;
  onOpen: () => void;
}

function isAct2Shot(day?: number, era?: string): boolean {
  if (typeof day === "number" && Number.isFinite(day) && day > 100) return true;
  if (!era) return false;
  return /^(act\s*2|act\s*ii|machine)$/i.test(era.trim());
}

function formatLensLabel(raw?: string): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function normalizeSkyId(raw?: string): string | null {
  const trimmed = (raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!trimmed) return null;
  return resolveAtmospherePreset(trimmed as Parameters<typeof resolveAtmospherePreset>[0]);
}

function cleanPlainWorldName(shot?: StudioShotReadout): string | null {
  if (!shot) return null;
  if (shot.modelDisplay?.trim()) return shot.modelDisplay.trim();
  const raw = (shot.cityLabel || shot.runId || "").trim();
  if (!raw) return null;
  const cleaned = raw
    .replace(/^runs\//i, "")
    .replace(/\/(export|live)$/i, "")
    .trim();
  if (/^astra-castle/i.test(cleaned)) return "GPT-6.2 Astra";
  return cleaned;
}

/** Normalize any sky preset id or alias to the exact label shown in `ui/atmosphere-selector.tsx`. */
export function formatStudioAtmosphere(raw?: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return atmospherePalette("golden_harbor").label;
  return atmospherePalette(resolveAtmospherePreset(trimmed as Parameters<typeof resolveAtmospherePreset>[0])).label;
}

/** Build a Moment Card input directly from the live Studio shot context. */
export function buildMomentFromStudioShot(shot?: StudioShotReadout): StoryCardMomentInput | null {
  if (!shot) return null;
  const runId = (shot.cityLabel || shot.runId || "").trim();
  const hasDay = typeof shot.day === "number" && Number.isFinite(shot.day);
  if (!runId && !hasDay) return null;

  const day = hasDay ? Math.max(1, Math.round(shot.day!)) : 1;
  const act2 = isAct2Shot(shot.day, shot.era);
  const lens = (shot.activeLens || shot.lens || "").trim() || undefined;
  const agentSeat = (shot.followedAgent || shot.selectedAgent || "").trim() || null;
  const agentLabel = (shot.selectedAgentLabel || agentSeat || "").trim() || null;
  const worldLabel = cleanPlainWorldName(shot);
  const lensTitle = lens ? `${formatLensLabel(lens)} lens` : null;

  return {
    title: agentLabel
      ? `${agentLabel} · day ${day}`
      : worldLabel
        ? `${worldLabel} · day ${day}`
        : lensTitle
          ? `${lensTitle} · day ${day}`
          : `City moment · day ${day}`,
    subtitle: act2 ? "Act II · Autonomous era" : "Act I · Live observatory",
    runId: runId.replace(/^runs\//i, "").replace(/\/(export|live)$/i, "") || "eridu-city",
    modelDisplay: shot.modelDisplay ?? worldLabel ?? undefined,
    labName: shot.labName,
    day,
    era: act2 ? "act2" : "act1",
    lens,
    followSeat: agentSeat,
    sky: normalizeSkyId(shot.atmosphere),
    quote: shot.quote ?? null,
  };
}

function formatPoseReadout(shot?: StudioShotReadout): string | null {
  if (!shot) return null;
  const parts: string[] = [];
  if (typeof shot.cameraYawDeg === "number" && Number.isFinite(shot.cameraYawDeg)) {
    parts.push(`${Math.round(shot.cameraYawDeg)}° yaw`);
  }
  if (typeof shot.cameraPitchDeg === "number" && Number.isFinite(shot.cameraPitchDeg)) {
    parts.push(`${Math.round(shot.cameraPitchDeg)}° pitch`);
  }
  if (typeof shot.cameraDistance === "number" && Number.isFinite(shot.cameraDistance)) {
    parts.push(`${Math.round(shot.cameraDistance)}m`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function StudioToolIcon({ id }: { id: StudioToolId | "blueprint" }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      class="st-tool-icon"
      aria-hidden="true"
      focusable="false"
    >
      {id === "blueprint" && (
        <g>
          <rect x="4" y="4.5" width="16" height="15" rx="1.5" fill="currentColor" fillOpacity={0.1} />
          <path d="M4 9.5h16" />
          <path d="M9.5 9.5v10" />
          <path d="M13 13.5h4" />
          <path d="M13 16.5h3" />
        </g>
      )}
      {id === "citycraft" && (
        <g>
          <path d="M5 19V5l14 14H5Z" fill="currentColor" fillOpacity={0.1} />
          <path d="M8.5 15.5v-4.2l4.2 4.2H8.5Z" />
          <path d="M10.5 19v-1.4M13.5 19v-1.4" />
        </g>
      )}
      {id === "photo" && (
        <g>
          <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.4l1.2-2h5.8l1.2 2h2.4A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5v-9Z" fill="currentColor" fillOpacity={0.1} />
          <circle cx="12" cy="13" r="3.2" />
        </g>
      )}
      {id === "newrun" && (
        <g>
          <circle cx="12" cy="12" r="7.8" fill="currentColor" fillOpacity={0.1} />
          <path d="M12 8.2v7.6M8.2 12h7.6" />
        </g>
      )}
    </svg>
  );
}

const STUDIO_TABS: ReadonlyArray<{ id: CanonicalStudioTabId; label: string }> = [
  { id: "shot", label: "Shot" },
  { id: "blueprints", label: "Blueprints" },
  { id: "cards", label: "Moment cards" },
  { id: "episodes", label: "Episodes" },
  { id: "audio", label: "Audio" },
];

export function StudioScreen({
  onOpenDirector,
  onOpenBlueprint,
  onOpenCityCraft,
  onOpenPhotoMode,
  onOpenNewRun,
  onReturnToExplore,
  onOpenExplore,
  onClose,
  shot,
  initialTab = "shot",
  episodeManifests,
  onJumpEpisodeChapter,
  onOpenEvidence,
  audio,
  playback,
  onToggleCleanFrame,
  onCaptureFrame,
  onSelectCameraPreset,
  onResetFreeOrbit,
  onOpenRunPair,
}: StudioScreenProps) {
  const [activeTab, setActiveTab] = useState<CanonicalStudioTabId>(() => normalizeStudioTab(initialTab));
  const [folded, setFolded] = useState(false);
  const [selectedEpIdx, setSelectedEpIdx] = useState(0);
  const [fetchedManifests, setFetchedManifests] = useState<readonly EpisodeManifestV1[]>(
    () => studioEpisodesCache ?? [],
  );
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false);
  const [activeCameraPreset, setActiveCameraPreset] = useState<ShowcaseCameraPreset | null>(null);
  const cameraMenuWrapRef = useRef<HTMLDivElement>(null);
  const [localMuted, setLocalMuted] = useState(false);
  const [localMusicVol, setLocalMusicVol] = useState(0.55);
  const [localAmbienceVol, setLocalAmbienceVol] = useState(0.45);

  const manifests =
    episodeManifests && episodeManifests.length > 0 ? episodeManifests : fetchedManifests;
  const activeManifest = useMemo(
    () => manifests[Math.max(0, Math.min(manifests.length - 1, selectedEpIdx))] ?? manifests[0] ?? null,
    [manifests, selectedEpIdx],
  );

  useEffect(() => {
    if (episodeManifests && episodeManifests.length > 0) return;
    if (activeTab !== "episodes" && activeTab !== "cards") return;
    if (fetchedManifests.length > 0) return;
    const ac = new AbortController();
    setEpisodesLoading(true);
    void loadStudioEpisodes(ac.signal)
      .then((list) => {
        if (!ac.signal.aborted) setFetchedManifests(list);
      })
      .catch(() => {
        // Offline or aborted fetch degrades gracefully to empty/fallback state.
      })
      .finally(() => {
        if (!ac.signal.aborted) setEpisodesLoading(false);
      });
    return () => ac.abort();
  }, [activeTab, episodeManifests, fetchedManifests.length]);

  useEffect(() => {
    if (!onClose || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (cameraMenuOpen) {
          setCameraMenuOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, cameraMenuOpen]);

  const shotTools: StudioToolItem[] = [
    {
      id: "photo",
      title: "Photo mode",
      description: "Clear every panel to frame and save the live 3D shot",
      onOpen: onOpenPhotoMode,
    },
    {
      id: "citycraft",
      title: "City craft",
      description: "Architectural style, waterfront details, and city tier preview",
      onOpen: onOpenCityCraft,
    },
    {
      id: "newrun",
      title: "New run & submit city",
      description: "Launch a multi-agent civilization run or submit a verified city PR",
      onOpen: onOpenNewRun,
    },
  ];

  const atmosphereLabel = formatStudioAtmosphere(shot?.atmosphere);
  const poseTag = formatPoseReadout(shot);
  const plainWorldName = cleanPlainWorldName(shot);
  const rawExportPath = (shot?.runId || "").trim() || null;
  const activeLensLabel = formatLensLabel(shot?.activeLens || shot?.lens);
  const activeDay = typeof shot?.day === "number" && Number.isFinite(shot.day) ? Math.round(shot.day) : null;
  const isAct2 = isAct2Shot(playback?.day ?? shot?.day, shot?.era);
  const returnToExploreHandler = onReturnToExplore ?? onOpenExplore ?? onClose;
  const inheritedMoment = useMemo(() => buildMomentFromStudioShot(shot), [shot]);
  const matchedChapterIndex = useMemo(() => {
    if (!activeManifest || activeDay === null) return null;
    const found = activeManifest.chapters.find((ch) => activeDay >= ch.days[0] && activeDay <= ch.days[1]);
    return found?.index ?? null;
  }, [activeManifest, activeDay]);

  const plainShotLine = [
    plainWorldName,
    activeDay !== null ? `day ${activeDay}` : null,
    activeLensLabel ? `${activeLensLabel} lens` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const isWideTab = activeTab === "episodes" || activeTab === "cards";
  const speedChoices = [0.5, 1, 2, 4] as const;

  if (folded) {
    return (
      <div class="st-fold-bar" role="toolbar" aria-label="Studio controls">
        <button
          type="button"
          class="st-fold-btn"
          onClick={() => setFolded(false)}
          aria-expanded="false"
        >
          <ScreenIcon screen="studio" size={16} />
          <span>Studio</span>
        </button>
        {playback && (
          <button
            type="button"
            class={"st-play-btn st-play-btn--compact" + (playback.playing ? " is-playing" : "")}
            onClick={playback.onTogglePlay}
            aria-label={playback.playing ? "Pause city growth" : "Play city growth"}
            title={playback.playing ? "Pause (Space)" : "Play (Space)"}
          >
            {playback.playing ? "Pause" : "Play"}
          </button>
        )}
        {onToggleCleanFrame && (
          <button
            type="button"
            class="st-ghost-btn"
            onClick={onToggleCleanFrame}
            title="Hide all UI (H)"
          >
            Hide UI (H)
          </button>
        )}
      </div>
    );
  }

  return (
    <aside class={"st-panel" + (isWideTab ? " st-panel--wide" : "")} aria-label="Studio">
      <header class="st-head">
        <div class="st-head-title-wrap">
          <span class="st-head-icon">
            <ScreenIcon screen="studio" size={20} />
          </span>
          <div class="st-head-copy">
            <h1 class="st-title">Studio</h1>
            {plainShotLine && (
              <div class="st-shot-line-wrap">
                <p class="st-shot-line" data-testid="studio-active-shot-pill">
                  {plainShotLine}
                </p>
                {(rawExportPath || poseTag || atmosphereLabel) && (
                  <details class="st-shot-details">
                    <summary>Details</summary>
                    <dl class="st-shot-dl">
                      {rawExportPath && (
                        <div>
                          <dt>Source</dt>
                          <dd class="st-mono">{rawExportPath}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Atmosphere</dt>
                        <dd>{atmosphereLabel}</dd>
                      </div>
                      {poseTag && (
                        <div>
                          <dt>Camera</dt>
                          <dd class="st-mono">{poseTag}</dd>
                        </div>
                      )}
                    </dl>
                  </details>
                )}
              </div>
            )}
          </div>
        </div>
        <div class="st-head-actions">
          {onToggleCleanFrame && (
            <button
              type="button"
              class="st-ghost-btn"
              title="Hide all UI (press H to toggle)"
              onClick={onToggleCleanFrame}
            >
              Hide UI (H)
            </button>
          )}
          <button
            type="button"
            class="st-ghost-btn"
            title="Minimize Studio bar to pan freely"
            aria-label="Minimize Studio panel"
            onClick={() => setFolded(true)}
          >
            Fold
          </button>
          {returnToExploreHandler && (
            <button
              type="button"
              class="st-return-btn"
              data-testid="studio-return-explore"
              aria-label="Return to Explore"
              onClick={returnToExploreHandler}
            >
              <span aria-hidden="true">←</span>
              <span>Explore</span>
            </button>
          )}
        </div>
      </header>

      {isAct2 && (
        <p class="st-act2-honesty" data-testid="studio-act2-honesty-badge" role="note">
          City shown as it stood on Day 100. After that, only the score was recorded.
        </p>
      )}

      <nav class="st-tabs" role="tablist" aria-label="Studio workspace">
        {STUDIO_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            class={"st-tab" + (activeTab === tab.id ? " is-active" : "")}
            data-studio-tab={tab.id}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {activeTab === "shot" && (
        <div class="st-subpanel" data-testid="studio-tab-shot">
          <section class="st-creator-kit" aria-label="Creator kit" data-testid="studio-creator-kit">
            <div class="st-creator-head">
              <span class="st-creator-kicker">Creator kit</span>
              <span class="st-creator-reuse">Use any footage or chart. Please link back.</span>
            </div>
            <div class="st-creator-actions">
              {onOpenRunPair && (
                <button
                  type="button"
                  class="st-creator-btn st-creator-btn--pair"
                  data-testid="studio-pair-1v10"
                  onClick={() => onOpenRunPair("astra-solo-01-c", "astra-castle-n10-01")}
                >
                  <span class="st-creator-btn-title">Compare 1 vs 10 agents (5.85M vs 1.04M)</span>
                  <span class="st-creator-btn-sub">
                    Chosen extreme pair (astra-solo-01-c vs astra-castle-n10-01). True averages: 2.64M solo (n=10) vs 1.80M 10-agent mean (n=2).
                  </span>
                </button>
              )}
              <div class="st-creator-quick-row">
                {onToggleCleanFrame && (
                  <button type="button" class="st-ghost-btn" onClick={onToggleCleanFrame}>
                    Hide UI (H)
                  </button>
                )}
                <button type="button" class="st-ghost-btn" onClick={() => setActiveTab("cards")}>
                  Moment cards
                </button>
                <button
                  type="button"
                  class="st-ghost-btn"
                  onClick={() => {
                    const trailerIdx = manifests.findIndex((m) => m.id.includes("trailer"));
                    if (trailerIdx >= 0) setSelectedEpIdx(trailerIdx);
                    setActiveTab("episodes");
                  }}
                >
                  90s trailer cues
                </button>
              </div>
            </div>
          </section>

          {playback && (
            <div class="st-playback-bar" data-testid="studio-playback-bar">
              <div class="st-playback-top">
                <button
                  type="button"
                  class={"st-play-btn" + (playback.playing ? " is-playing" : "")}
                  onClick={playback.onTogglePlay}
                  aria-pressed={playback.playing}
                  title={playback.playing ? "Pause city growth (Space)" : "Play city growth (Space)"}
                >
                  {playback.playing ? "Pause" : "Play"}
                </button>
                <div class="st-day-step">
                  <button
                    type="button"
                    class="st-step-btn"
                    aria-label="Previous day"
                    title="Previous day"
                    onClick={() => playback.onStepDay(-1)}
                  >
                    ‹
                  </button>
                  <span class="st-day-readout">
                    Day {playback.day} /{" "}
                    {isAct2 || playback.day > 100 ? Math.max(400, playback.totalDays) : playback.totalDays}
                  </span>
                  <button
                    type="button"
                    class="st-step-btn"
                    aria-label="Next day"
                    title="Next day"
                    onClick={() => playback.onStepDay(1)}
                  >
                    ›
                  </button>
                </div>
                <button
                  type="button"
                  class="st-ghost-btn"
                  title="Watch city grow from Day 1"
                  onClick={playback.onReplayFromStart}
                >
                  Day 1
                </button>
              </div>
              <div class="st-playback-bottom">
                <div class="st-speed-group" role="group" aria-label="Growth speed">
                  {speedChoices.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      class={"st-speed-btn" + (Math.abs(playback.speed - sp) < 0.01 ? " is-active" : "")}
                      aria-pressed={Math.abs(playback.speed - sp) < 0.01}
                      onClick={() => playback.onSetSpeed(sp)}
                    >
                      {sp === 0.5 ? "0.5× slow" : `${sp}×`}
                    </button>
                  ))}
                </div>
                <span class="st-pan-hint">Left-drag pan · Right-drag orbit · H hide UI</span>
              </div>
            </div>
          )}

          <div class="st-camera-row">
            <div class="st-camera-copy">
              <span class="st-tool-name">Camera</span>
              <span class="st-tool-desc">Modes, signature views, and orbit controls</span>
            </div>
            <CameraMenu
              open={cameraMenuOpen}
              setOpen={setCameraMenuOpen}
              wrapRef={cameraMenuWrapRef}
              tourCount={0}
              tourIndex={-1}
              activeCameraPreset={activeCameraPreset}
              onSelectCameraPreset={
                onSelectCameraPreset
                  ? (preset) => {
                      setActiveCameraPreset(preset);
                      onSelectCameraPreset(preset);
                    }
                  : undefined
              }
              cinematicTourActive={false}
              onToggleCinematicTour={onOpenDirector}
              followAgentActive={false}
              followedAgentLabel={shot?.followedAgent ?? null}
              freeOrbitActive={activeCameraPreset === "free_orbit"}
              onResetFreeOrbit={
                onResetFreeOrbit
                  ? () => {
                      setActiveCameraPreset("free_orbit");
                      onResetFreeOrbit();
                    }
                  : undefined
              }
              storyWalkthroughActive={false}
            />
          </div>

          <nav class="st-tools" aria-label="Shot tools">
            {shotTools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                class="st-tool-row"
                data-studio-tool={tool.id}
                onClick={tool.onOpen}
              >
                <StudioToolIcon id={tool.id} />
                <span class="st-tool-copy">
                  <span class="st-tool-name">{tool.title}</span>
                  <span class="st-tool-desc">{tool.description}</span>
                </span>
                <span class="st-tool-arrow" aria-hidden="true">›</span>
              </button>
            ))}
          </nav>
        </div>
      )}

      {activeTab === "blueprints" && (
        <div class="st-subpanel st-blueprints-tab" data-testid="studio-tab-blueprints">
          <div class="st-bp-launch">
            <div class="st-bp-launch-head">
              <StudioToolIcon id="blueprint" />
              <div>
                <h2 class="st-bp-title">Blueprint Studio</h2>
                <p class="st-tool-desc">
                  Browse city building combinations on a live turntable or edit modular stacks and ArchCode plans.
                </p>
              </div>
            </div>
            <button
              type="button"
              class="ui-btn ui-btn--default st-bp-primary"
              data-studio-tool="blueprint"
              onClick={onOpenBlueprint}
            >
              Open Blueprint Studio
            </button>
          </div>
        </div>
      )}

      {activeTab === "cards" && (
        <div class="st-subpanel" data-testid="studio-tab-cards">
          <Suspense fallback={<StudioLazyFallback label="moment cards" />}>
            <StoryCardsExport
              manifest={activeManifest ?? undefined}
              shotMoment={inheritedMoment}
              captureFrame={onCaptureFrame}
            />
          </Suspense>
        </div>
      )}

      {activeTab === "episodes" && (
        <div class="st-subpanel" data-testid="studio-tab-episodes">
          {activeManifest ? (
            <Suspense fallback={<StudioLazyFallback label="episode cues" />}>
              <DirectorCueStrip
                manifest={activeManifest}
                manifests={manifests}
                activeChapterIndex={matchedChapterIndex}
                onSelectManifest={(m) => {
                  const idx = manifests.findIndex((item) => item.id === m.id);
                  if (idx >= 0) setSelectedEpIdx(idx);
                }}
                onJumpChapter={(chapterIndex, startSec) => {
                  if (onJumpEpisodeChapter) {
                    onJumpEpisodeChapter(activeManifest, chapterIndex, startSec);
                  } else {
                    onOpenDirector?.();
                  }
                }}
                onOpenEvidence={onOpenEvidence}
              />
            </Suspense>
          ) : (
            <p class="st-empty-note">{episodesLoading ? "Loading episode cue sheets…" : "Episode cue sheets unavailable."}</p>
          )}
        </div>
      )}

      {activeTab === "audio" && (
        <div class="st-subpanel st-subpanel--audio" data-testid="studio-tab-audio">
          <Suspense fallback={<StudioLazyFallback label="audio controls" />}>
            <DawnAudioDock
              open
              muted={audio ? audio.muted : localMuted}
              musicVolume={audio ? audio.musicVolume : localMusicVol}
              ambienceVolume={audio ? audio.ambienceVolume : localAmbienceVol}
              mode={audio?.mode ?? (isAct2 ? "act2" : "act1")}
              act={audio?.act ?? (isAct2 ? "act2" : "act1")}
              onToggleMute={() => (audio ? audio.onToggleMute() : setLocalMuted((v) => !v))}
              onMusicVolumeChange={(v) => (audio ? audio.onMusicVolumeChange(v) : setLocalMusicVol(v))}
              onAmbienceVolumeChange={(v) => (audio ? audio.onAmbienceVolumeChange(v) : setLocalAmbienceVol(v))}
              className="st-inline-audio-dock"
            />
          </Suspense>
        </div>
      )}
    </aside>
  );
}

export default StudioScreen;
