import { render } from "preact";
import type { RunEntry } from "./app";
import type { Run } from "./load";
import "./style.css";

// Keep optional web fonts off the atlas, lab and file-only teaching routes.
const fonts = document.createElement("link");
fonts.rel = "stylesheet";
fonts.href = "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&display=swap";
document.head.append(fonts);

// The Observatory retains the existing replay routes and the classic hex viewer.
// `?prototype=1` and `/prototype` continue to launch the Observatory identically.
const params = new URLSearchParams(location.search);
const root = document.getElementById("app")!;

if (!params.has("classic") || location.pathname.startsWith("/prototype") || params.has("prototype")) {
  void import("./prototype").then(({ PrototypeApp }) => render(<PrototypeApp />, root));
} else {
  void openClassic();
}

async function openClassic() {
  const [{ App }, { Run }] = await Promise.all([import("./app"), import("./load")]);
  const asked = (params.get("run") ?? "latest").replace(/^\/+|\/+$/g, "");
  let base = asked;
  let runs: RunEntry[] = [];
  const LIVE_SECONDS = 15; // a run in progress: look for newly committed days this often

  async function fetchText(path: string): Promise<string | null> {
    const res = await fetch(`/data/${base}/${path}`, { cache: "no-store" });
    return res.ok ? await res.text() : null;
  }

  async function listRuns(): Promise<RunEntry[]> {
    try {
      const res = await fetch("/runs.json", { cache: "no-store" });
      return res.ok ? ((await res.json()) as RunEntry[]) : [];
    } catch { return []; }
  }

  const show = (run: Run) => render(<App run={run} fetchText={fetchText} runs={runs} base={base} />, root);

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
  async function start() {
    runs = await listRuns();
    if (asked === "latest") base = runs[0]?.base ?? "viewer/fixtures/bot-run";
    new Run(fetchText).open().then(
      (run) => { show(run); follow(run); },
      (err: unknown) => {
        render(<p class="banner">Could not open the run at {base} yet ({String(err)}). Trying again every {LIVE_SECONDS} s.</p>, root);
        setTimeout(start, LIVE_SECONDS * 1000);
      },
    );
  }
  start();
}
