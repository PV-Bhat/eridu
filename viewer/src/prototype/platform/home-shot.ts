import type { DirectShotOptions } from "../scene";

const drift = [0, 4, -4];

// The first presented frame, night.webp and the subsequent drift share this pose.
export function homeShot(
  center: readonly number[] = [0, 0, 0],
  portrait: boolean,
  index = 0,
): DirectShotOptions {
  return {
    target: [center[0]! + (portrait ? 0 : -20), 11, center[2]! + (portrait ? 0 : -14)],
    distance: 155,
    pitchDeg: 4,
    yawDeg: (portrait ? -38 : -29) + drift[index % drift.length]!,
    durationMs: index === 0 ? 0 : 12000,
    ease: "glide",
  };
}
