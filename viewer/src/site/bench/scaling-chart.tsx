import { useMemo, useState } from "preact/hooks";
import type { BenchFraming, BenchRun, RulesCohort } from "../../bench/registry";
import {
  COHORTS, Choice, Marker, ModelKeys, Plot, PlotData, Readout, SCALES, SMALL, linePath, researchHref, useCursor, useWidth,
} from "./chart-kit";
import { MODELS } from "./models";
import { TEAM_SIZES, axis, compact, scalingSeries, spread, tickLabel, unbroken, type Measure, type Scale } from "./series";

export const PROMPTS: readonly { id: BenchFraming; label: string }[] = [
  { id: "standard", label: "Standard prompt" },
  { id: "cooperative", label: "Cooperative prompt" },
];
const MEASURES: readonly { id: Measure; label: string }[] = [
  { id: "score", label: "Absolute score" },
  { id: "parity", label: "Solo parity" },
];
const agents = (n: number) => (n === 1 ? "1 agent" : `${n} agents`);

export function ScalingChart({
  runs, cohort, setCohort,
}: {
  runs: readonly BenchRun[];
  cohort: RulesCohort;
  setCohort: (c: RulesCohort) => void;
}) {
  const [ref, width] = useWidth();
  const [measure, setMeasure] = useState<Measure>("score");
  const [scales, setScales] = useState<Record<Measure, Scale>>({ score: "log", parity: "linear" });
  const [framing, setFraming] = useState<BenchFraming>("standard");
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(MODELS.filter((m) => m.main).map((m) => m.model)));
  const [hovered, setHovered] = useState<string | null>(null);
  const scale = scales[measure];

  const all = useMemo(
    () => MODELS.map((m) => ({ ...m, points: scalingSeries(runs, { model: m.model, framing, cohort, measure }) })),
    [runs, framing, cohort, measure],
  );
  // One point at 1.0 says nothing about teams.
  const drawable = (s: (typeof all)[number]) => s.points.length > (measure === "parity" ? 1 : 0);
  const series = all.filter((s) => shown.has(s.model) && drawable(s));
  const missing = (model: string) => {
    if (drawable(all.find((s) => s.model === model)!)) return null;
    return measure === "parity" ? "No team and soloist on the same seed in this view" : "No runs in this view";
  };

  const small = width < SMALL;
  const height = small ? 380 : 430;
  const left = small ? 40 : 52;
  const right = width - (small ? 92 : 168);
  const top = 16;
  const bottom = height - 44;
  // Team sizes stand at their true ratio, so 1 to 2 is as wide as 10 to 20.
  const x = (n: number) => left + 10 + (Math.log2(n) / Math.log2(20)) * (right - left - 10);
  const y = axis([...series.flatMap((s) => s.points.map((p) => p.value)), ...(measure === "parity" ? [1.2] : [])], scale, bottom, top);

  const cursor = useCursor(TEAM_SIZES.map(x), (i) => {
    const rows = at(TEAM_SIZES[i]!);
    const pick = rows.find((r) => r.s.model === hovered) ?? rows[0];
    if (pick) location.assign(researchHref(pick.p.run));
  });
  const at = (seats: number) =>
    series
      .flatMap((s) => s.points.filter((p) => p.seats === seats).map((p) => ({ s, p })))
      .sort((a, b) => b.p.value - a.p.value);
  const show = (value: number) => (measure === "score" ? compact(value) : value.toFixed(2));

  const n = TEAM_SIZES[cursor.index ?? TEAM_SIZES.length - 1]!;
  const rows = at(n).map(({ s, p }) => ({
    id: s.model,
    name: s.short,
    color: `var(--m-${s.key})`,
    shape: s.shape,
    value: show(p.value),
    detail: p.runs.length === 1 ? "1 run" : `${p.runs.length} runs`,
    href: researchHref(p.run),
  }));

  const ends = series.map((s) => s.points.at(-1)!);
  const outer = series.map((_, i) => i).filter((i) => ends[i]!.seats === 20);
  // The parity line has its label among those of the models, so they keep clear of each other.
  const labelY = spread(
    [...outer.map((i) => y.at(ends[i]!.value)), ...(measure === "parity" ? [y.at(1)] : [])], 19, top + 4, bottom,
  );
  // A line that ends earlier has its label beside its last point, clear of the others that end there.
  const innerY = new Map<number, number>();
  for (const seats of TEAM_SIZES.slice(0, -1)) {
    const group = series.map((_, i) => i).filter((i) => ends[i]!.seats === seats);
    spread(group.map((i) => y.at(ends[i]!.value) - 9), 18, top, bottom).forEach((at, k) => innerY.set(group[k]!, at));
  }
  const label = (i: number) => {
    const k = outer.indexOf(i);
    const end = ends[i]!;
    const [px, py] = [x(end.seats), y.at(end.value)];
    if (k < 0) return { tx: px + 12, ty: innerY.get(i)!, leader: null };
    const ty = labelY[k]!;
    return { tx: right + 26, ty, leader: `M${px + 9} ${py}L${right + 21} ${ty}` };
  };

  const crossing = series.some((s) => s.points.some((p) => p.crossRules));
  return (
    <figure class="ch">
      <figcaption>
        <p class="hb-fig-eyebrow">Fig. 01 &middot; Team scaling</p>
        <h2>{measure === "score" ? "City score by team size" : "Output kept per agent, by team size"}</h2>
        <div class="hb-controls">
          <Choice label="Measure" options={MEASURES} value={measure} set={setMeasure} />
          <Choice label="Scale" options={SCALES} value={scale} set={(s) => setScales({ ...scales, [measure]: s })} />
          <Choice label="Prompt" options={PROMPTS} value={framing} set={setFraming} />
          <Choice label="Rules versions" options={COHORTS} value={cohort} set={setCohort} />
        </div>
      </figcaption>
      <Plot
        plotRef={ref}
        height={height}
        on={cursor.on}
        label={`${measure === "score" ? "Day 100 score" : "Solo parity on Day 100"} for teams of 1 to 20 agents, ${series.length} models.`}
        spoken={cursor.index === null ? "" : `${agents(n)}: ${rows.map((r) => `${r.name} ${r.value}`).join(", ")}`}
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
            {TEAM_SIZES.map((s) => (
              <text key={s} class="ch-tick" data-on={cursor.index !== null && s === n} x={x(s)} y={bottom + 20} text-anchor="middle">
                {s}
              </text>
            ))}
            <text class="ch-tick" x={(x(1) + right) / 2} y={bottom + 39} text-anchor="middle">
              {small ? "Agents in the city" : `Agents in the city, ${measure === "score" ? "score" : "output"} on Day 100`}
            </text>
            {measure === "parity" && (
              <>
                <path class="ch-parity" d={`M${left} ${y.at(1)}H${right}`} />
                <text class="ch-parity-label" x={right + 26} y={labelY.at(-1)! + 4}>
                  {small ? "Parity 1.0" : "Perfect solo parity 1.0"}
                </text>
              </>
            )}
            {cursor.index !== null && <path class="ch-cursor" d={`M${x(n)} ${top}V${bottom}`} />}
            {series.map((s, i) => {
              const { tx, ty, leader } = label(i);
              return (
                <g
                  key={s.model}
                  class="ch-series"
                  data-dim={hovered !== null && hovered !== s.model}
                  style={{ "--c": `var(--m-${s.key})` }}
                  onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(s.model)}
                  onPointerLeave={() => setHovered(null)}
                >
                  {["ch-reach", "ch-dots"].map((c) => (
                    <path
                      key={c}
                      class={c}
                      d={unbroken(s.points).map((part) => linePath(part.map((p) => [x(p.seats), y.at(p.value)]))).join("")}
                    />
                  ))}
                  {leader && <path class="ch-leader" d={leader} />}
                  {s.points.map((p) => (
                    <a
                      key={p.seats}
                      href={researchHref(p.run)}
                      tabIndex={-1}
                      aria-label={`${s.model}, ${agents(p.seats)}: ${show(p.value)}. Open in ERiDU Explorer`}
                      onPointerDown={(e) => e.pointerType === "mouse" && e.stopPropagation()}
                      onClick={(e) => {
                        // On a touch screen the first tap reads the values. The names below the plot are the links.
                        if ((e as unknown as PointerEvent).pointerType === "touch") e.preventDefault();
                      }}
                    >
                      <circle class="ch-hit" cx={x(p.seats)} cy={y.at(p.value)} r="18" />
                      <Marker
                        shape={s.shape}
                        x={x(p.seats)}
                        y={y.at(p.value)}
                        scale={cursor.index !== null && p.seats === n ? 1.3 : 1}
                        pip={p.crossRules}
                      />
                    </a>
                  ))}
                  <text class="ch-label" x={tx} y={ty + 4}>
                    {s.short}
                    {!small && <tspan dx="6" class="ch-num">{show(ends[i]!.value)}</tspan>}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        {!small && cursor.index !== null && (
          <Readout title={agents(n)} rows={rows} active={hovered} x={x(n)} width={width} oneLine foot="Click a point to open its city" />
        )}
      </Plot>
      {small && width > 0 && <Readout title={agents(n)} rows={rows} x={null} width={width} oneLine />}
      <ModelKeys
        models={MODELS}
        shown={shown}
        missing={missing}
        hover={setHovered}
        toggle={(model) => {
          const next = new Set(shown);
          if (!next.delete(model)) next.add(model);
          setShown(next);
        }}
      />
      <p class="hb-note">
        {measure === "score"
          ? "Mean score on Day 100."
          : "Day 100 score of the team, divided by the score of that many soloists on the same seeds."}
        {crossing && (
          <>
            {" "}
            <svg class="ch-inline" width="13" height="13" viewBox="-7 -7 14 14" role="img" aria-label="A marker with a light center">
              <Marker shape="circle" pip />
            </svg>{" "}
            These teams ran a different rules version than the soloists of the model. "Same rules only" leaves them out.
          </>
        )}
      </p>
      <PlotData
        name={`team-size-${measure}-${framing}-${cohort}`}
        head={["Model", "Agents", measure === "score" ? "Mean Day 100 score" : "Solo parity", "Runs", "Rules", "Run IDs"]}
        rows={() =>
          series.flatMap((s) =>
            s.points.map((p) => [
              s.model, p.seats, measure === "score" ? Math.round(p.value) : +p.value.toFixed(4), p.runs.length,
              [...new Set(p.runs.map((r) => r.rules))].join(" "), p.runs.map((r) => r.id).join(" "),
            ]),
          )
        }
      />
    </figure>
  );
}
