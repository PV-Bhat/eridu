import { render } from "preact";
import { App } from "./app";
import { Run } from "./load";
import "./style.css";

// ?run=<path under the repository> picks the export folder, for example ?run=runs/my-game/export
const params = new URLSearchParams(location.search);
const base = (params.get("run") ?? "viewer/fixtures/bot-run").replace(/^\/+|\/+$/g, "");

async function fetchText(path: string): Promise<string | null> {
  const res = await fetch(`/data/${base}/${path}`);
  return res.ok ? await res.text() : null;
}

const root = document.getElementById("app")!;
new Run(fetchText).open().then(
  (run) => render(<App run={run} fetchText={fetchText} />, root),
  (err: unknown) => render(<p class="banner">Could not open the run at {base}: {String(err)}</p>, root),
);
