import { useMemo, useState } from "preact/hooks";
import { matchedRuns, type BenchRun, type RulesCohort } from "../../bench/registry";
import {
  COHORTS, Choice, Marker, ModelKeys, Plot, PlotData, Readout, SMALL, Waiting, linePath, useCursor, useNear, useSlices, useWidth,
} from "./chart-kit";
import { MODELS } from "./models";
import { axis, compact, parityByDay, spread, tickLabel } from "./series";

const SIZES = [2, 3, 5, 10, 20].map((n) => ({ id: n, label: `${n} agents` }));
const DAYS = Array.from({ length: 100 }, (_, i) => i + 1);

/** Solo parity on each active day, from the daily files. */
export function DaysChart({
  runs, cohort, setCohort,
}: {
  runs: readonly BenchRun[];
  cohort: RulesCohort;
  setCohort: (c: RulesCohort) => void;
}) {
  const [ref, width] = useWidth();
  const near = useNear(ref);
  const [seats, setSeats] = useState(20);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set(["GPT-6.2 Sol", "Gemini 4 Hydrogen", "GPT-6.2 Astra"]));
  const [hovered, setHovered] = useState<string | null>(null);

  const cells = useMemo(
    () => MODELS.map((m) => ({ ...m, matched: matchedRuns(runs, { model: m.model, seats, cohort }) })),
    [runs, seats, cohort],
  );
  const wanted = cells.filter((c) => shown.has(c.model) && c.matched);
  const { slices, failed, retry } = useSlices(
    near ? wanted.flatMap((c) => [...c.matched!.teams, ...c.matched!.solos]) : null,
  );
  const series = !slices
    ? []
    : wanted.map((c) => {
        const load = (rows: readonly BenchRun[]) => rows.map((r) => slices.get(r.id)!);
        return { ...c, ...parityByDay(load(c.matched!.teams), load(c.matched!.solos), seats) };
      });

  const small = width < SMALL;
  const height = small ? 340 : 420;
  const left = small ? 34 : 44;
  const right = width - (small ? 86 : 150);
  const top = 16;
  const bottom = height - 44;
  const x = (day: number) => left + ((day - 1) / 99) * (right - left);
  const y = axis([1.2, ...series.flatMap((s) => s.parity)], "linear", bottom, top);
  const cursor = useCursor(DAYS.map(x));
  const day = (cursor.index ?? 99) + 1;

  const rows = series
    .map((s) => ({
      id: s.model,
      name: s.short,
      color: `var(--m-${s.key})`,
      shape: s.shape,
      parity: s.parity[day - 1]!,
      value: s.parity[day - 1]!.toFixed(2),
      detail: `team ${compact(s.team[day - 1]!)}, solo ${compact(s.solo[day - 1]!)}`,
    }))
    .sort((a, b) => b.parity - a.parity);
  const labelY = spread([...series.map((s) => y.at(s.parity.at(-1)!)), y.at(1)], 19, top + 4, bottom);
  const crossing = series.some((s) => new Set([...s.matched!.teams, ...s.matched!.solos].map((r) => r.rules)).size > 1);

  return (
    <figure class="ch">
      <figcaption>
        <p class="hb-fig-eyebrow">Fig. 02 &middot; Daily parity</p>
        <h2>Teams start ahead, then fall behind</h2>
        <div class="hb-controls">
          <Choice label="Team size" options={SIZES} value={seats} set={setSeats} />
          <Choice label="Rules versions" options={COHORTS} value={cohort} set={setCohort} />
        </div>
      </figcaption>
      <Plot
        plotRef={ref}
        height={height}
        on={cursor.on}
        busy={!slices}
        label={`Solo parity of teams of ${seats} on Days 1 to 100, ${wanted.length} models.`}
        spoken={cursor.index === null ? "" : `Day ${day}: ${rows.map((r) => `${r.name} ${r.value}`).join(", ")}`}
      >
        {width > 0 && (
          <svg width={width} height={height}>
            {y.ticks.map((t) => (
              <g key={t}>
                <path class="ch-grid" d={`M${left} ${y.at(t)}H${right}`} />
                <text class="ch-tick" x={left - 8} y={y.at(t) + 4} text-anchor="end">
                  {tickLabel(t)}
                </text>
              </g>
            ))}
            {[1, 20, 40, 60, 80, 100].map((d) => (
              <text key={d} class="ch-tick" x={x(d)} y={bottom + 20} text-anchor="middle">
                {d === 1 ? "Day 1" : d}
              </text>
            ))}
            <path class="ch-parity" d={`M${left} ${y.at(1)}H${right}`} />
            <text class="ch-parity-label" x={right + 24} y={labelY.at(-1)! + 4}>
              {small ? "Parity 1.0" : "Solo parity 1.0"}
            </text>
            {cursor.index !== null && <path class="ch-cursor" d={`M${x(day)} ${top}V${bottom}`} />}
            {series.map((s, i) => {
              const end = y.at(s.parity.at(-1)!);
              return (
                <g
                  key={s.model}
                  class="ch-series"
                  data-dim={hovered !== null && hovered !== s.model}
                  style={{ "--c": `var(--m-${s.key})` }}
                  onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(s.model)}
                  onPointerLeave={() => setHovered(null)}
                >
                  <path class="ch-line" d={linePath(s.parity.map((v, d) => [x(d + 1), y.at(v)]))} />
                  {s.lastAbove && (
                    <g>
                      <circle class="ch-ring" cx={x(s.lastAbove)} cy={y.at(1)} r="5" />
                      <text class="ch-tick" x={x(s.lastAbove)} y={y.at(1) + 22} text-anchor="middle">
                        {s.lastAbove}
                      </text>
                    </g>
                  )}
                  <Marker shape={s.shape} x={x(100)} y={end} />
                  {cursor.index !== null && <Marker shape={s.shape} x={x(day)} y={y.at(s.parity[day - 1]!)} />}
                  <path class="ch-leader" d={`M${x(100) + 9} ${end}L${right + 19} ${labelY[i]}`} />
                  <text class="ch-label" x={right + 24} y={labelY[i]! + 4}>
                    {s.short}
                    {!small && <tspan dx="6" class="ch-num">{s.parity.at(-1)!.toFixed(2)}</tspan>}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        {!slices && <Waiting failed={failed} retry={retry} />}
        {!small && cursor.index !== null && slices && (
          <Readout title={`Day ${day}`} rows={rows} active={hovered} x={x(day)} width={width} />
        )}
      </Plot>
      {small && <Readout title={`Day ${day}`} rows={rows} x={null} width={width} />}
      <ModelKeys
        models={MODELS.filter((m) => cells.some((c) => c.model === m.model) && m.key !== "other" && m.key !== "astra63")}
        shown={shown}
        missing={(model) =>
          cells.find((c) => c.model === model)!.matched ? null : "No team and soloist on the same seed in this view"
        }
        hover={setHovered}
        toggle={(model) => {
          const next = new Set(shown);
          if (!next.delete(model)) next.add(model);
          setShown(next);
        }}
      />
      <p class="hb-note">
        Team score divided by the score of {seats} soloists on the same seeds, standard prompt. A ring marks the last day on
        which the team was worth its headcount.
        {crossing && ' Some teams ran a different rules version than their soloists. "Same rules only" leaves them out.'}
      </p>
      <PlotData
        name={`parity-by-day-${seats}-${cohort}`}
        head={["Model", "Day", "Team score", "Solo score", "Solo parity", "Teams", "Soloists"]}
        rows={() =>
          series.flatMap((s) =>
            s.parity.map((v, d) => [
              s.model, d + 1, Math.round(s.team[d]!), Math.round(s.solo[d]!), +v.toFixed(4), s.matched!.teams.length, s.matched!.solos.length,
            ]),
          )
        }
      />
    </figure>
  );
}
