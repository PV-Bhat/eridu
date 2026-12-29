import { useMemo, useState } from "preact/hooks";
import { parityTable, registryCounts, type BenchFraming, type BenchRun, type RulesCohort } from "../../bench/registry";
import { useBenchRegistry } from "../../bench/use-bench-registry";
import { HeadcountExplorer, ModelLogo, Tally, type BenchView } from "../../prototype/platform/headcount-explorer";
import { resolvePublicUrl } from "../../public-url";
import { screenHref } from "../routes";
import { COHORTS, Choice } from "./chart-kit";
import { DaysChart } from "./days-chart";
import { HandoverChart } from "./handover-chart";
import { MachinesChart } from "./machines-chart";
import { LOGOS, MODELS } from "./models";
import { PROMPTS, ScalingChart } from "./scaling-chart";
import { researchStageHref } from "./research-stage-href";
import { compact } from "./series";
import "./bench.css";
import "./figures.css";

const TEAMS = [2, 3, 5, 10, 20].map((n) => ({ id: n, label: `${n} agents` }));

const INDEX_ITEMS = [
  { href: "#fig-scaling", num: "01", label: "Team scaling" },
  { href: "#fig-days", num: "02", label: "Parity by day" },
  { href: "#fig-afterlife", num: "03", label: "AI switched off" },
  { href: "#fig-handover", num: "04", label: "Rules takeover" },
  { href: "#fig-parity", num: "05", label: "Soloists" },
  { href: "#leaderboard", num: "06", label: "Leaderboard" },
] as const;

function SunMark() {
  const url = `url("${resolvePublicUrl("/brand/open-eridu-sun-mark.svg")}")`;
  return <span class="hb-sun-mark" aria-hidden="true" style={{ "--sun-mark": url }} />;
}

interface CohortProps {
  readonly runs: readonly BenchRun[];
  readonly cohort: RulesCohort;
  readonly setCohort: (c: RulesCohort) => void;
}

/** Every figure here is computed from the registry rows. */
function ParityBars({ runs, cohort, setCohort }: CohortProps) {
  const [seats, setSeats] = useState(20);
  const [framing, setFraming] = useState<BenchFraming>("standard");
  const rows = useMemo(
    () => parityTable(runs, seats, cohort).filter((row) => row.framing === framing),
    [runs, seats, framing, cohort],
  );
  return (
    <figure class="parity">
      <figcaption>
        <p class="hb-fig-eyebrow">Fig. 05 &middot; Solo equivalents</p>
        <h2>What a team of {seats} is worth in soloists</h2>
        <div class="hb-controls">
          <Choice label="Team size" options={TEAMS} value={seats} set={setSeats} />
          <Choice label="Prompt" options={PROMPTS} value={framing} set={setFraming} />
          <Choice label="Rules versions" options={COHORTS} value={cohort} set={setCohort} />
        </div>
      </figcaption>
      <ul>
        {rows.map((row) => {
          const { labId } = MODELS.find((m) => m.model === row.model)!;
          return (
            <li key={row.model} title={`Team ${compact(row.teamMean)}, one agent alone ${compact(row.soloMean)} at Day 100`}>
              <span class="hb-model">
                <ModelLogo logo={LOGOS[labId]} labId={labId} size={20} />
                {row.model}
              </span>
              <Tally total={seats} filled={row.value} label={`${row.value.toFixed(1)} of ${seats} soloists`} />
              <b>{row.value.toFixed(1)}</b>
              <small>
                {row.seeds.length === 1 ? "1 seed" : `${row.seeds.length} seeds`}
                {!row.sameRules && <span title={`Teams ${row.teamRules.join(", ")}, soloists ${row.soloRules.join(", ")}`}>, mixed rules</span>}
              </small>
            </li>
          );
        })}
      </ul>
      <p class="hb-note">
        Day 100 score of a team, divided by the score of one agent alone on the same seeds. A full row means the team did
        the work of {seats}. "Mixed rules" means that the teams and the soloists ran different rules versions.
      </p>
    </figure>
  );
}

export function BenchPage() {
  const { data, error } = useBenchRegistry();
  const [view, setView] = useState<BenchView>("retention");
  const [cohort, setCohort] = useState<RulesCohort>("published");
  const shared = data && { runs: data.runs, cohort, setCohort };
  const stats = useMemo(() => {
    if (!data) return null;
    const counts = registryCounts(data.runs);
    const corpusModels = new Set(data.runs.filter((r) => r.kind === "corpus").map((r) => r.model)).size;
    const pilotOnlyModels = counts.models - corpusModels;
    const d400 = data.runs.filter((r) => r.d400Score !== null).length;
    return { counts, corpusModels, pilotOnlyModels, d400, updatedAt: data.updatedAt };
  }, [data]);

  return (
    <div class="page bench">
      <header class="hb-masthead">
        <div>
          <p class="hb-eyebrow">
            <SunMark />
            <span class="hb-eyebrow-rule" aria-hidden="true" />
            <span>Open ERiDU &middot; Headcount Bench</span>
          </p>
          <h1>Benchmarks</h1>
          <p class="lead">Headcount Bench evaluates whether a team of AI agents builds more than the same agents working alone.</p>
        </div>
        <div class="hb-stamp">
          <div class="hb-stamp-meta">
            <strong>{stats ? `Updated ${stats.updatedAt}` : "Registry loading"}</strong>
          </div>
        </div>
      </header>

      <nav class="hb-index" aria-label="Benchmark figures">
        {INDEX_ITEMS.map((item) => (
          <a key={item.href} href={item.href}>
            <span>{item.num}</span>
            {item.label}
          </a>
        ))}
      </nav>

      {error && <p role="alert">The run list did not load. Reload the page to try again.</p>}
      {shared ? (
        <>
          <section id="fig-scaling" class="is-first">
            <ScalingChart {...shared} />
          </section>
          <section id="fig-days">
            <DaysChart {...shared} />
          </section>
          <section id="fig-afterlife">
            <MachinesChart runs={shared.runs} />
          </section>
          <section id="fig-handover">
            <HandoverChart runs={shared.runs} />
          </section>
          <section id="fig-parity">
            <ParityBars {...shared} />
          </section>
        </>
      ) : (
        !error && <div class="ch-hold" aria-busy="true" />
      )}

      <div class="hb-divider" aria-hidden="true">
        <SunMark />
      </div>

      <section id="leaderboard">
        <p class="hb-fig-eyebrow">Table 01 &middot; Leaderboard and findings</p>
        <h2>Leaderboard</h2>
        <HeadcountExplorer
          view={view}
          setView={setView}
          research={(finding) => location.assign(researchStageHref(finding))}
          atlas={() => location.assign(screenHref("explore"))}
        />
      </section>

      {stats && (
        <section class="hb-corpus-strip" aria-label="Registry summary">
          <dl class="hb-kpis hb-kpis--compact">
            <div class="hb-kpi">
              <dt>Completed runs</dt>
              <dd>{stats.counts.total}</dd>
              <small>{stats.counts.corpus} corpus, {stats.counts.pilot} pilot</small>
            </div>
            <div class="hb-kpi">
              <dt>Frozen cities</dt>
              <dd>{stats.counts.frozen}</dd>
              <small>Day 100 snapshot</small>
            </div>
            <div class="hb-kpi">
              <dt>Day 400 runs</dt>
              <dd>{stats.d400}</dd>
              <small>Zero-AI continuation</small>
            </div>
            <div class="hb-kpi">
              <dt>Models</dt>
              <dd>{stats.corpusModels}</dd>
              <small>
                {stats.pilotOnlyModels > 0
                  ? `${stats.pilotOnlyModels} pilot-only, ${stats.counts.labs} labs`
                  : `${stats.counts.labs} labs`}
              </small>
            </div>
            <div class="hb-kpi">
              <dt>Horizon</dt>
              <dd>100d</dd>
              <small>+300d zero-AI</small>
            </div>
          </dl>
        </section>
      )}

      <footer class="hb-colophon">
        <div class="hb-colophon-brand">
          <SunMark />
          <span>Headcount Bench &middot; Open ERiDU</span>
        </div>
        <div class="hb-colophon-links">
          <a href={screenHref("data")}>Download raw corpus</a>
          <a href={screenHref("research")}>Read the findings</a>
        </div>
      </footer>
    </div>
  );
}
