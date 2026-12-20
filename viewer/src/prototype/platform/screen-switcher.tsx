import { lazy, Suspense } from "preact/compat";
import { useState, useEffect } from "preact/hooks";
import type { MountedObservatoryScene } from "../scene";
import type { StudioScreenProps } from "../studio/studio-screen";
import { soundscape } from "../soundscape";
import { ScreenIcon } from "../assets/icons";
import type { Navigate, Screen } from "./screens";

const loadStudioScreen = () => import("../studio/studio-screen");
const LazyStudioScreen = lazy(() => loadStudioScreen().then((m) => ({ default: m.StudioScreen })));

const rooms = ["watch", "explore", "research", "studio"] as const;
const roomLabels: Readonly<Record<(typeof rooms)[number], string>> = {
  watch: "Episodes",
  explore: "Explore",
  research: "Research",
  studio: "Studio",
};
export function ScreenSwitcher({ screen, navigate }: { screen: Screen; navigate: Navigate }) {
  return <nav class="room-switcher" aria-label="Rooms">
    {rooms.map(room => <button key={room} type="button" aria-current={screen === room ? "page" : undefined}
      title={room === "watch" ? "Episode mode (G then W)" : `G then ${room[0]!.toUpperCase()}`}
      onPointerEnter={room === "studio" ? () => { void loadStudioScreen(); } : undefined}
      onFocus={room === "studio" ? () => { void loadStudioScreen(); } : undefined}
      onClick={() => navigate(room)}>
      <ScreenIcon screen={room} size={21}/>{roomLabels[room]}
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
  const [ambienceVolume, setAmbienceVolume] = useState<number>(0.45);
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
      setSoundOn(next);
    },
    onMusicVolumeChange: (v: number) => {
      soundscape.setVolume(v);
      setMusicVolume(soundscape.getVolume());
    },
    onAmbienceVolumeChange: (v: number) => {
      setAmbienceVolume(Math.max(0, Math.min(1, v)));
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
