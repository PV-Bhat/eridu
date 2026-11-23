import { render } from "preact";
import { App } from "./app";
import { Run } from "./load";
import "./style.css";

// ?run=<path under the repository> picks the export folder, for example ?run=runs/my-game/export
const params = new URLSearchParams(location.search);
const base = (params.get("run") ?? "viewer/fixtures/bot-run").replace(/^\/+|\/+$/g, "");
const LIVE_SECONDS = 15; // a run in progress: look for newly committed days this often

async function fetchText(path: string): Promise<string | null> {
  const res = await fetch(`/data/${base}/${path}`, { cache: "no-store" });
  return res.ok ? await res.text() : null;
}

const root = document.getElementById("app")!;
const show = (run: Run) => render(<App run={run} fetchText={fetchText} />, root);

// A run in progress is opened again when its export has more committed days. A failed open (the live export
// rewrites its folder) keeps the run on screen and tries again later.
function follow(run: Run) {
  if (run.manifest.status !== "in progress") return;
  setTimeout(async () => {
    try {
      const next = await new Run(fetchText).open();
      if (next.manifest.committed_days !== run.manifest.committed_days || next.manifest.status !== run.manifest.status) {
        show(next);
        return follow(next);
      }
    } catch { /* tried again below */ }
    follow(run);
  }, LIVE_SECONDS * 1000);
}

// A live export appears only after the run's first day: until then, say so and look again.
function start() {
  new Run(fetchText).open().then(
    (run) => { show(run); follow(run); },
    (err: unknown) => {
      render(<p class="banner">Could not open the run at {base} yet ({String(err)}). Trying again every {LIVE_SECONDS} s.</p>, root);
      setTimeout(start, LIVE_SECONDS * 1000);
    },
  );
}
start();
