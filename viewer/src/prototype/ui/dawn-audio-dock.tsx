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
            height="15"
            viewBox="420 120 172 158"
            fill="currentColor"
            aria-hidden="true"
          >
            <circle cx="505.14" cy="207.86" r="39.82" />
            <path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z" />
            <path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z" />
            <path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z" />
            <path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z" />
            <path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z" />
            <rect x="476" y="263" width="59" height="12" rx="1" />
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
