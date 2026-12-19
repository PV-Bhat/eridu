/**
 * Project ERiDU — Studio Room Screen (`studio/studio-screen.tsx`, v12.3.0)
 *
 * Clean archival index panel over the live 3D shot (Blueprint §1.5), giving
 * direct 1-click entry into the five creator tools plus a live camera &
 * atmosphere readout ledger. Zero coral, zero pills, sentence case throughout,
 * Dawn-oriented atmosphere naming (Synthwave Dawn / Dawn Rise / Golden Harbor).
 */

import type { JSX } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { CoastalAmbienceAct } from "../ambient-city-sfx";
import { ScreenIcon } from "../assets/icons";
import { DirectorCueStrip } from "../episode/director-cue-strip";
import type { EpisodeChapter, EpisodeManifestV1, StepInsideTarget } from "../episode/episode-manifest";
import { StoryCardsExport } from "../episode/story-cards-export-panel";
import type { SoundscapeMode } from "../soundscape";
import { DawnAudioDock } from "../ui/dawn-audio-dock";
import "./studio-screen.css";

const STUDIO_EPISODE_PATHS = [
  "episodes/ep1.json",
  "episodes/ep2.json",
  "episodes/ep3.json",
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

export type StudioTabId = "tools" | "cues" | "cards" | "audio";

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

export interface StudioShotReadout {
  /** Active city / run display title (e.g. "astra-castle-n20-02"). */
  cityLabel?: string;
  /** Current day number (e.g. 100). */
  day?: number;
  /** Current era label or code ("act1" | "act2" | "swarm" | "machine"). */
  era?: string;
  /** Active atmosphere preset id or label. */
  atmosphere?: string;
  /** Active camera preset name (e.g. "Offshore", "Seafront", "Harbor"). */
  cameraPreset?: string;
  /** Live camera azimuth / yaw in degrees. */
  cameraYawDeg?: number;
  /** Live camera elevation / pitch in degrees. */
  cameraPitchDeg?: number;
  /** Live camera distance from target in world meters. */
  cameraDistance?: number;
  /** Active lens name (e.g. "City", "Policies", "Trade"). */
  lens?: string;
}

export interface StudioScreenProps {
  onOpenDirector: () => void;
  onOpenBlueprint: () => void;
  onOpenCityCraft: () => void;
  onOpenPhotoMode: () => void;
  onOpenNewRun: () => void;
  onClose?: () => void;
  /** Live camera and atmosphere state for the shot readout ledger. */
  shot?: StudioShotReadout;
  /** Initial Studio workspace tab (defaults to `"tools"`). */
  initialTab?: StudioTabId;
  /** Episode manifests shown in Director Cue Sheet & Moment Cards (defaults to Ep 1–3). */
  episodeManifests?: readonly EpisodeManifestV1[];
  /** Optional chapter jump callback from the Director Cue Sheet. */
  onJumpEpisodeChapter?: (manifest: EpisodeManifestV1, chapterIndex: number, startSec: number) => void;
  /** Optional evidence deep-link callback from the Director Cue Sheet. */
  onOpenEvidence?: (target: StepInsideTarget, chapter: EpisodeChapter) => void;
  /** Optional live Dawn audio bindings for the Dawn Audio tab. */
  audio?: StudioAudioBindings;
}

type StudioToolId = "director" | "blueprint" | "citycraft" | "photo" | "newrun";

interface StudioToolItem {
  id: StudioToolId;
  title: string;
  description: string;
  onOpen: () => void;
}

const ATMOSPHERE_LABELS: Readonly<Record<string, string>> = {
  dawn_rise: "Dawn Rise",
  dawn_eridu: "Dawn Rise",
  mediterranean_noon: "Mediterranean Noon",
  mediterranean: "Mediterranean Noon",
  golden_harbor: "Golden Harbor",
  golden_hour: "Golden Harbor",
  nordic_crisp: "Nordic Crisp",
  synthwave_dawn: "Synthwave Dawn",
  synthwave_dusk: "Synthwave Dawn",
  cyber_dusk: "Synthwave Dawn",
};

const CAMERA_PRESET_LABELS: Readonly<Record<string, string>> = {
  offshore: "Offshore",
  seafront: "Seafront",
  harbor: "Harbor",
  royal_bridge: "Royal bridge",
  river_bridge: "Royal bridge",
  overview: "Overview",
  macro: "Macro",
  free: "Free orbit",
};

/** Normalize any sky preset id or legacy alias to Owner Dawn-oriented display names. */
export function formatStudioAtmosphere(raw?: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "Golden Harbor";
  const key = trimmed.toLowerCase().replace(/[\s-]+/g, "_");
  if (ATMOSPHERE_LABELS[key]) return ATMOSPHERE_LABELS[key]!;
  return trimmed.replace(/\bdusk\b/gi, "Dawn");
}

function formatCameraPreset(raw?: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "Live orbit";
  const key = trimmed.toLowerCase().replace(/[\s-]+/g, "_");
  return CAMERA_PRESET_LABELS[key] ?? trimmed;
}

function formatEraTag(day?: number, era?: string): string | null {
  if (typeof day === "number" && Number.isFinite(day)) {
    const isAct2 = day > 100 || era === "act2" || era === "machine";
    return isAct2 ? `Day ${Math.round(day)} · Act II` : `Day ${Math.round(day)}`;
  }
  if (era === "act2" || era === "machine") return "Act II";
  if (era === "act1" || era === "swarm") return "Act I";
  return null;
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

function StudioToolIcon({ id }: { id: StudioToolId }): JSX.Element {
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
      {id === "director" && (
        <g>
          <rect x="3.5" y="6" width="13.5" height="12" rx="1.6" fill="currentColor" fillOpacity={0.1} />
          <path d="M17 10.2 20.8 8v8L17 13.8" />
          <path d="M7.5 10.5h4" />
        </g>
      )}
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

const STUDIO_TABS: ReadonlyArray<{ id: StudioTabId; label: string }> = [
  { id: "tools", label: "Tools" },
  { id: "cues", label: "Director cues" },
  { id: "cards", label: "Moment cards" },
  { id: "audio", label: "Dawn audio" },
];

export function StudioScreen({
  onOpenDirector,
  onOpenBlueprint,
  onOpenCityCraft,
  onOpenPhotoMode,
  onOpenNewRun,
  onClose,
  shot,
  initialTab = "tools",
  episodeManifests,
  onJumpEpisodeChapter,
  onOpenEvidence,
  audio,
}: StudioScreenProps) {
  const [activeTab, setActiveTab] = useState<StudioTabId>(initialTab);
  const [selectedEpIdx, setSelectedEpIdx] = useState(0);
  const [fetchedManifests, setFetchedManifests] = useState<readonly EpisodeManifestV1[]>(
    () => studioEpisodesCache ?? [],
  );
  const [episodesLoading, setEpisodesLoading] = useState(false);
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
    if (activeTab !== "cues" && activeTab !== "cards") return;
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
    if (!onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const tools: StudioToolItem[] = [
    {
      id: "director",
      title: "Director",
      description: "Camera tracks, light transitions, and timed storyboard reels",
      onOpen: onOpenDirector,
    },
    {
      id: "blueprint",
      title: "Blueprint Studio",
      description: "Inspect and edit procedural buildings and monument plans",
      onOpen: onOpenBlueprint,
    },
    {
      id: "citycraft",
      title: "City Craft",
      description: "Architectural style, waterfront details, and street life",
      onOpen: onOpenCityCraft,
    },
    {
      id: "photo",
      title: "Photo Mode",
      description: "Clear every panel to frame and save the live 3D shot",
      onOpen: onOpenPhotoMode,
    },
    {
      id: "newrun",
      title: "New Run Studio",
      description: "Launch a new multi-agent civilization run and world seed",
      onOpen: onOpenNewRun,
    },
  ];

  const atmosphereLabel = formatStudioAtmosphere(shot?.atmosphere);
  const cameraLabel = formatCameraPreset(shot?.cameraPreset);
  const eraTag = formatEraTag(shot?.day, shot?.era);
  const poseTag = formatPoseReadout(shot);

  const isWideTab = activeTab === "cues" || activeTab === "cards";

  return (
    <aside class={"st-panel" + (isWideTab ? " st-panel--wide" : "")} aria-label="Studio">
      <header class="st-head">
        <div class="st-head-title-wrap">
          <span class="st-head-icon">
            <ScreenIcon screen="studio" size={20} />
          </span>
          <div>
            <h1 class="st-title">Studio</h1>
            <p class="st-subtitle">Creator tools over the live shot</p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            class="st-close-btn"
            onClick={onClose}
            aria-label="Close Studio"
            title="Close Studio (Esc)"
          >
            ×
          </button>
        )}
      </header>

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

      {activeTab === "tools" && (
        <>
          <div class="st-readout" aria-label="Current shot telemetry">
            <div class="st-readout-cell">
              <span class="st-readout-key">Camera</span>
              <span class="st-readout-val">{cameraLabel}</span>
              {poseTag && <span class="st-readout-sub">{poseTag}</span>}
            </div>
            <div class="st-readout-cell">
              <span class="st-readout-key">Atmosphere</span>
              <span class="st-readout-val">{atmosphereLabel}</span>
              {shot?.lens && <span class="st-readout-sub">{shot.lens} lens</span>}
            </div>
            {(shot?.cityLabel || eraTag) && (
              <div class="st-readout-cell st-readout-cell--wide">
                <span class="st-readout-key">Live shot</span>
                <span class="st-readout-val">
                  {[shot?.cityLabel, eraTag].filter(Boolean).join(" · ")}
                </span>
              </div>
            )}
          </div>

          <nav class="st-tools" aria-label="Studio tools">
            {tools.map((tool) => (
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
                <span class="st-tool-arrow" aria-hidden="true">↗</span>
              </button>
            ))}
          </nav>
        </>
      )}

      {activeTab === "cues" && (
        <div class="st-subpanel" data-testid="studio-tab-cues">
          {activeManifest ? (
            <DirectorCueStrip
              manifest={activeManifest}
              manifests={manifests}
              onSelectManifest={(m) => {
                const idx = manifests.findIndex((item) => item.id === m.id);
                if (idx >= 0) setSelectedEpIdx(idx);
              }}
              onJumpChapter={(chapterIndex, startSec) => {
                if (onJumpEpisodeChapter) {
                  onJumpEpisodeChapter(activeManifest, chapterIndex, startSec);
                } else {
                  onOpenDirector();
                }
              }}
              onOpenEvidence={onOpenEvidence}
            />
          ) : (
            <p class="st-empty-note">{episodesLoading ? "Loading episode cue sheets…" : "Episode cue sheets unavailable."}</p>
          )}
        </div>
      )}

      {activeTab === "cards" && (
        <div class="st-subpanel" data-testid="studio-tab-cards">
          <StoryCardsExport manifest={activeManifest ?? undefined} />
        </div>
      )}

      {activeTab === "audio" && (
        <div class="st-subpanel st-subpanel--audio" data-testid="studio-tab-audio">
          <DawnAudioDock
            open
            muted={audio ? audio.muted : localMuted}
            musicVolume={audio ? audio.musicVolume : localMusicVol}
            ambienceVolume={audio ? audio.ambienceVolume : localAmbienceVol}
            mode={audio?.mode ?? (shot?.day && shot.day > 100 ? "act2" : "act1")}
            act={audio?.act ?? (shot?.day && shot.day > 100 ? "act2" : "act1")}
            onToggleMute={() => (audio ? audio.onToggleMute() : setLocalMuted((v) => !v))}
            onMusicVolumeChange={(v) => (audio ? audio.onMusicVolumeChange(v) : setLocalMusicVol(v))}
            onAmbienceVolumeChange={(v) => (audio ? audio.onAmbienceVolumeChange(v) : setLocalAmbienceVol(v))}
            className="st-inline-audio-dock"
          />
        </div>
      )}
    </aside>
  );
}
