/** Shared contract between the Home scroll choreography (`walk.ts`) and its lazy 3D WebGL stage (`home-stage-boot.ts`). */

export type HomeStageLens = "city" | "agents" | "trade" | "policies" | "comms" | "awake" | "score";

export type HomeStageCamera =
  | { readonly preset: "overview" | "skyline" | "citadel" | "industrial" | "harbor" | "east" | "west" }
  | { readonly seat: string };

export interface HomeStageShot {
  /** Slide identifier: "intro", one of the 5 finding ids, or "finale". */
  readonly id: string;
  /** Registry run id (e.g. "sol-castle-n20-01", "opus56-castle-n20-01"). */
  readonly runId: string;
  /** Published .epack path relative to viewer root (e.g. "./packs/sol-castle-n20-01.epack"). */
  readonly packPath: string;
  /** Final recorded score for building height / scale calibration. */
  readonly finalScore: number;
  /** Target simulation day to render in real 3D. */
  readonly day: number;
  /** Active observatory lens (real 3D Ownership, Policies, Trade, Comms, Economy/Score, City). */
  readonly lens: HomeStageLens;
  /** Curated real 3D camera viewpoint to glide to on this slide. */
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
  /** Smoothly load (if needed) and glide the live 3D camera/lens to this slide's shot. */
  show(shot: HomeStageShot): void;
  /** Continuously drive scroll-coupled 3D camera rotation/dolly (`progress` in 0..1 within the active slide). */
  setScrollProgress?(slideId: string, progress: number): void;
  /** Continuously adjust lighting/dusk mood as the user scrolls (0 = golden hour, 1 = deep night lanterns). */
  setNight(share: number): void;
  /** Re-measure canvas backing store after layout or panoramic finale expansion. */
  resize(): void;
  /** Pause rendering when off-screen or document hidden to save GPU/battery. */
  setPaused(paused: boolean): void;
  /** Cleanly dispose WebGL resources and listeners. */
  dispose(): void;
}
