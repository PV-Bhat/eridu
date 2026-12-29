import { lazy, Suspense } from "preact/compat";
import { useState, useEffect } from "preact/hooks";
import type { MountedObservatoryScene } from "../scene";
import type { StudioScreenProps } from "../studio/studio-screen";
import { soundscape } from "../soundscape";
import { coastalAmbienceSfx } from "../ambient-city-sfx";
import { getAmbientSfxVolume, setAmbientSfxVolume } from "../audio/click-sfx";
import { NAV, screenHref } from "../../site/routes";
import { inCity, type Navigate, type Screen } from "./screens";

const loadStudioScreen = () => import("../studio/studio-screen");
const LazyStudioScreen = lazy(() => loadStudioScreen().then((m) => ({ default: m.StudioScreen })));

export function preloadStudioScreen(): void {
  void loadStudioScreen();
}

/** The six buttons that every screen has. A light page is its own bundle, so its button is a plain link. */
export function ScreenSwitcher({ screen, navigate }: { screen: Screen; navigate: Navigate }) {
  return <nav aria-label="Main">
    {NAV.map(({ screen: target, label }) => <a key={target} href={screenHref(target)}
      aria-current={target === screen ? "page" : undefined}
      onClick={e => {
        if (!inCity(target) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(target);
      }}>{label}</a>)}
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
