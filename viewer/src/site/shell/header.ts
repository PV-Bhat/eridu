/** Behavior for the static parts of `index.html`: the phone menu, the theme switch, the Explore prefetch and the walk on Home. */

const THEME_KEY = "eridu.atlas.theme";

function savedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null; // Storage can be blocked. The page then follows the system.
  }
}

export function enhanceHeader(): void {
  const header = document.querySelector<HTMLElement>(".site-header")!;
  const root = document.documentElement;
  const menu = header.querySelector<HTMLButtonElement>(".site-menu")!;
  const nav = header.querySelector<HTMLElement>("#site-nav")!;
  nav.querySelector(`a[href="./${root.dataset.page}"]`)?.setAttribute("aria-current", "page");

  const setOpen = (open: boolean) => {
    menu.setAttribute("aria-expanded", String(open));
    menu.textContent = open ? "Close" : "Menu";
    nav.toggleAttribute("data-open", open);
  };
  menu.addEventListener("click", () => setOpen(!nav.hasAttribute("data-open")));
  header.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !nav.hasAttribute("data-open")) return;
    setOpen(false);
    menu.focus();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!header.contains(e.target as Node)) setOpen(false);
  });

  const theme = header.querySelector<HTMLButtonElement>(".site-theme")!;
  const setTheme = (next: string) => {
    root.dataset.theme = next;
    theme.setAttribute("aria-label", next === "dark" ? "Use light theme" : "Use dark theme");
  };
  setTheme(root.dataset.theme!);
  theme.addEventListener("click", () => {
    setTheme(root.dataset.theme === "dark" ? "light" : "dark");
    try {
      localStorage.setItem(THEME_KEY, root.dataset.theme!);
    } catch {
      // The switch still works for this page.
    }
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (!savedTheme()) setTheme(e.matches ? "dark" : "light");
  });

  for (const event of ["pointerover", "focusin"]) {
    document.addEventListener(event, (e) => {
      if ((e.target as Element).closest?.('a[href^="./explore"]')) prefetchExplore();
    }, { passive: true });
  }

  // The hero is complete without the walk, so a failed load costs the visitor nothing.
  if (root.dataset.page === "home") {
    import("../home/walk").then((home) => home.mountWalk()).catch((error) => console.warn("The walk did not load", error));
  }
}

let prefetched = false;
/** Puts the files of the 3D viewer in the HTTP cache. Nothing runs until the visitor opens Explore. */
function prefetchExplore(): void {
  if (prefetched || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  prefetched = true;
  // The build writes this list. The dev server has none.
  const files = document.querySelector<HTMLMetaElement>('meta[name="eridu-viewer-files"]')?.content.split(" ") ?? [];
  for (const href of files) {
    const link = Object.assign(document.createElement("link"), { rel: "prefetch", href });
    if (href.endsWith(".css")) link.as = "style";
    else link.crossOrigin = "anonymous";
    document.head.append(link);
  }
}
