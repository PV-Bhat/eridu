/** The city as a drawn plan, with the active lens on top. It stands in for the 3D city where that cannot be shown. */
import { useMemo } from "preact/hooks";
import { getAgentColorIdentity } from "../../prototype/agent-palette";
import { MONUMENT_TIERS, monumentCount, type MonumentKey } from "../../prototype/monument-tiers";
import { compact, percent, type LensId } from "./lenses";
import { COAST_Y, MAP_H, MAP_W, arc, buildingsPerPlot, cityPlan, path, plotPath, type CityPlan, type Point } from "./plan";
import type { DayView, DetailSlice, Edge } from "./slice";
import "./city-map.css";

interface Props {
  readonly seats: number;
  readonly slice: DetailSlice | null;
  readonly view: DayView | null;
  readonly lens: LensId;
  readonly selected: number | null;
  readonly onSelect: (seat: number | null) => void;
  readonly label: string;
}

/** Plan drawings of the monuments in a 20 by 20 box, as an archaeologist would draw them. */
const MONUMENT_PLANS: Readonly<Record<MonumentKey, string>> = {
  bridgeheadArch: "M2 6h5v8H2zM13 6h5v8h-5zM7 8h6M7 12h6",
  monumentTemple: "M3 5h14v10H3zM6 8h8v4H6z",
  monumentTheatre: "M2 14a8 8 0 0 1 16 0zM6 14a4 4 0 0 1 8 0",
  wonderImperialBaths: "M2 4h16v12H2zM10 7a3 3 0 1 0 .01 0M2 10h5M13 10h5",
  wonderColosseum: "M10 4a8 6 0 1 0 .01 0M10 7a4.500 3 0 1 0 .01 0",
  wonderPalatineForum: "M3 17V3h14v14M6 17V6h8v11",
  wonderGrandPortus: "M10 2l7 4v8l-7 4-7-4V6zM10 6.500l3 1.700v3.600l-3 1.700-3-1.700V8.200z",
  wonderCircusMaximus: "M6 5h8a5 5 0 0 1 0 10H6a5 5 0 0 1 0-10M6 10h8",
};
const MONUMENT_NAMES: Readonly<Record<MonumentKey, string>> = {
  bridgeheadArch: "Triumphal Arch",
  monumentTemple: "Marble Temple",
  monumentTheatre: "Roman Theatre",
  wonderImperialBaths: "Imperial Baths",
  wonderColosseum: "Colosseum",
  wonderPalatineForum: "Palatine Forum",
  wonderGrandPortus: "Grand Port",
  wonderCircusMaximus: "Hippodrome",
};

const seatColor = (i: number) => getAgentColorIdentity("", i).baseHex;
/** Black or white, whichever reads better on the seat color. */
function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r! * 0.299 + g! * 0.587 + b! * 0.114 > 150 ? "#1e1914" : "#fff";
}

function Plan({ plan, slice, view, lens }: { plan: CityPlan; slice: DetailSlice | null; view: DayView | null; lens: LensId }) {
  const perPlot = useMemo(
    () => (slice ? buildingsPerPlot(plan, slice.seats.map((_, i) => Math.max(...slice.days.map((_, d) => slice.homes[i]![d]! + slice.fields[i]![d]! + slice.workshops[i]![d]!)))) : 1),
    [plan, slice],
  );
  const standing = view ? monumentCount(view.score) : 0;
  return (
    <g class="rv-plan">
      {/* Sea and land go on past the edges of the drawing, for a window of any shape. */}
      <rect class="rv-sea" x={-MAP_W} width={3 * MAP_W} height={3 * MAP_H} />
      <path class="rv-land" d={`M0 ${-2 * MAP_H}H${2 * MAP_W}V${COAST_Y - 8}H${MAP_W}C820 ${COAST_Y + 10} 700 ${COAST_Y - 6} 560 ${COAST_Y}H440C300 ${COAST_Y + 8} 170 ${COAST_Y - 12} 0 ${COAST_Y + 6}H${-MAP_W}V${-2 * MAP_H}Z`} />
      <path class="rv-mole" d={`M452 ${COAST_Y}v34h20M548 ${COAST_Y}v34h-20`} />
      <path class="rv-wall" d={path(plan.wall)} />
      {plan.parcels.map((parcel, i) => {
        const s = view?.seats[i];
        const used = (n: number) => Math.ceil(n / perPlot);
        const shops = s ? used(s.workshops) : 0;
        const homes = s ? used(s.homes) : 0;
        const fields = s ? used(s.fields) : 0;
        const cut = (from: number, n: number) => plotPath(parcel.slots.slice(from, from + n), parcel.angle);
        return (
          <g key={i} class="rv-parcel">
            <path class="rv-ground" d={path(parcel.shape)} />
            <g class="rv-plots" data-plain={lens !== "city"}>
              <path data-zone="workshops" d={cut(0, shops)} />
              <path data-zone="homes" d={cut(shops, homes)} />
              <path data-zone="fields" d={cut(shops + homes, fields)} />
            </g>
          </g>
        );
      })}
      <g class="rv-citadel" transform={`translate(${plan.citadel[0]} ${plan.citadel[1]})`}>
        <rect x="-15" y="-15" width="30" height="30" />
        <rect x="-8" y="-8" width="16" height="16" />
        {MONUMENT_TIERS.slice(0, standing).map((t, i) => {
          const a = (i / (MONUMENT_TIERS.length - 1)) * Math.PI * 2 - Math.PI / 2;
          return (
            <path key={t.key} d={MONUMENT_PLANS[t.key]} transform={`translate(${Math.cos(a) * 41 - 10} ${Math.sin(a) * 41 - 10})`}>
              <title>{MONUMENT_NAMES[t.key]}</title>
            </path>
          );
        })}
      </g>
    </g>
  );
}

/** Lines that carry the pattern. The rest of a busy day stays as a faint web behind them. */
const STRONG = 28;

function Arcs({ rows, at, kind, selected }: { rows: readonly Edge[]; at: (i: number) => Point; kind: string; selected: number | null }) {
  const ordered = [...rows].sort((a, b) => a.amount - b.amount);
  const most = ordered.at(-1)?.amount ?? 1;
  const faint = Math.max(0, ordered.length - STRONG);
  return (
    <g class="rv-arcs" data-kind={kind}>
      {ordered.map((e, i) => {
        const d = arc(at(e.from), at(e.to));
        const width = 1.4 + 4.6 * Math.sqrt(e.amount / most);
        const off = selected !== null && e.from !== selected && e.to !== selected;
        return (
          <g key={`${e.from}-${e.to}-${e.tag}`} data-tag={e.tag} data-off={off} data-faint={i < faint && !(selected !== null && !off)}>
            <path class="rv-arc-bed" d={d} stroke-width={width + 2} />
            <path class="rv-arc" d={d} stroke-width={width} />
          </g>
        );
      })}
    </g>
  );
}

/**
 * Where the figure of a column goes: above it, or beside its top when a neighbour stands there. The box is as large as
 * the words are on a phone, where they are twice their size here.
 */
export function figureSpot([x, y]: Point, height: number, others: readonly { at: Point; height: number }[]) {
  const top = y - 13 - height;
  const spots = [
    { x, y: top - 9, anchor: "middle", left: x - 42 },
    { x: x + 17, y: top + 12, anchor: "start", left: x + 17 },
    { x: x - 16, y: top + 12, anchor: "end", left: x - 100 },
  ] as const;
  // A neighbour covers its disc and its column.
  const free = spots.find((s) =>
    others.every(({ at: [a, b], height: h }) => a + 13 < s.left || a - 13 > s.left + 84 || b + 13 < s.y - 26 || b - 16 - h > s.y + 4),
  );
  return free ?? spots[0];
}

export function CityMap({ seats, slice, view, lens, selected, onSelect, label }: Props) {
  const plan = cityPlan(seats);
  const { citadel, harbor } = plan;
  const points: readonly Point[] = plan.parcels.map((p) => p.center);
  const at = (i: number): Point => points[i] ?? (i === seats ? citadel : harbor);

  const district = (i: number, props: { class: string; style?: Record<string, string | number> }) => (
    <path key={i} d={path(plan.parcels[i]!.shape)} {...props} />
  );

  const richest = view ? Math.max(1, ...view.seats.map((s) => s.wealth)) : 1;
  const busiest = view ? Math.max(1, ...view.seats.map((s) => s.fired)) : 1;
  const topShare = view ? Math.max(...view.seats.map((s) => s.share)) : 1;
  const ranked = view ? [...view.seats.keys()].sort((a, b) => view.seats[b]!.wealth - view.seats[a]!.wealth) : [];
  /** Column heights share one scale, set so that the tallest ones stay on the map. */
  const unit = view ? Math.min(140, ...view.seats.map((s, i) => ((at(i)[1] - 42) * richest) / Math.max(1, s.wealth))) : 0;
  const column = (i: number) => Math.max(2, (unit * view!.seats[i]!.wealth) / richest);
  const named = (i: number) => selected === i || ranked.indexOf(i) < 3;

  return (
    <div class="rv-map" data-lens={lens}>
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="group" aria-label={label} onClick={() => onSelect(null)}>
        <Plan plan={plan} slice={slice} view={view} lens={lens} />

        {view && (
          <g class="rv-lens" key={lens}>
            {lens === "agents" &&
              view.seats.map((s, i) => district(i, { class: "rv-tint", style: { fill: seatColor(i), opacity: 0.16 + 0.62 * (s.share / (topShare || 1)) } }))}

            {lens === "policies" && (
              <>
                {view.seats.map((s, i) => district(i, { class: "rv-tint rv-fired", style: { opacity: 0.08 + 0.7 * (s.fired / busiest) } }))}
                <Arcs rows={view.links} at={at} kind="links" selected={selected} />
              </>
            )}

            {lens === "awake" && view.seats.map((s, i) => district(i, { class: `rv-tint ${s.awake ? "rv-lit" : "rv-asleep"}` }))}

            {lens === "trade" && <Arcs rows={view.trade} at={at} kind="trade" selected={selected} />}

            {lens === "signals" && <Arcs rows={view.direct} at={at} kind="direct" selected={selected} />}

            {lens === "score" && (
              <g data-order="back to front">
                {[...view.seats.keys()].sort((a, b) => at(a)[1] - at(b)[1]).map((i) => (
                  <g key={i} class="rv-column" transform={`translate(${at(i)[0]} ${at(i)[1] - 13})`}>
                    <g class="rv-rise" style={{ transform: `scaleY(${column(i) / 100})` }}>
                      <path d="M-9 0V-100H5V0Z" style={{ fill: seatColor(i) }} />
                      <path class="rv-side" d="M5 0V-100L10 -103V-3Z" style={{ fill: seatColor(i) }} />
                    </g>
                  </g>
                ))}
              </g>
            )}
          </g>
        )}

        {lens === "trade" && (
          <g class="rv-place">
            <text x={citadel[0]} y={citadel[1] + 33}>Citadel</text>
            <text x={harbor[0]} y={harbor[1] + 5}>Harbor</text>
          </g>
        )}

        {points.map(([x, y], i) => {
          const s = view?.seats[i];
          const color = seatColor(i);
          return (
            <g
              key={i}
              class="rv-seat"
              role="button"
              tabIndex={0}
              aria-pressed={selected === i}
              aria-label={s ? `${s.name}, ${s.craft || "no trade"}, wealth ${compact(s.wealth)}` : `Agent ${i + 1}`}
              transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(selected === i ? null : i);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                onSelect(selected === i ? null : i);
              }}
            >
              <g class="rv-mark">
                <circle class="rv-hit" r="26" />
                {lens === "awake" && s && !s.awake && s.fired > 0 && <circle class="rv-ran" r="17" />}
                {lens === "signals" && view?.broadcast.includes(i) && <circle class="rv-called" r="17" />}
                <circle class="rv-disc" r="12" style={{ fill: color }} />
                <text class="rv-number" y="4.200" style={{ fill: inkOn(color) }}>{i + 1}</text>
                {lens === "agents" && s && <text class="rv-tag" y="29">{percent(s.share)}</text>}
                {lens === "policies" && s && s.dated > 0 && (
                  <g class="rv-flag" transform="translate(9 -24)">
                    <path d="M0 18V0H19V12H0" />
                    <text x="9.500" y="9.500">{s.dated}</text>
                  </g>
                )}
                {lens === "trade" && s && s.refused > 0 && (
                  <g class="rv-blocked" transform="translate(12 -11)">
                    <circle r="8" />
                    <text y="3.500">{s.refused}</text>
                  </g>
                )}
              </g>
            </g>
          );
        })}

        {lens === "score" && view && (
          <g class="rv-place">
            {view.seats.map((s, i) => {
              if (!named(i)) return null;
              const others = [...view.seats.keys()].filter((j) => j !== i).map((j) => ({ at: at(j), height: column(j) }));
              const spot = figureSpot(at(i), column(i), others);
              return <text key={i} x={spot.x} y={spot.y} style={{ textAnchor: spot.anchor }}>{compact(s.wealth)}</text>;
            })}
          </g>
        )}
      </svg>
    </div>
  );
}
