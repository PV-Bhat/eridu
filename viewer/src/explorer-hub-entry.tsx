/**
 * Lightweight zero-3D entry for bare `/explore` Hub.
 * Mounts `ExplorerHub` immediately with zero Three.js, zero `prototype/index.tsx`,
 * zero `scene.ts`, zero replay worker, and zero catalog fetches until the visitor picks a door.
 */
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { ExplorerHub } from "./prototype/ui/explorer-hub";
import { OpenEriduWordmark } from "./prototype/platform/brand-logos";
import { screenHref } from "./site/routes";
import { buildShareLinkUrl } from "./prototype/share-link";
import { beginGameArrival } from "./arrival";
import "./explorer-hub-entry.css";

function readTheme(): "light" | "dark" {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function toggleDocTheme(): "light" | "dark" {
  const next = readTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("eridu.atlas.theme", next);
  } catch {
    /* ignore storage limits */
  }
  return next;
}

function navigateToViewer(targetUrl: string): void {
  const root = document.getElementById("app");
  if (!root) {
    location.assign(targetUrl);
    return;
  }
  try {
    history.pushState(null, "", targetUrl);
    document.documentElement.dataset.boot = "game";
    document.documentElement.dataset.entry = new URL(targetUrl, location.origin).searchParams.get("mode") === "research"
      ? "research"
      : "city";
    beginGameArrival();
  } catch {
    location.assign(targetUrl);
    return;
  }
  void import("./main").catch(() => location.assign(targetUrl));
}

function ExplorerHubShell() {
  const [theme, setTheme] = useState<"light" | "dark">(readTheme);
  useEffect(() => {
    document.documentElement.dataset.hubReady = "1";
    const mo = new MutationObserver(() => setTheme(readTheme()));
    mo.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: Event) => {
      if (!bar.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      bar.current?.querySelector<HTMLElement>(".eh-shell-menu")?.focus();
    };
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const openWorld = (runId: string) => {
    const clean = /^runs\/([^/]+)\/export$/.exec(runId)?.[1] ?? runId;
    const url = buildShareLinkUrl(location.pathname, { screen: "explore", run: clean, day: 100 });
    navigateToViewer(url);
  };

  const openResearch = (findingId?: string) => {
    const params = new URLSearchParams();
    params.set("mode", "research");
    if (findingId) params.set("finding", findingId);
    navigateToViewer(`${location.pathname}?${params.toString()}`);
  };

  const openArchive = () => {
    const params = new URLSearchParams();
    params.set("run", "astra63-castle-n20-01");
    params.set("day", "100");
    params.set("panel", "archive");
    navigateToViewer(`${location.pathname}?${params.toString()}`);
  };

  return (
    <>
      <header ref={bar} class="eh-shell-bar" aria-label="Primary navigation">
        <a class="eh-shell-logo" href={screenHref("home")} aria-label="Open ERiDU home">
          <OpenEriduWordmark height={36} idPrefix="hub-nav" />
        </a>
        <nav class="eh-shell-nav" id="eh-shell-nav" aria-label="Main" data-open={menuOpen}>
          <a href={screenHref("guide")}>Guide</a>
          <a href={screenHref("bench")}>Benchmarks</a>
          <a href={screenHref("research")}>Research</a>
          <a href={screenHref("explore")} aria-current="page">ERiDU Explorer</a>
          <a href={screenHref("watch")}>Watch</a>
          <a href={screenHref("swarm")}>Run a swarm</a>
          <a href={screenHref("data")}>Data</a>
        </nav>
        <button
          type="button"
          class="eh-shell-menu"
          aria-expanded={menuOpen}
          aria-controls="eh-shell-nav"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? "Close" : "Menu"}
        </button>
        <button
          type="button"
          class="eh-shell-theme"
          aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
          onClick={() => setTheme(toggleDocTheme())}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <g class="to-light">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </g>
            <path class="to-dark" d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          </svg>
        </button>
      </header>
      <ExplorerHub
        runs={[]}
        theme={theme}
        onOpenWorld={openWorld}
        onBrowseArchive={openArchive}
        onLaunchResearchExplorer={openResearch}
      />
    </>
  );
}

export function mountExplorerHub(root: HTMLElement): void {
  root.replaceChildren();
  render(<ExplorerHubShell />, root);
  if (typeof performance !== "undefined" && typeof performance.mark === "function") {
    requestAnimationFrame(() => {
      try {
        performance.mark("eridu:hubReady");
      } catch {
        /* ignore */
      }
    });
  }
}
