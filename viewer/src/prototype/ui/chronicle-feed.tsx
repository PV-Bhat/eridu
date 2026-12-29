/**
 * Open Eridu — Left-Hand Folding Chronicle Sidebar (`ui/chronicle-feed.tsx`)
 *
 * Smoothly slides between a full 340px archival Chronicle drawer and a sleek
 * 44px left-edge folding sidebar tab positioned between the top-left Lens bar
 * and the bottom timeline dock. Keeps Auto-camera and camera/focus quick options
 * accessible right on the folding sidebar tab even when minimized.
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { GoodIcon, type GoodId } from "../assets/icons";
import type { HarborStageKey, WonderKey } from "./achievements/milestones";
import { GovernorSeal } from "./kit";
import "./chronicle-feed.css";

type PortraitStudioMod = typeof import("./live-3d-portrait");
let portraitStudioPromise: Promise<PortraitStudioMod> | null = null;
function loadPortraitStudio(): Promise<PortraitStudioMod> {
  if (!portraitStudioPromise) portraitStudioPromise = import("./live-3d-portrait");
  return portraitStudioPromise;
}

export type ChronicleCategory =
  | "citadel"
  | "policy"
  | "trade"
  | "speech"
  | "building";

export type ChronicleFilter = "all" | ChronicleCategory;
export type ChronicleImportance = "important" | "standard" | "detail";
export type ChronicleDetailLevel = "important" | "standard" | "all";

export interface ChronicleEventItem {
  id: string;
  day: number;
  category: ChronicleCategory;
  importance?: ChronicleImportance;
  headline: string;
  body?: string;
  seat?: string | null;
  agentIndex?: number | null;
  governorName?: string | null;
  houseHex?: string | null;
  buildingKind?: string | null;
  buildingLevel?: number | null;
  siteLabel?: string | null;
  good?: GoodId | null;
  policyId?: string | null;
  worldPos?: readonly [number, number, number] | null;
}

export interface ChronicleFeedProps {
  events: readonly ChronicleEventItem[];
  currentDay: number;
  theme?: "light" | "dark";
  autoCamera: boolean;
  onToggleAutoCamera: (enabled: boolean) => void;
  onJumpDay: (day: number, event: ChronicleEventItem) => void;
  onLocateSite: (event: ChronicleEventItem) => void;
  onOpenPolicies: (event: ChronicleEventItem) => void;
  onSelectGovernor: (seat: string, event: ChronicleEventItem) => void;
  activeCameraPreset?: string | null;
  onCycleCameraPreset?: () => void;
  onResetOverview?: () => void;
  /** Event id currently being orbited by Auto-camera (highlighted in the feed). */
  focusedEventId?: string | null;
  /** Called whenever the visible filtered Chronicle list updates so Auto-camera tracks the exact feed. */
  onVisibleEventsChange?: (events: readonly ChronicleEventItem[]) => void;
  /** Hide when another west rail (e.g. AgentsRosterSidebar) is mounted. */
  yielded?: boolean;
  defaultMinimized?: boolean;
  /** Initial level-of-detail filter (defaults to `"important"` so Chronicle stays concise). */
  defaultDetailLevel?: ChronicleDetailLevel;
  /** Optional controlled detail level synced with Full Settings. */
  detailLevel?: ChronicleDetailLevel;
  onDetailLevelChange?: (level: ChronicleDetailLevel) => void;
}

type BuildingPortraitFn = (
  kind: string,
  level?: number,
  theme?: "light" | "dark",
) => string | null;

const FILTER_OPTIONS: ReadonlyArray<{ id: ChronicleFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "citadel", label: "Citadel" },
  { id: "policy", label: "Policies" },
  { id: "trade", label: "Trade" },
  { id: "speech", label: "Speech" },
  { id: "building", label: "Builds" },
];

const DETAIL_LEVEL_OPTIONS: ReadonlyArray<{ id: ChronicleDetailLevel; label: string }> = [
  { id: "important", label: "Important" },
  { id: "standard", label: "Key updates" },
  { id: "all", label: "All events" },
];

export function resolveEventImportance(ev: ChronicleEventItem): ChronicleImportance {
  if (ev.importance) return ev.importance;
  if (ev.category === "citadel") return "important";
  if (ev.category === "policy" || ev.category === "building") return "standard";
  return "detail";
}

function matchesDetailLevel(ev: ChronicleEventItem, level: ChronicleDetailLevel): boolean {
  if (level === "all") return true;
  const imp = resolveEventImportance(ev);
  if (level === "standard") return imp === "important" || imp === "standard";
  return imp === "important";
}

const WONDER_KEYS = new Set<string>([
  "bridgeheadArch",
  "monumentTemple",
  "monumentTheatre",
  "wonderImperialBaths",
  "wonderColosseum",
  "wonderPalatineForum",
  "wonderGrandPortus",
  "wonderCircusMaximus",
]);

const HARBOR_STAGE_KEYS = new Set<string>([
  "fishingCove",
  "timberQuay",
  "merchantPort",
  "imperialPortus",
  "grandPortus",
]);

/** Strip raw `(Agent-N)` parenthetical clutter from governor labels for clean display. */
export function cleanGovernorLabel(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\s*\(Agent-\d+\)\s*/gi, " ").trim();
}

function resolveBuildingThumbnail(
  studio: PortraitStudioMod,
  kind: string,
  level: number | null | undefined,
  theme: "light" | "dark",
): string | null {
  const s = studio as {
    renderBuildingPortrait?: BuildingPortraitFn;
  };
  if (typeof s.renderBuildingPortrait === "function") {
    try {
      const url = s.renderBuildingPortrait(kind, level ?? undefined, theme);
      if (url) return url;
    } catch {
      // Fall through to monument portrait or clean glyph.
    }
  }
  try {
    if (WONDER_KEYS.has(kind)) {
      return studio.renderMonumentPortrait(kind as WonderKey, "built", theme);
    }
    if (HARBOR_STAGE_KEYS.has(kind)) {
      return studio.renderMonumentPortrait(kind as HarborStageKey, "built", theme);
    }
  } catch {
    return null;
  }
  return null;
}

function useBuildingThumbnail(
  kind: string | null | undefined,
  level: number | null | undefined,
  theme: "light" | "dark",
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!kind) {
      setUrl(null);
      return;
    }
    let alive = true;
    const run = () => {
      if (!alive) return;
      void loadPortraitStudio()
        .then((studio) => {
          if (alive) setUrl(resolveBuildingThumbnail(studio, kind, level, theme));
        })
        .catch(() => {
          if (alive) setUrl(null);
        });
    };
    const w = typeof window !== "undefined"
      ? (window as unknown as {
          requestIdleCallback?: (cb: () => void) => number;
          cancelIdleCallback?: (id: number) => void;
        })
      : null;
    if (w?.requestIdleCallback) {
      const id = w.requestIdleCallback(run);
      return () => {
        alive = false;
        w.cancelIdleCallback?.(id);
      };
    }
    const timer = typeof setTimeout !== "undefined" ? setTimeout(run, 0) : null;
    return () => {
      alive = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [kind, level, theme]);
  return url;
}

function CategoryGlyph({ category }: { category: ChronicleCategory }) {
  if (category === "citadel") {
    return (
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 16h14M5 16V10h10v6M4 10c0-3.3 2.7-6 6-6s6 2.7 6 6M10 4V2.5M8 16v-3h4v3" />
      </svg>
    );
  }
  if (category === "policy") {
    return (
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 4.5h12M4 9.5h8M4 14.5h6M12.5 13l1.8 1.8 3.2-3.6" />
      </svg>
    );
  }
  if (category === "trade") {
    return (
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 12.5h14M10 4v8.5M6.5 7.5h7M4.5 12.5c.8 2.4 3 4 5.5 4s4.7-1.6 5.5-4" />
      </svg>
    );
  }
  if (category === "speech") {
    return (
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3.5 5.5a1.5 1.5 0 0 1 1.5-1.5h10a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3H5a1.5 1.5 0 0 1-1.5-1.5z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 16.5h14M5 16.5V8l5-4 5 4v8.5M8.5 16.5v-4h3v4" />
    </svg>
  );
}

function ChronicleCard({
  event,
  index,
  isCurrent,
  isCameraFocused,
  theme,
  onJumpDay,
  onLocateSite,
  onOpenPolicies,
  onSelectGovernor,
}: {
  event: ChronicleEventItem;
  index: number;
  isCurrent: boolean;
  isCameraFocused: boolean;
  theme: "light" | "dark";
  onJumpDay: (day: number, event: ChronicleEventItem) => void;
  onLocateSite: (event: ChronicleEventItem) => void;
  onOpenPolicies: (event: ChronicleEventItem) => void;
  onSelectGovernor: (seat: string, event: ChronicleEventItem) => void;
}) {
  const thumb = useBuildingThumbnail(event.buildingKind, event.buildingLevel, theme);
  const fadeTier = Math.min(4, index);
  const govName = cleanGovernorLabel(event.governorName);
  const isPolicyAction = event.category === "policy";
  const handleAction = () => {
    if (isPolicyAction) onOpenPolicies(event);
    else onLocateSite(event);
  };
  const thumbTitle = isPolicyAction
    ? "Open policies"
    : event.siteLabel
      ? `Go to ${event.siteLabel}`
      : "Go to action place";

  const cardStyle = event.category === "building" && event.houseHex
    ? { "--house": event.houseHex }
    : undefined;

  return (
    <article
      class={`chr-card cat-${event.category} chr-card-fade-${fadeTier}${isCameraFocused ? " is-camera-focus" : ""}`}
      data-current={isCurrent ? "true" : "false"}
      data-camera-focus={isCameraFocused ? "true" : "false"}
      data-event-id={event.id}
      style={cardStyle}
    >
      <button
        type="button"
        class="chr-thumb-btn"
        title={thumbTitle}
        aria-label={thumbTitle}
        onClick={handleAction}
      >
        {thumb ? (
          <img src={thumb} alt={event.siteLabel ?? event.buildingKind ?? event.headline} width={48} height={48} />
        ) : event.good ? (
          <GoodIcon good={event.good} size={32} />
        ) : (
          <CategoryGlyph category={event.category} />
        )}
      </button>

      <div class="chr-card-body">
        <div class="chr-card-meta">
          <span class="chr-day-badge">Day {event.day}</span>
          {isCameraFocused && <span class="chr-orbit-badge">Orbiting</span>}
          {event.seat && govName && (
            <button
              type="button"
              class="chr-gov-btn"
              title={`Inspect ${govName}`}
              onClick={() => onSelectGovernor(event.seat!, event)}
            >
              <GovernorSeal
                seat={event.seat}
                index={event.agentIndex ?? 0}
                size={16}
                houseHex={event.houseHex ?? undefined}
                title={govName}
              />
              <span class="chr-gov-name">{govName}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          class="chr-card-main"
          title={isCurrent ? event.headline : `Jump to day ${event.day}`}
          onClick={() => onJumpDay(event.day, event)}
        >
          <h3 class="chr-headline">{event.headline}</h3>
          {event.body && <p class="chr-copy">{event.body}</p>}
        </button>
      </div>

      <button
        type="button"
        class="chr-arrow-btn"
        aria-label="Go to action place"
        title="Go to action place"
        onClick={handleAction}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 8h10M9 4l4 4-4 4" />
        </svg>
      </button>
    </article>
  );
}

export function ChronicleFeed({
  events,
  currentDay,
  theme = "light",
  autoCamera,
  onToggleAutoCamera,
  onJumpDay,
  onLocateSite,
  onOpenPolicies,
  onSelectGovernor,
  activeCameraPreset,
  onCycleCameraPreset,
  onResetOverview,
  focusedEventId = null,
  onVisibleEventsChange,
  yielded = false,
  defaultMinimized = false,
  defaultDetailLevel = "important",
  detailLevel: controlledDetailLevel,
  onDetailLevelChange,
}: ChronicleFeedProps) {
  const [minimized, setMinimized] = useState(defaultMinimized);
  const [scrolled, setScrolled] = useState(false);
  const [uncontrolledDetailLevel, setUncontrolledDetailLevel] = useState<ChronicleDetailLevel>(defaultDetailLevel);
  const detailLevel = controlledDetailLevel ?? uncontrolledDetailLevel;
  const setDetailLevel = (next: ChronicleDetailLevel) => {
    setUncontrolledDetailLevel(next);
    onDetailLevelChange?.(next);
  };
  const [activeFilter, setActiveFilter] = useState<ChronicleFilter>("all");

  const filteredEvents = useMemo(
    () =>
      events.filter(
        (ev) =>
          matchesDetailLevel(ev, detailLevel) &&
          (activeFilter === "all" || ev.category === activeFilter),
      ),
    [events, detailLevel, activeFilter],
  );

  useEffect(() => {
    onVisibleEventsChange?.(filteredEvents);
  }, [filteredEvents, onVisibleEventsChange]);

  if (yielded) return null;

  const isOpen = !minimized;
  const latestEvent = filteredEvents[0] ?? events[0] ?? null;

  return (
    <div
      class={`chr-shell${isOpen ? " is-open" : " is-folded"}`}
      data-open={isOpen ? "true" : "false"}
      data-testid="chronicle-shell"
    >
      <div class="chr-track">
        <aside
          class={`chr-panel${scrolled ? " is-scrolled" : ""}`}
          aria-label="Chronicle"
          aria-hidden={minimized ? "true" : "false"}
          data-testid="chronicle-feed"
        >
          <header class="chr-header">
            <div class="chr-title-wrap">
              <h2 class="chr-title">Chronicle</h2>
              <span class="chr-count">{filteredEvents.length}</span>
            </div>

            <div class="chr-header-actions">
              <button
                type="button"
                class="chr-cam-toggle"
                aria-pressed={autoCamera}
                onClick={() => onToggleAutoCamera(!autoCamera)}
              >
                Auto-camera: {autoCamera ? "On" : "Off"}
              </button>
              <button
                type="button"
                class="chr-min-btn"
                aria-label="Minimize Chronicle"
                title="Fold Chronicle into sidebar"
                onClick={() => setMinimized(true)}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M10.5 3.5L6 8l4.5 4.5" />
                </svg>
              </button>
            </div>
          </header>

          <div class="chr-options-bar" aria-label="Chronicle options">
            <div class="chr-detail-row">
              <label class="chr-detail-label" for="chr-detail-select">Detail</label>
              <select
                id="chr-detail-select"
                class="chr-detail-select"
                aria-label="Chronicle detail level"
                value={detailLevel}
                onChange={(ev) => {
                  const val = (ev.currentTarget as HTMLSelectElement).value as ChronicleDetailLevel;
                  setDetailLevel(val);
                }}
              >
                {DETAIL_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
              {(onCycleCameraPreset || onResetOverview) && (
                <div class="chr-quick-row">
                  {onCycleCameraPreset && (
                    <button
                      type="button"
                      class="chr-quick-btn"
                      title={activeCameraPreset ? `Active view: ${activeCameraPreset} (click for next)` : "Cycle camera views"}
                      onClick={onCycleCameraPreset}
                    >
                      Next angle
                    </button>
                  )}
                  {onResetOverview && (
                    <button
                      type="button"
                      class="chr-quick-btn"
                      title="Return to grand city overview"
                      onClick={onResetOverview}
                    >
                      Overview
                    </button>
                  )}
                </div>
              )}
            </div>
            <div class="chr-filter-row" role="group" aria-label="Filter Chronicle events">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  class={`chr-filter-chip${activeFilter === opt.id ? " is-active" : ""}`}
                  aria-pressed={activeFilter === opt.id}
                  onClick={() => setActiveFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div
            class="chr-list"
            onScroll={(ev) => {
              const el = ev.currentTarget as HTMLElement;
              setScrolled(el.scrollTop > 12);
            }}
          >
            {!isOpen ? null : filteredEvents.length === 0 ? (
              <p class="chr-empty">
                {events.length === 0
                  ? "Events appear here as the city grows and governors act."
                  : "No events at this detail level yet. Switch Detail to Key updates or All events to see more."}
              </p>
            ) : (
              filteredEvents.map((event, idx) => (
                <ChronicleCard
                  key={event.id}
                  event={event}
                  index={idx}
                  isCurrent={event.day === currentDay}
                  isCameraFocused={Boolean(focusedEventId && event.id === focusedEventId)}
                  theme={theme}
                  onJumpDay={onJumpDay}
                  onLocateSite={onLocateSite}
                  onOpenPolicies={onOpenPolicies}
                  onSelectGovernor={onSelectGovernor}
                />
              ))
            )}
          </div>
        </aside>

        {/* Left-edge folding sidebar tab: glides smoothly to left:0 when minimized and keeps quick controls always 1-click away */}
        <div class="chr-side-tab" role="toolbar" aria-label="Chronicle sidebar controls">
          <button
            type="button"
            class="chr-fold-btn"
            aria-expanded={isOpen}
            aria-label={minimized ? `Open Chronicle (${events.length} events)` : "Minimize Chronicle"}
            title={minimized ? "Unfold Chronicle" : "Fold Chronicle into sidebar"}
            onClick={() => setMinimized((m) => !m)}
          >
            <svg class="chr-fold-chevron" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M10 3.5L5.5 8 10 12.5" />
            </svg>
            <span class="chr-fold-label">Chronicle</span>
            <span class="chr-pill-count">{filteredEvents.length}</span>
          </button>

          <div class="chr-rail-divider" aria-hidden="true" />

          <button
            type="button"
            class="chr-rail-opt"
            aria-pressed={autoCamera}
            aria-label={`Auto-camera: ${autoCamera ? "On" : "Off"}`}
            title={`Auto-camera: ${autoCamera ? "On" : "Off"}`}
            onClick={() => onToggleAutoCamera(!autoCamera)}
          >
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2.5" y="5.5" width="11" height="9" rx="1.6" />
              <path d="M13.5 8.5l4-2.2v7.4l-4-2.2" />
            </svg>
            <span class={`chr-rail-dot${autoCamera ? " is-on" : ""}`} aria-hidden="true" />
          </button>

          {onCycleCameraPreset && (
            <button
              type="button"
              class="chr-rail-opt"
              aria-label="Next camera angle"
              title="Next camera angle"
              onClick={onCycleCameraPreset}
            >
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="10" cy="10" r="6.5" />
                <path d="M10 3.5v2M10 14.5v2M3.5 10h2M14.5 10h2M10 7.5l2.5 2.5-2.5 2.5-2.5-2.5z" />
              </svg>
            </button>
          )}

          {latestEvent && (
            <button
              type="button"
              class="chr-rail-opt"
              aria-label="Focus latest Chronicle event"
              title={`Focus latest: ${latestEvent.headline}`}
              onClick={() => {
                if (latestEvent.category === "policy") onOpenPolicies(latestEvent);
                else onLocateSite(latestEvent);
              }}
            >
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="10" cy="10" r="3" />
                <path d="M10 3v3M10 14v3M3 10h3M14 10h3" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
