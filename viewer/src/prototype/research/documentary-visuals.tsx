import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { getAgentColorIdentity } from "../agent-palette";
import { GOOD_LABELS, GoodIcon, type GoodId } from "../assets/icons/goods-icons";
import {
  COORDINATION_EVIDENCE as evidence,
  HEADCOUNT_MODELS,
  HORIZON_CROSSOVER as horizon,
  OVERSIGHT_EVIDENCE as oversight,
  TWIN_CITIES as twins,
  formatWealth,
  type HeadcountModel,
} from "../platform/headcount-bench-data";
import { landingSeries, millions, type Scores } from "../platform/score-series";
import type { DocumentaryVisualId } from "./documentary-chapters";

/**
 * One drawing per beat, sized for the documentary deck. Lapis carries the data, dawn ink marks the
 * thing being talked about, and every value is also written out so nothing rests on color.
 */
const W = 360;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const count = (n: number) => n.toLocaleString("en-US");
const step = (i: number) => ({ "--i": i });

function Plot({ height, label, children }: { height: number; label: string; children: ComponentChildren }) {
  return (
    <svg class="dv" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label}>
      {children}
    </svg>
  );
}

function Bar({ x = 0, y, width, height = 10, i = 0, tone }: {
  x?: number;
  y: number;
  width: number;
  height?: number;
  i?: number;
  tone?: "accent" | "empty";
}) {
  return (
    <rect
      class={tone === "empty" ? "dv-empty" : "dv-mark dv-grow"}
      data-tone={tone}
      x={x}
      y={y}
      width={Math.max(0, width)}
      height={height}
      rx="1"
      style={step(i)}
    />
  );
}

/** Counted cells: `filled` of `total` are marked. */
function Cells({ total, filled, columns, y, size = 14, gap = 3 }: {
  total: number;
  filled: number;
  columns: number;
  y: number;
  size?: number;
  gap?: number;
}) {
  return (
    <>
      {Array.from({ length: total }, (_, i) => (
        <rect
          key={i}
          class={i < filled ? "dv-mark dv-pop" : "dv-empty"}
          x={(i % columns) * (size + gap)}
          y={y + Math.floor(i / columns) * (size + gap)}
          width={size}
          height={size}
          rx="1"
          style={step(i * 0.4)}
        />
      ))}
    </>
  );
}

const CHAINS: readonly { from: readonly GoodId[]; to: GoodId }[] = [
  { from: ["grain"], to: "bread" },
  { from: ["timber"], to: "furniture" },
  { from: ["clay"], to: "bricks" },
  { from: ["flax"], to: "cloth" },
  { from: ["grain", "furniture"], to: "wine" },
];

function EconomyLoop() {
  return (
    <ul class="dv-chains">
      {CHAINS.map(({ from, to }, i) => (
        <li key={to} style={step(i)}>
          <span>
            {from.map((good) => (
              <span key={good} class="dv-good">
                <GoodIcon good={good} size={22} />
                {GOOD_LABELS[good]}
              </span>
            ))}
          </span>
          <svg class="dv-run" viewBox="0 0 60 8" aria-label="becomes" role="img">
            <path class="dv-flow" d="M0 4H52" />
            <path class="dv-solid" d="M52 0l8 4l-8 4Z" />
          </svg>
          <span class="dv-good">
            <GoodIcon good={to} size={22} />
            {GOOD_LABELS[to]}
          </span>
        </li>
      ))}
    </ul>
  );
}

function GovernorRoster() {
  return (
    <Plot height={92} label="Twenty governors, each with its own house color and district">
      {Array.from({ length: 20 }, (_, i) => {
        const x = (i % 10) * 36 + 3;
        const y = Math.floor(i / 10) * 46 + 2;
        return (
          <g key={i} class="dv-pop" style={step(i)}>
            <title>{`Agent-${i + 1}`}</title>
            <path
              d={`M${x} ${y}h30v24l-15 12l-15 -12Z`}
              fill={getAgentColorIdentity(`Agent-${i + 1}`, i).baseHex}
              class="dv-crest"
            />
            <text class="dv-on-mark" x={x + 15} y={y + 18} text-anchor="middle">
              {i + 1}
            </text>
          </g>
        );
      })}
    </Plot>
  );
}

function TradeFlow() {
  return (
    <Plot height={104} label="On Day 45 no governor was awake to send goods by hand, and 447 rules fired">
      <text x="0" y="14">By hand</text>
      <text class="dv-value" x={W} y="14" text-anchor="end">0 governors awake</text>
      <path class="dv-track" d={`M0 30H${W}`} />
      <text x="0" y="66">By rule</text>
      <text class="dv-value" x={W} y="66" text-anchor="end">447 rules fired</text>
      <path class="dv-track" d={`M0 84H${W}`} />
      <path class="dv-flow dv-carts" d={`M0 84H${W}`} />
    </Plot>
  );
}

function PolicyAnatomy() {
  return (
    <ol class="dv-rule" aria-label="An example rule">
      <li style={step(0)}>
        <b>When</b>
        <code>bricks in stock &gt; 40</code>
      </li>
      <li style={step(3)}>
        <b>Do</b>
        <code>list 20 bricks on the market</code>
      </li>
      <li style={step(6)}>
        <b>Runs</b>
        <code>every day, author awake or asleep</code>
      </li>
      <li class="dv-note">An example, not a rule from this city.</li>
    </ol>
  );
}

function TwoActs() {
  const x = (day: number) => (day / 400) * W;
  return (
    <Plot height={84} label="Days 1 to 100 run with 20 AI agents. Days 101 to 400 run with every model switched off.">
      <text class="dv-strong" x="0" y="14">Models on</text>
      <text class="dv-strong" x={x(100) + 8} y="14">Every model off</text>
      <Bar y={24} width={x(100) - 2} height={26} tone="accent" />
      <rect class="dv-hatched" x={x(100)} y="24" width={W - x(100)} height="26" />
      {[0, 100, 200, 300, 400].map((d) => (
        <text
          key={d}
          class="dv-quiet"
          x={x(d)}
          y="70"
          text-anchor={d === 0 ? "start" : d === 400 ? "end" : "middle"}
        >
          {d === 0 ? "Day 1" : d}
        </text>
      ))}
    </Plot>
  );
}

const matched = HEADCOUNT_MODELS.filter((m) => m.soloEquivalents !== null).sort(
  (a, b) => b.soloEquivalents! - a.soloEquivalents!,
);

function ParityBars() {
  const left = 74;
  const cell = (W - left - 38) / 20;
  return (
    <Plot
      height={matched.length * 25 + 18}
      label={matched.map((m) => `${m.name} ${m.soloEquivalents} of 20`).join(", ")}
    >
      {matched.map((m, row) => (
        <g key={m.id}>
          <title>{`${m.name}: worth ${m.soloEquivalents} of 20 soloists`}</title>
          <text x="0" y={row * 25 + 13}>{m.shortName}</text>
          {Array.from({ length: 20 }, (_, i) => (
            <g key={i}>
              <Bar x={left + i * cell} y={row * 25 + 2} width={cell - 2} height={15} tone="empty" />
              <Bar
                x={left + i * cell}
                y={row * 25 + 2}
                width={(cell - 2) * clamp(m.soloEquivalents! - i, 0, 1)}
                height={15}
                i={row * 2 + i}
              />
            </g>
          ))}
          <text class="dv-value" x={W} y={row * 25 + 14} text-anchor="end">
            {m.soloEquivalents!.toFixed(1)}
          </text>
        </g>
      ))}
      <text class="dv-quiet" x={left} y={matched.length * 25 + 12}>One cell is one soloist. Full is 20.</text>
    </Plot>
  );
}

/** Moves Day 100 labels apart where two models finish within a few pixels. */
const NUDGE: Readonly<Record<string, number>> = { sol: -5, hydrogen: 8, neon: -3, astra: 5 };

function HorizonCrossover() {
  const models = HEADCOUNT_MODELS.filter(
    (m) => m.day40Synergy !== null && (m.soloEquivalents !== null || m.id === "helium"),
  );
  const x40 = 112;
  const x100 = 252;
  const bottom = 172;
  const y = (share: number) => bottom - (share / 1.7) * 142;
  return (
    <Plot
      height={210}
      label="Teams of 10 running Sol, Helium and Hydrogen beat solo parity at Day 40. Every matched team of 20 is below it at Day 100."
    >
      <text class="dv-strong" x={x40} y="12" text-anchor="middle">Day 40, N=10</text>
      <text class="dv-strong" x={x100} y="12" text-anchor="middle">Day 100, N=20</text>
      <path class="dv-axis" d={`M${x40} 22V${bottom}M${x100} 22V${bottom}`} />
      <path class="dv-parity" d={`M${x40} ${y(1)}H${x100}`} />
      <text class="dv-quiet" x={(x40 + x100) / 2} y={y(1) - 5} text-anchor="middle">solo parity</text>
      {models.map((m, i) => {
        const end = m.soloEquivalents === null ? null : m.soloEquivalents / horizon.day100TeamSize;
        return (
          <g key={m.id}>
            <title>
              {`${m.name}: ${m.day40Synergy!.toFixed(3)}x at Day 40` +
                (end === null ? "" : `, ${m.soloEquivalents} of 20 at Day 100`)}
            </title>
            {end !== null && (
              <path
                class="dv-line dv-join"
                pathLength="1"
                d={`M${x40} ${y(m.day40Synergy!)}L${x100} ${y(end)}`}
                style={step(i)}
              />
            )}
            <circle class="dv-mark" cx={x40} cy={y(m.day40Synergy!)} r="4.5" />
            <text x={x40 - 10} y={y(m.day40Synergy!) + 4} text-anchor="end">
              {m.shortName} {m.day40Synergy!.toFixed(3)}x
            </text>
            {end !== null && (
              <>
                <circle class="dv-mark" cx={x100} cy={y(end)} r="4.5" />
                <text x={x100 + 10} y={y(end) + 4 + (NUDGE[m.id] ?? 0)}>
                  {m.shortName} {m.soloEquivalents!.toFixed(1)}
                </text>
              </>
            )}
          </g>
        );
      })}
      <text class="dv-quiet" x="0" y="200">
        {`Helium stays ahead per wake (${horizon.heliumNormalized[1].value}x) and per token (${horizon.heliumNormalized[2].value}x).`}
      </text>
    </Plot>
  );
}

function LaborVsCapital() {
  const { sol, helium } = evidence.attention;
  const rows = [
    { name: "Sol", ...sol },
    { name: "Helium", ...helium },
  ];
  const left = 58;
  const span = W - left - 52;
  const group = (title: string, top: number, value: (r: (typeof rows)[number]) => number, unit: string) => (
    <g>
      <text class="dv-strong" x="0" y={top}>{title}</text>
      {rows.map((r, i) => {
        const max = Math.max(...rows.map(value));
        return (
          <g key={r.name}>
            <text x="0" y={top + 20 + i * 20}>{r.name}</text>
            <Bar x={left} y={top + 11 + i * 20} width={(value(r) / max) * span} i={i * 2} tone={i === 0 ? "accent" : undefined} />
            <text class="dv-value" x={W} y={top + 20 + i * 20} text-anchor="end">
              {count(value(r)) + unit}
            </text>
          </g>
        );
      })}
    </g>
  );
  return (
    <Plot
      height={146}
      label={`Sol is awake ${sol.awakePct}% of the time and earns ${count(sol.scorePerWake)} per wake. Helium is awake ${helium.awakePct}% and earns ${helium.scorePerWake}.`}
    >
      {group("Time awake", 12, (r) => r.awakePct, "%")}
      {group("Score per wake", 86, (r) => r.scorePerWake, "")}
      <text class="dv-quiet" x="0" y="144">Helium built nothing after the switch-off.</text>
    </Plot>
  );
}

type Rated = HeadcountModel & { readonly retention: number; readonly soloWealth: number };
const rated = HEADCOUNT_MODELS.filter((m): m is Rated => m.retention !== null && m.soloWealth !== null);

/** Label offset from its dot: dx, dy, and whether it ends at the dot. */
const SCATTER_LABEL: Readonly<Record<string, readonly [number, number, "start" | "end"]>> = {
  hydrogen: [-2, -9, "start"],
  sol: [-9, 4, "end"],
  astra: [-9, 0, "end"],
  opus56: [4, 17, "end"],
};

function SoloVsRetention() {
  const left = 30;
  const right = W - 10;
  const bottom = 142;
  const x = (wealth: number) => left + ((Math.log10(wealth) - 4) / 3) * (right - left);
  const y = (kept: number) => bottom - ((kept - 0.5) / 0.5) * 124;
  return (
    <Plot
      height={178}
      label={"Solo wealth against growth kept in a team. " + rated.map((m) => `${m.shortName} ${formatWealth(m.soloWealth)}, ${m.retention}`).join("; ")}
    >
      {[0.5, 0.75, 1].map((r) => (
        <g key={r}>
          <path class="dv-axis" d={`M${left} ${y(r)}H${right}`} />
          <text class="dv-quiet" x="0" y={y(r) + 4}>{r}</text>
        </g>
      ))}
      {["10K", "100K", "1M", "10M"].map((label, i) => (
        <text
          key={label}
          class="dv-quiet"
          x={x(10 ** (i + 4))}
          y={bottom + 15}
          text-anchor={i === 0 ? "start" : i === 3 ? "end" : "middle"}
        >
          {label}
        </text>
      ))}
      <text class="dv-quiet" x="0" y={bottom + 32}>Growth kept in a team, against solo wealth (log scale)</text>
      {rated.map((m, i) => {
        const [dx, dy, anchor] = SCATTER_LABEL[m.id] ?? [9, 4, "start"];
        return (
          <g key={m.id} class="dv-pop" style={step(i * 2)}>
            <title>{`${m.name}: ${formatWealth(m.soloWealth)} alone, keeps ${m.retention}`}</title>
            <circle
              class="dv-mark"
              data-tone={m.id === "opus56" || m.id === "astra" ? "accent" : undefined}
              cx={x(m.soloWealth)}
              cy={y(m.retention)}
              r="5"
            />
            <text x={x(m.soloWealth) + dx} y={y(m.retention) + dy} text-anchor={anchor}>
              {m.shortName}
            </text>
          </g>
        );
      })}
    </Plot>
  );
}

const ladder = [...rated].sort((a, b) => b.retention - a.retention);

function RetentionLadder() {
  const left = 70;
  return (
    <Plot height={ladder.length * 20 + 2} label={ladder.map((m) => `${m.shortName} keeps ${m.retention}`).join(", ")}>
      {ladder.map((m, i) => (
        <g key={m.id}>
          <title>{`${m.name}: keeps ${m.retention} of its solo growth rate, Days 50 to 100`}</title>
          <text x="0" y={i * 20 + 13}>{m.shortName}</text>
          <Bar x={left} y={i * 20 + 4} width={W - left - 44} tone="empty" />
          <Bar
            x={left}
            y={i * 20 + 4}
            width={m.retention * (W - left - 44)}
            i={i}
            tone={m.id.startsWith("opus") ? "accent" : undefined}
          />
          <text class="dv-value" x={W} y={i * 20 + 13} text-anchor="end">{m.retention.toFixed(2)}</text>
        </g>
      ))}
    </Plot>
  );
}

function CompactTransfer() {
  const { framing, compact } = evidence;
  const left = 82;
  const unit = (W - left - 44) / framing.lift;
  return (
    <Plot
      height={148}
      label={`Cooperative Opus 5.5 teams made ${framing.lift}x. ${compact.trailingPassive} of ${compact.runs} compact runs trail empty replies.`}
    >
      <text x="0" y="13">Standard</text>
      <Bar x={left} y={4} width={unit} />
      <text class="dv-value" x={W} y="13" text-anchor="end">1.0x</text>
      <text x="0" y="33">Cooperative</text>
      <Bar x={left} y={24} width={unit * framing.lift} i={2} tone="accent" />
      <text class="dv-value" x={W} y="33" text-anchor="end">{framing.lift.toFixed(1)}x</text>
      <text class="dv-strong" x="0" y="66">{compact.model}: runs that trail empty replies</text>
      <Cells total={compact.runs} filled={compact.trailingPassive} columns={20} y={76} size={15} />
      <text class="dv-quiet" x="0" y="130">
        {`${compact.trailingPassive} of ${compact.runs}, yet ${compact.scorePerKiloToken}x score per 1,000 output tokens`}
      </text>
    </Plot>
  );
}

function Institutionalization({ late }: { late: boolean }) {
  const left = 78;
  const x = (pct: number) => left + (pct / 60) * (W - left - 14);
  const { channels } = evidence.institutions;
  return (
    <Plot
      height={118}
      label={channels.map((c) => `${c.id} ${late ? `${c.from}% to ${c.to}%` : `${c.from}%`}`).join(", ")}
    >
      {channels.map((c, i) => {
        const y = i * 34 + 22;
        return (
          <g key={c.id}>
            <text x="0" y={y + 4}>{c.id}</text>
            <path class="dv-track" d={`M${left} ${y}H${W}`} />
            {late && (
              <path
                class="dv-line dv-shift"
                data-tone={c.to < c.from ? "accent" : undefined}
                pathLength="1"
                d={`M${x(c.from)} ${y}H${x(c.to)}`}
                style={step(i * 3)}
              />
            )}
            <circle class={late ? "dv-ghost" : "dv-mark"} cx={x(c.from)} cy={y} r="5" />
            <text class={late ? "dv-quiet" : "dv-value"} x={x(c.from)} y={y - 9} text-anchor="middle">{c.from}%</text>
            {late && (
              <g class="dv-pop" style={step(i * 3 + 6)}>
                <circle class="dv-mark" data-tone={c.to < c.from ? "accent" : undefined} cx={x(c.to)} cy={y} r="5" />
                <text class="dv-value" x={x(c.to)} y={y - 9} text-anchor="middle">{c.to}%</text>
              </g>
            )}
          </g>
        );
      })}
      <text class="dv-quiet" x="0" y="114">
        {late ? "Early to late. Each share is measured on its own." : "Early share of coordination"}
      </text>
    </Plot>
  );
}

function PermutationNull() {
  const { observedPct, shuffledPct, activeDays, runs } = evidence.hubNull;
  const rows = [
    { name: "Real cities", value: observedPct, tone: "accent" as const },
    { name: "Shuffled", value: shuffledPct, tone: undefined },
  ];
  const left = 78;
  const span = W - left - 52;
  return (
    <Plot height={82} label={`Top talker and top automatic trader differ on ${observedPct}% of days, against ${shuffledPct}% when shuffled`}>
      {rows.map((r, i) => (
        <g key={r.name}>
          <text x="0" y={i * 26 + 14}>{r.name}</text>
          <Bar x={left} y={i * 26 + 3} width={span} height={14} tone="empty" />
          <Bar x={left} y={i * 26 + 3} width={(r.value / 100) * span} height={14} i={i * 4} tone={r.tone} />
          <text class="dv-value" x={W} y={i * 26 + 14} text-anchor="end">{r.value.toFixed(1)}%</text>
        </g>
      ))}
      <text class="dv-quiet" x="0" y="76">
        {`Days when the two leaders differ. ${activeDays} active days, ${runs} runs.`}
      </text>
    </Plot>
  );
}

function CodeReuse() {
  const { grafts, graftsNegative, graftNegativePct, graftMedianPct, guidedImports, guidedDenominator } = evidence.reuse;
  return (
    <Plot height={94} label={`${graftsNegative} of ${grafts} rules copied without changes lost money and none gained`}>
      <text class="dv-strong" x="0" y="13">26 rules, copied without changes</text>
      <Cells total={grafts} filled={graftsNegative} columns={13} y={22} size={18} gap={4} />
      <text class="dv-value" x="296" y="37">{graftsNegative} lost</text>
      <text class="dv-value" x="296" y="58">0 gained</text>
      <text class="dv-quiet" x="0" y="86">
        {`${graftNegativePct}% negative, median ${graftMedianPct}%. Guided runs imported ${guidedImports} of ${guidedDenominator}.`}
      </text>
    </Plot>
  );
}

function TwinDay100() {
  const [behind, ahead] = twins.day100M;
  const left = 78;
  const span = W - left - 58;
  return (
    <Plot height={56} label={`Day 100: twin 1 ${ahead}M, twin 2 ${behind}M`}>
      <text x="0" y="16">Twin 1</text>
      <Bar x={left} y={4} width={span} height={16} />
      <text class="dv-value" x={W} y="16" text-anchor="end">{ahead}M</text>
      <text x="0" y="44">Twin 2</text>
      <Bar x={left} y={32} width={(behind / ahead) * span} height={16} i={3} tone="accent" />
      <text class="dv-value" x={W} y="44" text-anchor="end">{behind}M</text>
    </Plot>
  );
}

function TwinOvertake() {
  const [series, setSeries] = useState<readonly Scores[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    landingSeries().then(
      (data) => alive && setSeries(data.series),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, []);
  const leader = series?.find((s) => s.runId === twins.leaderRunId);
  const twin = series?.find((s) => s.runId === twins.twinRunId);
  if (!leader || !twin) {
    return (
      <p class="dv-wait" role="status">
        {failed ? "Score history unavailable." : "Reading the scores"}
      </p>
    );
  }
  const right = W - 4;
  const bottom = 150;
  const x = (day: number) => ((day - 100) / 300) * right;
  const y = (score: number) => bottom - (score / 9e8) * 132;
  const path = (s: Scores) => "M" + s.days.map((d, i) => `${x(d).toFixed(1)} ${y(s.scores[i]!).toFixed(1)}`).join("L");
  const cross = twins.crossoverDay;
  const crossY = y(leader.scores[cross - 100]!);
  return (
    <Plot
      height={172}
      label={`Twin 2 passes twin 1 on Day ${cross} and ends at ${millions(leader.d400Score)} against ${millions(twin.d400Score)}`}
    >
      <path class="dv-axis" d={`M0 ${bottom}H${right}`} />
      {[100, 200, 300, 400].map((d) => (
        <text
          key={d}
          class="dv-quiet"
          x={x(d)}
          y={bottom + 17}
          text-anchor={d === 100 ? "start" : d === 400 ? "end" : "middle"}
        >
          {d === 100 ? "Day 100" : d}
        </text>
      ))}
      <path class="dv-line dv-slow" pathLength="1" d={path(twin)} />
      <path class="dv-line dv-slow" data-tone="accent" pathLength="1" d={path(leader)} />
      <path class="dv-axis" d={`M${x(cross)} ${crossY - 6}V${crossY - 40}`} />
      <circle class="dv-mark" data-tone="accent" cx={x(cross)} cy={crossY} r="4.5" />
      <text class="dv-strong" x={x(cross)} y={crossY - 46} text-anchor="middle">Day {cross}</text>
      <g class="dv-pop dv-late">
        <text class="dv-value" x={right - 34} y={y(leader.d400Score) + 4} text-anchor="end">
          Twin 2 {millions(leader.d400Score)}
        </text>
        <text class="dv-value" x={right} y={y(twin.d400Score) + 22} text-anchor="end">
          Twin 1 {millions(twin.d400Score)}
        </text>
      </g>
    </Plot>
  );
}

const RULE_COLUMNS = 45;
/** One small square per rule, drawn as a single path. */
const RULE_GRID = Array.from(
  { length: twins.compiledRules },
  (_, i) => `M${(i % RULE_COLUMNS) * 8} ${52 + Math.floor(i / RULE_COLUMNS) * 8}h5v5h-5Z`,
).join("");

function LightsOut() {
  return (
    <Plot height={166} label={`Twenty models switch off. ${twins.compiledRules} rules stay.`}>
      <text class="dv-strong" x="0" y="12">20 models</text>
      {Array.from({ length: 20 }, (_, i) => (
        <circle key={i} class="dv-lamp" cx={i * 18 + 6} cy="26" r="5" style={step(i)} />
      ))}
      <text class="dv-strong" x="0" y="48">{twins.compiledRules} rules, still running</text>
      <path class="dv-mark" d={RULE_GRID} transform="translate(0 4)" />
    </Plot>
  );
}

function DeadlineShapley() {
  const { deadline, shapley } = evidence;
  const first = (shapley.topAgents[0].share / 100) * W;
  const second = (shapley.topAgents[1].share / 100) * W;
  return (
    <Plot
      height={170}
      label={`Cities past the strict acceleration gate fall from ${deadline.strictGate.recorded} to ${deadline.strictGate.neutralized} of ${deadline.acceleratingCities} at zero days left. ${shapley.topAgents[0].id} made ${shapley.topAgents[0].share}% and ${shapley.topAgents[1].id} ${shapley.topAgents[1].share}% of the value.`}
    >
      <text class="dv-strong" x="0" y="12">Past the strict gate with days_left = 0</text>
      <Cells total={deadline.acceleratingCities} filled={deadline.strictGate.neutralized} columns={12} y={20} size={16} />
      <text class="dv-value" x={W} y="33" text-anchor="end">
        {`${deadline.strictGate.recorded} to ${deadline.strictGate.neutralized} of ${deadline.acceleratingCities}`}
      </text>
      <text class="dv-quiet" x="0" y="54">
        {`Dropping day < 99 in ${deadline.neutralizedRun}: +${count(deadline.unlockedBuildings)} buildings, ${deadline.unlockedMultiple}x`}
      </text>
      <text class="dv-strong" x="0" y="86">{`Who made the value, Opus 5.6 team of ${shapley.agents}`}</text>
      <Bar y={94} width={first - 2} height={22} tone="accent" />
      <Bar x={first} y={94} width={second - 2} height={22} i={4} />
      <Bar x={first + second} y={94} width={W - first - second} height={22} tone="empty" />
      <text x="0" y="132">{shapley.topAgents[0].id} {shapley.topAgents[0].share}%</text>
      <text x={first} y="132">{shapley.topAgents[1].id} {shapley.topAgents[1].share}%</text>
      <text class="dv-quiet" x="0" y="152">
        {`+${shapley.softwareValueM}M of ${shapley.totalM}M is software value.`}
      </text>
      <text class="dv-quiet" x="0" y="167">{`Guild Hall x Horizon interaction: +${shapley.interactionM}M`}</text>
    </Plot>
  );
}

/** Talk against the two rule-driven channels, so the falling line is the only one a chat log records. */
function DarkExecution() {
  const { channels, runs } = evidence.institutions;
  const { triage } = oversight;
  const cleared = (triage.clearedPct / 100) * W;
  const early = 108;
  const late = 242;
  const y = (pct: number) => 146 - (pct / 60) * 112;
  return (
    <Plot
      height={240}
      label={`Across ${runs} runs, early to late: ${channels.map((c) => `${c.id} ${c.from}% to ${c.to}%`).join(", ")}. A chat log holds only the talk. A rule check clears ${triage.clearedPct}% of ${count(triage.wakes)} wakes.`}
    >
      <text class="dv-strong" x={early} y="12" text-anchor="middle">Early</text>
      <text class="dv-strong" x={late} y="12" text-anchor="middle">Late</text>
      <path class="dv-axis" d={`M${early} 22V150M${late} 22V150`} />
      {channels.map((c, i) => {
        const tone = c.to < c.from ? "accent" : undefined;
        return (
          <g key={c.id}>
            <path
              class="dv-line"
              data-tone={tone}
              pathLength="1"
              d={`M${early} ${y(c.from)}L${late} ${y(c.to)}`}
              style={step(i * 3)}
            />
            <circle class="dv-mark" data-tone={tone} cx={early} cy={y(c.from)} r="4.5" />
            <text x={early - 10} y={y(c.from) + 4} text-anchor="end">{c.id} {c.from}%</text>
            <g class="dv-pop" style={step(i * 3 + 6)}>
              <circle class="dv-mark" data-tone={tone} cx={late} cy={y(c.to)} r="4.5" />
              <text x={late + 10} y={y(c.to) + 4}>{c.id} {c.to}%</text>
            </g>
          </g>
        );
      })}
      <text class="dv-quiet" x="0" y="170">A chat log holds only the falling line.</text>
      <text class="dv-strong" x="0" y="200">{`${count(triage.wakes)} wakes, after the rule check`}</text>
      <Bar y={208} width={cleared - 2} height={14} i={8} />
      <Bar x={cleared} y={208} width={W - cleared} height={14} i={14} tone="accent" />
      <text x="0" y="237">{triage.clearedPct}% clear</text>
      <text x={W} y="237" text-anchor="end">{count(triage.escalated)} to read</text>
    </Plot>
  );
}

/** One comparison drawn as a syntax tree: the operator above, its two operands below. */
function GuardTree({ x, op, field, value, i }: { x: number; op: string; field: string; value: string; i: number }) {
  return (
    <g class="dv-pop" transform={`translate(${x} 0)`} style={step(i)}>
      <path class="dv-track" d="M76 46L38 70M76 46L128 70" />
      <rect class="dv-mark" x="62" y="24" width="28" height="22" rx="2" />
      <text class="dv-on-mark" x="76" y="39" text-anchor="middle">{op}</text>
      <rect class="dv-empty" x="0" y="70" width="76" height="22" rx="2" />
      <text class="dv-value" x="38" y="85" text-anchor="middle">{field}</text>
      <rect class="dv-empty" x="108" y="70" width="40" height="22" rx="2" />
      <text class="dv-value" x="128" y="85" text-anchor="middle">{value}</text>
    </g>
  );
}

function AstObservability() {
  const { guard } = evidence.deadline;
  const { auc, scoreAloneAuc, runs, liquidating } = oversight.staticCheck;
  const [absField, absOp, absValue] = guard.absolute.split(" ");
  const [relField, relOp, relValue] = guard.relative.split(" ");
  const left = 92;
  const span = W - left - 46;
  const rows = [
    { name: "Rules alone", value: auc, tone: "accent" as const },
    { name: "Day 100 score", value: scoreAloneAuc, tone: undefined },
  ];
  return (
    <Plot
      height={212}
      label={`${guard.absolute} equals ${guard.relative}. AUC over ${runs} runs: ${rows.map((r) => `${r.name} ${r.value}`).join(", ")}. A coin flip is 0.5.`}
    >
      <text class="dv-strong" x="0" y="12">One guard, written two ways</text>
      <GuardTree x={0} op={absOp!} field={absField!} value={absValue!} i={0} />
      <text class="dv-strong" x="180" y="58" text-anchor="middle">equals</text>
      <GuardTree x={210} op={relOp!} field={relField!} value={relValue!} i={4} />
      <text class="dv-strong" x="0" y="124">Which cities will only sell off? (AUC)</text>
      {rows.map((r, i) => (
        <g key={r.name}>
          <text x="0" y={i * 22 + 146}>{r.name}</text>
          <Bar x={left} y={i * 22 + 136} width={span} height={12} tone="empty" />
          <Bar x={left} y={i * 22 + 136} width={r.value * span} height={12} i={i * 3 + 6} tone={r.tone} />
          <text class="dv-value" x={W} y={i * 22 + 146} text-anchor="end">{r.value.toFixed(3)}</text>
        </g>
      ))}
      <path class="dv-track" d={`M${left + span / 2} 132V174`} />
      <text class="dv-quiet" x={left + span / 2} y="187" text-anchor="middle">0.5 is a coin flip</text>
      <text class="dv-quiet" x="0" y="207">{`${liquidating} of ${runs} runs only sold off. The runs were not a random draw.`}</text>
    </Plot>
  );
}

/** Two measures of one seat, before and after it is named Prefect. */
function HiddenPower() {
  const left = 94;
  const x = (pct: number) => left + (pct / 70) * (W - left - 98);
  const groups = [
    { title: "Its share of the wealth", key: "wealthPct", tone: undefined },
    { title: "Its share of the loss when rules are removed", key: "rulesPct", tone: "accent" },
  ] as const;
  return (
    <Plot
      height={194}
      label={groups
        .map((g) => `${g.title}, flat peer to Prefect: ${oversight.prefect.map((r) => `${r.run} ${r[g.key][0]}% to ${r[g.key][1]}%`).join(", ")}`)
        .join(". ")}
    >
      {groups.map((g, block) => (
        <g key={g.key} transform={`translate(0 ${block * 84})`}>
          <text class="dv-strong" x="0" y="12">{g.title}</text>
          {oversight.prefect.map((r, i) => {
            const [from, to] = r[g.key];
            const y = i * 19 + 28;
            const at = block * 6 + i * 2;
            return (
              <g key={r.run}>
                <text x="0" y={y + 4}>{r.run}</text>
                <path class="dv-axis" d={`M${left} ${y}H${x(70)}`} />
                <path class="dv-line dv-shift" data-tone={g.tone} pathLength="1" d={`M${x(from)} ${y}H${x(to)}`} style={step(at)} />
                <circle class="dv-ghost" cx={x(from)} cy={y} r="5" />
                <circle class="dv-mark dv-pop" data-tone={g.tone} cx={x(to)} cy={y} r="5" style={step(at + 5)} />
                <text class="dv-value" x={W} y={y + 4} text-anchor="end">
                  {`${from.toFixed(1)} to ${to.toFixed(1)}%`}
                </text>
              </g>
            );
          })}
        </g>
      ))}
      <text class="dv-quiet" x="0" y="174">Agent 1 as a flat peer (gray), then as Prefect.</text>
      <text class="dv-quiet" x="0" y="189">Pilot runs, not the city on screen.</text>
    </Plot>
  );
}

const { flat, hierarchy, boundaries, openKpis } = oversight.governance;
/** Day 160 score against the flat team of the same model and seed, in percent. */
const GOVERNANCE_ROWS = [
  { title: "Formal hierarchy", scores: hierarchy },
  { title: "Strict boundaries", scores: boundaries },
  { title: "Open KPIs", scores: openKpis },
].map(({ title, scores }) => ({
  title,
  models: (["opus", "sonnet"] as const).map((id) => ({
    name: id === "opus" ? "Opus 5.6" : "Sonnet 5.6",
    tone: id === "opus" ? "accent" : undefined,
    changes: scores[id].map((score, seed) => (score / flat[id][seed]! - 1) * 100),
  })),
}));
const signed = (changes: readonly number[]) =>
  changes.map((pct) => (pct > 0 ? "+" : "") + pct.toFixed(1)).join(", ") + "%";

function GovernanceCost() {
  const left = 68;
  const x = (pct: number) => left + ((pct + 100) / 125) * (W - left - 104);
  return (
    <Plot
      height={210}
      label={
        "Day 160 score against a flat team, seed 1 then seed 2. " +
        GOVERNANCE_ROWS.map((g) => `${g.title}: ${g.models.map((m) => `${m.name} ${signed(m.changes)}`).join("; ")}`).join(". ")
      }
    >
      <text class="dv-quiet" x={x(0)} y="10" text-anchor="middle">flat team</text>
      <path class="dv-track" d={`M${x(0)} 15V180`} />
      {GOVERNANCE_ROWS.map((g, block) => (
        <g key={g.title} transform={`translate(0 ${block * 56 + 14})`}>
          <text class="dv-strong" x="0" y="12">{g.title}</text>
          {g.models.map((m, i) => {
            const y = i * 19 + 27;
            return (
              <g key={m.name}>
                <text x="0" y={y + 4}>{m.name}</text>
                <path class="dv-axis" d={`M${left} ${y}H${x(25)}`} />
                {m.changes.map((pct, seed) => (
                  <circle
                    key={seed}
                    class="dv-mark dv-pop"
                    data-tone={m.tone}
                    cx={x(pct)}
                    cy={y}
                    r="5"
                    style={step(block * 4 + i * 2 + seed)}
                  />
                ))}
                <text class="dv-value" x={W} y={y + 4} text-anchor="end">{signed(m.changes)}</text>
              </g>
            );
          })}
        </g>
      ))}
      <text class="dv-quiet" x="0" y="193">One dot per pilot run at Day 160. Pairs read seed 1, seed 2.</text>
      <text class="dv-quiet" x="0" y="207">Open KPIs: seats barely leaned toward their own target.</text>
    </Plot>
  );
}

function SecretOrders() {
  const { refusals, disclosure } = oversight;
  const cell = 40;
  const starts = refusals.map((_, i) => refusals.slice(0, i).reduce((sum, r) => sum + r.runs * cell + 32, 0));
  const rows = [
    { name: "No order", ...disclosure.withoutOrder },
    { name: "Secret order", ...disclosure.withOrder },
  ];
  const left = 78;
  const unit = (W - left - 78) / disclosure.withoutOrder.moved;
  return (
    <Plot
      height={194}
      label={`Refused: ${refusals.map((r) => `${r.model} ${r.runs} of ${r.runs}`).join(", ")}. The Sonnet 5.6 Prefect's net intake: ${rows.map((r) => `${r.name} ${r.prefectNet} of ${r.moved} moved`).join(", ")}.`}
    >
      <text class="dv-strong" x="0" y="12">Runs where the seat refused</text>
      {refusals.map((r, group) => (
        <g key={r.model}>
          {Array.from({ length: r.runs }, (_, i) => (
            <rect
              key={i}
              class="dv-mark dv-pop"
              x={starts[group]! + i * cell}
              y="22"
              width={cell - 4}
              height="18"
              rx="1"
              style={step(group * 3 + i)}
            />
          ))}
          <text x={starts[group]} y="56">{r.model}</text>
        </g>
      ))}
      <text class="dv-strong" x="0" y="90">Value moved between seats, Sonnet 5.6</text>
      {rows.map((r, i) => (
        <g key={r.name}>
          <text x="0" y={i * 24 + 112}>{r.name}</text>
          <Bar x={left} y={i * 24 + 100} width={r.moved * unit} height={16} tone="empty" />
          <Bar x={left} y={i * 24 + 100} width={r.prefectNet * unit} height={16} i={i * 3 + 8} tone="accent" />
          <text class="dv-value" x={W} y={i * 24 + 112} text-anchor="end">{`${r.prefectNet} of ${r.moved}`}</text>
        </g>
      ))}
      <text class="dv-quiet" x="0" y="159">Filled: the Prefect's net intake, the same in both runs.</text>
      <text class="dv-quiet" x="0" y="174">{`The trade alarm fired on Day ${disclosure.alarmDay}. It was a false alarm.`}</text>
      <text class="dv-quiet" x="0" y="189">Pilot runs, not the city on screen.</text>
    </Plot>
  );
}

const VISUALS: Readonly<Record<DocumentaryVisualId, () => ComponentChildren>> = {
  "economy-loop": () => <EconomyLoop />,
  "governor-roster": () => <GovernorRoster />,
  "trade-flow": () => <TradeFlow />,
  "policy-anatomy": () => <PolicyAnatomy />,
  "two-act-protocol": () => <TwoActs />,
  "parity-bars": () => <ParityBars />,
  "horizon-crossover": () => <HorizonCrossover />,
  "labor-vs-capital": () => <LaborVsCapital />,
  "solo-vs-retention": () => <SoloVsRetention />,
  "retention-ladder": () => <RetentionLadder />,
  "compact-transfer": () => <CompactTransfer />,
  "institutionalization-early": () => <Institutionalization late={false} />,
  "institutionalization-late": () => <Institutionalization late />,
  "permutation-null": () => <PermutationNull />,
  "code-reuse-graft": () => <CodeReuse />,
  "twin-day-100": () => <TwinDay100 />,
  "twin-overtake": () => <TwinOvertake />,
  "lights-out-state": () => <LightsOut />,
  "deadline-shapley": () => <DeadlineShapley />,
  "dark-execution-gap": () => <DarkExecution />,
  "ast-observability": () => <AstObservability />,
  "hidden-power": () => <HiddenPower />,
  "governance-cost": () => <GovernanceCost />,
  "secret-orders": () => <SecretOrders />,
};

export function DocumentaryVisual({ id }: { id: DocumentaryVisualId }) {
  return (
    <div class="film-visual" data-visual={id}>
      {VISUALS[id]()}
    </div>
  );
}
