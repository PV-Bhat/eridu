import type { MountedObservatoryScene } from "../scene";
import type { MysteryId, Step } from "./tutorial-machine";

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function shoot(
  scene: MountedObservatoryScene,
  target: readonly [number, number, number],
  distance: number,
  yawDeg: number,
  pitchDeg: number,
  durationMs: number,
  orbitDegPerSec = 0,
) {
  const mobile = typeof innerWidth === "number" && innerWidth < 768;
  const dist = mobile ? distance * 1.24 : distance;
  return scene.directShot?.({
    target,
    distance: dist,
    yawDeg,
    pitchDeg,
    durationMs: reducedMotion() ? 0 : durationMs,
    ease: durationMs > 0 ? "glide" : "cut",
    orbitDegPerSec: reducedMotion() ? 0 : orbitDegPerSec,
  });
}

/**
 * Curated, fast, dynamic 3D camera swoops for each beat of the Animated 3D Tour.
 * Every shot offsets the hero slightly right of the bottom-left HUD card and keeps
 * 3D badges & pillars 100% inside the viewport with generous top margin!
 */
export function tourBeatShot(
  scene: MountedObservatoryScene,
  step: Step,
  opts: { seat?: string; lightsOut?: boolean } = {},
) {
  const castle = scene.getCastleAnchor?.()?.pos ?? [0, 2, 0];
  const seat = opts.seat ?? "Agent-15";
  const seatPos = scene.getSeatAnchor?.(seat)?.pos ?? [castle[0] + 28, 2, castle[2] + 18];

  switch (step) {
    case 1: {
      // Sweeping low hero fly-in across the harbor into the 20-AI town
      void shoot(scene, [castle[0], 6, castle[2] + 24], 225, -42, 13, 0, 0);
      return shoot(scene, [castle[0], 5, castle[2] + 6], 136, -18, 22, 2200, 3.2);
    }
    case 2: {
      // Centered cleanly on the Farm + Bakery midpoint so ALL 3 badges (FARM, BAKERY, HOUSE) breathe with generous margins!
      const bakery =
        scene.getEconomicBuildingAnchor?.({ roles: ["bakery"], seat })?.pos ?? seatPos;
      const farm =
        scene.getEconomicBuildingAnchor?.({ roles: ["farm"], seat })?.pos ?? bakery;
      const cx = (bakery[0] + farm[0]) * 0.5;
      const cz = (bakery[2] + farm[2]) * 0.5;
      return shoot(scene, [cx, 4, cz], 98, -22, 30, 1300, 2.6);
    }
    case 3: {
      // Crisp framing of Bakery -> Fed Houses with coins & workers bursting up!
      const house =
        scene.getEconomicBuildingAnchor?.({ roles: ["house", "great house"], seat })?.pos ?? seatPos;
      return shoot(scene, [house[0] - 3, 4.5, house[2]], 68, 22, 26, 1250, -3.5);
    }
    case 4: {
      // Dynamic mid-wide framing real Kilns, Woodlots, Citadel, and Harbor trade!
      return shoot(scene, [castle[0], 7, castle[2] + 18], 132, -32, 29, 1400, 3.5);
    }
    case 5: {
      // Pulled-back harbor framing so ALL 3 hologram pillars + floating top caps stay 100% inside viewport!
      return shoot(scene, [castle[0] + 2, 16, castle[2] + 52], 168, -14, 22, 1400, 2.6);
    }
    case 6: {
      if (opts.lightsOut) {
        // Framed cleanly so BOTH rising twin pillars + labels sit inside viewport with top breathing room!
        return shoot(scene, [castle[0] + 2, 16, castle[2] + 44], 168, -16, 22, 1500, 2.4);
      }
      // Sunlit overview of sleeping villas (Zzz) + giant spinning golden autopilot gear!
      return shoot(scene, [castle[0], 9, castle[2] + 12], 138, 16, 26, 1350, 3.4);
    }
  }
}

/**
 * Curated dramatic sunlit 3D camera shots for the 3 interactive Detective Mysteries!
 */
export function mysteryShot(
  scene: MountedObservatoryScene,
  id: MysteryId,
  opts: { seat?: string; cartId?: string } = {},
) {
  const castle = scene.getCastleAnchor?.()?.pos ?? [0, 2, 0];
  switch (id) {
    case "traffic-jam": {
      const townHall = scene.getMonumentAnchor?.("town_hall")?.pos ?? [castle[0] + 12, 4, castle[2] - 10];
      return shoot(scene, [townHall[0] - 2, 5, townHall[2]], 72, 22, 27, 1300, 3.6);
    }
    case "sleeping-city": {
      // Hero golden-hour view over the Citadel, spinning brass gears, Zzz villas, and bustling harbor bridge!
      return shoot(scene, [castle[0] - 4, 8, castle[2] + 16], 132, 20, 25, 1300, 3.6);
    }
    case "lights-out-comeback": {
      // Framed cleanly over the harbor twin-city pillars with both top caps clearly readable!
      return shoot(scene, [castle[0] + 2, 16, castle[2] + 44], 170, -16, 22, 1400, 2.2);
    }
  }
}
