/** Shared contract between the Home scroll choreography (`walk.ts`) and its lazy 3D WebGL stage (`home-stage-boot.ts`). */

export type HomeStageLens = "city" | "agents" | "trade" | "policies" | "comms" | "awake" | "score";

export type HomeStageCamera =
  | { readonly preset: "overview" | "skyline" | "citadel" | "industrial" | "harbor" | "east" | "west" }
  | { readonly seat: string };

export interface HomeStageShot {
  /** Slide identifier: "intro", one of the 5 finding ids, or "finale". */
  readonly id: string;
  /** Registry run id (e.g. "sol-castle-n20-01", "opus56-castle-n20-01"), or the slug of a city built in code. */
  readonly runId: string;
  /**
   * A city that the renderer builds in code (`synthetic:imperial-monuments-showcase`). It needs no download, so the shot
   * has no pack and no snapshot.
   */
  readonly sourceId?: string;
  /** Published .epack path relative to viewer root (e.g. "./packs/sol-castle-n20-01.epack"). Empty for a built city. */
  readonly packPath: string;
  /**
   * The one day of the run that the shot shows, baked from its pack by `scripts/bake-home-snapshots.mjs`. The stage reads
   * it instead of the whole pack, and falls back to the pack while it is not baked.
   */
  readonly snapshotPath?: string;
  /** Final recorded score for building height / scale calibration. */
  readonly finalScore: number;
  /** Target simulation day to render in real 3D. */
  readonly day: number;
  /** Active observatory lens (real 3D Ownership, Policies, Trade, Comms, Economy/Score, City). */
  readonly lens: HomeStageLens;
  /**
   * The lens under the curtain of the slide (`setCurtain`). The real 3D curtain of the renderer keeps `lens` on its left
   * and this one on its right, over the same land, buildings and camera.
   */
  readonly curtainLens?: HomeStageLens;
  /** The viewpoint of a shot that has no framing on the camera path of the walk (`HOME_FRAMING`). */
  readonly camera: HomeStageCamera;
  /** Concise studio label shown in the top-left corner of the live 3D frame. */
  readonly caption: string;
  /** Full interactive Explore URL for the bottom-right hover-expanding "Dive in" button. */
  readonly exploreHref: string;
  /** When true (e.g. Finale), slowly orbits the panoramic nocturnal city. */
  readonly panoramicOrbit?: boolean;
}

export interface HomeStageCallbacks {
  onReady?: () => void;
  onShotPresented?: (shotId: string) => void;
  onError?: (message: string) => void;
}

export interface HomeStageHandle {
  /** Loads the city of a slide if needed, and melts the one on the screen into it. The camera keeps to the scroll. */
  /** Visible showcase district relative to the center of the live frame, in CSS pixels. */
  introDistrict?(index: number): { x: number; y: number } | null;
  show(shot: HomeStageShot): void;
  /**
   * Drives the one camera move of the walk. `progress` runs from 0 where the slide starts to 1 where the next one starts,
   * so it has no gap between two slides and the camera never waits at a heading.
   */
  setScrollProgress?(slideId: string, progress: number): void;
  /**
   * The curtain of a slide with a `curtainLens`: 0 shows its lens alone, 1 the curtain lens alone, and a share between
   * them sweeps a golden line from right to left across the frame. Other slides ignore it.
   */
  setCurtain?(share: number): void;
  /** Continuously adjust lighting/dusk mood as the user scrolls (0 = golden hour, 1 = deep night lanterns). */
  setNight(share: number): void;
  /** Re-measure canvas backing store after layout or panoramic finale expansion. */
  resize(): void;
  /** Pause rendering when off-screen or document hidden to save GPU/battery. */
  setPaused(paused: boolean): void;
  /** Cleanly dispose WebGL resources and listeners. */
  dispose(): void;
}
