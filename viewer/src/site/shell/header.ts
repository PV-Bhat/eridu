/**
 * Behavior for the static shell in `index.html`: mobile menu, theme toggle + `theme-color` sync,
 * architectural colophon footer with authentic ERiDU sun-mark, Explore prefetch, and Home walk boot.
 */
import { resolvePublicUrl } from "../../public-url";
import { screenHref } from "../routes";

const THEME_KEY = "eridu.atlas.theme";
const THEME_BG: Readonly<Record<string, string>> = { light: "#f5efe3", dark: "#121826" };
const GITHUB_REPO = "https://github.com/PV-Bhat/Eridu";

/** Authentic Open ERiDU sun-mark paths (`public/brand/open-eridu-sun-mark.svg`, pure flat mark in `currentColor`). */
export const SUN_MARK_SVG = `<svg viewBox="420 120 172 158" width="28" height="26" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="505.14" cy="207.86" r="39.82"/><path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z"/><path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z"/><path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z"/><path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z"/><path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z"/><rect x="476" y="263" width="59" height="12" rx="1"/></svg>`;

function savedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null; // Storage can be blocked. The page then follows the system.
  }
}

function mountFooter(): void {
  const site = document.getElementById("site");
  if (!site || site.querySelector(".site-footer")) return;
  const footer = document.createElement("footer");
  footer.className = "site-footer";
  const href = (screen: Parameters<typeof screenHref>[0]) => screenHref(screen);
  footer.innerHTML = `<div class="site-footer-in"><div class="site-footer-grid">
<div class="site-footer-brand">
<a class="site-footer-lockup" href="${href("home")}" aria-label="Open ERiDU home">${SUN_MARK_SVG}<span>Open ERiDU</span></a>
<p class="site-footer-desc">Open research on AI agent swarms. Project ERiDU is the environment, ERiDU Explorer opens recorded cities in 3D, and Headcount Bench measures them.</p>
</div>
<nav class="site-footer-col" aria-label="Research">
<h2>Research</h2>
<ul>
<li><a href="${href("guide")}">Guide</a></li>
<li><a href="${href("bench")}">Headcount Bench</a></li>
<li><a href="${href("research")}">Research corpus</a></li>
<li><a href="${href("data")}">Open Data</a></li>
</ul>
</nav>
<nav class="site-footer-col" aria-label="Environment">
<h2>Environment</h2>
<ul>
<li><a href="${href("explore")}">ERiDU Explorer</a></li>
<li><a href="${href("watch")}">Watch episodes</a></li>
<li><a href="${href("swarm")}">Run a swarm</a></li>
<li><a href="${GITHUB_REPO}" target="_blank" rel="noopener noreferrer">Source on GitHub</a></li>
</ul>
</nav>
</div>
<div class="site-footer-colophon">
<span>Open ERiDU · Project ERiDU v13.0.0 · MIT License</span>
<div class="site-footer-links"><a href="${resolvePublicUrl("/llms.txt")}">llms.txt</a><a href="${resolvePublicUrl("/llms-full.txt")}">llms-full.txt</a></div>
</div></div>`;
  site.append(footer);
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
  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const setTheme = (next: string) => {
    root.dataset.theme = next;
    theme.setAttribute("aria-label", next === "dark" ? "Use light theme" : "Use dark theme");
    if (themeMeta && THEME_BG[next]) themeMeta.content = THEME_BG[next];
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

  mountFooter();

  let hoverTimer = 0;
  const exploreLink = (target: EventTarget | null) => {
    const a = (target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a) return null;
    try {
      const url = new URL(a.getAttribute("href") ?? "", location.href);
      if (url.origin !== location.origin) return null;
      return /^\/explore\/?$/.test(url.pathname) ? a : null;
    } catch {
      return null;
    }
  };
  document.addEventListener("pointerover", (e) => {
    const link = exploreLink(e.target);
    if (prefetched || !link) return;
    if (link.contains(e.relatedTarget as Node | null)) return;
    if (!hoverTimer) hoverTimer = window.setTimeout(() => { hoverTimer = 0; prefetchExplore(); }, 80);
  }, { passive: true });
  document.addEventListener("pointerout", (e) => {
    const link = exploreLink(e.target);
    if (!link) return;
    if (link.contains(e.relatedTarget as Node | null)) return;
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = 0; }
  }, { passive: true });
  document.addEventListener("touchstart", (e) => {
    if (!prefetched && exploreLink(e.target)) prefetchExplore();
  }, { passive: true });
  document.addEventListener("focusin", (e) => {
    if (!prefetched && exploreLink(e.target)) prefetchExplore();
  }, { passive: true });

  // The hero is complete without the walk, so a failed load costs the visitor nothing.
  if (root.dataset.page === "home") {
    import("../home/walk").then((home) => home.mountWalk()).catch((error) => console.warn("The walk did not load", error));
  }
}

let prefetched = false;
/** Puts the critical shell files of the 3D viewer in the HTTP cache. Nothing runs until the visitor opens Explore. */
function prefetchExplore(): void {
  const conn = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (prefetched || conn?.saveData || /^(?:slow-)?2g$|^3g$/.test(conn?.effectiveType ?? "")) return;
  prefetched = true;
  // The build writes the critical Explorer shell list (not every lazy chunk). The dev server has none.
  const files = (document.querySelector<HTMLMetaElement>('meta[name="eridu-viewer-files"]')?.content ?? "").split(" ").filter(Boolean);
  for (const href of files) {
    const link = Object.assign(document.createElement("link"), { rel: "prefetch", href });
    if (href.endsWith(".css")) link.as = "style";
    else link.crossOrigin = "anonymous";
    document.head.append(link);
  }
}
