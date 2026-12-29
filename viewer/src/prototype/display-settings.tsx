import type { ComponentChildren } from "preact";
import { useState, useEffect, useRef } from "preact/hooks";
import { currentPreset, presets, standard, type Graphics, type Preset } from "./graphics";
import type { ObservatoryState } from "./types";
import { AtmosphereSelector } from "./ui/atmosphere-selector";
import { atmospherePalette } from "./living-city";
import { soundscape } from "./soundscape";
import { defaults as mixDefaults, type Channel } from "./audio/audio-mixer";
import type { ChronicleDetailLevel } from "./ui/chronicle-feed";
import "./display-settings.css";

export interface FullSettingsExtras {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  musicVolume: number;
  onMusicVolumeChange: (v: number) => void;
  ambienceVolume?: number;
  onAmbienceVolumeChange?: (v: number) => void;
  clickSfxEnabled: boolean;
  onToggleClickSfx: () => void;
  autoCamera: boolean;
  onToggleAutoCamera: (v: boolean) => void;
  chronicleDetail: ChronicleDetailLevel;
  onChronicleDetailChange: (v: ChronicleDetailLevel) => void;
  onResetOverview: () => void;
  onOpenCleanFrame: () => void;
  onOpenShortcuts: () => void;
  onCaptureStill: () => void;
  onOpenStudio: () => void;
  cacheSummary: string;
  onClearCache: () => void;
}

interface Props {
  mode?: "display" | "settings";
  state: ObservatoryState;
  patch: (s: Partial<ObservatoryState>) => void;
  saved: boolean;
  weather: { clouds?: number; haze?: number };
  setWeather: (value: Props["weather"]) => void;
  canvas: HTMLCanvasElement | null;
  close: () => void;
  getFps?: () => number;
  extras?: FullSettingsExtras;
  children?: ComponentChildren;
}

function Choices<T extends string>({ name, options, value, select }: {
  name: string; options: readonly (readonly [T, string])[]; value: T | undefined; select: (v: T) => void;
}) {
  return <div class="display-choices" role="group" aria-label={name}>
    {options.map(([id, text]) => <button type="button" key={id} aria-pressed={id === value}
      onClick={() => select(id)}>{text}</button>)}
  </div>;
}

const effects = [["off", "Off"], ["low", "Low"], ["high", "High"], ["ultra", "Ultra"]] as const;
const activity = [
  ["crowds", "Street crowds & riders"], ["fountains", "Fountain spray"],
  ["smoke", "Chimney smoke"], ["birds", "Birds"], ["glints", "Water glints"], ["clouds", "Cloud shadows"],
] as const;
const descriptions = {
  adaptive: "Keeps the original roofs and façades. Fine trim recedes gradually with distance.",
  full: "Locks the original models at every zoom. Dense cities can run slower.",
  light: "Locks lightweight models at every zoom. Landmarks keep their distinctive shapes.",
};

const CHANNELS: readonly (readonly [Channel, string])[] = [
  ["master", "Master"],
  ["music", "Music"],
  ["environment", "Environment"],
  ["interaction", "Interaction"],
  ["documentary", "Documentary"],
];

/** The soundscape owns and saves every level. This only draws them. */
function AudioMixer({ extras }: { extras: FullSettingsExtras }) {
  const [, redraw] = useState(0);
  const off = !extras.audioEnabled;
  const setLevel = (channel: Channel, level: number) => {
    soundscape.setBusVolume(channel, level);
    // The shell keeps its own copy of these two and drives the coastal ambience from one of them.
    if (channel === "master") extras.onMusicVolumeChange(level);
    if (channel === "environment") extras.onAmbienceVolumeChange?.(level);
    redraw((n) => n + 1);
  };
  return <>
    <div role="group" aria-label="Audio mixer" data-testid="audio-mixer">
      {CHANNELS.map(([channel, label]) => {
        const percent = Math.round(soundscape.getBusVolume(channel) * 100);
        return <label key={channel} class="display-row" data-bus={channel}>
          <span>{label}</span>
          <span class="display-range-wrap">
            <input
              type="range"
              aria-label={`${label} volume`}
              aria-valuetext={`${percent}%`}
              min={0}
              max={100}
              step={1}
              disabled={off}
              value={percent}
              onInput={(e) => setLevel(channel, Number(e.currentTarget.value) / 100)}
            />
            <span class="display-range-pct">{percent}%</span>
          </span>
        </label>;
      })}
    </div>
    <div class="display-action-pair">
      <button type="button" class="display-action-btn" disabled={off} onClick={() => soundscape.playLensSwitch("policies")}>
        Test Lens Foley
      </button>
      <button type="button" class="display-action-btn" onClick={() => CHANNELS.forEach(([channel]) => setLevel(channel, mixDefaults[channel]))}>
        Reset Audio Defaults
      </button>
    </div>
  </>;
}

export function DisplaySettings({
  mode: _mode = "settings",
  state,
  patch,
  close,
  canvas,
  weather,
  setWeather,
  saved,
  getFps,
  extras,
  children,
}: Props) {
  const { clouds, haze } = weather;
  const [settingsPage, setSettingsPage] = useState<"look" | "controls" | "audio" | "general">("look");
  const [dimensions, setDimensions] = useState("");
  const [slowAtMaximum, setSlowAtMaximum] = useState(false);
  const lowFpsSinceRef = useRef<number | null>(null);
  const g = state.graphics ?? standard;
  const preset = currentPreset(state);

  useEffect(() => {
    if (!canvas) return;
    const update = () => {
      const cssW = canvas.clientWidth || window.innerWidth || 1;
      const pct = Math.max(1, Math.round((canvas.width / cssW) * 100));
      setDimensions(`Rendering ${canvas.width} × ${canvas.height} at ${pct}%`);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(canvas, { attributes: true, attributeFilter: ["width", "height"] });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(canvas);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [canvas, g.resolution]);

  useEffect(() => {
    if (preset !== "maximum" || !getFps) {
      lowFpsSinceRef.current = null;
      setSlowAtMaximum(false);
      return;
    }
    const tick = () => {
      const fps = getFps();
      if (fps > 0 && fps < 20) {
        const now = performance.now();
        if (lowFpsSinceRef.current == null) lowFpsSinceRef.current = now;
        else if (now - lowFpsSinceRef.current >= 3000) setSlowAtMaximum(true);
      } else {
        lowFpsSinceRef.current = null;
        setSlowAtMaximum(false);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [preset, getFps]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [close]);

  const change = (p: Partial<Graphics>) => patch({ graphics: { ...g, ...p } });
  const pick = <K extends "resolution" | "shadows" | "reflections" | "contact" | "bloom" | "haze">(
    key: K, label: string, options: readonly (readonly [Graphics[K], string])[],
  ) => <label class="display-row"><span>{label}</span>
    <select aria-label={label} value={g[key]} onChange={e => change({ [key]: e.currentTarget.value })}>
      {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>;

  const graphicsSection = <>
    <h4>Quality {preset === undefined && <small>Custom</small>}</h4>
    <Choices<Preset> name="Quality preset" value={preset} select={p => patch(presets[p])}
      options={[["performance", "Performance"], ["balanced", "Balanced"], ["maximum", "Maximum"]]} />
    {slowAtMaximum && preset === "maximum" && (
      <div class="display-slow-note" role="status">
        <span>Running slowly at maximum quality</span>
        <button type="button" onClick={() => patch(presets.balanced)}>Use balanced quality</button>
      </div>
    )}
    <h4>Building detail</h4>
    <Choices name="Building detail" value={g.buildings} select={buildings => change({ buildings })}
      options={[["light", "Light"], ["adaptive", "Adaptive"], ["full", "Full"]]} />
    <p>{descriptions[g.buildings]}</p>
    <div class="display-rule" />
    {pick("resolution", "Render scale", [["auto", "Auto"], ["75", "75%"], ["100", "100%"], ["125", "125%"], ["150", "150%"], ["200", "200%"]])}
    <label class="display-row"><span>View distance</span>
      <select aria-label="View distance" value={state.renderDistance ?? "far"} onChange={e => patch({ renderDistance: e.currentTarget.value as ObservatoryState["renderDistance"] })}>
        <option value="near">Near</option><option value="balanced">Balanced</option>
        <option value="far">Far</option><option value="ultra">Ultra</option>
      </select>
    </label>
    {pick("shadows", "Sun shadows", [["off", "Off"], ["auto", "Auto"], ["512", "512"], ["1024", "1,024"], ["2048", "2,048"], ["4096", "4,096"]])}
    {pick("contact", "Contact shading", effects)}
    {pick("reflections", "Water reflections", effects)}
    {pick("bloom", "Bloom", [["off", "Off"], ["soft", "Soft"], ["full", "Full"]])}
    {pick("haze", "Sea haze", [["off", "Off"], ["light", "Subtle"], ["natural", "Natural"]])}
    <div class="display-rule" />
    <label class="display-row"><span>Tilt-shift diorama</span>
      <input type="checkbox" checked={!!state.cinematicLens} onChange={e => patch({ cinematicLens: e.currentTarget.checked })} />
    </label>
    <p>For photos. Keeps the center in focus and softens the edges.</p>
  </>;

  const worldSection = <>
    <h4>Atmosphere <small>{atmospherePalette(state.atmospherePreset).label}</small></h4>
    <AtmosphereSelector value={state.atmospherePreset} showSliders clouds={clouds} haze={haze}
      onChange={id => {
        setWeather({});
        patch({ atmospherePreset: id as ObservatoryState["atmospherePreset"] });
      }}
      onCloudsChange={n => setWeather({ ...weather, clouds: n })}
      onHazeChange={n => setWeather({ ...weather, haze: n })} />
    <h4>Living city</h4>
    <label class="display-row"><strong>City activity</strong>
      <input type="checkbox" checked={state.livingCity !== false} onChange={e => patch({ livingCity: e.currentTarget.checked })} />
    </label>
    {activity.map(([k, label]) => <label key={k} class="display-row">
      <span>{label}</span><input type="checkbox" disabled={state.livingCity === false} checked={g[k]}
        onChange={e => change({ [k]: e.currentTarget.checked })} />
    </label>)}
    <div class="display-rule" />
    <h4>City overlays</h4>
    <label class="display-row">
      <span>District nameplates</span>
      <input type="checkbox" checked={state.showLabels} onChange={e => patch({ showLabels: e.currentTarget.checked })} />
    </label>
    <label class="display-row">
      <span>Speech bubbles</span>
      <input type="checkbox" checked={state.showSpeechBubbles} onChange={e => patch({ showSpeechBubbles: e.currentTarget.checked })} />
    </label>
    <label class="display-row">
      <span>3D agent figures</span>
      <input type="checkbox" checked={state.showAgentPawns} onChange={e => patch({ showAgentPawns: e.currentTarget.checked })} />
    </label>
  </>;

  return <aside
    class="eridu-rail-popover display-settings display-settings--right"
    aria-label="Settings"
    data-testid="full-settings-panel"
  >
    <header class="eridu-pop-head">
      <h3>Settings</h3>
      <button type="button" class="eridu-pop-close" aria-label="Close settings" onClick={close}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.5" /></svg>
      </button>
    </header>

    <Choices name="Settings sections" value={settingsPage} select={setSettingsPage}
      options={[["look", "Look"], ["controls", "Controls"], ["audio", "Audio"], ["general", "General"]]} />
    <div key={settingsPage} class="display-body">
      {settingsPage === "look" && (
        <>
          {extras && (
            <>
              <h4>Appearance</h4>
              <Choices
                name="Color theme"
                value={extras.theme}
                select={(next) => {
                  if (next !== extras.theme) extras.onToggleTheme();
                }}
                options={[["light", "Parchment"], ["dark", "Nocturnal"]]}
              />
              <div class="display-rule" />
            </>
          )}
          {graphicsSection}
          <div class="display-rule" />
          {worldSection}
        </>
      )}
      {settingsPage === "controls" && (
        extras ? (
          <>
            <h4>Playback &amp; Chronicle</h4>
            <label class="display-row">
              <span>Playback speed</span>
              <select
                aria-label="Playback speed"
                value={String(state.speed)}
                onChange={(e) => patch({ speed: Number(e.currentTarget.value) || 1 })}
              >
                <option value="0.5">0.5× slow</option>
                <option value="1">1× normal</option>
                <option value="2">2×</option>
                <option value="4">4×</option>
                <option value="8">8×</option>
              </select>
            </label>
            <label class="display-row">
              <span>Chronicle detail</span>
              <select
                aria-label="Chronicle detail"
                value={extras.chronicleDetail}
                onChange={(e) => extras.onChronicleDetailChange(e.currentTarget.value as ChronicleDetailLevel)}
              >
                <option value="important">Important</option>
                <option value="standard">Key updates</option>
                <option value="all">All events</option>
              </select>
            </label>
            <label class="display-row">
              <span>Auto-camera (360° Chronicle tour)</span>
              <input
                type="checkbox"
                checked={extras.autoCamera}
                onChange={(e) => extras.onToggleAutoCamera(e.currentTarget.checked)}
              />
            </label>
            <div class="display-rule" />
            <h4>Camera &amp; navigation</h4>
            <div class="display-action-stack">
              <button type="button" class="display-action-btn" onClick={extras.onResetOverview}>
                Reset to Grand Overview
              </button>
              <button type="button" class="display-action-btn" onClick={() => { close(); extras.onOpenCleanFrame(); }}>
                Clean frame / Photo mode (H)
              </button>
              <button type="button" class="display-action-btn" onClick={() => { close(); extras.onOpenShortcuts(); }}>
                Keyboard shortcuts (?)
              </button>
            </div>
            <p>Use W/A/S/D to pan, Q/E to rotate, Left-drag to pan, Right-drag to orbit, and H to hide UI.</p>
          </>
        ) : (
          <>
            <h4>Playback</h4>
            <label class="display-row">
              <span>Playback speed</span>
              <select
                aria-label="Playback speed"
                value={String(state.speed)}
                onChange={(e) => patch({ speed: Number(e.currentTarget.value) || 1 })}
              >
                <option value="0.5">0.5× slow</option>
                <option value="1">1× normal</option>
                <option value="2">2×</option>
                <option value="4">4×</option>
                <option value="8">8×</option>
              </select>
            </label>
            <p>Use W/A/S/D to pan, Q/E to rotate, Left-drag to pan, Right-drag to orbit, and H to hide UI.</p>
          </>
        )
      )}
      {settingsPage === "audio" && (
        extras ? (
          <>
            <h4>Soundscape &amp; SFX</h4>
            <label class="display-row">
              <span>Master audio</span>
              <input
                type="checkbox"
                checked={extras.audioEnabled}
                onChange={extras.onToggleAudio}
              />
            </label>
            <label class="display-row">
              <span>Building &amp; citizen SFX</span>
              <input
                type="checkbox"
                disabled={!extras.audioEnabled}
                checked={extras.clickSfxEnabled}
                onChange={extras.onToggleClickSfx}
              />
            </label>
            <h4>Mixer</h4>
            <AudioMixer extras={extras} />
            <p>Ambient city sounds observe a 7 to 15 second cooldown between one-shots and never loop continuously.</p>
          </>
        ) : (
          <p>Audio controls are available when the observatory soundscape is active.</p>
        )
      )}
      {settingsPage === "general" && (
        <>
          <h4>Workspace</h4>
          <div class="display-action-stack">
            {extras && (
              <button type="button" class="display-action-btn" onClick={() => { close(); extras.onCaptureStill(); }}>
                Capture PNG snapshot
              </button>
            )}
            {extras && (
              <button type="button" class="display-action-btn" onClick={() => { close(); extras.onOpenStudio(); }}>
                Open Studio room
              </button>
            )}
            <button type="button" class="display-action-btn" onClick={() => patch(presets.balanced)}>
              Reset graphics to Balanced
            </button>
          </div>
          {extras && (
            <>
              <div class="display-rule" />
              <h4>Game cache</h4>
              <div class="display-row">
                <span>{extras.cacheSummary}</span>
                <button type="button" class="display-inline-btn" onClick={extras.onClearCache}>
                  Clear
                </button>
              </div>
            </>
          )}
        </>
      )}
      {children}
    </div>

    <footer>
      <span>{saved ? "Saved in this browser" : "Session only · storage unavailable"}</span>
      <span>{dimensions}</span>
    </footer>
  </aside>;
}
