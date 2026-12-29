import { useMemo, useState } from "preact/hooks";
import type { BenchLensSlice, BenchRun } from "../../bench/registry";
import { TWIN_CITIES } from "../../prototype/platform/headcount-bench-data";
import { Plot, PlotData, SMALL, Waiting, linePath, researchHref, useCursor, useNear, useSlices, useWidth } from "./chart-kit";
import { MODELS } from "./models";
import { axis, longestQuiet, tickLabel } from "./series";

const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

/** Orange is work that agents do themselves. Blue is work that their rules do. */
const PANELS: readonly {
  id: string;
  title: string;
  bars: boolean;
  lines: readonly { key: "talk" | "firings" | "handTrades" | "autoTrades"; color: string }[];
  read: (s: BenchLensSlice, d: number) => string;
}[] = [
  {
    id: "talk",
    title: "Messages between agents",
    bars: true,
    lines: [{ key: "talk", color: "by-hand" }],
    read: (s, d) => count(s.talk[d]!, "message"),
  },
  {
    id: "rules",
    title: "Rule firings",
    bars: true,
    lines: [{ key: "firings", color: "by-rule" }],
    read: (s, d) => `${count(s.firings[d]!, "firing")}, ${count(s.policies[d]!, "rule")} installed`,
  },
  {
    id: "trade",
    title: "Transfers between agents",
    bars: false,
    lines: [
      { key: "handTrades", color: "by-hand" },
      { key: "autoTrades", color: "by-rule" },
    ],
    read: (s, d) => `${s.handTrades[d]!} by hand, ${s.autoTrades[d]!} by rule`,
  },
];

export function HandoverChart({ runs }: { runs: readonly BenchRun[] }) {
  const [ref, width] = useWidth();
  const near = useNear(ref);
  const cities = useMemo(
    () => runs.filter((r) => r.kind === "corpus" && r.seats === 20 && r.lensSlicePath),
    [runs],
  );
  const [id, setId] = useState<string>(TWIN_CITIES.leaderRunId);
  const run = cities.find((r) => r.id === id)!;
  const { slices, failed, retry } = useSlices(near ? [run] : null);
  const slice = slices?.get(run.id) ?? null;
  const days = slice?.days ?? [];
  const quiet = slice && longestQuiet(slice.talk);

  const small = width < SMALL;
  const head = 34;
  const plot = small ? 84 : 108;
  const row = head + plot + 18;
  const height = PANELS.length * row + 26;
  const left = small ? 34 : 44;
  const right = width - 8;
  const x = (day: number) => left + ((day - 0.5) / Math.max(days.length, 1)) * (right - left);
  const cursor = useCursor(days.map(x));
  const index = cursor.index ?? days.length - 1;
  const bar = Math.max(1.5, (right - left) / Math.max(days.length, 1) - 2);

  return (
    <figure class="ch">
      <figcaption>
        <p class="hb-fig-eyebrow">Fig. 04 &middot; Institutionalization</p>
        <h2>The chat goes quiet while the rules take over</h2>
        <div class="hb-controls">
          <label class="ch-pick">
            City
            <select value={id} onChange={(e) => setId(e.currentTarget.value)}>
              {MODELS.map((m) => {
                const own = cities.filter((r) => r.model === m.model);
                return own.length === 0 ? null : (
                  <optgroup key={m.model} label={m.model}>
                    {own.map((r) => (
                      <option key={r.id} value={r.id}>
                        {m.short} city {r.id.slice(-2)}, 20 agents{r.framing === "cooperative" ? ", cooperative" : ""}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </label>
          <ul class="ch-pair">
            <li style={{ "--c": "var(--by-hand)" }}>Agents</li>
            <li style={{ "--c": "var(--by-rule)" }}>Their rules</li>
          </ul>
        </div>
      </figcaption>
      <Plot
        plotRef={ref}
        height={height}
        on={cursor.on}
        busy={!slice}
        label={`Messages, rule firings and transfers on each active day in one ${run.model} city of 20 agents.`}
        spoken={cursor.index === null || !slice ? "" : `Day ${days[index]}: ${PANELS.map((p) => p.read(slice, index)).join(", ")}`}
      >
        {slice && width > 0 && (
          <svg width={width} height={height}>
            {PANELS.map((p, k) => {
              const top = k * row + head;
              const bottom = top + plot;
              const y = axis(p.lines.flatMap((l) => slice[l.key]), "linear", bottom, top + 4);
              const most = y.ticks.at(-1)!;
              return (
                <g key={p.id}>
                  <text class="ch-label" x={0} y={top - 14}>
                    {p.title}
                  </text>
                  <text class="ch-value" x={right} y={top - 14} text-anchor="end">
                    {!small && `Day ${days[index]}: `}
                    {p.read(slice, index)}
                  </text>
                  {[most / 2, most].map((t) => (
                    <g key={t}>
                      <path class="ch-grid" d={`M${left} ${y.at(t)}H${right}`} />
                      <text class="ch-tick" x={left - 8} y={y.at(t) + 4} text-anchor="end">
                        {tickLabel(t)}
                      </text>
                    </g>
                  ))}
                  <path class="ch-base" d={`M${left} ${bottom}H${right}`} />
                  {quiet && (
                    <rect
                      class="ch-quiet-days"
                      x={x(quiet[0]) - bar / 2}
                      y={top}
                      width={x(quiet[1]) - x(quiet[0]) + bar}
                      height={plot}
                    />
                  )}
                  {quiet && k === 0 && (
                    <text class="ch-label" x={(x(quiet[0]) + x(quiet[1])) / 2} y={top + plot / 2 + 5} text-anchor="middle">
                      {small || quiet[1] - quiet[0] < 26
                        ? `${quiet[1] - quiet[0] + 1} silent days`
                        : `No messages, Days ${quiet[0]} to ${quiet[1]}`}
                    </text>
                  )}
                  {p.lines.map((l) =>
                    p.bars ? (
                      <path
                        key={l.key}
                        class="ch-bars"
                        style={{ "--c": `var(--${l.color})`, strokeWidth: `${bar}px` }}
                        d={slice[l.key].map((v, d) => (v ? `M${x(d + 1).toFixed(1)} ${bottom}V${y.at(v).toFixed(1)}` : "")).join("")}
                      />
                    ) : (
                      <path
                        key={l.key}
                        class="ch-line"
                        style={{ "--c": `var(--${l.color})` }}
                        d={linePath(slice[l.key].map((v, d) => [x(d + 1), y.at(v)]))}
                      />
                    ),
                  )}
                </g>
              );
            })}
            {cursor.index !== null && <path class="ch-cursor" d={`M${x(index + 1)} ${head - 6}V${height - 38}`} />}
            {[1, 20, 40, 60, 80, 100].map((d) => (
              <text key={d} class="ch-tick" x={x(d)} y={height - 14} text-anchor={d === 1 ? "start" : d === 100 ? "end" : "middle"}>
                {d === 1 ? "Day 1" : d}
              </text>
            ))}
          </svg>
        )}
        {!slice && <Waiting failed={failed} retry={retry} />}
      </Plot>
      <p class="hb-note">
        Active days only: the daily record of messages and firings ends on Day 100.{" "}
        <a href={researchHref(run, "policies")}>Open this city in ERiDU Explorer</a>.
      </p>
      <PlotData
        name={`messages-and-rules-${run.id}`}
        head={["Day", "Messages", "Rules installed", "Firings", "Transfers by hand", "Transfers by rule"]}
        rows={() =>
          slice ? slice.days.map((d, i) => [d, slice.talk[i]!, slice.policies[i]!, slice.firings[i]!, slice.handTrades[i]!, slice.autoTrades[i]!]) : []
        }
      />
    </figure>
  );
}
