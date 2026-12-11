import { render } from "preact";
import { readRiver } from "./model";
import { Replay } from "./index";

const app=document.getElementById("app")!;
try {
  const run=readRiver(JSON.parse(document.getElementById("observations")!.textContent!));
  render(<div class="ri-app">
    <header class="ri-header">
      <strong class="ri-offline-brand">ERiDU</strong>
      <span class="ri-switch"><span>{run.run}</span></span>
      <span class="ri-kind">Offline replay · N={run.seats.length} · Seed {run.seed}</span>
    </header>
    <Replay run={run}/>
  </div>, app);
} catch (e) {
  app.textContent="Could not read the embedded observer data. "+String(e);
}
