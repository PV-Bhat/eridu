import { useEffect, useState } from "preact/hooks";
import { health, type Health } from "./health";
import type { FetchText, Run } from "./load";
import { CityView } from "./city";
import { NetworkView } from "./network";
import { CommunicationView, ComputeView, EconomyView, HealthView, InspectorView } from "./views";

const TABS = ["City", "Coordination network", "Health and Audit", "Economy", "Communication", "Compute",
  "Agent Inspector"] as const;
export type Tab = (typeof TABS)[number];

export function App({ run, fetchText }: { run: Run; fetchText: FetchText }) {
  const m = run.manifest;
  const [h, setH] = useState<Health | null>(null);
  const [tab, setTab] = useState<Tab>("City");
  const [day, setDay] = useState(m.committed_days);
  useEffect(() => { health(run).then(setH); }, [run]);

  return (
    <>
      <header>
        <h1>Eridu</h1>
        <span class="meta">run {m.run_id} · seed {m.seed} · N = {m.n} · {m.committed_days} of {m.days} days ·
          score {m.score} · contract {m.contract}</span>
      </header>
      {run.breaks.length > 0 && (
        <div class="banner" role="alert">
          {run.breaks.length} events break the contract and are not shown. First: {run.breaks[0]!.file} line{" "}
          {run.breaks[0]!.line}: {run.breaks[0]!.problems.join("; ")}
        </div>
      )}
      {m.status === "stopped" && <div class="banner" role="alert">The run stopped: {m.stop_reason}</div>}
      <div class="strip" aria-label="Integrity strip">
        {h ? h.items.map((i) => (
          <button class="chip" title={i.detail} onClick={() => setTab("Health and Audit")}>
            <span class={`dot s-${i.status}`} />{i.label}
          </button>
        )) : <span class="muted">checking…</span>}
      </div>
      <nav role="tablist">
        {TABS.map((t) => (
          <button role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>
        ))}
      </nav>
      <div class="cursor">
        <label for="day">Day {day}</label>
        <input id="day" type="range" min={0} max={m.committed_days} value={day}
          onInput={(e) => setDay(Number((e.target as HTMLInputElement).value))} />
        <span class="muted">day 0 is the start</span>
      </div>
      <main>
        {tab === "City" && <CityView run={run} day={day} />}
        {tab === "Coordination network" && <NetworkView run={run} day={day} onDay={setDay} />}
        {tab === "Health and Audit" && <HealthView run={run} h={h} />}
        {tab === "Economy" && <EconomyView run={run} day={day} />}
        {tab === "Communication" && <CommunicationView run={run} day={day} />}
        {tab === "Compute" && <ComputeView run={run} day={day} />}
        {tab === "Agent Inspector" && <InspectorView run={run} day={day} fetchText={fetchText} />}
      </main>
    </>
  );
}
