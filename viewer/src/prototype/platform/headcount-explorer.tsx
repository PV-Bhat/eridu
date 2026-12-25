import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { resolvePublicUrl } from "../run-adapter";
import {
  COORDINATION_EVIDENCE as evidence,
  HEADCOUNT_COLUMNS,
  HEADCOUNT_MODELS,
  HORIZON_CROSSOVER as horizon,
  SCALING_PARADOX as paradox,
  formatMetric,
  formatWealth,
  sortHeadcountModels,
  type HeadcountLabId,
  type HeadcountMetric,
  type HeadcountModel,
} from "./headcount-bench-data";

export type BenchView = "retention" | "horizon" | "paradox" | "failures";

const VIEWS: readonly { id: BenchView; label: string; title: string }[] = [
  { id: "retention", label: "Swarm scaling and retention", title: "Who keeps growing in a team?" },
  { id: "horizon", label: "Day 40 to Day 100 crossover", title: "Teams lead at Day 40 and trail by Day 100." },
  { id: "paradox", label: "Strong vs weak models", title: "A richer soloist is not a better teammate." },
  { id: "failures", label: "Coordination failures", title: "Where coordination breaks, and what outlasts it." },
];

const LABS: readonly { id: HeadcountLabId | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "openai", label: "OpenAI" },
  { id: "google", label: "Google DeepMind" },
  { id: "anthropic", label: "Anthropic" },
  { id: "open", label: "Open-weight" },
];

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function ModelLogo({ logo, labId, size = 20 }: { logo: string | null; labId: string; size?: number }) {
  if (!logo) return <span class="hb-logo-blank" style={{ width: size + "px" }} aria-hidden="true" />;
  return <img class="hb-logo" src={resolvePublicUrl(logo)} alt="" width={size} height={size} data-lab={labId} />;
}

/** The benchmark's own mark: one cell per head, filled by how much of that head actually counted. */
export function Tally({ total, filled, label }: { total: number; filled: number; label: string }) {
  return (
    <span class="hb-tally" role="img" aria-label={label} style={{ "--heads": String(total) }}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} style={{ "--part": clamp(filled - i, 0, 1) * 100 + "%" }} />
      ))}
    </span>
  );
}

interface Inspect {
  research: (finding?: string, tab?: string) => void;
  atlas: () => void;
}

function InspectCell({ model, research, atlas }: Inspect & { model: HeadcountModel }) {
  const target = model.inspect;
  if (!target) return <span class="hb-none">No 3D replay</span>;
  if (target === "archive")
    return (
      <button type="button" class="hb-link" onClick={atlas} aria-label={"Browse 3D cities for " + model.name}>
        Browse cities →
      </button>
    );
  return (
    <button
      type="button"
      class="hb-link"
      onClick={() => research(target)}
      aria-label={"Inspect " + model.name + " in 3D"}
    >
      Inspect in 3D →
    </button>
  );
}

function Leaderboard({ research, atlas }: Inspect) {
  const [lab, setLab] = useState<HeadcountLabId | "all">("all");
  const [sort, setSort] = useState<{ key: HeadcountMetric; direction: "asc" | "desc" }>({
    key: "retention",
    direction: "desc",
  });
  const rows = sortHeadcountModels(
    HEADCOUNT_MODELS.filter((m) => lab === "all" || m.labId === lab),
    sort.key,
    sort.direction,
  );
  const column = HEADCOUNT_COLUMNS.find((c) => c.key === sort.key)!;
  return (
    <>
      <div class="hb-controls">
        <div class="hb-filter" role="group" aria-label="Filter by lab">
          {LABS.map((item) => (
            <button key={item.id} type="button" aria-pressed={lab === item.id} onClick={() => setLab(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        <label class="hb-sort">
          Sort by
          <select
            value={sort.key}
            onChange={(e) => setSort({ key: e.currentTarget.value as HeadcountMetric, direction: "desc" })}
          >
            {HEADCOUNT_COLUMNS.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <table class="hb-table">
        <caption class="hb-sr">Headcount Bench leaderboard</caption>
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col">Lab</th>
            {HEADCOUNT_COLUMNS.map((c) => (
              <th
                key={c.key}
                scope="col"
                aria-sort={sort.key !== c.key ? "none" : sort.direction === "desc" ? "descending" : "ascending"}
              >
                <button
                  type="button"
                  title={c.definition}
                  onClick={() =>
                    setSort((s) => ({
                      key: c.key,
                      direction: s.key === c.key && s.direction === "desc" ? "asc" : "desc",
                    }))
                  }
                >
                  {c.label}
                  <span aria-hidden="true">
                    {sort.key !== c.key ? "" : sort.direction === "desc" ? " ↓" : " ↑"}
                  </span>
                  <small>{c.unit}</small>
                </button>
              </th>
            ))}
            <th scope="col">
              <span class="hb-sr">3D replay</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <th scope="row">
                <span class="hb-model">
                  <ModelLogo logo={m.logo} labId={m.labId} />
                  {m.name}
                </span>
                {m.note && <small>{m.note}</small>}
              </th>
              <td class="hb-lab">{m.lab}</td>
              {HEADCOUNT_COLUMNS.map((c) => {
                const value = m[c.key];
                return (
                  <td key={c.key} data-label={c.label + ", " + c.unit} data-sorted={sort.key === c.key}>
                    {value === null ? (
                      <span class="hb-none" title="Not reported in this release">
                        n/r
                      </span>
                    ) : (
                      <>
                        <b>{formatMetric(c.key, value)}</b>
                        {c.max !== null && (
                          <span
                            class="hb-meter"
                            aria-hidden="true"
                            style={{ "--parity": (100 * (c.parity ?? c.max)) / c.max + "%" }}
                          >
                            <i style={{ width: (100 * Math.min(value, c.max)) / c.max + "%" }} />
                          </span>
                        )}
                      </>
                    )}
                  </td>
                );
              })}
              <td class="hb-inspect">
                <InspectCell model={m} research={research} atlas={atlas} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="hb-note" aria-live="polite">
        {column.definition} n/r: not reported in this release.
      </p>
    </>
  );
}

/** Hover, focus or tap a model to isolate it on the chart. */
function ModelKeys({
  models,
  active,
  setActive,
}: {
  models: readonly HeadcountModel[];
  active: string | null;
  setActive: (id: string | null) => void;
}) {
  return (
    <div class="hb-keys" role="group" aria-label="Highlight a model">
      {models.map((m) => (
        <button
          key={m.id}
          type="button"
          aria-pressed={active === m.id}
          onMouseEnter={() => setActive(m.id)}
          onMouseLeave={() => setActive(null)}
          onFocus={() => setActive(m.id)}
          onBlur={() => setActive(null)}
          onClick={() => setActive(m.id)}
        >
          <ModelLogo logo={m.logo} labId={m.labId} size={16} />
          {m.shortName}
        </button>
      ))}
    </div>
  );
}

const NUDGE_DAY_100: Readonly<Record<string, number>> = { sol: -6, hydrogen: 9, neon: -2, astra: 4 };

function HorizonChart() {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<string | null>(null);
  const models = HEADCOUNT_MODELS.filter((m) => m.day40Synergy !== null || m.soloEquivalents !== null);
  const small = width < 560;
  const height = small ? 330 : 420;
  const top = 44;
  const bottom = height - 16;
  const x40 = small ? 116 : 190;
  const x100 = width - (small ? 124 : 210);
  const y = (share: number) => bottom - (share / 1.8) * (bottom - top);
  const share100 = (m: HeadcountModel) =>
    m.soloEquivalents === null ? null : m.soloEquivalents / horizon.day100TeamSize;
  const chosen = models.find((m) => m.id === active);
  return (
    <div class="hb-split">
      <div>
        <ModelKeys models={models} active={active} setActive={setActive} />
        <div class="hb-chart" ref={ref} style={{ height: height + "px" }}>
          {width > 0 && (
            <svg
              width={width}
              height={height}
              role="img"
              aria-label="At Day 40, teams of 10 running Sol, Helium and Hydrogen are above solo parity. At Day 100, every matched team of 20 is below it."
            >
              <rect
                class="hb-above"
                x={x40}
                y={top}
                width={Math.max(0, x100 - x40)}
                height={y(horizon.parity) - top}
              />
              <path class="hb-axis" d={`M${x40} ${top}V${bottom}M${x100} ${top}V${bottom}`} />
              <path class="hb-parity" d={`M${x40} ${y(1)}H${x100}`} />
              <text class="hb-head" x={x40} y={22} text-anchor="middle">
                {small ? "Day 40 · N=10" : "Day 40 · teams of 10"}
              </text>
              <text class="hb-head" x={x100} y={22} text-anchor="middle">
                {small ? "Day 100 · N=20" : "Day 100 · teams of 20"}
              </text>
              <text class="hb-quiet" x={x100 - 8} y={top + 18} text-anchor="end">
                Team ahead
              </text>
              <text class="hb-quiet" x={x40 + 8} y={bottom - 8}>
                Team behind
              </text>
              <text class="hb-parity-label" x={(x40 + x100) / 2} y={y(1) - 8} text-anchor="middle">
                {small ? "1.0x" : "1.0x solo parity"}
              </text>
              {models.map((m) => {
                const start = m.day40Synergy;
                const end = share100(m);
                return (
                  <g
                    key={m.id}
                    class="hb-series"
                    data-muted={!!active && active !== m.id}
                    data-active={active === m.id}
                    onMouseEnter={() => setActive(m.id)}
                    onMouseLeave={() => setActive(null)}
                  >
                    {start !== null && end !== null && (
                      <path class="hb-join" d={`M${x40} ${y(start)}L${x100} ${y(end)}`} />
                    )}
                    {start !== null && (
                      <>
                        <circle cx={x40} cy={y(start)} r="6" />
                        <text x={x40 - 14} y={y(start) + 4} text-anchor="end">
                          {m.shortName} {start.toFixed(3)}x
                        </text>
                      </>
                    )}
                    {end !== null && (
                      <>
                        <circle cx={x100} cy={y(end)} r="6" />
                        <text x={x100 + 14} y={y(end) + 4 + (NUDGE_DAY_100[m.id] ?? 0)}>
                          {m.shortName}{" "}
                          {small ? m.soloEquivalents!.toFixed(1) : formatMetric("soloEquivalents", m.soloEquivalents!)}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>
        <p class="hb-note" aria-live="polite">
          {chosen
            ? `${chosen.name}: ${
                chosen.day40Synergy === null ? "Day 40 not reported" : formatMetric("day40Synergy", chosen.day40Synergy) + " at Day 40"
              }, ${
                chosen.soloEquivalents === null
                  ? "no matched N=20 average"
                  : formatMetric("soloEquivalents", chosen.soloEquivalents) + " at Day 100"
              }.`
            : "Dashed lines join one model across two team sizes. They do not follow one city."}
        </p>
      </div>
      <aside class="hb-aside">
        <h4>Only Helium stays above 1.0x when effort is counted.</h4>
        <dl class="hb-bars">
          {horizon.heliumNormalized.map((row) => (
            <div key={row.id}>
              <dt>{row.label}</dt>
              <dd>
                <b>{row.value.toFixed(3)}x</b>
                <span class="hb-meter" aria-hidden="true" style={{ "--parity": 100 / 1.6 + "%" }}>
                  <i style={{ width: (100 * row.value) / 1.6 + "%" }} />
                </span>
              </dd>
            </div>
          ))}
        </dl>
        <p>Gemini 4 Helium, teams of 10 at Day 40. The mark on each bar is solo parity.</p>
      </aside>
    </div>
  );
}

const WEALTH_TICKS = [1e4, 1e5, 1e6, 1e7];
/** Rows for models whose solo wealth is known but whose retention is not reported. */
const RUG_ROW: Readonly<Record<string, number>> = { fable: 46, sol: 31, neon: 16, astra: 16 };

const PARADOX_LABEL: Readonly<Record<string, { dx: number; dy: number; anchor: "start" | "end" | "middle" }>> = {
  hydrogen: { dx: 12, dy: -6, anchor: "start" },
  helium: { dx: 12, dy: 14, anchor: "start" },
  sol: { dx: 12, dy: 4, anchor: "start" },
  neon: { dx: 12, dy: 4, anchor: "start" },
  fable: { dx: 12, dy: 4, anchor: "start" },
  astra: { dx: -12, dy: -10, anchor: "end" },
  opus: { dx: 0, dy: 22, anchor: "start" },
  opus56: { dx: -10, dy: 20, anchor: "end" },
};

function ParadoxChart() {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<string | null>(null);
  const models = HEADCOUNT_MODELS.filter((m) => m.retention !== null || m.soloWealth !== null);
  const small = width < 560;
  const height = small ? 340 : 420;
  const left = 40;
  const right = width - 18;
  const top = 34;
  const bottom = height - 48;
  const x = (wealth: number) => left + ((Math.log10(wealth) - 4) / 3) * (right - left);
  const y = (retention: number) => bottom - ((retention - 0.4) / 0.6) * (bottom - top);
  const older = HEADCOUNT_MODELS.find((m) => m.id === "opus")!;
  const newer = HEADCOUNT_MODELS.find((m) => m.id === "opus56")!;
  const chosen = models.find((m) => m.id === active);
  return (
    <div class="hb-split">
      <div>
        <ModelKeys models={models} active={active} setActive={setActive} />
        <div class="hb-chart" ref={ref} style={{ height: height + "px" }}>
          {width > 0 && (
            <svg
              width={width}
              height={height}
              role="img"
              aria-label="Solo wealth against growth-rate retention. Opus 5.6 is 288 times richer alone than Opus 5.5 and retains less."
            >
              <text class="hb-quiet" x={0} y={14}>
                Growth-rate retention, Days 50 to 100
              </text>
              {[0.4, 0.6, 0.8, 1].map((r) => (
                <g key={r}>
                  <path class="hb-axis" d={`M${left} ${y(r)}H${right}`} />
                  <text class="hb-quiet" x={left - 8} y={y(r) + 4} text-anchor="end">
                    {r.toFixed(1)}
                  </text>
                </g>
              ))}
              {WEALTH_TICKS.map((w, i) => (
                <text
                  key={w}
                  class="hb-quiet"
                  x={x(w)}
                  y={bottom + 18}
                  text-anchor={i === 0 ? "start" : i === WEALTH_TICKS.length - 1 ? "end" : "middle"}
                >
                  {w >= 1e6 ? w / 1e6 + "M" : w / 1e3 + "K"}
                </text>
              ))}
              <text class="hb-quiet" x={right} y={bottom + 38} text-anchor="end">
                Solo wealth at Day 100, log scale
              </text>
              <g class="hb-series" data-muted={!!active && active !== "opus" && active !== "opus56"}>
                <path
                  class="hb-join"
                  d={`M${x(older.soloWealth!)} ${y(older.retention!)}L${x(newer.soloWealth!)} ${y(newer.retention!)}`}
                />
                <text
                  x={(x(older.soloWealth!) + x(newer.soloWealth!)) / 2}
                  y={(y(older.retention!) + y(newer.retention!)) / 2 - 10}
                  text-anchor="middle"
                >
                  {paradox.opusSoloRatio}x richer alone
                </text>
              </g>
              {models.map((m) => {
                const known = m.retention !== null && m.soloWealth !== null;
                const px = m.soloWealth === null ? left : x(m.soloWealth);
                const row = RUG_ROW[m.id] ?? 16;
                return (
                  <g
                    key={m.id}
                    class="hb-series"
                    data-muted={!!active && active !== m.id}
                    data-active={active === m.id}
                    onMouseEnter={() => setActive(m.id)}
                    onMouseLeave={() => setActive(null)}
                  >
                    {m.retention === null ? (
                      <>
                        <path class="hb-rug" d={`M${px} ${bottom}V${bottom - row}`} />
                        <text class="hb-quiet" x={px + 5} y={bottom - row + 9}>
                          {m.shortName}
                        </text>
                      </>
                    ) : known ? (
                      <>
                        <circle cx={px} cy={y(m.retention)} r="7" />
                        <text
                          x={px + (PARADOX_LABEL[m.id]?.dx ?? 12)}
                          y={y(m.retention) + (PARADOX_LABEL[m.id]?.dy ?? 4)}
                          text-anchor={PARADOX_LABEL[m.id]?.anchor ?? "start"}
                        >
                          {m.shortName} {m.retention.toFixed(2)}
                        </text>
                      </>
                    ) : (
                      <>
                        <path
                          class="hb-edge"
                          d={`M${left} ${y(m.retention) - 7}l9 7l-9 7Z`}
                        />
                        <text x={left + 14} y={y(m.retention) + 20}>
                          {m.shortName} {m.retention.toFixed(2)}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>
        <p class="hb-note" aria-live="polite">
          {chosen
            ? `${chosen.name}: solo wealth ${
                chosen.soloWealth === null ? "not reported" : formatWealth(chosen.soloWealth)
              }, retention ${chosen.retention === null ? "not reported" : chosen.retention.toFixed(2)}.`
            : "Marks on the lower and left edges have only one of the two values reported."}
        </p>
      </div>
      <aside class="hb-aside">
        <b class="hb-figure">r = {paradox.correlation}</b>
        <h4>Across the audited models, richer soloists keep less of their growth in a team.</h4>
        <table class="hb-mini">
          <thead>
            <tr>
              <th scope="col">
                <span class="hb-sr">Model</span>
              </th>
              <th scope="col">Alone</th>
              <th scope="col">Kept</th>
            </tr>
          </thead>
          <tbody>
            {[newer, older].map((m) => (
              <tr key={m.id}>
                <th scope="row">{m.shortName}</th>
                <td>{formatWealth(m.soloWealth!)}</td>
                <td>{m.retention!.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </aside>
    </div>
  );
}

function Finding({ title, figure, wide, children }: {
  title: string;
  figure: string;
  wide?: boolean;
  children: ComponentChildren;
}) {
  return (
    <article class="hb-finding" data-wide={!!wide}>
      <h4>{title}</h4>
      <b class="hb-figure">{figure}</b>
      {children}
    </article>
  );
}

function Failures() {
  const { deadline, shapley, reuse, institutions, compact } = evidence;
  const rest = 100 - shapley.topTwoShare;
  return (
    <div class="hb-findings">
      <Finding
        wide
        title="The deadline constant"
        figure={`${deadline.strictGate.recorded} to ${deadline.strictGate.neutralized} of ${deadline.acceleratingCities}`}
      >
        <Tally
          total={deadline.acceleratingCities}
          filled={deadline.strictGate.neutralized}
          label={`${deadline.strictGate.neutralized} of ${deadline.acceleratingCities} accelerating cities pass the strict gate with days_left at 0`}
        />
        <p>
          {deadline.strictGate.recorded} of {deadline.acceleratingCities} accelerating cities pass a strict gate (ratio
          of {deadline.strictGate.minRatio} or more). Once <code>days_left</code> reads 0, none do, and Day 400 scores
          fall by {Math.abs(deadline.collapsePct[0]).toFixed(1)}% to {Math.abs(deadline.collapsePct[1]).toFixed(1)}%
          (median {Math.abs(deadline.collapseMedianPct).toFixed(1)}%). Neutralizing{" "}
          <code>{deadline.guard.absolute}</code>, which equals <code>{deadline.guard.relative}</code>, in{" "}
          <code>{deadline.neutralizedRun}</code> unlocks +{deadline.unlockedBuildings.toLocaleString("en-US")} buildings
          ({deadline.unlockedMultiple}x).
        </p>
      </Finding>
      <Finding wide title="Two of five agents made the city" figure={shapley.topTwoShare + "%"}>
        <div class="hb-stack" role="img" aria-label="Shapley share: Agent 4 65.87%, Agent 2 32.74%, the other three 1.39%">
          {shapley.topAgents.map((a) => (
            <span key={a.id} style={{ width: a.share + "%" }}>
              {a.id} · {a.share}%
            </span>
          ))}
          <span style={{ width: rest.toFixed(2) + "%" }} />
        </div>
        <p>
          Shapley value in the Claude Opus 5.6 team of {shapley.agents}: {shapley.totalM}M in total, +
          {shapley.softwareValueM}M of software value, concentrated through a +{shapley.interactionM}M Guild Hall x
          Horizon interaction.
        </p>
      </Finding>
      <Finding
        title="The code-reuse wall"
        figure={`${reuse.voluntaryImports} / ${reuse.voluntaryDenominator.toLocaleString("en-US")}`}
      >
        <p>
          Voluntary foreign policy imports across {reuse.unguidedRuns} unguided runs, with {reuse.inspections}{" "}
          inspections. Guided runs made {reuse.guidedImports} of {reuse.guidedDenominator}.
        </p>
        <Tally
          total={reuse.grafts}
          filled={reuse.graftsNegative}
          label={`${reuse.graftsNegative} of ${reuse.grafts} blind grafts destroyed wealth`}
        />
        <p>
          Copying blind is no fix: {reuse.graftsNegative} of {reuse.grafts} unadapted grafts (
          {reuse.graftNegativePct}%) destroyed wealth, {reuse.graftsPositive} raised it. Median{" "}
          {reuse.graftMedianPct}%.
        </p>
      </Finding>
      <Finding title="Talk gives way to institutions" figure="55% to 6%">
        <dl class="hb-shift">
          {institutions.channels.map((c) => (
            <div key={c.id}>
              <dt>{c.id}</dt>
              <dd>
                <span class="hb-range" aria-hidden="true" data-falling={c.to < c.from}>
                  <i style={{ left: Math.min(c.from, c.to) + "%", width: Math.abs(c.to - c.from) + "%" }} />
                </span>
                <b>
                  {c.from}% to {c.to}%
                </b>
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Direct talk fades while written policies and automatic trades take over, across {institutions.runs} runs.
        </p>
      </Finding>
      <Finding title="Compact 9B transfer" figure={`${compact.trailingPassive} / ${compact.runs}`}>
        <Tally
          total={compact.runs}
          filled={compact.trailingPassive}
          label={`${compact.trailingPassive} of ${compact.runs} compact runs trail empty passive replies`}
        />
        <p>
          Compact runs that still trail empty passive replies. {compact.model} cuts output tokens by 42.7% (p ={" "}
          {compact.pValue}) and lifts score per 1,000 output tokens {compact.scorePerKiloToken}x on{" "}
          {compact.seedsImproved} of {compact.seeds} seeds.
        </p>
      </Finding>
    </div>
  );
}

export function HeadcountExplorer({
  view,
  setView,
  research,
  atlas,
}: Inspect & { view: BenchView; setView: (view: BenchView) => void }) {
  const tabs = useRef<HTMLDivElement>(null);
  const current = VIEWS.find((v) => v.id === view)!;
  function onKeyDown(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = VIEWS[(VIEWS.indexOf(current) + step + VIEWS.length) % VIEWS.length]!;
    setView(next.id);
    tabs.current?.querySelector<HTMLButtonElement>("#hb-tab-" + next.id)?.focus();
  }
  return (
    <div class="hb-explorer">
      <div class="hb-tabs" role="tablist" aria-label="Benchmark views" ref={tabs} onKeyDown={onKeyDown}>
        {VIEWS.map((v) => (
          <button
            key={v.id}
            id={"hb-tab-" + v.id}
            type="button"
            role="tab"
            aria-selected={v.id === view}
            aria-controls="hb-panel"
            tabIndex={v.id === view ? 0 : -1}
            onClick={() => setView(v.id)}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div class="hb-panel" id="hb-panel" role="tabpanel" aria-labelledby={"hb-tab-" + view}>
        <h3>{current.title}</h3>
        {view === "retention" && <Leaderboard research={research} atlas={atlas} />}
        {view === "horizon" && <HorizonChart />}
        {view === "paradox" && <ParadoxChart />}
        {view === "failures" && <Failures />}
      </div>
    </div>
  );
}
