import { render } from "preact";
import { useCallback, useEffect, useState } from "preact/hooks";
import { App, type RunEntry } from "./app";
import { LaunchPage } from "./launch/LaunchPage";
import {
  readAtlasTheme,
  resolveAppRoute,
  syncAtlasTheme,
  withBase,
  type AppSurface,
  type AtlasTheme,
} from "./launch/routing";
import { Run } from "./load";
import { PrototypeApp } from "./prototype";
import "./style.css";

interface LocationSnapshot {
  pathname: string;
  search: string;
}

function readLocation(): LocationSnapshot {
  return { pathname: window.location.pathname, search: window.location.search };
}

function mountClassicViewer(root: HTMLElement) {
  const params = new URLSearchParams(location.search);
  const asked = (params.get("run") ?? "latest").replace(/^\/+|\/+$/g, "");
  let base = asked;
  let runs: RunEntry[] = [];
  const LIVE_SECONDS = 15;

  async function fetchText(path: string): Promise<string | null> {
    const res = await fetch(withBase(`/data/${base}/${path}`), { cache: "no-store" });
    return res.ok ? await res.text() : null;
  }

  async function listRuns(): Promise<RunEntry[]> {
    try {
      const res = await fetch(withBase("/runs.json"), { cache: "no-store" });
      return res.ok ? ((await res.json()) as RunEntry[]) : [];
    } catch {
      return [];
    }
  }

  const show = (run: Run) => render(<App run={run} fetchText={fetchText} runs={runs} base={base} />, root);

  function follow(run: Run) {
    if (run.manifest.status !== "in progress") return;
    setTimeout(async () => {
      try {
        const next = await new Run(fetchText).open();
        if (next.manifest.committed_days !== run.manifest.committed_days || next.manifest.status !== run.manifest.status) {
          show(next);
          return follow(next);
        }
      } catch {
        /* tried again below */
      }
      follow(run);
    }, LIVE_SECONDS * 1000);
  }

  async function start() {
    runs = await listRuns();
    if (asked === "latest") base = runs[0]?.base ?? "viewer/fixtures/bot-run";
    new Run(fetchText).open().then(
      (run) => {
        show(run);
        follow(run);
      },
      (err: unknown) => {
        render(
          <p class="banner">
            Could not open the run at {base} yet ({String(err)}). Trying again every {LIVE_SECONDS} s.
          </p>,
          root,
        );
        setTimeout(start, LIVE_SECONDS * 1000);
      },
    );
  }
  start();
}

function RootRouter() {
  const [loc, setLoc] = useState<LocationSnapshot>(readLocation);
  const [theme, setTheme] = useState<AtlasTheme>(readAtlasTheme);

  useEffect(() => {
    syncAtlasTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onPop = () => {
      setLoc(readLocation());
      setTheme(readAtlasTheme());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: AtlasTheme = prev === "dark" ? "light" : "dark";
      syncAtlasTheme(next);
      return next;
    });
  }, []);

  const navigate = useCallback((targetPath: string) => {
    const resolved = withBase(targetPath);
    window.history.pushState(null, "", resolved);
    setLoc(readLocation());
    setTheme(readAtlasTheme());
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const surface: AppSurface = resolveAppRoute(loc.pathname, loc.search, import.meta.env.BASE_URL);

  if (surface === "viewer") {
    return (
      <PrototypeApp
        key={`${loc.pathname}${loc.search}`}
        onReturnHome={() => navigate("/")}
      />
    );
  }

  return (
    <LaunchPage
      theme={theme}
      onToggleTheme={toggleTheme}
      onNavigateViewer={(viewerPath) => navigate(viewerPath)}
    />
  );
}

const root = document.getElementById("app")!;
const initialSurface = resolveAppRoute(window.location.pathname, window.location.search, import.meta.env.BASE_URL);

if (initialSurface === "classic") {
  mountClassicViewer(root);
} else {
  render(<RootRouter />, root);
}
