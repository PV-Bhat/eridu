// Camera menu — Sprint 8 (`ui/camera-menu.tsx`).
// Houses opt-in Auto-camera toggle, 8 varied signature camera presets, Follow Agent,
// Free Orbit, story walkthrough, and timeline milestone stepper.
import type { Ref } from "preact";
import { agentName } from "../../names";
import { getAgentColorIdentity } from "../agent-palette";
import { soundscape } from "../soundscape";
import { Button } from "./primitives";

/** Curated showcase camera bookmarks & Camera Director presets (8 primary views + legacy aliases). */
export type ShowcaseCameraPreset =
  | "overview"
  | "harbor"
  | "street_promenade"
  | "citadel"
  | "industrial"
  | "monuments"
  | "follow_caravan"
  | "countryside"
  | "street"
  | "suburbs"
  | "isometric"
  | "free_orbit";

export const SHOWCASE_CAMERA_BOOKMARKS: readonly {
  id: ShowcaseCameraPreset;
  label: string;
  subtitle: string;
  keyHint?: string;
}[] = [
  { id: "overview", label: "Grand Overview", subtitle: "Wide coastal valley & sea horizon", keyHint: "I" },
  { id: "harbor", label: "Harbor Basin & Docks", subtitle: "Inner Basin, cranes & moored ships", keyHint: "H" },
  { id: "street_promenade", label: "Street-Level Promenade", subtitle: "Human-scale sidewalks, walkers & caravans" },
  { id: "citadel", label: "Sovereign Citadel", subtitle: "Pantheon dome & Marble Temple" },
  { id: "industrial", label: "Industrial Quarter", subtitle: "Kilns, bakeries, wineries & warehouses" },
  { id: "monuments", label: "Colosseum & Monuments", subtitle: "Highest unlocked Wonder & civic landmarks" },
  { id: "follow_caravan", label: "Follow Caravan", subtitle: "Live low tracking shot beside an active caravan" },
  { id: "countryside", label: "Countryside & Farms", subtitle: "Wheat fields, orchards & city skyline" },
];

/** Resolve a human-readable followed agent label ensuring house name + canonical seat ID appear together. */
export function formatFollowedLabel(
  raw: string | null | undefined,
  agents?: ReadonlyArray<{ seat: string; index: number }>,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!agents || agents.length === 0) return trimmed;
  if (/\(Agent-\d+\)/.test(trimmed)) return trimmed;
  const matched = agents.find((a) => {
    const nick = getAgentColorIdentity(a.seat, a.index).nickname;
    return a.seat === trimmed || agentName(a.seat) === trimmed || nick === trimmed;
  });
  if (!matched) return trimmed;
  const nick = getAgentColorIdentity(matched.seat, matched.index).nickname;
  const sid = agentName(matched.seat);
  return nick === sid ? nick : `${nick} (${sid})`;
}

/** Crisp 12px chevron matching North Marginalia Tools ▾ */
export function ChevronDownIcon({ open = false, className = "" }: { open?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden="true"
      class={`etd-chevron${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}
    >
      <path d="M2.5 4.25L6 7.75L9.5 4.25" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export interface CameraMenuProps {
  open: boolean;
  setOpen: (next: boolean | ((prev: boolean) => boolean)) => void;
  wrapRef?: Ref<HTMLDivElement>;
  transportDisabled?: boolean;
  agents?: ReadonlyArray<{ seat: string; index: number }>;
  tourCount: number;
  tourIndex: number;
  onStepTour?: () => void;
  onSelectCameraPreset?: (preset: ShowcaseCameraPreset) => void;
  activeCameraPreset: ShowcaseCameraPreset | null;
  /** Opt-in documentary Auto-camera toggle (defaults off; yields immediately on manual drag/pan/scroll). */
  autoCamera?: boolean;
  onToggleAutoCamera?: (enabled: boolean) => void;
  cinematicTourActive: boolean;
  onToggleCinematicTour?: () => void;
  followAgentActive: boolean;
  followedAgentLabel: string | null;
  onToggleFollowAgent?: () => void;
  freeOrbitActive: boolean;
  onResetFreeOrbit?: () => void;
  onStartStoryWalkthrough?: () => void;
  storyWalkthroughActive: boolean;
}

/** Camera ▾ menu: trigger button plus its popover (auto-camera, modes, 8 signature views, story walkthrough, milestones). */
export function CameraMenu({
  open, setOpen, wrapRef, transportDisabled = false, agents, tourCount, tourIndex, onStepTour,
  onSelectCameraPreset, activeCameraPreset, autoCamera = false, onToggleAutoCamera,
  cinematicTourActive, onToggleCinematicTour,
  followAgentActive, followedAgentLabel, onToggleFollowAgent, freeOrbitActive, onResetFreeOrbit,
  onStartStoryWalkthrough, storyWalkthroughActive,
}: CameraMenuProps) {
  const anyActive =
    open ||
    autoCamera ||
    storyWalkthroughActive ||
    cinematicTourActive ||
    followAgentActive ||
    tourIndex >= 0 ||
    activeCameraPreset != null;

  return (
    <div class="etd-tour-wrap" ref={wrapRef}>
      <Button
        variant={anyActive ? "outline" : "ghost"}
        size="sm"
        className={`etd-tour-trigger${anyActive ? " is-active" : ""}`}
        disabled={
          transportDisabled &&
          !onSelectCameraPreset &&
          !onStartStoryWalkthrough &&
          !onToggleAutoCamera &&
          !onToggleCinematicTour &&
          !onToggleFollowAgent &&
          !onResetFreeOrbit
        }
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title="Camera director — Auto-camera, 8 signature views (I/H), follow modes & milestones"
      >
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" class="etd-cam-ico">
          <rect x="2" y="4.2" width="8.6" height="7.6" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.35" />
          <path d="M10.6 6.6 L14 4.8 L14 11.2 L10.6 9.4 Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
        </svg>
        <span>
          {followAgentActive
            ? "Following"
            : activeCameraPreset === "follow_caravan"
              ? "Caravan"
              : autoCamera
                ? "Auto-camera"
                : cinematicTourActive
                  ? "Touring"
                  : tourIndex >= 0
                    ? `Tour ${tourIndex + 1}/${tourCount}`
                    : "Camera"}
        </span>
        <ChevronDownIcon open={open} className="etd-tour-caret" />
      </Button>
      {open && (
        <div class="etd-tour-pop" role="menu" aria-label="Camera director">
          {(onToggleAutoCamera || onToggleCinematicTour || onToggleFollowAgent || onResetFreeOrbit) && (
            <div class="etd-tour-sec is-modes">
              <span class="etd-tour-eyebrow">Camera director</span>
              {onToggleAutoCamera && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={autoCamera}
                  class={`etd-tour-item${autoCamera ? " is-active" : ""}`}
                  onClick={() => {
                    soundscape.playUiTick();
                    onToggleAutoCamera(!autoCamera);
                  }}
                >
                  <span class="etd-tour-mark" aria-hidden="true" />
                  <span class="etd-tour-txt">
                    <b>Auto-camera: {autoCamera ? "On" : "Off"}</b>
                    <small>
                      {autoCamera
                        ? "Framing live Chronicle events, docks & streets · drag to take control"
                        : "Opt-in documentary shots across streets, harbor, workshops & wonders"}
                    </small>
                  </span>
                  {autoCamera && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                </button>
              )}
              {onToggleCinematicTour && !onToggleAutoCamera && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={cinematicTourActive}
                  class={`etd-tour-item${cinematicTourActive ? " is-active" : ""}`}
                  onClick={() => {
                    soundscape.playCameraSwoop();
                    onToggleCinematicTour();
                    setOpen(false);
                  }}
                >
                  <span class="etd-tour-mark" aria-hidden="true" />
                  <span class="etd-tour-txt">
                    <b>Auto-camera</b>
                    <small>{cinematicTourActive ? "Documentary reel active · click to stop" : "Documentary tour across the city"}</small>
                  </span>
                  <kbd class="etd-kbd">T</kbd>
                  {cinematicTourActive && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                </button>
              )}
              {onToggleFollowAgent && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={followAgentActive}
                  class={`etd-tour-item${followAgentActive ? " is-active" : ""}`}
                  onClick={() => {
                    soundscape.playCameraSwoop();
                    onToggleFollowAgent();
                    setOpen(false);
                  }}
                >
                  <span class="etd-tour-mark" aria-hidden="true" />
                  <span class="etd-tour-txt">
                    <b>Follow Governor</b>
                    <small>{followAgentActive && followedAgentLabel ? `Tracking ${formatFollowedLabel(followedAgentLabel, agents)}` : "Lock camera onto a governor district"}</small>
                  </span>
                  <kbd class="etd-kbd">F</kbd>
                  {followAgentActive && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                </button>
              )}
              {onResetFreeOrbit && (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={freeOrbitActive && !autoCamera}
                  class={`etd-tour-item${freeOrbitActive && !autoCamera ? " is-active" : ""}`}
                  onClick={() => {
                    soundscape.playUiTick();
                    if (autoCamera && onToggleAutoCamera) onToggleAutoCamera(false);
                    onResetFreeOrbit();
                    setOpen(false);
                  }}
                >
                  <span class="etd-tour-mark" aria-hidden="true" />
                  <span class="etd-tour-txt">
                    <b>Free Orbit</b>
                    <small>Manual pan, rotate &amp; zoom</small>
                  </span>
                  <kbd class="etd-kbd">O</kbd>
                  {freeOrbitActive && !autoCamera && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                </button>
              )}
            </div>
          )}
          {onSelectCameraPreset && (
            <div class="etd-tour-sec">
              <span class="etd-tour-eyebrow">Camera views</span>
              {SHOWCASE_CAMERA_BOOKMARKS.map((bm) => {
                const isCur =
                  activeCameraPreset === bm.id ||
                  (bm.id === "overview" && activeCameraPreset === "isometric") ||
                  (bm.id === "street_promenade" && activeCameraPreset === "street") ||
                  (bm.id === "countryside" && activeCameraPreset === "suburbs");
                return (
                  <button
                    key={bm.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isCur}
                    class={`etd-tour-item${isCur ? " is-active" : ""}`}
                    onClick={() => {
                      soundscape.playCameraSwoop();
                      onSelectCameraPreset(bm.id);
                      setOpen(false);
                    }}
                  >
                    <span class="etd-tour-mark" aria-hidden="true" />
                    <span class="etd-tour-txt">
                      <b>{bm.label}</b>
                      <small>{bm.subtitle}</small>
                    </span>
                    {bm.keyHint && <kbd class="etd-kbd">{bm.keyHint}</kbd>}
                    {isCur && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                  </button>
                );
              })}
            </div>
          )}
          {onStartStoryWalkthrough && (
            <div class="etd-tour-sec is-story">
              <span class="etd-tour-eyebrow">Interactive explainer</span>
              <button
                type="button"
                role="menuitem"
                class={`etd-tour-item is-story-btn${storyWalkthroughActive ? " is-active" : ""}`}
                onClick={() => {
                  soundscape.playUiTick();
                  onStartStoryWalkthrough();
                  setOpen(false);
                }}
              >
                <span class="etd-tour-play" aria-hidden="true">✦</span>
                <span class="etd-tour-txt">
                  <b>Why Policies Compound (4-Beat Story)</b>
                  <small>Act I Policies → Trade → Running on Code Alone</small>
                </span>
              </button>
            </div>
          )}
          {tourCount > 0 && onStepTour && (
            <div class="etd-tour-sec is-guided">
              <span class="etd-tour-eyebrow">Timeline milestones</span>
              <button
                type="button"
                role="menuitem"
                class="etd-tour-item is-step"
                disabled={transportDisabled}
                onClick={() => {
                  if (transportDisabled) return;
                  soundscape.playUiTick();
                  onStepTour();
                  setOpen(false);
                }}
              >
                <span class="etd-tour-play" aria-hidden="true">▸</span>
                <span class="etd-tour-txt">
                  <b>{tourIndex >= 0 ? `Next milestone (${tourIndex + 1}/${tourCount})` : "Step guided tour"}</b>
                  <small>Jump across recorded turning points</small>
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
