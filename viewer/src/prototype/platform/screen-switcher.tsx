import { lazy, Suspense } from "preact/compat";
import { useState, useEffect } from "preact/hooks";
import type { MountedObservatoryScene } from "../scene";
import type { StudioScreenProps } from "../studio/studio-screen";
import { soundscape } from "../soundscape";
import { coastalAmbienceSfx } from "../ambient-city-sfx";
import { getAmbientSfxVolume, setAmbientSfxVolume } from "../audio/click-sfx";
import { ScreenIcon } from "../assets/icons";
import type { Navigate, Screen } from "./screens";

const loadStudioScreen = () => import("../studio/studio-screen");
const LazyStudioScreen = lazy(() => loadStudioScreen().then((m) => ({ default: m.StudioScreen })));

export function preloadStudioScreen(): void {
  void loadStudioScreen();
}

const primaryTabs = [
  {
    room: "play" as const,
    label: "Play",
    title: "Play live city or explore worlds (G then E)",
    isActive: (s: Screen) => s === "play" || s === "explore",
  },
] as const;

export function ScreenSwitcher({ screen, navigate }: { screen: Screen; navigate: Navigate }) {
  return <nav class="room-switcher" aria-label="Primary sections">
    {primaryTabs.map(tab => <button key={tab.room} type="button" data-room={tab.room}
      aria-current={tab.isActive(screen) ? "page" : undefined}
      title={tab.title}
      onClick={() => navigate(tab.room)}>
      <ScreenIcon screen={tab.room} size={21}/>{tab.label}
    </button>)}
  </nav>;
}

// The studio subscribes only while visible. Orbiting never re-renders the viewer shell.
export function StudioRoom({ camera, shot, audio, ...tools }: StudioScreenProps & {
  camera: MountedObservatoryScene | null;
}) {
  const [pose, setPose] = useState<number[]>([]);
  const [soundOn, setSoundOn] = useState<boolean>(() => soundscape.isEnabled());
  const [musicVolume, setMusicVolume] = useState<number>(() => soundscape.getVolume());
  const [ambienceVolume, setAmbienceVolume] = useState<number>(() => getAmbientSfxVolume());
  useEffect(() => soundscape.subscribe((on) => setSoundOn(on)), []);
  useEffect(() => {
    if (!camera) return;
    const sample = () => {
      const current = camera.getCameraPose();
      setPose(prev => current.every((n, i) => n === prev[i]) ? prev : current);
    };
    sample();
    const timer = window.setInterval(sample, 250);
    return () => window.clearInterval(timer);
  }, [camera]);
  const [x, y, z] = [0, 1, 2].map(i => pose[i]! - pose[i + 3]!) as [number, number, number];
  const wiredAudio = audio ?? {
    muted: !soundOn,
    musicVolume,
    ambienceVolume,
    mode: soundscape.getMode(),
    act: (shot?.era === "Act II" || shot?.era === "act2" ? "act2" : "act1") as "act1" | "act2",
    onToggleMute: () => {
      const next = soundscape.toggle();
      coastalAmbienceSfx.setMuted(!next);
      setSoundOn(next);
    },
    onMusicVolumeChange: (v: number) => {
      soundscape.setVolume(v);
      setMusicVolume(soundscape.getVolume());
    },
    onAmbienceVolumeChange: (v: number) => {
      const clamped = Math.max(0, Math.min(1, v));
      coastalAmbienceSfx.setVolume(clamped);
      setAmbientSfxVolume(clamped);
      setAmbienceVolume(clamped);
    },
  };
  const handleCaptureFrame = () => {
    try {
      return camera?.captureDataUrl?.() ?? null;
    } catch {
      return null;
    }
  };
  return <Suspense fallback={null}><LazyStudioScreen {...tools} audio={wiredAudio}
    onCaptureFrame={handleCaptureFrame}
    onSelectCameraPreset={camera ? (preset) => camera.setCameraPreset(preset) : undefined}
    onResetFreeOrbit={camera ? () => camera.setCameraPreset("free_orbit") : undefined}
    shot={{ ...shot, cameraYawDeg: Math.atan2(x, z) * 180 / Math.PI,
      cameraPitchDeg: Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI, cameraDistance: Math.hypot(x, y, z) }}/></Suspense>;
}
