/** The two panels beside the city: findings and figures on the left, the run and the lens on the right. */
import type { ComponentChildren } from "preact";
import { useMemo, useRef, useState } from "preact/hooks";
import { BENCH_CHARTERS, type BenchRun } from "../../bench/registry";
import { FLAGSHIP_FINDINGS, type FlagshipFinding } from "../../prototype/research/findings-catalog";
import { resolvePublicUrl } from "../../public-url";
import type { StageBuilding, StageShown } from "../research-stage-boot";
import { screenHref } from "../routes";
import { LENSES, compact, lensById, lensMetrics, percent, type LensId } from "./lenses";
import { LAB_LOGOS, agents, findingById, pickable, runLabel, type KindFilter, type ViewState } from "./runs";
import { lensSeries, type DayView, type DetailSlice } from "./slice";

const ICONS = {
  left: "M12.500 4.500 7 10l5.500 5.500",
  right: "M7.500 4.500 13 10l-5.500 5.500",
  up: "M4.500 12.500 10 7l5.500 5.500",
  down: "M4.500 7.500 10 13l5.500-5.500",
  close: "M5 5l10 10M15 5 5 15",
  reset: "M4 10a6 6 0 1 0 1.800-4.300M4 3.500v3.200h3.200",
  /** A panel with its arrow pointing out of it, and back in. */
  unfold: "M3.500 4.500h13v11h-13zM12.500 4.500v11M9.200 7.500 6.700 10l2.500 2.500",
  fold: "M3.500 4.500h13v11h-13zM12.500 4.500v11M6.700 7.500 9.200 10l-2.500 2.500",
} as const;

export function Icon({ name, size = 18 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

const LENS_ICONS: Readonly<Record<LensId, string>> = {
  city: "M3 17V9l4-3 4 3v8M11 17V5h6v12M2 17h16",
  agents: "M10 3a7 7 0 1 0 7 7h-7zM13 2.500A7 7 0 0 1 17.500 7H13z",
  trade: "M3 7h12l-3-3M17 13H5l3 3",
  policies: "M7 4C4 4 6 9 3 10c3 1 1 6 4 6M13 4c3 0 1 5 4 6-3 1-1 6-4 6",
  signals: "M3 4h14v9H9l-4 3v-3H3z",
  awake: "M10 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8M10 2v1.500M10 16.500V18M2 10h1.500M16.500 10H18",
  score: "M4 17v-5M10 17V8M16 17V3",
};

export function SunMark({ small = false }: { small?: boolean }) {
  return <span class={small ? "rv-sun-mark is-sm" : "rv-sun-mark"} aria-hidden="true" />;
}

/**
 * The view settings on a wide screen: a strip of icons behind a thin gold line, which unfolds into the full panel.
 * The strip keeps the same column, so the city never changes size. The panel opens over the edge of the city.
 */
export function Rail({ open, setOpen, children }: { open: boolean; setOpen: (open: boolean) => void; children: ComponentChildren }) {
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <aside
      class="rv-rail"
      data-open={open}
      aria-label="View settings"
      onKeyDown={(e) => {
        if (!open || e.key !== "Escape") return;
        setOpen(false);
        toggle.current?.focus();
      }}
    >
      <div class="rv-rail-in">
        <header>
          {open && (
            <span class="rv-rail-title">
              <SunMark small />
              <h2>View settings</h2>
            </span>
          )}
          <button type="button" ref={toggle} class="rv-rail-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name={open ? "fold" : "unfold"} />
            <span>{open ? "Fold the view settings" : "View settings"}</span>
          </button>
        </header>
        {children}
      </div>
    </aside>
  );
}

/** The seven lenses as one group: arrow keys move between them. */
export function Lenses({ lens, setLens, folded = false }: { lens: LensId; setLens: (id: LensId) => void; folded?: boolean }) {
  const bar = useRef<HTMLDivElement>(null);
  const step = (e: KeyboardEvent) => {
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const i = (LENSES.findIndex((l) => l.id === lens) + by + LENSES.length) % LENSES.length;
    setLens(LENSES[i]!.id);
    bar.current?.querySelectorAll("button")[i]?.focus();
  };
  return (
    <div class="rv-lenses" role="radiogroup" aria-label="Lens" ref={bar} onKeyDown={step}>
      {LENSES.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={l.id === lens} tabIndex={l.id === lens ? 0 : -1} title={folded ? undefined : l.look} onClick={() => setLens(l.id)}>
          <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d={LENS_ICONS[l.id]} />
          </svg>
          <span>{l.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Picker({ runs, run, pick }: { runs: readonly BenchRun[]; run: BenchRun; pick: (run: BenchRun) => void }) {
  const [kind, setKind] = useState<KindFilter>("all");
  const [every, setEvery] = useState(false);
  // A finding or a link can open a run that the filter leaves out. The filter then follows the run.
  const type: KindFilter = kind === "all" || kind === run.kind ? kind : "all";
  const model = every ? "all" : run.model;
  const models = useMemo(() => [...new Set(runs.map((r) => r.model))].sort(), [runs]);
  const shown = pickable(runs, model, type);
  const choose = (nextModel: string, nextKind: KindFilter) => {
    setKind(nextKind);
    setEvery(nextModel === "all");
    const options = pickable(runs, nextModel, nextKind);
    if (options.length && !options.some((r) => r.id === run.id)) pick(options[0]!);
  };
  const group = (of: BenchRun["kind"], label: string) => {
    const rows = shown.filter((r) => r.kind === of);
    return rows.length ? (
      <optgroup label={`${label} (${rows.length})`}>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>{every ? `${r.model}: ` : ""}{runLabel(r)}</option>
        ))}
      </optgroup>
    ) : null;
  };
  const logo = LAB_LOGOS[run.labId];
  return (
    <div class="rv-picker">
      <label data-logo={logo !== null}>
        <span>Model</span>
        {logo && <img data-lab={run.labId} src={resolvePublicUrl(logo)} alt="" width="18" height="18" />}
        <select value={model} onChange={(e) => choose(e.currentTarget.value, type)}>
          <option value="all">All models ({runs.length})</option>
          {models.map((name) => {
            const n = pickable(runs, name, type).length;
            return <option key={name} value={name} disabled={!n}>{name} ({n})</option>;
          })}
        </select>
      </label>
      <label>
        <span>Type</span>
        <select value={type} onChange={(e) => choose(model, e.currentTarget.value as KindFilter)}>
          <option value="all">Corpus and pilots</option>
          <option value="corpus">Corpus</option>
          <option value="pilot" disabled={!pickable(runs, model, "pilot").length}>Pilots</option>
        </select>
      </label>
      <label>
        <span>Run and seed</span>
        <select value={run.id} onChange={(e) => pick(runs.find((r) => r.id === e.currentTarget.value)!)}>
          {group("corpus", "Corpus")}
          {group("pilot", "Pilots")}
        </select>
      </label>
    </div>
  );
}

/** "20 agents, 100 days", with the treatment first when there is one. */
const setting = (run: BenchRun): string =>
  [run.charter && BENCH_CHARTERS[run.charter].label, run.framing === "cooperative" && "Cooperative prompt", agents(run.seats), `${run.days} days`]
    .filter(Boolean)
    .join(", ");

const Kind = ({ pilot }: { pilot: boolean }) => <em class="rv-kind" data-pilot={pilot}>{pilot ? "Pilot" : "Corpus"}</em>;

export function Findings({ active, runs, open, close, compare, loading = null, onBackToHub, children }: {
  active: ViewState;
  runs: readonly BenchRun[] | null;
  open: (f: FlagshipFinding) => void;
  /** Back to the list. The city stays as it is. */
  close: () => void;
  compare: (runId: string) => void;
  /** The name of a run on its way while an older city is still on the screen, or null. */
  loading?: string | null;
  /** Returns to ERiDU Explorer Hub when mounted inside `/explore?mode=research`. */
  onBackToHub?: () => void;
  /** The button that folds the panel away. */
  children?: ComponentChildren;
}) {
  const f = findingById(active.finding);
  const masthead = (
    <div class="rv-masthead">
      {onBackToHub && (
        <button type="button" class="rv-hub-back" onClick={onBackToHub} aria-label="Back to Explorer Hub" title="Back to Explorer Hub">
          <Icon name="left" size={14} />
          <span>Hub</span>
        </button>
      )}
      <SunMark small />
      <span class="rv-eyebrow">{onBackToHub ? "Research" : "Open ERiDU · Research"}</span>
      {children}
    </div>
  );
  if (!f) {
    return (
      <section class="rv-findings">
        {masthead}
        <header>
          <h1>Seven findings</h1>
        </header>
        <ol>
          {FLAGSHIP_FINDINGS.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => open(item)}>
                <span>{String(item.number).padStart(2, "0")}</span>
                <b>{item.claim}</b>
                {item.pilot && <Kind pilot />}
              </button>
            </li>
          ))}
        </ol>
      </section>
    );
  }
  const at = FLAGSHIP_FINDINGS.indexOf(f);
  const turn = (by: number) => open(FLAGSHIP_FINDINGS[(at + by + FLAGSHIP_FINDINGS.length) % FLAGSHIP_FINDINGS.length]!);
  const run = runs?.find((r) => r.id === f.runId);
  const otherId = active.runId === f.runId ? f.compareRunId : f.runId;
  const other = otherId ? runs?.find((r) => r.id === otherId) : undefined;
  return (
    <section class="rv-findings">
      {masthead}
      <header>
        <button type="button" class="rv-all" onClick={close}>All findings</button>
        <button type="button" class="rv-square" aria-label="Previous finding" onClick={() => turn(-1)}><Icon name="left" /></button>
        <span class="rv-count">{f.number} / {FLAGSHIP_FINDINGS.length}</span>
        <button type="button" class="rv-square" aria-label="Next finding" onClick={() => turn(1)}><Icon name="right" /></button>
      </header>
      <article key={f.id} aria-busy={loading !== null}>
        <h1>{f.claim}</h1>
        {run && <p class="rv-setting"><Kind pilot={f.pilot !== null} /> {run.model}, {setting(run)}</p>}
        {loading && <p class="rv-pending"><i aria-hidden="true" />Loading {loading}...</p>}
        <dl>
          <dd>{f.metric.value}</dd>
          <dt>{f.metric.label}</dt>
        </dl>
        <p>{f.detail}</p>
        <p class="rv-caveat"><b>Limits.</b> {f.caveat}</p>
        {other && (
          <button type="button" class="rv-link" onClick={() => compare(other.id)}>
            Compare with {other.model}, {setting(other)}
          </button>
        )}
      </article>
    </section>
  );
}

/** The whole record of one lens in a small chart. The pin is the day that the city shows. */
function Spark({ slice, lens, day }: { slice: DetailSlice; lens: LensId; day: number }) {
  const series = useMemo(() => lensSeries(slice, lens), [slice, lens]);
  const n = series.whole.length;
  const top = Math.max(...series.whole) || 1;
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * 280 : 140);
  const y = (v: number) => 44 - (v / top) * 40;
  const area = (values: readonly number[]) => `M0 46${values.map((v, i) => `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("")}L280 46Z`;
  const i = Math.max(0, Math.min(n - 1, day - 1));
  return (
    <figure class="rv-spark" data-lens={lens}>
      <figcaption>{lensById(lens).series}<span>Days 1 to {n}</span></figcaption>
      <div>
        <svg viewBox="0 0 280 46" preserveAspectRatio="none" aria-hidden="true">
          <path d={area(series.whole)} />
          {series.part && <path class="rv-part" d={area(series.part)} />}
        </svg>
        <i style={{ left: `${x(i) / 2.8}%`, top: `${y(series.whole[i]!)}px` }} />
      </div>
    </figure>
  );
}

function SeatDetail({ view, seat, building, lens, close }: {
  view: DayView;
  seat: number;
  building: StageBuilding | null;
  lens: LensId;
  close: () => void;
}) {
  const s = view.seats[seat]!;
  const rows: [string, string][] = [
    ["Wealth", `${compact(s.wealth)} (${percent(s.share)})`],
    ["Buildings", compact(s.buildings)],
    ["Rules", `${s.rules}, run ${s.fired} times`],
  ];
  if (building) rows.unshift([building.name, `Level ${building.level}, one of ${compact(building.count)}`]);
  if (s.topRule && lens === "policies") rows.push(["Most used rule", s.topRule]);
  if (s.dated && lens === "policies") rows.push(["Stop on a fixed day", `${s.dated}${s.expired ? `, ${s.expired} already stopped` : ""}`]);
  if (lens === "trade") rows.push(["Blocked orders", String(s.refused)]);
  return (
    <div class="rv-seat">
      <p><b>{s.name}</b> {s.craft && `${s.craft}, `}{s.awake ? "awake" : "asleep"}</p>
      <button type="button" class="rv-square" aria-label="Clear the selection" onClick={close}><Icon name="close" size={15} /></button>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div>
  );
}

/** Figures of the city on the screen: same run, same day, same lens. */
export function Evidence({ shown, run, slice, view, seat, building, clear, stale = false }: {
  shown: StageShown;
  run: BenchRun | null;
  slice: DetailSlice | null;
  view: DayView | null;
  seat: number | null;
  building: StageBuilding | null;
  clear: () => void;
  /** Another run is on its way. These figures still describe the older city on the screen. */
  stale?: boolean;
}) {
  const quote = shown.lens === "signals" ? view?.quote : null;
  return (
    <section class="rv-evidence" aria-label="Figures for the city on the screen" aria-busy={stale} data-stale={stale}>
      <header>
        <h2><SunMark small />Day {shown.day}</h2>
        <p>{run ? `${run.model}, ${runLabel(run)}` : shown.runId}</p>
        <a href={screenHref("data")}>Data</a>
      </header>
      <dl class="rv-metrics">
        {(view ? lensMetrics(view, shown.lens) : [0, 1, 2].map(() => ({ label: " ", value: " " }))).map((m, i) => (
          <div key={i}>
            <dd>{m.value}</dd>
            <dt>{m.label}</dt>
          </div>
        ))}
      </dl>
      {slice ? <Spark slice={slice} lens={shown.lens} day={shown.day} /> : <div class="rv-spark" />}
      {seat !== null && view ? (
        <SeatDetail view={view} seat={seat} building={building} lens={shown.lens} close={clear} />
      ) : quote ? (
        <blockquote>
          <p>{quote[2]}</p>
          <footer>{view!.seats[quote[0]]!.name} to {quote[1] < 0 ? "everyone" : view!.seats[quote[1]]!.name}</footer>
        </blockquote>
      ) : null}
    </section>
  );
}
