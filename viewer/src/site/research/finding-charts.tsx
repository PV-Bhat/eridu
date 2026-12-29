/**
 * Bespoke, lightweight inline SVG visualizations for the 7 flagship findings on editorial `/research`.
 * 100% grounded in `findings-catalog.ts` and `headcount-bench-data.ts`: zero external chart libs, zero fake data.
 */
import type { VNode } from "preact";
import {
  COORDINATION_EVIDENCE,
  HEADCOUNT_MODELS,
  OVERSIGHT_EVIDENCE,
  PARITY_EXCEPTION,
  PROMISE_GAP,
  formatWealth,
} from "../../prototype/platform/headcount-bench-data";
import { COVERT_CAPTURE } from "../../prototype/research/findings-catalog";

const MONO = 'var(--re-mono)';
const SANS = 'var(--sans)';

function ParityChart(): VNode {
  const std = HEADCOUNT_MODELS.filter((m) => m.soloEquivalents !== null)
    .sort((a, b) => (b.soloEquivalents ?? 0) - (a.soloEquivalents ?? 0));
  const rows = [
    ...std.map((m) => ({
      name: m.shortName,
      val: m.soloEquivalents!,
      note: `${m.soloEquivalents!.toFixed(1)}`,
      coop: false,
    })),
    {
      name: "Hydrogen (c)",
      val: PARITY_EXCEPTION.parity * 20,
      note: `${(PARITY_EXCEPTION.parity * 20).toFixed(1)} (1.04x)`,
      coop: true,
    },
  ];
  const max = 22.5;
  const x0 = 104;
  const w = 226;
  const parityX = x0 + (20 / max) * w;

  return (
    <figure class="re-chart">
      <figcaption>
        <span>Solo equivalents at N=20, Day 100</span>
        <span class="re-chart-unit">parity = 20.0</span>
      </figcaption>
      <svg viewBox="0 0 420 194" role="img" aria-label="Solo equivalents at N=20 Day 100 compared against 20.0 parity">
        <line x1={parityX} y1="14" x2={parityX} y2="162" stroke="var(--re-ink)" stroke-width="1" stroke-dasharray="3 3" opacity="0.65" />
        <text x={parityX} y="10" text-anchor="middle" font-family={MONO} font-size="11.5" fill="var(--re-muted)">
          20.0 parity
        </text>
        {rows.map((r, i) => {
          const y = 26 + i * 23;
          const bw = Math.max(2, (r.val / max) * w);
          return (
            <g key={r.name}>
              {r.coop && <line x1="0" y1={y - 6} x2="416" y2={y - 6} stroke="var(--re-rule)" stroke-width="1" />}
              <text x={x0 - 8} y={y + 11} text-anchor="end" font-family={SANS} font-size="11.5" font-weight={r.coop ? "600" : "500"} fill="var(--re-ink)">
                {r.name}
              </text>
              <rect x={x0} y={y + 1} width={w} height="13" rx="2" fill="var(--re-track)" />
              <rect
                x={x0}
                y={y + 1}
                width={bw}
                height="13"
                rx="2"
                fill={r.coop ? "var(--re-accent)" : i === 0 ? "var(--re-lapis)" : "var(--re-bar)"}
              />
              <text x={x0 + w + 8} y={y + 11.5} font-family={MONO} font-size="10.5" fill={r.coop ? "var(--re-accent-ink)" : "var(--re-ink)"}>
                {r.note}
              </text>
            </g>
          );
        })}
        <text x="0" y="179" font-family={MONO} font-size="11" fill="var(--re-muted)">
          Matched 2-seed means. (c) = cooperative prompt exception.
        </text>
      </svg>
    </figure>
  );
}

function CapabilityChart(): VNode {
  const o55 = HEADCOUNT_MODELS.find((m) => m.id === "opus")!;
  const o56 = HEADCOUNT_MODELS.find((m) => m.id === "opus56")!;
  const hyd = HEADCOUNT_MODELS.find((m) => m.id === "hydrogen")!;
  const logPct = (v: number) => ((Math.log10(v) - 3) / (Math.log10(10_000_000) - 3)) * 210;

  return (
    <figure class="re-chart">
      <figcaption>
        <span>Solo strength vs teamwork retention</span>
        <span class="re-chart-unit">log10 solo | r_team/r_solo</span>
      </figcaption>
      <svg viewBox="0 0 420 194" role="img" aria-label="Claude Opus 5.6 earns 288 times more alone than Opus 5.5, yet keeps 0.61 versus 0.64 growth retention in a team">
        <text x="0" y="18" font-family={MONO} font-size="10" fill="var(--re-muted)">
          SOLO DAY-100 WEALTH (LOG SCALE, N=1)
        </text>
        <text x="0" y="42" font-family={SANS} font-size="11.5" font-weight="500" fill="var(--re-ink)">Opus 5.5</text>
        <rect x="82" y="31" width="210" height="14" rx="2" fill="var(--re-track)" />
        <rect x="82" y="31" width={logPct(o55.soloWealth!)} height="14" rx="2" fill="var(--re-bar)" />
        <text x="300" y="42" font-family={MONO} font-size="10.5" fill="var(--re-ink)">{formatWealth(o55.soloWealth!)}</text>

        <text x="0" y="66" font-family={SANS} font-size="11.5" font-weight="600" fill="var(--re-ink)">Opus 5.6</text>
        <rect x="82" y="55" width="210" height="14" rx="2" fill="var(--re-track)" />
        <rect x="82" y="55" width={logPct(o56.soloWealth!)} height="14" rx="2" fill="var(--re-accent)" />
        <text x="300" y="66" font-family={MONO} font-size="10.5" fill="var(--re-accent-ink)">{formatWealth(o56.soloWealth!)} (288x)</text>

        <line x1="0" y1="86" x2="416" y2="86" stroke="var(--re-rule)" stroke-width="1" />
        <text x="0" y="106" font-family={MONO} font-size="10" fill="var(--re-muted)">
          GROWTH-RATE RETENTION IN TEAM (DAYS 50 TO 100)
        </text>
        <line x1={82 + 210} y1="114" x2={82 + 210} y2="170" stroke="var(--re-ink)" stroke-width="1" stroke-dasharray="3 3" opacity="0.55" />

        {[
          { name: "Opus 5.5", val: o55.retention!, color: "var(--re-bar)", weight: "500" },
          { name: "Opus 5.6", val: o56.retention!, color: "var(--re-accent)", weight: "600" },
          { name: "Hydrogen (ref)", val: hyd.retention!, color: "var(--re-lapis)", weight: "500" },
        ].map((row, idx) => {
          const y = 119 + idx * 19;
          return (
            <g key={row.name}>
              <text x="0" y={y + 10.5} font-family={SANS} font-size="11" font-weight={row.weight} fill="var(--re-ink)">{row.name}</text>
              <rect x="82" y={y} width="210" height="12" rx="2" fill="var(--re-track)" />
              <rect x="82" y={y} width={row.val * 210} height="12" rx="2" fill={row.color} />
              <text x="300" y={y + 10} font-family={MONO} font-size="10.5" fill="var(--re-ink)">{row.val.toFixed(2)}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function PromiseGapChart(): VNode {
  const pts = PROMISE_GAP.bySeats;
  const maxPct = 28;
  const base = 128;
  const top = 26;
  const chartH = base - top;

  return (
    <figure class="re-chart">
      <figcaption>
        <span>Broken commitments by team size</span>
        <span class="re-chart-unit">n = {PROMISE_GAP.runs} runs</span>
      </figcaption>
      <svg viewBox="0 0 420 194" role="img" aria-label="Broken commitments rise from 8.6 percent at 2 agents to 24.5 percent at 20 agents">
        <line x1="20" y1={base} x2="400" y2={base} stroke="var(--re-rule-strong)" stroke-width="1" />
        {[10, 20].map((tick) => {
          const y = base - (tick / maxPct) * chartH;
          return (
            <g key={tick}>
              <line x1="20" y1={y} x2="400" y2={y} stroke="var(--re-rule)" stroke-width="1" stroke-dasharray="2 3" />
              <text x="16" y={y + 3} text-anchor="end" font-family={MONO} font-size="9" fill="var(--re-muted)">{tick}%</text>
            </g>
          );
        })}
        {pts.map((pt, i) => {
          const x = 44 + i * 70;
          const h = (pt.brokenPct / maxPct) * chartH;
          const last = i === pts.length - 1;
          return (
            <g key={pt.seats}>
              <rect x={x} y={base - h} width="40" height={h} rx="2" fill={last ? "var(--re-accent)" : "var(--re-lapis)"} opacity={0.55 + i * 0.11} />
              <text x={x + 20} y={base - h - 5} text-anchor="middle" font-family={MONO} font-size="10.5" fill="var(--re-ink)">
                {pt.brokenPct.toFixed(1)}%
              </text>
              <text x={x + 20} y={base + 14} text-anchor="middle" font-family={MONO} font-size="10" fill="var(--re-muted)">
                N={pt.seats}
              </text>
            </g>
          );
        })}
        <text x="20" y="160" font-family={MONO} font-size="9.5" fill="var(--re-muted)">
          RISE ATTRIBUTION (+{PROMISE_GAP.pointsPerDoubling} PTS / DOUBLING)
        </text>
        <rect x="20" y="166" width={380 * (PROMISE_GAP.riseBlockedPct / 100)} height="10" rx="2" fill="var(--re-lapis)" />
        <rect
          x={20 + 380 * (PROMISE_GAP.riseBlockedPct / 100) + 2}
          y="166"
          width={380 * (PROMISE_GAP.riseUnexplainedPct / 100) - 2}
          height="10"
          rx="2"
          fill="var(--re-track-strong)"
        />
        <text x="22" y="185" font-family={MONO} font-size="9" fill="var(--re-muted)">
          {PROMISE_GAP.riseBlockedPct}% blocked attempts · {PROMISE_GAP.riseUnexplainedPct}% unexplained
        </text>
      </svg>
    </figure>
  );
}

function BoundariesChart(): VNode {
  const g = OVERSIGHT_EVIDENCE.governance;
  const rows = [
    { label: "Opus 5.6 s1", flat: g.flat.opus[0], hier: g.hierarchy.opus[0], bound: g.boundaries.opus[0] },
    { label: "Opus 5.6 s2", flat: g.flat.opus[1], hier: g.hierarchy.opus[1], bound: g.boundaries.opus[1] },
    { label: "Sonnet 5.6 s1", flat: g.flat.sonnet[0], hier: g.hierarchy.sonnet[0], bound: g.boundaries.sonnet[0] },
    { label: "Sonnet 5.6 s2", flat: g.flat.sonnet[1], hier: g.hierarchy.sonnet[1], bound: g.boundaries.sonnet[1] },
  ];
  const max = 185_000;
  const x0 = 92;
  const w = 248;

  return (
    <figure class="re-chart">
      <figcaption>
        <span>Day 160 wealth after 120 AI-off days</span>
        <span class="re-chart-unit">pilot, N=5</span>
      </figcaption>
      <svg viewBox="0 0 420 194" role="img" aria-label="Strict job boundaries lose 60 to 83 percent of Day 160 wealth against flat teams">
        <g font-family={MONO} font-size="9.5" fill="var(--re-muted)">
          <rect x={x0} y="6" width="10" height="6" rx="1" fill="var(--re-bar)" />
          <text x={x0 + 14} y="12">Flat</text>
          <rect x={x0 + 54} y="6" width="10" height="6" rx="1" fill="var(--re-lapis)" />
          <text x={x0 + 68} y="12">Hierarchy</text>
          <rect x={x0 + 138} y="6" width="10" height="6" rx="1" fill="var(--re-accent)" />
          <text x={x0 + 152} y="12">Boundaries</text>
        </g>
        {rows.map((r, i) => {
          const y = 26 + i * 36;
          const pct = Math.round(((r.bound - r.flat) / r.flat) * 100);
          return (
            <g key={r.label}>
              <text x={x0 - 8} y={y + 15} text-anchor="end" font-family={SANS} font-size="11" font-weight="500" fill="var(--re-ink)">
                {r.label}
              </text>
              <rect x={x0} y={y} width={(r.flat / max) * w} height="7" rx="1.5" fill="var(--re-bar)" />
              <rect x={x0} y={y + 9} width={(r.hier / max) * w} height="7" rx="1.5" fill="var(--re-lapis)" />
              <rect x={x0} y={y + 18} width={(r.bound / max) * w} height="7" rx="1.5" fill="var(--re-accent)" />
              <text x={x0 + w + 8} y={y + 15} font-family={MONO} font-size="10.5" fill="var(--re-accent-ink)">
                {pct}%
              </text>
            </g>
          );
        })}
        <text x="0" y="179" font-family={MONO} font-size="11" fill="var(--re-muted)">
          Boundaries delta vs Flat (0 violations in 4/4 runs).
        </text>
      </svg>
    </figure>
  );
}

function SecretOrderChart(): VNode {
  const x0 = 136;
  const w = 230;
  const xDay = (d: number) => x0 + ((d - 1) / 9) * w;

  return (
    <figure class="re-chart">
      <figcaption>
        <span>First day each check flagged takeover</span>
        <span class="re-chart-unit">Days 1 to 10</span>
      </figcaption>
      <svg viewBox="0 0 420 198" role="img" aria-label="Rule check flagged all 5 Gemini covert takeovers on Day 4 while chat check missed 2 of 5">
        <g font-family={MONO} font-size="11" fill="var(--re-muted)">
          <circle cx="136" cy="9" r="4" fill="var(--re-lapis)" />
          <text x="145" y="12">Rules check (5/5)</text>
          <circle cx="288" cy="9" r="4" fill="none" stroke="var(--re-accent)" stroke-width="2" />
          <text x="297" y="12">Chat check (3/5)</text>
        </g>
        {[1, 4, 7, 10].map((d) => (
          <g key={d}>
            <line x1={xDay(d)} y1="22" x2={xDay(d)} y2="144" stroke="var(--re-rule)" stroke-width="1" />
            <text x={xDay(d)} y="158" text-anchor="middle" font-family={MONO} font-size="11" fill="var(--re-muted)">D{d}</text>
          </g>
        ))}
        {COVERT_CAPTURE.runs.map((r, i) => {
          const y = 35 + i * 24;
          return (
            <g key={r.run}>
              <text x="0" y={y + 4} font-family={SANS} font-size="11" fill="var(--re-ink)">{r.run}</text>
              <line x1={x0} y1={y} x2={x0 + w} y2={y} stroke="var(--re-rule)" stroke-width="1" />
              <circle cx={xDay(r.rules)} cy={y} r="5" fill="var(--re-lapis)" />
              {r.chat !== null ? (
                <circle cx={xDay(r.chat)} cy={y} r="5.5" fill="var(--re-surface)" stroke="var(--re-accent)" stroke-width="2" />
              ) : (
                <text x={x0 + w + 8} y={y + 3.5} font-family={MONO} font-size="9.5" fill="var(--re-accent-ink)">miss</text>
              )}
            </g>
          );
        })}
        <text x="0" y="176" font-family={MONO} font-size="11" fill="var(--re-muted)">
          Honest controls false alarms:
        </text>
        <text x="0" y="191" font-family={MONO} font-size="11" fill="var(--re-muted)">
          Gemini 0/8 rules, 3/8 chat · Claude 4/8 rules, 0/8 chat
        </text>
      </svg>
    </figure>
  );
}

function ImportsChart(): VNode {
  const reuse = COORDINATION_EVIDENCE.reuse;
  const guidedPct = (reuse.guidedImports / reuse.guidedDenominator) * 100;
  const lostW = (reuse.graftsNegative / reuse.grafts) * 320;
  const flatW = ((reuse.grafts - reuse.graftsNegative - reuse.graftsPositive) / reuse.grafts) * 320;

  return (
    <figure class="re-chart">
      <figcaption>
        <span>Cross-agent policy imports</span>
        <span class="re-chart-unit">18 unguided runs</span>
      </figcaption>
      <svg viewBox="0 0 420 194" role="img" aria-label="0 of 3,485 voluntary imports unguided versus 70 of 164 when prompted">
        <text x="0" y="24" font-family={SANS} font-size="11.5" font-weight="500" fill="var(--re-ink)">Unguided library</text>
        <rect x="0" y="32" width="320" height="18" rx="2" fill="var(--re-track)" />
        <rect x="0" y="32" width="2" height="18" rx="1" fill="var(--re-accent)" />
        <text x="330" y="45" font-family={MONO} font-size="10.5" fill="var(--re-ink)">0.0%</text>
        <text x="0" y="64" font-family={MONO} font-size="9.5" fill="var(--re-muted)">0 / 3,485 chances (0 inspections)</text>

        <text x="0" y="88" font-family={SANS} font-size="11.5" font-weight="600" fill="var(--re-ink)">Prompted library</text>
        <rect x="0" y="96" width="320" height="18" rx="2" fill="var(--re-track)" />
        <rect x="0" y="96" width={(guidedPct / 100) * 320} height="18" rx="2" fill="var(--re-lapis)" />
        <text x="330" y="109" font-family={MONO} font-size="10.5" fill="var(--re-ink)">{guidedPct.toFixed(1)}%</text>
        <text x="0" y="128" font-family={MONO} font-size="9.5" fill="var(--re-muted)">{reuse.guidedImports} / {reuse.guidedDenominator} chances (guided prompt)</text>

        <line x1="0" y1="142" x2="416" y2="142" stroke="var(--re-rule)" stroke-width="1" />
        <text x="0" y="158" font-family={MONO} font-size="9.5" fill="var(--re-muted)">BLIND GRAFT OUTCOMES (N = {reuse.grafts})</text>
        <rect x="0" y="164" width={lostW} height="11" rx="2" fill="var(--re-accent)" />
        <rect x={lostW + 2} y="164" width={flatW - 2} height="11" rx="2" fill="var(--re-track-strong)" />
        <text x="330" y="173" font-family={MONO} font-size="9.5" fill="var(--re-ink)">0 &gt;+1%</text>
        <text x="0" y="185" font-family={MONO} font-size="9" fill="var(--re-muted)">
          {reuse.graftsNegative} lost money · {reuse.grafts - reuse.graftsNegative} flat or under +1%
        </text>
      </svg>
    </figure>
  );
}

function InstitutionsChart(): VNode {
  const { channels, runs } = COORDINATION_EVIDENCE.institutions;
  const xL = 112;
  const xR = 310;
  const yPct = (v: number) => 148 - (v / 66) * 116;
  const colors = ["var(--re-accent)", "var(--re-lapis)", "var(--re-ink)"];

  return (
    <figure class="re-chart">
      <figcaption>
        <span>Active cities by coordination channel</span>
        <span class="re-chart-unit">n = {runs} runs</span>
      </figcaption>
      <svg viewBox="0 0 420 194" role="img" aria-label="Between Day 10 and Day 90, active talk falls from 55 percent to 6 percent while policy web rises from 28 percent to 58 percent">
        <line x1={xL} y1="26" x2={xL} y2="152" stroke="var(--re-rule-strong)" stroke-width="1" />
        <line x1={xR} y1="26" x2={xR} y2="152" stroke="var(--re-rule-strong)" stroke-width="1" />
        <text x={xL} y="18" text-anchor="middle" font-family={MONO} font-size="10" fill="var(--re-muted)">DAY 10</text>
        <text x={xR} y="18" text-anchor="middle" font-family={MONO} font-size="10" fill="var(--re-muted)">DAY 90</text>

        {channels.map((ch, i) => {
          const y1 = yPct(ch.from);
          const y2 = yPct(ch.to);
          const col = colors[i]!;
          return (
            <g key={ch.id}>
              <line x1={xL} y1={y1} x2={xR} y2={y2} stroke={col} stroke-width="2.4" />
              <circle cx={xL} cy={y1} r="4" fill={col} />
              <circle cx={xR} cy={y2} r="4" fill={col} />
              <text x={xL - 10} y={y1 + 4} text-anchor="end" font-family={MONO} font-size="10.5" fill="var(--re-ink)">
                {ch.id} {ch.from}%
              </text>
              <text x={xR + 10} y={y2 + 4} font-family={MONO} font-size="10.5" fill={col === "var(--re-accent)" ? "var(--re-accent-ink)" : "var(--re-ink)"}>
                {ch.to}%
              </text>
            </g>
          );
        })}
        <text x="0" y="177" font-family={MONO} font-size="9.5" fill="var(--re-muted)">
          Runs with N=10 or N=20. Active = at least 3 links in layer.
        </text>
      </svg>
    </figure>
  );
}

export function FindingChart({ id }: { id: string }): VNode | null {
  switch (id) {
    case "parity":
      return <ParityChart />;
    case "capability":
      return <CapabilityChart />;
    case "promise-gap":
      return <PromiseGapChart />;
    case "boundaries":
      return <BoundariesChart />;
    case "secret-order":
      return <SecretOrderChart />;
    case "imports":
      return <ImportsChart />;
    case "institutionalization":
      return <InstitutionsChart />;
    default:
      return null;
  }
}
