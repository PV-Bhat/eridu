import { useEffect } from "preact/hooks";
import type { SoundscapeMode } from "../soundscape";
import type { CoastalAmbienceAct } from "../ambient-city-sfx";
import "./dawn-audio-dock.css";

export type HarmonicPhaseId = "dawn_rise" | "act1" | "quiet_minds";

export interface HarmonicPhaseInfo {
  readonly id: HarmonicPhaseId;
  readonly label: "Dawn Rise" | "Act I" | "Quiet Minds";
  readonly detail: string;
}

const HARMONIC_PHASES: ReadonlyArray<{ readonly id: HarmonicPhaseId; readonly label: "Dawn Rise" | "Act I" | "Quiet Minds" }> = [
  { id: "dawn_rise", label: "Dawn Rise" },
  { id: "act1", label: "Act I" },
  { id: "quiet_minds", label: "Quiet Minds" },
];

/** Map current soundscape mode & act into the three user-facing Dawn harmonic phases. */
export function resolveHarmonicPhase(
  mode?: SoundscapeMode | null,
  act?: CoastalAmbienceAct | null,
): HarmonicPhaseInfo {
  if (mode === "act2" || act === "act2") {
    return {
      id: "quiet_minds",
      label: "Quiet Minds",
      detail: "Sparse glowing chord bed with coastal breeze and quiet clockwork ticks.",
    };
  }
  if (mode === "act1" || mode === "episode") {
    return {
      id: "act1",
      label: "Act I",
      detail: "Warm analog chord progression, muted pulse, and live coastal harbor.",
    };
  }
  return {
    id: "dawn_rise",
    label: "Dawn Rise",
    detail: "Soft sustained dawn synth pad rising gently over the coastal horizon.",
  };
}

export interface DawnAudioDockProps {
  /** Whether the popover is currently visible (defaults to true). */
  open?: boolean;
  /** True when audio is muted. */
  muted: boolean;
  /** Dreamwave music volume in 0..1. */
  musicVolume: number;
  /** Coastal ambience volume in 0..1. */
  ambienceVolume: number;
  /** Current soundscape mode (drives harmonic phase indicator). */
  mode?: SoundscapeMode;
  /** Optional Act I / Act II override for the harmonic phase indicator. */
  act?: CoastalAmbienceAct;
  /** Called when the user toggles sound on/off. */
  onToggleMute: () => void;
  /** Called with normalized 0..1 music volume. */
  onMusicVolumeChange: (volume: number) => void;
  /** Called with normalized 0..1 coastal ambience volume. */
  onAmbienceVolumeChange: (volume: number) => void;
  /** Optional close handler (button & Escape key). */
  onClose?: () => void;
  /** Optional CSS class for external positioning. */
  className?: string;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function toPercent(value: number): number {
  return Math.round(clampUnit(value) * 100);
}

/**
 * Compact Dawn-themed floating popover control for Sound:
 * Music volume, Coastal ambience volume, Mute toggle (M), and current harmonic phase
 * indicator (`Dawn Rise` / `Act I` / `Quiet Minds`).
 */
export function DawnAudioDock({
  open = true,
  muted,
  musicVolume,
  ambienceVolume,
  mode = "home",
  act,
  onToggleMute,
  onMusicVolumeChange,
  onAmbienceVolumeChange,
  onClose,
  className,
}: DawnAudioDockProps) {
  useEffect(() => {
    if (!open || !onClose || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const phase = resolveHarmonicPhase(mode, act);
  const musicPct = toPercent(musicVolume);
  const ambiencePct = toPercent(ambienceVolume);

  return (
    <div
      class={className ? `dawn-audio-dock ${className}` : "dawn-audio-dock"}
      role="dialog"
      aria-label="Sound controls"
      data-muted={muted ? "true" : "false"}
      data-phase={phase.id}
    >
      <div class="dawn-audio-dock__header">
        <div class="dawn-audio-dock__title-group">
          <svg
            class="dawn-audio-dock__sun-mark"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="dawn-audio-sun-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#ffd9a3" />
                <stop offset="100%" stop-color="#e0703a" />
              </linearGradient>
            </defs>
            <circle cx="8" cy="9.5" r="4.5" fill="url(#dawn-audio-sun-grad)" />
            <line
              x1="1.5"
              y1="13"
              x2="14.5"
              y2="13"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-opacity="0.45"
            />
          </svg>
          <h3 class="dawn-audio-dock__title">Sound</h3>
        </div>
        {onClose ? (
          <button
            type="button"
            class="dawn-audio-dock__close"
            aria-label="Close sound controls"
            onClick={onClose}
          >
            ×
          </button>
        ) : null}
      </div>

      <div class="dawn-audio-dock__phase" data-phase={phase.id}>
        <div class="dawn-audio-dock__phase-top">
          <span class="dawn-audio-dock__phase-label">Harmonic phase</span>
          <span class="dawn-audio-dock__phase-value">
            <span class="dawn-audio-dock__phase-dot" aria-hidden="true" />
            {phase.label}
          </span>
        </div>
        <div class="dawn-audio-dock__phase-steps" aria-hidden="true">
          {HARMONIC_PHASES.map((step) => (
            <span
              key={step.id}
              class="dawn-audio-dock__phase-step"
              data-active={step.id === phase.id ? "true" : "false"}
            >
              {step.label}
            </span>
          ))}
        </div>
        <p class="dawn-audio-dock__phase-detail">{phase.detail}</p>
      </div>

      <button
        type="button"
        class="dawn-audio-dock__toggle"
        aria-pressed={!muted}
        onClick={onToggleMute}
      >
        <span class="dawn-audio-dock__toggle-left">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M2.5 6.25H5.5L9.25 3.25V12.75L5.5 9.75H2.5V6.25Z"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
            {muted ? (
              <path
                d="M11.5 6L14.5 10M14.5 6L11.5 10"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
              />
            ) : (
              <path
                d="M11.5 5.8C12.35 6.5 12.85 7.22 12.85 8C12.85 8.78 12.35 9.5 11.5 10.2"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
              />
            )}
          </svg>
          <span>{muted ? "Enable sound" : "Sound on"}</span>
        </span>
        <span class="dawn-audio-dock__kbd" aria-hidden="true">
          M
        </span>
      </button>

      <div class="dawn-audio-dock__sliders">
        <label class="dawn-audio-dock__row">
          <span class="dawn-audio-dock__row-head">
            <span class="dawn-audio-dock__label">Music</span>
            <span class="dawn-audio-dock__pct">{musicPct}%</span>
          </span>
          <input
            type="range"
            class="dawn-audio-dock__slider"
            min={0}
            max={100}
            step={1}
            value={musicPct}
            disabled={muted}
            aria-label="Music volume"
            aria-valuetext={`${musicPct} percent`}
            style={{
              background: `linear-gradient(to right, var(--dawn-orange, #f08a45) ${musicPct}%, var(--hairline, rgba(30, 25, 20, 0.14)) ${musicPct}%)`,
            }}
            onInput={(e) => {
              const raw = Number((e.currentTarget as HTMLInputElement).value);
              onMusicVolumeChange(clampUnit(raw / 100));
            }}
          />
        </label>

        <label class="dawn-audio-dock__row">
          <span class="dawn-audio-dock__row-head">
            <span class="dawn-audio-dock__label">Coastal ambience</span>
            <span class="dawn-audio-dock__pct">{ambiencePct}%</span>
          </span>
          <input
            type="range"
            class="dawn-audio-dock__slider"
            min={0}
            max={100}
            step={1}
            value={ambiencePct}
            disabled={muted}
            aria-label="Coastal ambience volume"
            aria-valuetext={`${ambiencePct} percent`}
            style={{
              background: `linear-gradient(to right, var(--lapis, #24476e) ${ambiencePct}%, var(--hairline, rgba(30, 25, 20, 0.14)) ${ambiencePct}%)`,
            }}
            onInput={(e) => {
              const raw = Number((e.currentTarget as HTMLInputElement).value);
              onAmbienceVolumeChange(clampUnit(raw / 100));
            }}
          />
        </label>
      </div>
    </div>
  );
}
