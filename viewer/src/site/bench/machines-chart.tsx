import { useEffect, useMemo, useState } from "preact/hooks";
import type { BenchRun } from "../../bench/registry";
import { TWIN_CITIES } from "../../prototype/platform/headcount-bench-data";
import { resolvePublicUrl } from "../../public-url";
import {
  Choice, Marker, Plot, PlotData, Readout, SCALES, SMALL, Waiting, linePath, researchHref, useCursor, useNear, useSlices, useWidth,
} from "./chart-kit";
import { MODELS, type Shape } from "./models";
import { axis, compact, spread, tickLabel, valueAt, type Scale, type Trajectory } from "./series";

type View = "score" | "growth";
const VIEWS: readonly { id: View; label: string }[] = [
  { id: "score", label: "Absolute score" },
  { id: "growth", label: "Growth multiple" },
];
/** The last 40 active days show where each city came from. */
const FIRST_DAY = 60;
const DAYS = Array.from({ length: 400 - FIRST_DAY + 1 }, (_, i) => FIRST_DAY + i);
const SHAPE: Readonly<Record<string, Shape>> = { "city-1": "square", "city-2": "circle", "city-3": "diamond" };

interface LandingSeries {
  readonly overtake: { readonly day: number; readonly winnerScore: number; readonly runnerUpScore: number };
  readonly series: readonly { readonly runId: string; readonly d100Score: number; readonly days: readonly number[]; readonly scores: readonly number[] }[];
}
interface Corpus {
  readonly runs: readonly { readonly name: string; readonly afterlife: { readonly series: readonly (readonly [number, number])[] } | null }[];
}

const files = new Map<string, Promise<unknown>>();
function getJson<T>(path: string): Promise<T> {
  let hit = files.get(path);
  if (!hit) {
    hit = fetch(resolvePublicUrl(path)).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    hit.catch(() => files.delete(path));
    files.set(path, hit);
  }
  return hit as Promise<T>;
}

function useJson<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    if (!path) return;
    setFailed(false);
    getJson<T>(path).then(setData, () => setFailed(true));
  };
  useEffect(load, [path]);
  return { data, failed, retry: load };
}

const cityName = (run: BenchRun) =>
  `${MODELS.find((m) => m.model === run.model)?.short ?? run.model}, ${run.seats === 1 ? "1 agent" : `${run.seats} agents`}, seed ${run.seed}`;

export function MachinesChart({ runs }: { runs: readonly BenchRun[] }) {
  const [ref, width] = useWidth();
  const near = useNear(ref);
  const [view, setView] = useState<View>("score");
  const [scales, setScales] = useState<Record<View, Scale>>({ score: "linear", growth: "linear" });
  const [extra, setExtra] = useState("");
  const scale = scales[view];

  const landing = useJson<LandingSeries>(near ? "/corpus/landing-series.json" : null);
  const corpus = useJson<Corpus>(extra ? "/corpus/eridu-all-runs-corpus.json" : null);
  const pair = [TWIN_CITIES.twinRunId, TWIN_CITIES.leaderRunId].map((id) => runs.find((r) => r.id === id)!);
  const third = runs.find((r) => r.id === extra) ?? null;
  const { slices, failed, retry } = useSlices(near ? [...pair, ...(third ? [third] : [])] : null);

  const cities = useMemo((): Trajectory[] => {
    if (!landing.data || !slices) return [];
    const before = (id: string) => slices.get(id)!.score.slice(FIRST_DAY - 1, 99).map((v, i) => [FIRST_DAY + i, v] as const);
    const out = pair.map((run, i): Trajectory => {
      const row = landing.data!.series.find((s) => s.runId === run.id)!;
      return {
        id: run.id, name: `Astra city 0${i + 1}`, rules: run.rules, color: `city-${i + 1}`, d100: row.d100Score,
        points: [...before(run.id), ...row.days.map((d, k) => [d, row.scores[k]!] as const)],
      };
    });
    const series = third && corpus.data?.runs.find((r) => r.name === third.id)?.afterlife?.series;
    if (third && series) {
      out.push({
        id: third.id, name: cityName(third), rules: third.rules, color: "city-3", d100: third.d100Score!,
        points: [...before(third.id), ...series],
      });
    }
    return out;
  }, [landing.data, corpus.data, slices, third]);

  const small = width < SMALL;
  const height = small ? 400 : 480;
  const left = small ? 44 : 56;
  const right = width - (small ? 84 : 176);
  const top = 34;
  const bottom = height - 44;
  const x = (day: number) => left + ((day - FIRST_DAY) / (400 - FIRST_DAY)) * (right - left);
  const of = (t: Trajectory, v: number) => (view === "score" ? v : v / t.d100);
  const y = axis(cities.flatMap((t) => t.points.map(([, v]) => of(t, v))), scale, bottom, top);
  const show = (v: number) => (view === "score" ? compact(v) : `${v.toFixed(2)}x`);
  const cursor = useCursor(DAYS.map(x));
  const day = cursor.index === null ? 400 : DAYS[cursor.index]!;

  const rows = cities
    .map((t) => ({ t, now: valueAt(t, day), before: valueAt(t, day - 1) }))
    .filter((r) => r.now !== null)
    .sort((a, b) => of(b.t, b.now!) - of(a.t, a.now!))
    .map(({ t, now, before }) => ({
      id: t.id,
      name: t.name,
      color: `var(--${t.color})`,
      shape: SHAPE[t.color],
      value: show(of(t, now!)),
      detail: before === null ? undefined : `${now! < before ? "-" : "+"}${compact(Math.abs(now! - before))} that day`,
    }));
  const ends = cities.map((t) => y.at(of(t, t.points.at(-1)![1])));
  const labelY = spread(ends, small ? 36 : 40, top + 10, bottom - 8);
  const cross = landing.data?.overtake;
  const options = runs.filter((r) => r.frozen && r.d400Score !== null && !pair.includes(r));
  const waiting = cities.length === 0 || (third !== null && cities.length < 3);

  return (
    <figure class="ch">
      <figcaption>
        <p class="hb-fig-eyebrow">Fig. 03 &middot; Zero-AI continuation</p>
        <h2>The models switch off. The cities keep growing.</h2>
        <div class="hb-controls">
          <Choice label="Measure" options={VIEWS} value={view} set={setView} />
          <Choice label="Scale" options={SCALES} value={scale} set={(s) => setScales({ ...scales, [view]: s })} />
          <label class="ch-pick">
            Compare with
            <select value={extra} onChange={(e) => setExtra(e.currentTarget.value)}>
              <option value="">No other city</option>
              {MODELS.map((m) => {
                const own = options.filter((r) => r.model === m.model);
                return own.length === 0 ? null : (
                  <optgroup key={m.model} label={m.model}>
                    {own.map((r) => (
                      <option key={r.id} value={r.id}>
                        {cityName(r)}
                        {r.framing === "cooperative" ? ", cooperative" : ""}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </label>
        </div>
      </figcaption>
      <Plot
        plotRef={ref}
        height={height}
        on={cursor.on}
        busy={waiting}
        label="Scores of two GPT-6.2 Astra cities of 20 agents, Days 60 to 400. The models are off from Day 100. City 02 passes city 01 on Day 167."
        spoken={cursor.index === null ? "" : `Day ${day}: ${rows.map((r) => `${r.name} ${r.value}`).join(", ")}`}
      >
        {width > 0 && (
          <svg width={width} height={height}>
            <rect class="ch-off" x={x(100)} y={top - 14} width={Math.max(0, right - x(100))} height={bottom - top + 14} />
            {y.ticks.map((t) => (
              <g key={t}>
                <path class="ch-grid" d={`M${left} ${y.at(t)}H${right}`} />
                <text class="ch-tick" x={left - 8} y={y.at(t) + 4} text-anchor="end">
                  {tickLabel(t)}
                  {view === "growth" && "x"}
                </text>
              </g>
            ))}
            {[100, 200, 300, 400].map((d) => (
              <text key={d} class="ch-tick" x={x(d)} y={bottom + 20} text-anchor="middle">
                {small ? d : `Day ${d}`}
              </text>
            ))}
            <path class="ch-shutdown" d={`M${x(100)} ${top - 14}V${bottom}`} />
            <text class="ch-label" x={x(100) + 10} y={top + 2}>
              Day 100: models off
            </text>
            {cursor.index !== null && <path class="ch-cursor" d={`M${x(day)} ${top - 14}V${bottom}`} />}
            {cities.map((t, i) => (
              <g key={t.id} class="ch-series" style={{ "--c": `var(--${t.color})` }}>
                <path class="ch-line" d={linePath(t.points.map(([d, v]) => [x(d), y.at(of(t, v))]))} />
                <Marker shape={SHAPE[t.color]!} x={x(t.points.at(-1)![0])} y={ends[i]!} />
                {cursor.index !== null && valueAt(t, day) !== null && (
                  <Marker shape={SHAPE[t.color]!} x={x(day)} y={y.at(of(t, valueAt(t, day)!))} />
                )}
                <path class="ch-leader" d={`M${x(t.points.at(-1)![0]) + 9} ${ends[i]}L${right + 15} ${labelY[i]}`} />
                <text class="ch-label" x={right + 20} y={labelY[i]!}>
                  <tspan class="ch-end">{show(of(t, t.points.at(-1)![1]))}</tspan>
                  <tspan x={right + 20} dy="17">
                    {small ? t.name.replace("Astra city", "City").split(",")[0] : t.name.length > 24 ? t.name.split(", seed")[0] : t.name}
                  </tspan>
                </text>
              </g>
            ))}
            {cross && cities.length > 0 && view === "score" && (
              <g class="ch-note">
                <circle class="ch-ring" cx={x(cross.day)} cy={y.at(cross.winnerScore)} r="8" />
                {(() => {
                  const cx = x(cross.day);
                  const cy = y.at(cross.winnerScore);
                  // Above the crossing there is room on a linear scale, and below it on a log scale.
                  const ty = scale === "log" ? Math.min(cy + 84, bottom - 40) : small ? top + 54 : cy - 108;
                  return (
                    <>
                      <path class="ch-leader" d={`M${cx} ${cy + (scale === "linear" ? -9 : 9)}V${scale === "linear" ? ty + 26 : ty - 18}`} />
                      <text class="ch-label" x={cx - (small ? 34 : 0)} y={ty}>
                        <tspan>Day {cross.day}: 02 passes 01</tspan>
                        <tspan class="ch-quiet ch-num" x={cx - (small ? 34 : 0)} dy="18">
                          {compact(cross.winnerScore)} to {compact(cross.runnerUpScore)}
                        </tspan>
                      </text>
                    </>
                  );
                })()}
              </g>
            )}
          </svg>
        )}
        {waiting && (
          <Waiting
            failed={landing.failed || corpus.failed || failed}
            retry={() => {
              landing.retry();
              corpus.retry();
              retry();
            }}
          />
        )}
        {!small && cursor.index !== null && rows.length > 0 && (
          <Readout title={`Day ${day}`} rows={rows} x={x(day)} width={width} />
        )}
      </Plot>
      {small && <Readout title={`Day ${day}`} rows={rows} x={null} width={width} />}
      <p class="hb-note">
        City 02 ends at {TWIN_CITIES.multiple}x its Day 100 score on a calendar extended to Day 400. With the original Day
        100 deadline kept, it ends at {TWIN_CITIES.originalDeadlineMultiple}x. The two cities ran different rules versions (
        {pair.map((r) => r.rules).join(" and ")}), so this compares two records, not two treatments. Open{" "}
        {pair.map((r, i) => (
          <>
            {i > 0 && " or "}
            <a key={r.id} href={researchHref(r)}>
              city 0{i + 1}
            </a>
          </>
        ))}{" "}
        in ERiDU Explorer.
      </p>
      <PlotData
        name="day-60-to-400"
        head={["City", "Run ID", "Rules", "Day", "Score", "Multiple of Day 100"]}
        rows={() => cities.flatMap((t) => t.points.map(([d, v]) => [t.name, t.id, t.rules, d, v, +(v / t.d100).toFixed(4)]))}
      />
    </figure>
  );
}
