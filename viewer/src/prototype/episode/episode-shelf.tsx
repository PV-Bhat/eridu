/**
 * Project ERiDU — Watch Room Episode Shelf (Sprint 7 v12.3.0)
 *
 * Archival Parchment / Nocturnal Folio Watch Room index loading `public/episodes/catalog.json`
 * with a grounded typed fallback covering Episode 1 (`ep1.json`) and upcoming Episodes 2 & 3.
 *
 * Design invariants (Blueprint §0, §1.2, §2.2, Dawn Override #423):
 * - Strictly ONE Dawn Orange (#f08a45) fill primary CTA on the featured Episode 1 card
 * - 1px hairlines, <= 6px radius, zero 999px pills, zero coral, zero all-caps
 * - Newsreader titles, Inter controls, IBM Plex Mono tabular numerals
 * - Full keyboard navigation (ArrowUp/Down/Left/Right, Home/End, Enter, Escape)
 * - Direct creator links for `.vtt` subtitles and `-cue-sheet.csv` narration cue sheet
 */

import type { JSX } from "preact";
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import type { ModelLabId } from "../brand";
import { LabIcon } from "../ui/lab-brand";
import { formatEpisodeTime } from "./episode-player";
import "./episode-shelf.css";

export type EpisodeCatalogStatus = "playable" | "verified_script" | "upcoming";

export interface EpisodeCatalogEntry {
  id: string;
  number: number;
  title: string;
  logline: string;
  runId: string;
  modelDisplay: string;
  labName: string;
  labId: ModelLabId;
  agentCount: number;
  durationSec: number;
  verifiedEventCount: number;
  status: EpisodeCatalogStatus;
  manifestUrl?: string;
  vttUrl?: string;
  cueSheetUrl?: string;
}

export interface EpisodeShelfProps {
  /** Pre-supplied catalog entries (skips network fetch when provided). */
  entries?: readonly EpisodeCatalogEntry[];
  /** Catalog JSON URL (defaults to `"episodes/catalog.json"`). */
  catalogUrl?: string;
  /** Optional active episode id highlighted as selected initially. */
  activeEpisodeId?: string;
  /** Dark theme flag for `<LabIcon />` contrast calibration. */
  isDark?: boolean;
  /** Enable keyboard navigation on the shelf (default `true`). */
  keyboardEnabled?: boolean;
  /** Invoked when clicking "Watch episode" (or pressing Enter on a playable episode). */
  onWatchEpisode: (entry: EpisodeCatalogEntry) => void;
  /** Invoked when clicking "Explore city" on any episode. */
  onExploreCity: (entry: EpisodeCatalogEntry) => void;
  /** Optional close callback (header close button or Escape key). */
  onClose?: () => void;
  /** Optional creator download interceptors. */
  onDownloadVtt?: (entry: EpisodeCatalogEntry) => void;
  onDownloadCueSheet?: (entry: EpisodeCatalogEntry) => void;
}

/** Resolve a lab display string or model string into a canonical `ModelLabId` for `<LabIcon />`. */
export function resolveCatalogLabId(labOrModel: string): ModelLabId {
  const s = (labOrModel || "").toLowerCase();
  if (s.includes("openai") || s.includes("gpt") || s.includes("astra") || s.includes("sol") || s.includes("terra")) {
    return "openai";
  }
  if (s.includes("google") || s.includes("deepmind") || s.includes("gemini") || s.includes("neon") || s.includes("hydrogen")) {
    return "google";
  }
  if (s.includes("anthropic") || s.includes("claude") || s.includes("opus") || s.includes("fable")) {
    return "anthropic";
  }
  if (s.includes("thinking") || s.includes("inkling")) {
    return "thinkingmachines";
  }
  if (s.includes("mistral")) return "mistral";
  if (s.includes("qwen")) return "qwen";
  return "unknown";
}

/**
 * Grounded typed fallback catalog used before `episodes/catalog.json` resolves or when offline.
 * Episode 1 reflects the verified `public/episodes/ep1.json` (`astra-castle-n20-02`, 69 archive checks).
 * Episodes 2 & 3 reflect real packed corpus runs (`astra-castle-n3-02` & `neon-solo-01-b`).
 */
export const FALLBACK_EPISODE_CATALOG: readonly EpisodeCatalogEntry[] = [
  {
    id: "ep1-the-minds-went-quiet",
    number: 1,
    title: "The Minds Went Quiet",
    logline:
      "Twenty agents wake on an empty shore, write 511 rules, and leave behind a city that grows seventy-seven times larger after they stop thinking.",
    runId: "astra-castle-n20-02",
    modelDisplay: "GPT-6.2 Astra",
    labName: "OpenAI",
    labId: "openai",
    agentCount: 20,
    durationSec: 420,
    verifiedEventCount: 69,
    status: "playable",
    manifestUrl: "episodes/ep1.json",
    vttUrl: "episodes/ep1.vtt",
    cueSheetUrl: "episodes/ep1-cue-sheet.csv",
  },
  {
    id: "ep2-the-city-that-slept",
    number: 2,
    title: "The City That Slept",
    logline:
      "Three agents spend most of Act I asleep yet leave behind the highest-compounding autonomous city in the corpus, climbing 189× after Day 100.",
    runId: "astra-castle-n3-02",
    modelDisplay: "GPT-6.2 Astra",
    labName: "OpenAI",
    labId: "openai",
    agentCount: 3,
    durationSec: 390,
    verifiedEventCount: 18,
    status: "verified_script",
    manifestUrl: "episodes/ep2.json",
  },
  {
    id: "ep3-when-the-machine-stops",
    number: 3,
    title: "When the Machine Stops",
    logline:
      "A solo city leads its peer for seventy-three days, then hits the only Act II reversal in 199 worlds when its unchecked rules outrun raw supply.",
    runId: "neon-solo-01-b",
    modelDisplay: "Gemini 4 Neon",
    labName: "Google DeepMind",
    labId: "google",
    agentCount: 1,
    durationSec: 360,
    verifiedEventCount: 16,
    status: "verified_script",
    manifestUrl: "episodes/ep3.json",
  },
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === "object" && !Array.isArray(v));
}

function normalizeStatus(raw: unknown): EpisodeCatalogStatus {
  if (raw === "playable" || raw === "verified_script" || raw === "upcoming") {
    return raw;
  }
  return "verified_script";
}

/**
 * Parse untrusted `public/episodes/catalog.json` (array or `{ episodes: [...] }`)
 * into normalized `EpisodeCatalogEntry[]`, falling back safely if empty or malformed.
 */
export function normalizeEpisodeCatalog(raw: unknown): EpisodeCatalogEntry[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.episodes)
      ? raw.episodes
      : null;

  if (!list || list.length === 0) {
    return [...FALLBACK_EPISODE_CATALOG];
  }

  const out: EpisodeCatalogEntry[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!isRecord(item)) continue;

    const num = typeof item.number === "number" && Number.isFinite(item.number) ? Math.max(1, Math.round(item.number)) : i + 1;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `ep${num}`;
    const title = typeof item.title === "string" && item.title.trim() ? item.title.trim() : `Episode ${num}`;
    const logline = typeof item.logline === "string" ? item.logline.trim() : "";
    const runId = typeof item.runId === "string" && item.runId.trim() ? item.runId.trim() : "";

    let modelDisplay = "Unknown model";
    let labName = "Open Eridu";
    if (typeof item.model === "string" && item.model.trim()) {
      modelDisplay = item.model.trim();
      labName = typeof item.lab === "string" && item.lab.trim() ? item.lab.trim() : labName;
    } else if (isRecord(item.model)) {
      if (typeof item.model.display === "string" && item.model.display.trim()) {
        modelDisplay = item.model.display.trim();
      } else if (typeof item.model.raw === "string" && item.model.raw.trim()) {
        modelDisplay = item.model.raw.trim();
      }
      if (typeof item.model.lab === "string" && item.model.lab.trim()) {
        labName = item.model.lab.trim();
      }
    }

    const labId = resolveCatalogLabId(`${labName} ${modelDisplay}`);
    const agentCount =
      typeof item.agentCount === "number" && Number.isFinite(item.agentCount)
        ? Math.max(1, Math.round(item.agentCount))
        : typeof item.agents === "number" && Number.isFinite(item.agents)
          ? Math.max(1, Math.round(item.agents))
          : 20;
    const durationSec =
      typeof item.durationSec === "number" && Number.isFinite(item.durationSec) && item.durationSec > 0
        ? Math.round(item.durationSec)
        : 420;
    const verifiedEventCount =
      typeof item.verifiedEventCount === "number" && Number.isFinite(item.verifiedEventCount)
        ? Math.max(0, Math.round(item.verifiedEventCount))
        : typeof item.verifiedChecks === "number" && Number.isFinite(item.verifiedChecks)
          ? Math.max(0, Math.round(item.verifiedChecks))
          : typeof item.evidenceCount === "number" && Number.isFinite(item.evidenceCount)
            ? Math.max(0, Math.round(item.evidenceCount))
            : num === 1
              ? 69
              : 16;

    const status = normalizeStatus(item.status);
    const manifestUrl =
      typeof item.manifestUrl === "string" && item.manifestUrl.trim()
        ? item.manifestUrl.trim()
        : typeof item.file === "string" && item.file.trim()
          ? item.file.trim()
          : `episodes/ep${num}.json`;
    const vttUrl =
      typeof item.vttUrl === "string" && item.vttUrl.trim()
        ? item.vttUrl.trim()
        : num === 1
          ? "episodes/ep1.vtt"
          : undefined;
    const cueSheetUrl =
      typeof item.cueSheetUrl === "string" && item.cueSheetUrl.trim()
        ? item.cueSheetUrl.trim()
        : num === 1
          ? "episodes/ep1-cue-sheet.csv"
          : undefined;

    out.push({
      id,
      number: num,
      title,
      logline,
      runId,
      modelDisplay,
      labName,
      labId,
      agentCount,
      durationSec,
      verifiedEventCount,
      status,
      manifestUrl,
      vttUrl,
      cueSheetUrl,
    });
  }

  return out.length > 0 ? out.sort((a, b) => a.number - b.number) : [...FALLBACK_EPISODE_CATALOG];
}

function formatStatusLabel(status: EpisodeCatalogStatus): string {
  if (status === "playable") return "Playable";
  if (status === "verified_script") return "Verified script";
  return "Upcoming";
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = (el.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function WatchPlayIcon(): JSX.Element {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4.2 2.8 13 8l-8.8 5.2V2.8Z" />
    </svg>
  );
}

/**
 * Watch Room Episode Shelf (`v12.3.0`).
 * Displays verified documentary episodes with strict single Dawn Orange primary CTA exclusivity.
 */
export function EpisodeShelf({
  entries: entriesProp,
  catalogUrl = "episodes/catalog.json",
  activeEpisodeId,
  isDark = false,
  keyboardEnabled = true,
  onWatchEpisode,
  onExploreCity,
  onClose,
  onDownloadVtt,
  onDownloadCueSheet,
}: EpisodeShelfProps): JSX.Element {
  const [loadedEntries, setLoadedEntries] = useState<readonly EpisodeCatalogEntry[]>(
    entriesProp ?? FALLBACK_EPISODE_CATALOG,
  );

  // Sync controlled entries prop if provided
  useEffect(() => {
    if (entriesProp) {
      setLoadedEntries(entriesProp);
    }
  }, [entriesProp]);

  // Fetch `public/episodes/catalog.json` when uncontrolled; degrade cleanly to fallback on error
  useEffect(() => {
    if (entriesProp || typeof fetch !== "function") return;
    let cancelled = false;
    void fetch(catalogUrl)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json) {
          setLoadedEntries(normalizeEpisodeCatalog(json));
        }
      })
      .catch(() => {
        // Keep grounded fallback silently
      });
    return () => {
      cancelled = true;
    };
  }, [catalogUrl, entriesProp]);

  const episodes = entriesProp ?? loadedEntries;

  // Determine the ONE featured episode id (Episode 1 or first playable entry)
  const featuredId = useMemo(() => {
    const ep1 = episodes.find((e) => e.number === 1 && e.status === "playable");
    if (ep1) return ep1.id;
    const firstPlayable = episodes.find((e) => e.status === "playable");
    return firstPlayable?.id ?? episodes[0]?.id ?? "";
  }, [episodes]);

  const initialIdx = useMemo(() => {
    if (activeEpisodeId) {
      const idx = episodes.findIndex((e) => e.id === activeEpisodeId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [activeEpisodeId, episodes]);

  const [selectedIndex, setSelectedIndex] = useState(initialIdx);

  useEffect(() => {
    setSelectedIndex((prev) => {
      if (episodes.length === 0) return 0;
      return Math.max(0, Math.min(prev, episodes.length - 1));
    });
  }, [episodes.length]);

  const activateSelected = useCallback(
    (idx: number) => {
      const ep = episodes[idx];
      if (!ep) return;
      if (ep.status === "playable") {
        onWatchEpisode(ep);
      } else {
        onExploreCity(ep);
      }
    },
    [episodes, onExploreCity, onWatchEpisode],
  );

  useEffect(() => {
    if (typeof window === "undefined" || !keyboardEnabled || episodes.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === "ArrowDown" || e.key === "ArrowRight") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % episodes.length);
      } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + episodes.length) % episodes.length);
      } else if (e.key === "Home") {
        e.preventDefault();
        setSelectedIndex(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setSelectedIndex(episodes.length - 1);
      } else if (e.key === "Enter") {
        const target = e.target as { tagName?: string } | null;
        const tag = (target?.tagName || "").toUpperCase();
        if (tag === "BUTTON" || tag === "A") return;
        e.preventDefault();
        activateSelected(selectedIndex);
      } else if (e.key === "Escape") {
        if (onClose) {
          e.preventDefault();
          onClose();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown);
      }
    };
  }, [activateSelected, episodes.length, keyboardEnabled, onClose, selectedIndex]);

  const playableCount = episodes.filter((e) => e.status === "playable").length;

  return (
    <aside
      class="ep-shelf"
      role="region"
      aria-label="Watch room episode shelf"
      data-testid="episode-shelf"
    >
      <header class="ep-shelf-header">
        <div class="ep-shelf-heading-group">
          <h1 class="ep-shelf-title">Watch</h1>
          <p class="ep-shelf-subtitle">
            Verified documentaries built directly from archived Open Eridu civilization logs.
          </p>
        </div>
        <div class="ep-shelf-header-right">
          <span class="ep-shelf-count" data-testid="episode-shelf-count">
            {episodes.length} episodes · {playableCount} playable
          </span>
          {onClose && (
            <button
              type="button"
              class="ep-shelf-close"
              aria-label="Close episode shelf"
              title="Close (Esc)"
              data-testid="episode-shelf-close"
              onClick={onClose}
            >
              ×
            </button>
          )}
        </div>
      </header>

      <div class="ep-shelf-list" role="list" aria-label="Episodes" data-testid="episode-shelf-list">
        {episodes.map((ep, idx) => {
          const isFeatured = ep.id === featuredId;
          const isSelected = idx === selectedIndex;
          const isPlayable = ep.status === "playable";

          return (
            <article
              key={ep.id}
              aria-current={isSelected ? "true" : undefined}
              tabIndex={isSelected ? 0 : -1}
              class={`ep-shelf-card${isFeatured ? " is-featured" : ""}`}
              data-testid={`episode-card-${ep.number}`}
              data-episode-id={ep.id}
              data-status={ep.status}
              data-featured={isFeatured ? "true" : "false"}
              data-selected={isSelected ? "true" : "false"}
              onClick={() => setSelectedIndex(idx)}
            >
              <div class="ep-shelf-card-top">
                <div class="ep-shelf-kicker">
                  <span class="ep-shelf-num">Episode {ep.number}</span>
                  <span
                    class={`ep-shelf-status${isPlayable ? " ep-shelf-status--playable" : ""}`}
                    data-testid={`episode-status-${ep.number}`}
                  >
                    {formatStatusLabel(ep.status)}
                  </span>
                </div>

                <span class="ep-shelf-lab-badge" data-testid={`episode-model-${ep.number}`}>
                  <LabIcon labId={ep.labId} size={13} isDark={isDark} />
                  <span>{ep.modelDisplay}</span>
                  <span class="ep-shelf-lab-name">· {ep.labName}</span>
                </span>
              </div>

              <h2 class="ep-shelf-card-title">{ep.title}</h2>
              {ep.logline && <p class="ep-shelf-logline">{ep.logline}</p>}

              <div class="ep-shelf-facts" data-testid={`episode-facts-${ep.number}`}>
                <span class="ep-shelf-fact">
                  {ep.agentCount} {ep.agentCount === 1 ? "agent" : "agents"}
                </span>
                <span class="ep-shelf-fact-sep" aria-hidden="true">·</span>
                <span class="ep-shelf-fact">{formatEpisodeTime(ep.durationSec)}</span>
                <span class="ep-shelf-fact-sep" aria-hidden="true">·</span>
                <span class="ep-shelf-fact">
                  {ep.verifiedEventCount} verified {ep.verifiedEventCount === 1 ? "event" : "events"}
                </span>
                {ep.runId && (
                  <>
                    <span class="ep-shelf-fact-sep" aria-hidden="true">·</span>
                    <span class="ep-shelf-fact">{ep.runId}</span>
                  </>
                )}
              </div>

              <div class="ep-shelf-actions-row">
                <div class="ep-shelf-actions">
                  <button
                    type="button"
                    class={`ep-shelf-btn${isFeatured ? " ep-shelf-btn--featured" : ""}`}
                    data-testid={`episode-watch-${ep.number}`}
                    data-featured-cta={isFeatured ? "true" : "false"}
                    disabled={!isPlayable}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onWatchEpisode(ep);
                    }}
                  >
                    <WatchPlayIcon />
                    <span>{isPlayable ? "Watch episode" : "Script ready"}</span>
                  </button>

                  <button
                    type="button"
                    class="ep-shelf-btn ep-shelf-btn--secondary"
                    data-testid={`episode-explore-${ep.number}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onExploreCity(ep);
                    }}
                  >
                    <span>Explore city</span>
                  </button>
                </div>

                {(ep.vttUrl || ep.cueSheetUrl) && (
                  <div class="ep-shelf-downloads" data-testid={`episode-downloads-${ep.number}`}>
                    {ep.vttUrl && (
                      <a
                        class="ep-shelf-dl-link"
                        href={ep.vttUrl}
                        download={`ep${ep.number}.vtt`}
                        aria-label={`Download WebVTT captions for Episode ${ep.number}`}
                        data-testid={`episode-dl-vtt-${ep.number}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onDownloadVtt?.(ep);
                        }}
                      >
                        Download .vtt
                      </a>
                    )}
                    {ep.cueSheetUrl && (
                      <a
                        class="ep-shelf-dl-link"
                        href={ep.cueSheetUrl}
                        download={`ep${ep.number}-cue-sheet.csv`}
                        aria-label={`Download narration cue sheet for Episode ${ep.number}`}
                        data-testid={`episode-dl-cue-${ep.number}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onDownloadCueSheet?.(ep);
                        }}
                      >
                        Narration cue sheet
                      </a>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <footer class="ep-shelf-footer">
        <span class="ep-shelf-kbd-hint">↑/↓ select episode · Enter open · Esc close</span>
        <span>Dawn cinema · 100% archived replay data</span>
      </footer>
    </aside>
  );
}
