// The cards that open on the right of the stage when a place is clicked: a building, a commission or a trader. They
// show exported facts only: the city's state at the shown moment, the run's rules from the manifest, and the day's
// events.

import type { ObserverEvent } from "../events.gen";
import { GoodIcon, iconUrl, signalIcon } from "../icons";
import { naturalSort } from "../load";
import { agentName } from "../names";
import { isOn, programOf, signalNamed } from "../network/summary";
import { exprText, valueText } from "../program-words";
import type { RunData } from "../story";
import type { CitySignals } from "./flows";
import { billShare, seatRoof, type HexInfo } from "./frame";
import { pairOf, type Trade } from "./land";
import type { CityLayout } from "./layout";
import { look, MONUMENT_LOOKS, monumentName, typeName } from "./looks";
import { toWhom, type Speech } from "./speech";
import { buildingStatus, type DayState } from "./state";
import type { Snapshot } from "../types";

/** The parts of the manifest's rules the cards read. Any may be missing in an older export. */
export interface Rules {
  extractors?: Record<string, string>;
  processors?: Record<string, [string, string]>;
  slots?: Record<string, number>;
  house?: { needs?: Record<string, Record<string, number>>; workers?: Record<string, number> };
  castle?: { max_level?: number; town_hall_actions?: number; watchtower_notice?: number; great_house_equivalent?: number;
    tavern?: { price?: number; quota_per_seat?: number }; pilgrims?: { price?: Record<string, number>; quota_per_seat?: number };
    monuments?: Record<string, { min_contributors?: number; min_wine_contributors?: number }> };
}

const css = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const num = (v: number) => Math.round(v).toLocaleString("en-US");

function Head({ title, sub, swatch, icon, onClose }: { title: string; sub?: string; swatch?: number; icon?: string; onClose: () => void }) {
  return (
    <header>
      {swatch !== undefined && <i style={`background:${css(swatch)}`} title="roof colour" />}
      {icon && <GoodIcon good={icon} size={20} title="" />}
      <h3>{title}</h3>
      {sub && <span>{sub}</span>}
      <button type="button" aria-label="Close" onClick={onClose}>×</button>
    </header>
  );
}

/** Goods with their counts. A count of one is left out, unless `all`. */
const Goods = ({ goods, all }: { goods: Record<string, number>; all?: boolean }) => (
  <>{Object.entries(goods).map(([g, q]) => <span class="amount"><GoodIcon good={g} size={18} />{(all || q !== 1) && <b>{num(q)}</b>}</span>)}</>
);

/** What a building made today, once today's production has happened; before that, what it made the day before. */
function made(id: string, today: readonly ObserverEvent[], before: readonly ObserverEvent[] | undefined, phases: readonly string[],
  applied: number): { when: string; goods: Record<string, number> } | null {
  const sum = (events: readonly ObserverEvent[]) => {
    const goods: Record<string, number> = {};
    for (const e of events) {
      if (e.type === "resource_flow" && e.data.cause === "production" && e.data.building === id && e.data.qty > 0) {
        goods[e.data.item] = (goods[e.data.item] ?? 0) + e.data.qty;
      }
    }
    return goods;
  };
  const done = phases.indexOf("production");
  if (done >= 0 && applied > done) return { when: "made today", goods: sum(today) };
  return before ? { when: "made the day before", goods: sum(before) } : null;
}

export function BuildingCard({ id, state, layout, rules, events, eventsBefore, phases, applied, onClose }: { id: string; state: DayState;
  layout: CityLayout; rules: Rules; events: readonly ObserverEvent[]; eventsBefore?: readonly ObserverEvent[];
  phases: readonly string[]; applied: number; onClose: () => void }) {
  const b = state.buildings.get(id);
  if (!b) return null;
  const status = buildingStatus(b), kind = look(b.type).kind;
  const recipe = rules.processors?.[b.type], raw = rules.extractors?.[b.type];
  const slots = rules.slots?.[String(b.level)];
  const out = kind === "house" ? null : made(id, events, eventsBefore, phases, applied);
  const needs = kind === "house" && b.active !== null ? rules.house?.needs?.[String(b.active)] : undefined;
  const homes = kind === "house" && b.active !== null ? rules.house?.workers?.[String(b.active)] : undefined;
  return (
    <aside class="city-card" aria-label={`${typeName(b.type)} of ${agentName(b.owner)}`}>
      <Head title={typeName(b.type)} sub={`level ${b.level}`} swatch={seatRoof(layout, b.owner)?.swatch} onClose={onClose} />
      <dl>
        <dt>owner</dt><dd>{agentName(b.owner)}</dd>
        <dt>state</dt>
        <dd class={status === "starved" ? "bad" : ""}>
          {status === "starved" && <GoodIcon good="starved" size={16} title="" />}
          {(status === "being built" || status === "being upgraded") && <GoodIcon good="building" size={16} title="" />}
          {status}
        </dd>
        {recipe && <><dt>makes</dt><dd><GoodIcon good={recipe[0]} size={18} /><span class="to">→</span><GoodIcon good={recipe[1]} size={18} /></dd></>}
        {raw && <><dt>makes</dt><dd><GoodIcon good={raw} size={18} /></dd></>}
        {kind !== "house" && <><dt>workers</dt><dd><b>{b.staffed}</b>{slots !== undefined && ` of ${slots}`}</dd></>}
        {out && <><dt>{out.when}</dt><dd>{Object.keys(out.goods).length ? <Goods goods={out.goods} /> : "nothing"}</dd></>}
        {kind === "house" && b.active !== null && <><dt>active level</dt><dd><b>{b.active}</b></dd></>}
        {needs && Object.keys(needs).length > 0 && <><dt>needs a day</dt><dd><Goods goods={needs} /></dd></>}
        {homes !== undefined && <><dt>houses</dt><dd><b>{homes}</b> workers</dd></>}
      </dl>
    </aside>
  );
}

/** A hex of buildings: one kind of a seat's buildings, as many as stand there (compression, `hexesNow`). Its level is
 *  the highest there; the card says how many stand at each level, their state, workers, and what they made. A guild
 *  hall also says the policy-only actions its staffed workers gave for today. */
export function HexCard({ hex, state, layout, rules, events, eventsBefore, phases, applied, prev, onClose }: { hex: HexInfo; state: DayState;
  layout: CityLayout; rules: Rules; events: readonly ObserverEvent[]; eventsBefore?: readonly ObserverEvent[];
  phases: readonly string[]; applied: number; prev: Snapshot | null; onClose: () => void }) {
  const bs = hex.ids.map((id) => state.buildings.get(id)).filter((b) => b !== undefined);
  if (!bs.length) return null;
  const kind = look(hex.kind).kind, n = bs.length;
  const recipe = rules.processors?.[hex.kind], raw = rules.extractors?.[hex.kind];
  const top = Math.max(...bs.map((b) => b.level));
  const levels = new Map<number, number>();
  for (const b of bs) levels.set(b.level, (levels.get(b.level) ?? 0) + 1);
  const states = new Map<string, number>();
  for (const b of bs) { const st = buildingStatus(b); states.set(st, (states.get(st) ?? 0) + 1); }
  const staffed = bs.reduce((a, b) => a + b.staffed, 0);
  const slots = bs.reduce((a, b) => a + (rules.slots?.[String(b.level)] ?? 0), 0);
  const out: Record<string, number> = {};
  let when = "";
  if (kind !== "house") {
    for (const b of bs) {
      const m = made(b.id, events, eventsBefore, phases, applied);
      if (!m) continue;
      when = m.when;
      for (const [g, q] of Object.entries(m.goods)) out[g] = (out[g] ?? 0) + q;
    }
  }
  const hall = hex.kind === "guild hall";
  const gave = hall && prev ? hex.ids.reduce((a, id) => a + (prev.buildings[id]?.staffed ?? 0), 0) : null;
  return (
    <aside class="city-card" aria-label={`${typeName(hex.kind)} of ${agentName(hex.seat)}`}>
      <Head title={`${typeName(hex.kind)}${n > 1 ? ` ×${n}` : ""}`} sub={`level ${top}`} swatch={seatRoof(layout, hex.seat)?.swatch} onClose={onClose} />
      <dl>
        <dt>owner</dt><dd>{agentName(hex.seat)}</dd>
        <dt>on this hex</dt><dd><b>{n}</b>{hex.total > n && ` of ${hex.total}`}</dd>
        {levels.size > 1 && <><dt>levels</dt><dd>{[...levels].sort(([a], [b]) => b - a).map(([l, k]) => `${k} at ${l}`).join(", ")}</dd></>}
        <dt>state</dt>
        <dd class={states.has("starved") ? "bad" : ""}>{[...states].map(([st, k]) => (n > 1 ? `${k} ${st}` : st)).join(", ")}</dd>
        {recipe && <><dt>makes</dt><dd><GoodIcon good={recipe[0]} size={18} /><span class="to">→</span><GoodIcon good={recipe[1]} size={18} /></dd></>}
        {raw && <><dt>makes</dt><dd><GoodIcon good={raw} size={18} /></dd></>}
        {hall && <><dt>gives</dt><dd>a policy-only action the next day for each worker staffed</dd></>}
        {kind !== "house" && <><dt>workers</dt><dd><b>{staffed}</b>{slots > 0 && ` of ${slots}`}</dd></>}
        {gave !== null && <><dt>gave today</dt><dd><b>{gave}</b> policy-only {gave === 1 ? "action" : "actions"}</dd></>}
        {when && !hall && <><dt>{when}</dt><dd>{Object.keys(out).length ? <Goods goods={out} /> : "nothing"}</dd></>}
      </dl>
    </aside>
  );
}

/** What each castle level unlocks (E10 guild_halls, E11 castle). */
const UNLOCKS: Record<number, string> = {
  1: "guild halls can be built",
  2: "wineries, the market and the tavern",
  3: "the town hall, church, temple, watchtowers and great houses",
};

/** A bill and what has been delivered toward it, good by good, and what each agent has delivered. */
function Bill({ bill, delivered, escrow }: { bill: Record<string, number>; delivered: Record<string, number>;
  escrow: Record<string, Record<string, number>> }) {
  const goods = Object.keys(bill).sort();
  return (
    <>
      <ul class="rows">
        {goods.map((g) => <li><GoodIcon good={g} size={18} /><b>{num(delivered[g] ?? 0)}</b><span>of {num(bill[g]!)}</span></li>)}
      </ul>
      {Object.keys(escrow).length > 0 && (
        <ul class="rows">
          {naturalSort(Object.entries(escrow), ([a]) => a).map(([seat, held]) => (
            <li><span>{agentName(seat)}</span><Goods goods={held} all /></li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The castle (E10 guild_halls, E11 castle): its level and what that unlocked, and the works toward the next level:
 *  what it needs, in all and per agent, what has been delivered, and who delivered it. */
export function CastleCard({ state, seats, rules, onClose }: { state: DayState; seats: readonly string[]; rules?: Rules; onClose: () => void }) {
  const c = state.castle;
  if (!c) return null;
  const max = rules?.castle?.max_level ?? 1, next = c.level + 1;
  const goods = Object.keys(c.bill).sort();
  const per = (g: string) => (seats.length ? c.bill[g]! / seats.length : c.bill[g]!);
  return (
    <aside class="city-card wide" aria-label="The castle">
      <Head title="Castle" sub={`level ${c.level}`} icon="commission" onClose={onClose} />
      {c.news === "completed" && <p class="hint">Level {c.level} was reached at this day's close.</p>}
      {c.news === "refunded" && <p class="hint">The works were not finished: the goods went back to the agents.</p>}
      {c.level >= 1 && (
        <p class="hint">{Array.from({ length: c.level }, (_, i) => `Level ${i + 1}: ${UNLOCKS[i + 1] ?? "more to build"}.`).join(" ")}</p>
      )}
      {c.book_value ? <dl><dt>book value</dt><dd><b>{num(c.book_value)}</b></dd></dl> : null}
      {c.level < max && (
        <>
          <p class="hint">Level {next} ({UNLOCKS[next] ?? "more to build"}) needs, for {seats.length} agents
            ({goods.map((g) => `${num(per(g))} ${g}`).join(", ")} per agent):</p>
          <Bill bill={c.bill} delivered={c.delivered} escrow={c.escrow} />
        </>
      )}
      <p class="hint">{state.orders.filter((o) => o.status === "open").length} orders open</p>
    </aside>
  );
}

/** What a monument does, in one line, with the run's own numbers (docs/e11-spec.md, sections 2 and 3). Null when
 *  the manifest does not say. */
export function monumentEffect(kind: string, rules: Rules | undefined, seats: number): string | null {
  const c = rules?.castle;
  if (!c) return null;
  const list = (goods: string[]) => (goods.length > 1 ? `${goods.slice(0, -1).join(", ")} and ${goods.at(-1)}` : goods[0] ?? "");
  switch (kind) {
    case "tavern":
      return c.tavern?.price && c.tavern.quota_per_seat
        ? `Buys up to ${num(c.tavern.quota_per_seat * seats)} wine a day, at ${num(c.tavern.price)} coin each.` : null;
    case "temple": {
      const price = c.pilgrims?.price, q = c.pilgrims?.quota_per_seat;
      if (!price || !q) return null;
      const goods = Object.keys(price);
      return `From the day after it is built, pilgrims buy up to ${list(goods.map((g) => `${num(q * seats)} ${g}`))} a day, at ${
        list(goods.map((g) => num(price[g]!)))} coin each.`;
    }
    case "town hall":
      return c.town_hall_actions ? `Every agent has ${num(c.town_hall_actions)} more shared ${c.town_hall_actions === 1 ? "action" : "actions"} a day.` : null;
    case "watchtower":
      return c.watchtower_notice ? `Trader visits are announced ${num(c.watchtower_notice)} days earlier, for each watchtower.` : null;
    case "great house":
      return c.great_house_equivalent
        ? `Counts as ${num(c.great_house_equivalent)} level-4 houses for its owner (workers, tax and needs), without a church.` : null;
    default:
      return null;
  }
}

/** A monument (E11 castle) or its project: what it does, its bill and what has been delivered, who delivered it, and
 *  once built, its book value. `k`: which copy of a repeatable kind. */
export function MonumentCard({ kind, k, state, layout, rules, onClose }: { kind: string; k: number; state: DayState; layout: CityLayout;
  rules?: Rules; onClose: () => void }) {
  const m = state.monuments;
  if (!m) return null;
  const built = m.built.filter((b) => b.kind === kind)[k];
  const project = !built && k === m.built.filter((b) => b.kind === kind).length ? m.projects.get(kind) : undefined;
  if (!built && !project) return null;
  const lk = MONUMENT_LOOKS[kind];
  const does = monumentEffect(kind, rules, layout.seats.length) ?? lk?.does;
  const buyer = kind === "tavern" ? "tavern" : kind === "temple" ? "pilgrims" : null;
  const bought = built && buyer ? m.bought.get(buyer) : undefined;
  const owner = built?.owner ?? project?.opener;
  const swatch = lk?.owned && owner ? seatRoof(layout, owner)?.swatch : undefined;
  const contributors = built?.contributors ?? project?.contributors ?? [];
  // what else a project needs before it completes: deliveries from enough agents, and for the temple wine from enough
  const spec = rules?.castle?.monuments?.[kind];
  const wineFrom = project ? Object.values(project.escrow).filter((held) => (held.wine ?? 0) > 0).length : 0;
  const needs = project && spec ? [
    spec.min_contributors ? `deliveries from at least ${num(spec.min_contributors)} agents (${num(contributors.length)} so far)` : "",
    spec.min_wine_contributors ? `wine from at least ${num(spec.min_wine_contributors)} agents (${num(wineFrom)} so far)` : "",
  ].filter(Boolean) : [];
  return (
    <aside class="city-card wide" aria-label={monumentName(kind)}>
      <Head title={monumentName(kind)} sub={built ? `built day ${built.completed_day}` : `under way · ${billShare(project!)}%`}
        icon="monument" swatch={swatch} onClose={onClose} />
      {does && <p class="hint">{does}</p>}
      <dl>
        {lk?.owned && owner && <><dt>owner</dt><dd>{agentName(owner)}</dd></>}
        {project && <><dt>opened</dt><dd>day <b>{project.opened_day}</b> by {agentName(project.opener)}</dd></>}
        {built && <><dt>book value</dt><dd><b>{num(built.book_value)}</b></dd></>}
        <dt>contributors</dt><dd>{contributors.length ? contributors.map(agentName).join(", ") : "none yet"}</dd>
      </dl>
      {buyer && built && (
        <p class="hint">{kind === "temple" ? "The pilgrims bought" : "It bought"} today: {bought && Object.keys(bought).length
          ? <Goods goods={bought} all /> : "nothing yet"}</p>
      )}
      {needs.length > 0 && <p class="hint">It completes at a day's close once its bill is met, with {needs.join(" and ")}.</p>}
      {project && <Bill bill={project.bill} delivered={project.delivered} escrow={project.escrow} />}
      {m.news.get(kind) === "completed" && built && <p class="hint">Completed at this day's close.</p>}
    </aside>
  );
}

export function OrderCard({ id, state, onClose }: { id: string; state: DayState; onClose: () => void }) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return null;
  return (
    <aside class="city-card" aria-label={`The castle's order ${o.id}`}>
      <Head title="Castle order" sub={o.id} icon="commission" onClose={onClose} />
      <dl>
        <dt>state</dt><dd>{o.status}</dd>
        <dt>due</dt><dd>day <b>{o.deadline}</b></dd>
      </dl>
      <ul class="rows">
        {Object.entries(o.basket).map(([g, need]) => (
          <li><GoodIcon good={g} size={18} /><b>{num(o.delivered[g] ?? 0)}</b><span>of {num(need)}</span></li>
        ))}
      </ul>
    </aside>
  );
}

export function TraderCard({ id, state, onClose }: { id: string; state: DayState; onClose: () => void }) {
  const found = state.visits.find((x) => x.visit.id === id);
  if (!found) return null;
  const { visit: v, open } = found;
  return (
    <aside class="city-card" aria-label={`Trader ${v.id}`}>
      <Head title="Trader" sub={v.id} icon="trader" onClose={onClose} />
      <dl>
        <dt>state</dt><dd>{open ? "open" : "announced"}</dd>
        {!open && v.open !== null && <><dt>opens</dt><dd>day <b>{v.open}</b></dd></>}
        {v.close !== null && <><dt>closes</dt><dd>day <b>{v.close}</b></dd></>}
      </dl>
      <ul class="rows">
        {Object.entries(v.price).map(([g, price]) => {
          const quota = v.quota[g], sold = v.sold?.[g] ?? 0;
          return (
            <li><GoodIcon good={g} size={18} /><span>pays</span><b>{num(price)}</b><GoodIcon good="coin" size={14} />
              {quota !== undefined && <span>{v.sold ? `· ${num(Math.max(0, quota - sold))} of ${num(quota)} left` : `· quota ${num(quota)}`}</span>}</li>
          );
        })}
        {!Object.keys(v.price).length && <li class="none">its announcement was not read</li>}
      </ul>
    </aside>
  );
}

const RAW = ["grain", "flax", "timber", "clay"]; // raw goods first, then made goods

/** What an agent holds at the shown moment: opened from its yard or one of its piles. */
export function StockCard({ seat, layout, stock, money, onClose }: { seat: string; layout: CityLayout; stock: Record<string, number>;
  money: number | null; onClose: () => void }) {
  const goods = Object.entries(stock).filter(([, q]) => q > 0)
    .sort(([a], [b]) => (RAW.includes(a) ? 0 : 1) - (RAW.includes(b) ? 0 : 1) || (a < b ? -1 : 1));
  return (
    <aside class="city-card" data-seat={seat} aria-label={`Stock of ${agentName(seat)}`}>
      <Head title={agentName(seat)} sub="stock" swatch={seatRoof(layout, seat)?.swatch} onClose={onClose} />
      <div class="coin" title="coin minus debt"><GoodIcon good="coin" size={18} /><b>{money === null ? "?" : num(money)}</b></div>
      <ul class="rows">
        {goods.map(([g, q]) => <li><GoodIcon good={g} size={18} /><b>{num(q)}</b><span>{g}</span></li>)}
        {!goods.length && <li class="none">no goods</li>}
      </ul>
      <p class="hint">pile size: under 10 / under 100 / 100 and more</p>
    </aside>
  );
}

const KIND: Record<string, string> = { give: "gift", take: "take", escrow_in: "delivery to the castle", sale: "trader sale" };
const placeName = (name: string) => (name === "plaza" ? "the castle" : name === "gate" ? "the docks" : agentName(name));

/** The trades behind a path hex: every pair of places whose path runs over it, and what moved between them. */
export function PathCard({ pairs, trades, onClose }: { pairs: readonly string[]; trades: ReadonlyMap<string, Trade>; onClose: () => void }) {
  return (
    <aside class="city-card wide" aria-label="Path">
      <Head title="Path" sub={pairs.length === 1 ? "1 pair" : `${pairs.length} pairs`} onClose={onClose} />
      {pairs.map((pair) => {
        const t = trades.get(pair), [a, b] = pairOf(pair);
        if (!t) return null;
        return (
          <section>
            <h4>{placeName(a)} ↔ {placeName(b)}</h4>
            <p class="hint">first traded day {t.first} · {t.kinds.map((k) => KIND[k] ?? k).join(", ")}</p>
            <ul class="rows">
              {Object.entries(t.moved).sort(([x], [y]) => (x < y ? -1 : 1)).map(([way, goods]) => {
                const [from, to] = way.split(">") as [string, string];
                return <li><span>{placeName(from)} → {placeName(to)}</span><Goods goods={goods} all /></li>;
              })}
            </ul>
          </section>
        );
      })}
    </aside>
  );
}

/** One flow of goods on a cart: opened from the cart, and kept after the cart has arrived. */
export function FlowCard({ item, qty, told, onClose }: { item: string; qty: number;
  told: { text: string; from: string; to: string; phase: string; by: "policy" | "agent"; order?: string; visit?: string }; onClose: () => void }) {
  return (
    <aside class="city-card" aria-label="Goods on the way">
      <Head title="Goods on the way" onClose={onClose} />
      <div class="coin"><GoodIcon good={item} size={22} /><b>{num(qty)}</b><span class="what">{item}</span></div>
      <dl>
        <dt>from</dt><dd>{placeName(told.from)}</dd>
        <dt>to</dt><dd>{placeName(told.to)}</dd>
        {told.order && <><dt>commission</dt><dd>{told.order}</dd></>}
        {told.visit && <><dt>trader</dt><dd>{told.visit}</dd></>}
        <dt>phase</dt><dd>{told.phase}</dd>
        <dt>sent by</dt><dd>{told.by === "policy" ? "a policy" : "the agent"}</dd>
      </dl>
    </aside>
  );
}

/** What an agent said in the phases its speech bubble covers, in full: opened from the bubble. */
export function MessageCard({ seat, layout, said, day, onClose }: { seat: string; layout: CityLayout; said: readonly Speech[]; day: number;
  onClose: () => void }) {
  return (
    <aside class="city-card talks" data-seat={seat} aria-label={`What ${agentName(seat)} said`}>
      <Head title={agentName(seat)} sub={`said · day ${day}`} swatch={seatRoof(layout, seat)?.swatch} onClose={onClose} />
      <div class="said">
        {said.map((m) => (
          <details open data-message={m.id}>
            <summary>
              <GoodIcon good={m.byPolicy ? "message-policy" : "message-hand"} size={14} title="" />
              <b>{m.kind === "post" ? "post on its board" : `→ ${toWhom(m)}`}</b>
              <span>{m.byPolicy ? "by a policy" : "by hand"}{m.phase ? ` · ${m.phase}` : ""}</span>
            </summary>
            <p>{m.text}</p>
          </details>
        ))}
        {said.length === 0 && <p class="none">nothing</p>}
      </div>
    </aside>
  );
}

/** Signal Tower Card: opened by clicking a district's Beacon (`beacon:<seat>`) or Receiver (`receiver:<seat>`).
 *  Shows owned beacons (formula/kind, live value, readers), external receivers (sender, value, reading policies),
 *  and today's activation light beams. */
export function SignalTowerCard({
  seat,
  focus,
  day,
  snapshot,
  layout,
  signals,
  data,
  onClose,
  onOpenCharacter,
}: {
  seat: string;
  focus: "beacon" | "receiver";
  day: number;
  snapshot: Snapshot;
  layout: CityLayout;
  signals?: CitySignals;
  data: RunData | null;
  onClose: () => void;
  onOpenCharacter: (seat: string) => void;
}) {
  const swatch = seatRoof(layout, seat)?.swatch;
  const prog = programOf(snapshot, seat);
  const reads = data?.summary.programs?.reads[day] ?? [];
  const beacons = prog?.signals ?? [];

  // External receivers: unique external signals read by `seat`
  const recvMap = new Map<string, { owner: string; sid: string; name: string; kind: string; negated: boolean; readers: string[] }>();
  for (const r of reads) {
    if (r.reader !== seat || r.owner === seat) continue;
    const k = `${r.owner}/${r.sid}`;
    const cur = recvMap.get(k) ?? { owner: r.owner, sid: r.sid, name: r.name, kind: r.kind, negated: r.negated, readers: [] };
    cur.negated ||= r.negated;
    if (!cur.readers.includes(r.label)) cur.readers.push(r.label);
    recvMap.set(k, cur);
  }
  const receivers = naturalSort([...recvMap.values()], (x) => `${x.owner}/${x.name}`);

  // Today's beam activations touching this seat
  const beams = (signals?.beams ?? []).filter((b) => b.fromSeat === seat || b.toSeat === seat);
  const title = focus === "beacon" ? `${agentName(seat)} · Beacons` : `${agentName(seat)} · Receivers`;

  const renderBeacons = () => (
    <section class={`sig-tower-sec${focus === "beacon" ? " focused" : ""}`}>
      <h4>Owned Beacons <span class="muted">{beacons.length}</span></h4>
      {beacons.length === 0 ? <p class="hint">No owned signals on day {day}.</p> : (
        <ul class="sig-tower-list">
          {beacons.map((g) => {
            const extReaders = naturalSort([...new Set(reads.filter((r) => r.owner === seat && r.sid === g.id && r.reader !== seat).map((r) => r.reader))]);
            const on = isOn(g.value);
            return (
              <li class={`st-item${on ? " on" : ""}${g.broken ? " broken" : ""}`}>
                <img src={signalIcon(g.kind)} width={15} height={15} alt={g.kind} title={g.kind} />
                <div class="st-main">
                  <div class="st-top">
                    <b>{g.name}</b>
                    <span class="st-kind">{g.kind}</span>
                    <span class={`st-val${on ? " on" : ""}${g.broken ? " bad" : ""}`}>{g.broken ? "broken" : valueText(g.value)}</span>
                  </div>
                  {g.kind === "computed" && g.expr !== undefined && (
                    <div class="st-formula">{exprText(g.expr)}</div>
                  )}
                  <div class="st-sub">
                    {extReaders.length > 0 ? `read by ${extReaders.map(agentName).join(", ")}` : "local only (no external readers)"}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  const renderReceivers = () => (
    <section class={`sig-tower-sec${focus === "receiver" ? " focused" : ""}`}>
      <h4>External Receivers <span class="muted">{receivers.length}</span></h4>
      {receivers.length === 0 ? <p class="hint">Reads no external signals on day {day}.</p> : (
        <ul class="sig-tower-list">
          {receivers.map((r) => {
            const ownerSig = signalNamed(programOf(snapshot, r.owner), r.sid);
            const on = ownerSig ? isOn(ownerSig.value) : false;
            return (
              <li class={`st-item${on ? " on" : ""}`}>
                <img src={signalIcon(r.kind)} width={15} height={15} alt={r.kind} title={r.kind} />
                <div class="st-main">
                  <div class="st-top">
                    <b>{agentName(r.owner)}/{r.name}</b>
                    {ownerSig && <span class={`st-val${on ? " on" : ""}`}>{valueText(ownerSig.value)}</span>}
                    {r.negated && <span class="st-kind">not / claim</span>}
                  </div>
                  <div class="st-sub">read by {r.readers.join(", ")}</div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  return (
    <aside class="city-card signal-tower-card" data-seat={seat} aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
      <Head title={title} sub={`day ${day}`} swatch={swatch} onClose={onClose} />
      <div class="st-body">
        {focus === "beacon" ? <>{renderBeacons()}{renderReceivers()}</> : <>{renderReceivers()}{renderBeacons()}</>}
        <section class="sig-tower-sec">
          <h4>Today's Beam Activations <span class="muted">{beams.length}</span></h4>
          {beams.length === 0 ? <p class="hint">Quiet today — no signal beams fired.</p> : (
            <ul class="sig-tower-beams">
              {beams.map((b) => {
                const outgoing = b.fromSeat === seat;
                return (
                  <li class={`st-beam k-${b.kind}`}>
                    <span class={`st-beam-tag k-${b.kind}`}>
                      {b.kind === "chain" ? `CHAIN #${b.hop + 1}` : b.kind.toUpperCase()}
                    </span>
                    <span class="st-beam-txt">
                      <b>{outgoing ? `→ ${agentName(b.toSeat)}` : `← ${agentName(b.fromSeat)}`}</b>
                      {" "}{b.signalName}
                      {b.policyName ? <span class="muted"> ({b.policyName})</span> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <footer class="st-foot">
        <button type="button" class="st-open-char" onClick={() => onOpenCharacter(seat)}>
          <img src={iconUrl("program")} width={14} height={14} alt="" /> Open {agentName(seat)} Character Sheet →
        </button>
      </footer>
    </aside>
  );
}
