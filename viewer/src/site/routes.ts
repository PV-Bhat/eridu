/** The screens with their own address. The static header in `index.html` lists the same links (see `routes.test.ts`). */
export const SCREEN_PATHS = {
  home: "",
  guide: "guide",
  bench: "bench",
  research: "research",
  explore: "explore",
  watch: "watch",
  swarm: "swarm",
  data: "data",
} as const;

export type RoutedScreen = keyof typeof SCREEN_PATHS;
export type SitePage = "home" | "guide" | "bench" | "research" | "data";

/** The header buttons, in order. The logo is the button for Home. */
export const NAV: readonly { readonly screen: Exclude<RoutedScreen, "home">; readonly label: string }[] = [
  { screen: "guide", label: "Guide" },
  { screen: "bench", label: "Benchmarks" },
  { screen: "research", label: "Research" },
  { screen: "explore", label: "ERiDU Explorer" },
  { screen: "watch", label: "Watch" },
  { screen: "swarm", label: "Run a swarm" },
  { screen: "data", label: "Data" },
];

const segments: ReadonlySet<string> = new Set(Object.values(SCREEN_PATHS).filter(Boolean));

export function isRouted(screen: string): screen is RoutedScreen {
  return Object.hasOwn(SCREEN_PATHS, screen);
}

/** Splits `/base/explore` into the site root `/base/` and the screen. Any other last segment is part of no route. */
export function splitPath(pathname: string): { root: string; screen: RoutedScreen | null } {
  const cut = pathname.lastIndexOf("/") + 1;
  const last = pathname.slice(cut).replace(/\.html$/, "");
  return { root: pathname.slice(0, cut) || "/", screen: segments.has(last) ? (last as RoutedScreen) : null };
}

/** The address of a screen next to the current page, for a site at the root or below a base path. */
export function screenHref(screen: RoutedScreen, pathname = location.pathname): string {
  return splitPath(pathname).root + SCREEN_PATHS[screen];
}
