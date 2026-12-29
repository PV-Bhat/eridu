import { render } from "preact";
import type { RunEntry } from "./app";
import { resolvePublicUrl } from "./public-url";
import "./style.css";

// Root `/` launches the flagship Project ERiDU Observatory by default.
// `?classic=1` (599 KayKit assets / 14.7 MB) is gated behind `VITE_ENABLE_CLASSIC=1` (off by default for production launch).
const params = new URLSearchParams(location.search);
const root = document.getElementById("app")!;
const classicEnabled = import.meta.env.VITE_ENABLE_CLASSIC === "1";

if (
  !classicEnabled ||
  !params.has("classic") ||
  location.pathname.startsWith("/prototype") ||
  params.has("prototype")
) {
  void import("./prototype").then(({ PrototypeApp }) => {
    root.replaceChildren();
    render(<PrototypeApp />, root);
    if (typeof performance !== "undefined" && typeof performance.mark === "function") {
      requestAnimationFrame(() => {
        try {
          performance.mark("eridu:shellPaint");
        } catch {
          /* ignore */
        }
      });
    }
  });
} else {
  void Promise.all([import("./app"), import("./load")]).then(([{ App }, { Run }]) => {
    const asked = (params.get("run") ?? "latest").replace(/^\/+|\/+$/g, "");
    let base = asked;
    let runs: RunEntry[] = [];
    const LIVE_SECONDS = 15; // a run in progress: look for newly committed days this often

    async function fetchText(path: string): Promise<string | null> {
      const res = await fetch(resolvePublicUrl(`/data/${base}/${path}`), { cache: "no-store" });
      return res.ok ? await res.text() : null;
    }

    async function listRuns(): Promise<RunEntry[]> {
      try {
        const res = await fetch(resolvePublicUrl("/runs.json"), { cache: "no-store" });
        return res.ok ? ((await res.json()) as RunEntry[]) : [];
      } catch { return []; }
    }

    const show = (run: InstanceType<typeof Run>) => { root.replaceChildren(); render(<App run={run} fetchText={fetchText} runs={runs} base={base} />, root); };

    function follow(run: InstanceType<typeof Run>) {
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
    void start();
  });
}
