import { useMemo, useState } from "preact/hooks";
import { parityTable, type BenchFraming, type BenchRun, type RulesCohort } from "../../bench/registry";
import { useBenchRegistry } from "../../bench/use-bench-registry";
import { HeadcountExplorer, ModelLogo, Tally, type BenchView } from "../../prototype/platform/headcount-explorer";
import { screenHref } from "../routes";
import { COHORTS, Choice } from "./chart-kit";
import { DaysChart } from "./days-chart";
import { HandoverChart } from "./handover-chart";
import { MachinesChart } from "./machines-chart";
import { LOGOS, MODELS } from "./models";
import { PROMPTS, ScalingChart } from "./scaling-chart";
import { compact } from "./series";
import "./bench.css";
import "./figures.css";

const TEAMS = [2, 3, 5, 10, 20].map((n) => ({ id: n, label: `${n} agents` }));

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
  return (
    <div class="page bench">
      <h1>Headcount Bench</h1>
      <p class="lead">Does a team of AI agents build more than the same agents working alone?</p>
      {error && <p role="alert">The run list did not load. Reload the page to try again.</p>}
      {shared ? (
        <>
          <section class="is-first">
            <ScalingChart {...shared} />
          </section>
          <section>
            <DaysChart {...shared} />
          </section>
          <section>
            <MachinesChart runs={shared.runs} />
          </section>
          <section>
            <HandoverChart runs={shared.runs} />
          </section>
          <section>
            <ParityBars {...shared} />
          </section>
        </>
      ) : (
        !error && <div class="ch-hold" aria-busy="true" />
      )}
      <section>
        <h2>Leaderboard</h2>
        <HeadcountExplorer
          view={view}
          setView={setView}
          research={(finding) => location.assign(screenHref("research") + (finding ? "?finding=" + finding : ""))}
          atlas={() => location.assign(screenHref("explore"))}
        />
      </section>
    </div>
  );
}
