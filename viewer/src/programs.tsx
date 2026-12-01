// Advanced, Programs: the agents' programs in full (docs/proposals/viewer-programs.md).
// Includes top Program Complexity KPI bar, search/refused/looping/cross-agent filters, collapsible cards,
// and hover-highlighted Signal Graph.

import { useEffect, useMemo, useState } from "preact/hooks";
import { iconUrl, signalIcon } from "./icons";
import { naturalSort, type Run } from "./load";
import { agentName as A } from "./names";
import { isOn, libraryOf, libraryWords, loopWords, programOf, signalNamed, type Firing, type ProgramView, type SignalRead } from "./network/summary";
import type { ImportFields } from "./types";
import { policyWords, valueText } from "./program-words";
import { loadAll, type RunData } from "./story";

const ALL = "";
const tailOf = (ref: string) => ref.slice(ref.lastIndexOf("/") + 1);
const usesVote = (expr: unknown): boolean => Array.isArray(expr)
  && (expr[0] === "count_seats" || expr.some((x) => usesVote(x)));

export interface ProgramComplexityKpis {
  signals: number;
  policies: number;
  loopPassesToday: number;
  refusalPctToday: number | null;
  firedToday: number;
  refusedToday: number;
  crossReads: number;
  libraryImports: number;
}

/** Pure derivation of top-level Program Complexity KPIs for `day`. */
export function programComplexityKpis(data: RunData, day: number, seats: readonly string[]): ProgramComplexityKpis {
  const snap = data.snaps[day];
  let signals = 0, policies = 0, libraryImports = 0;
  for (const s of seats) {
    const p = programOf(snap, s);
    if (!p) continue;
    signals += p.signals.length;
    policies += p.policies.length;
    for (const g of p.signals) if (g.import) libraryImports++;
    for (const pol of p.policies) if (pol.import) libraryImports++;
  }
  const firings = data.summary.firings[day] ?? [];
  let firedToday = 0, refusedToday = 0, loopPassesToday = 0;
  for (const f of firings) {
    firedToday++;
    if (f.outcome === "refused") refusedToday++;
    for (const l of f.loops ?? []) loopPassesToday += l.passes;
  }
  const crossReads = (data.summary.programs?.reads[day] ?? []).filter((r) => r.owner !== r.reader).length;
  const refusalPctToday = firedToday > 0 ? (refusedToday / firedToday) * 100 : null;
  return { signals, policies, loopPassesToday, refusalPctToday, firedToday, refusedToday, crossReads, libraryImports };
}

export function ProgramsView({ run, day, onDay }: { run: Run; day: number; onDay: (d: number) => void }) {
  const [data, setData] = useState<RunData | null>(null);
  const [agent, setAgent] = useState<string>(ALL);
  const [query, setQuery] = useState("");
  const [crossOnly, setCrossOnly] = useState(false);
  const [refusedOnly, setRefusedOnly] = useState(false);
  const [loopingOnly, setLoopingOnly] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  useEffect(() => { let live = true; loadAll(run).then((d) => live && setData(d)); return () => { live = false; }; }, [run]);
  const history = useMemo(() => {
    const out = new Map<string, Firing[]>();
    for (const d of data?.summary.firings ?? [])
      for (const f of d) {
        const k = f.policy.includes("/") ? f.policy : `${f.seat}/${f.policy}`;
        (out.get(k) ?? out.set(k, []).get(k)!).push(f);
      }
    return out;
  }, [data]);
  const seats = useMemo(() => naturalSort(run.manifest.seats), [run.manifest.seats]);
  const kpis = useMemo(() => (data ? programComplexityKpis(data, day, seats) : null), [data, day, seats]);
  if (!data || !kpis) return <p class="muted">Reading the run…</p>;
  const P = data.summary.programs;
  if (!P?.machines) {
    return <section><p class="empty">No agent has a program in this run (the machines switch is off, or the export is from
      before programs). The Network detail tab shows the older policies and signals.</p></section>;
  }
  const shown = agent === ALL ? seats : [agent];
  const hasFilter = query.trim().length > 0 || refusedOnly || loopingOnly;
  const defaultOpen = shown.length <= 4 || hasFilter;
  const isOpen = (s: string) => (s in expanded ? expanded[s]! : defaultOpen);
  const setAllOpen = (open: boolean) => setExpanded(Object.fromEntries(seats.map((s) => [s, open])));

  return (
    <div class="programs">
      {/* Program Complexity KPI Bar */}
      <section class="kpi-strip" aria-label="Program complexity">
        <div class="kpi-card">
          <span class="kpi-label">Signals (D{day})</span>
          <b class="kpi-val">{kpis.signals}</b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Policies</span>
          <b class="kpi-val">{kpis.policies}</b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Loop Passes Today</span>
          <b class="kpi-val">{kpis.loopPassesToday}</b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Refusal % Today</span>
          <b class={`kpi-val${(kpis.refusalPctToday ?? 0) > 10 ? " t-fail" : (kpis.refusalPctToday ?? 0) > 0 ? " t-warn" : ""}`}
            title={`${kpis.refusedToday} refused of ${kpis.firedToday} firings`}>
            {kpis.refusalPctToday === null ? "—" : `${kpis.refusalPctToday.toFixed(1)}%`}
          </b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Cross-Agent Reads</span>
          <b class="kpi-val">{kpis.crossReads}</b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Library Imports</span>
          <b class="kpi-val">{kpis.libraryImports}</b>
        </div>
      </section>

      {/* Search & Filter Toolbar */}
      <section class="prog-head">
        <label>Agent <select value={agent} onChange={(e) => setAgent((e.target as HTMLSelectElement).value)}>
          <option value={ALL}>All agents ({seats.length})</option>
          {seats.map((s) => <option value={s}>{A(s)}</option>)}
        </select></label>
        <input
          type="search"
          class="prog-search"
          placeholder="Search signals & policies…"
          aria-label="Search signals and policies"
          value={query}
          onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
        />
        <label class="prog-toggle">
          <input type="checkbox" checked={crossOnly} onChange={(e) => setCrossOnly((e.target as HTMLInputElement).checked)} />
          Cross-agent only
        </label>
        <label class="prog-toggle">
          <input type="checkbox" checked={refusedOnly} onChange={(e) => setRefusedOnly((e.target as HTMLInputElement).checked)} />
          Refused only
        </label>
        <label class="prog-toggle">
          <input type="checkbox" checked={loopingOnly} onChange={(e) => setLoopingOnly((e.target as HTMLInputElement).checked)} />
          Looping only
        </label>
        {shown.length > 1 && (
          <span class="prog-head-actions">
            <button type="button" class="chip" onClick={() => setAllOpen(true)}>Expand all</button>
            <button type="button" class="chip" onClick={() => setAllOpen(false)}>Collapse all</button>
          </span>
        )}
      </section>

      <section>
        <h2><img src={iconUrl("program")} width={22} height={22} alt="" /> Programs by agent</h2>
        {day < 1 ? <p class="empty">Day 0 has no programs yet.</p>
          : shown.map((s) => (
            <AgentProgram seat={s} data={data} day={day} history={history} onDay={onDay}
              query={query} crossOnly={crossOnly} refusedOnly={refusedOnly} loopingOnly={loopingOnly}
              open={isOpen(s)} onToggle={(open) => setExpanded((prev) => ({ ...prev, [s]: open }))} />
          ))}
      </section>
      <Library data={data} day={day} seats={seats} shown={shown} onDay={onDay} />
      <SignalGraph data={data} day={day} seats={seats} agent={agent} crossOnly={crossOnly} onDay={onDay} last={run.manifest.committed_days} />
      <Edits data={data} day={day} shown={shown} onDay={onDay} />
      <Actions data={data} day={day} shown={shown} seats={seats} onDay={onDay} />
      <Lookups data={data} shown={shown} onDay={onDay} />
      <Wakes data={data} day={day} shown={shown} onDay={onDay} />
      <Growth data={data} day={day} shown={shown} />
    </div>
  );
}

// ---------------------------------------------------------------- 1. programs by agent

function deletedOf(data: RunData, seat: string, day: number, now: ProgramView | null) {
  const sigs = new Map<string, { name: string; kind: string; last: number }>();
  const pols = new Map<string, { name: string; last: number }>();
  for (let d = 1; d < day; d++) {
    const p = programOf(data.snaps[d], seat);
    for (const g of p?.signals ?? []) sigs.set(g.id, { name: g.name, kind: g.kind, last: d });
    for (const x of p?.policies ?? []) pols.set(x.id, { name: x.name, last: d });
  }
  for (const g of now?.signals ?? []) sigs.delete(g.id);
  for (const x of now?.policies ?? []) pols.delete(x.id);
  return { sigs: [...sigs.entries()], pols: [...pols.entries()] };
}

function AgentProgram({ seat, data, day, history, onDay, query, crossOnly, refusedOnly, loopingOnly, open, onToggle }: {
  seat: string; data: RunData; day: number; history: Map<string, Firing[]>; onDay: (d: number) => void;
  query: string; crossOnly: boolean; refusedOnly: boolean; loopingOnly: boolean;
  open: boolean; onToggle: (open: boolean) => void;
}) {
  const snap = data.snaps[day];
  const prog = programOf(snap, seat);
  const before = programOf(data.snaps[day - 1], seat);
  const reads = data.summary.programs.reads[day] ?? [];
  const claims = new Set((data.summary.programs.claims[day] ?? []).filter((c) => c.seat === seat).map((c) => c.sid));
  const gone = deletedOf(data, seat, day, prog);
  const auto = snap?.seats[seat]?.auto;
  const wake = auto?.wake_policy;
  const readers = (sid: string) => reads.filter((r) => r.owner === seat && r.sid === sid && !(r.reader === seat && r.by === "signal" && r.id === sid));
  const externalReaders = (sid: string) => readers(sid).filter((r) => r.reader !== seat);
  const word = (r: SignalRead) => `${r.reader === seat ? "its own" : `${A(r.reader)}'s`} ${r.by === "policy" ? "policy" : "signal"} ${r.label}${r.negated ? " (under not)" : ""}`;

  const q = query.trim().toLowerCase();
  const signalsShown = (prog?.signals ?? []).filter((g) => {
    if (refusedOnly || loopingOnly) return false;
    if (crossOnly && externalReaders(g.id).length === 0) return false;
    if (!q) return true;
    const exprStr = g.kind === "computed" && g.expr !== undefined ? policyWords({ when: g.expr, do: [], else: [] }).when : "";
    return `${g.name} ${g.id} ${g.kind} ${exprStr}`.toLowerCase().includes(q);
  });

  const policiesShown = (prog?.policies ?? []).filter((p) => {
    const past = (history.get(`${seat}/${p.id}`) ?? []).filter((f) => f.day <= day);
    const todayFirings = past.filter((f) => f.day === day);
    if (refusedOnly && !todayFirings.some((f) => f.outcome === "refused")) return false;
    if (loopingOnly && !todayFirings.some((f) => (f.loops?.length ?? 0) > 0)) return false;
    if (!q) return true;
    const w = policyWords(p);
    return `${p.name} ${p.id} ${w.when} ${w.do} ${w.else}`.toLowerCase().includes(q);
  });

  // Hide empty agents when an active search/filter excludes all their items
  const filtering = q.length > 0 || refusedOnly || loopingOnly;
  if (filtering && signalsShown.length === 0 && policiesShown.length === 0) return null;

  const firedToday = (data.summary.firings[day] ?? []).filter((f) => f.seat === seat && f.outcome !== "refused").length;
  const refusedToday = (data.summary.firings[day] ?? []).filter((f) => f.seat === seat && f.outcome === "refused").length;
  const crossCount = (prog?.signals ?? []).filter((g) => externalReaders(g.id).length > 0).length;

  return (
    <details class="prog-agent prog-card" open={open}
      onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
      <summary class="prog-agent-summary">
        <span class="prog-chev" aria-hidden="true">{open ? "▾" : "▸"}</span>
        <b>{A(seat)}</b>
        <span class="muted">
          {prog ? `${prog.signals.length} signals · ${prog.policies.length} policies` : "no program"}
          {crossCount > 0 ? ` · ${crossCount} cross-read` : ""}
        </span>
        {firedToday > 0 && <span class="prog-pill fired">{firedToday} fired</span>}
        {refusedToday > 0 && <span class="prog-pill refused">{refusedToday} refused</span>}
        {wake && (wake.signals.length || (Array.isArray(wake.from) ? wake.from.length : true)) && (
          <span class="muted small prog-meta">
            wake: {[...wake.signals.map((x) => `signal ${x}`), ...(wake.from === "any" ? ["messages from anyone"]
              : wake.from.length ? [`messages from ${wake.from.map(A).join(", ")}`] : [])].join(", ")}{wake.effort ? ` (${wake.effort})` : ""}
          </span>
        )}
        {prog && Object.keys(prog.reserves).length > 0 && (
          <span class="muted small prog-meta">reserves: {Object.entries(prog.reserves).map(([g, n]) => `${n} ${g}`).join(", ")}</span>
        )}
      </summary>
      {open && (
        <div class="prog-agent-body">
          {signalsShown.length || (!crossOnly && !filtering && gone.sigs.length) ? (
            <div class="scroll"><table class="prog-signals">
              <thead><tr><th>Signal</th><th>ID</th><th class="num">Today</th><th class="num">Yesterday</th>
                <th><img src={iconUrl("signal-link")} width={14} height={14} alt="" /> Read by</th></tr></thead>
              <tbody>
                {signalsShown.map((g) => {
                  const y = g.yesterday?.value ?? signalNamed(before, g.id)?.value;
                  const rs = crossOnly ? externalReaders(g.id) : readers(g.id);
                  return (
                    <tr>
                      <td><img src={signalIcon(g.kind)} width={16} height={16} alt="" title={g.kind} />
                        {g.kind === "computed" && usesVote(g.expr) && <img src={iconUrl("vote")} width={16} height={16} alt="" title="counts agents" />}
                        {claims.has(g.id) && <img src={iconUrl("claim")} width={16} height={16} alt="" title="a claim: another agent's policy holds back while it is on" />}
                        {" "}<b>{g.name}</b> <span class="muted small">{g.kind}{g.kind === "computed" && g.expr !== undefined ? `: ${policyWords({ when: g.expr, do: [], else: [] }).when}` : ""}</span>
                        {g.broken && <span class="t-fail"> <img src={iconUrl("broken-signal")} width={14} height={14} alt="" /> broken{g.error ? `: ${g.error}` : ""}</span>}
                        <Imported item={g} /></td>
                      <td class="mono">{g.id}</td>
                      <td class={`num${isOn(g.value) ? " on" : ""}`}>{valueText(g.value)}</td>
                      <td class="num muted">{valueText(y)}</td>
                      <td>{rs.length ? rs.map(word).join("; ") : <span class="muted">nobody</span>}</td>
                    </tr>
                  );
                })}
                {!crossOnly && !filtering && gone.sigs.map(([id, g]) => (
                  <tr class="deleted"><td><img src={signalIcon(g.kind)} width={16} height={16} alt="" /> <s>{g.name}</s></td>
                    <td class="mono"><s>{id}</s></td><td colSpan={3} class="muted">deleted (last there on day {g.last})</td></tr>
                ))}
              </tbody>
            </table></div>
          ) : crossOnly && !filtering && prog?.signals.length ? (
            <p class="muted small">No signals of {A(seat)} are read by other agents on day {day}.</p>
          ) : null}
          {policiesShown.length || (!filtering && gone.pols.length) ? (
            <div class="scroll"><table class="prog-policies">
              <thead><tr><th class="num">#</th><th>Policy</th><th>When</th><th>Do</th><th>Else</th><th>Last firings</th></tr></thead>
              <tbody>
                {policiesShown.map((p, i) => {
                  const w = policyWords(p);
                  const past = (history.get(`${seat}/${p.id}`) ?? []).filter((f) => f.day <= day).slice(-3).reverse();
                  const today = past[0]?.day === day;
                  return (
                    <tr class={`${p.paused ? "paused" : ""}${today ? " fired" : ""}`}>
                      <td class="num muted">{i + 1}</td>
                      <td><b>{p.name}</b> <span class="mono muted">{p.id} v{p.version}</span>{p.paused && <span class="muted"> (paused)</span>}
                        <Imported item={p} /></td>
                      <td>{w.when}</td><td>{w.do}</td><td>{w.else || <span class="muted">–</span>}</td>
                      <td>{past.length ? past.map((f) => (
                        <div class={f.outcome === "refused" ? "t-fail" : ""}>
                          <a class="day-link" onClick={() => onDay(f.day)}>day {f.day}</a> {f.outcome}
                          {f.stepsTotal !== undefined ? `, ${f.stepsOk ?? 0} of ${f.stepsTotal} steps` : ""}{f.branch === "else" ? " (else)" : ""}
                          {f.reason ? `: ${f.reason}` : ""}
                          {f.loops?.map((l) => <div class="loop"><img src={iconUrl("loop")} width={14} height={14} alt="loop" title="loop" /> {loopWords(l)}</div>)}
                        </div>
                      )) : <span class="muted">never</span>}</td>
                    </tr>
                  );
                })}
                {!filtering && gone.pols.map(([id, p]) => (
                  <tr class="deleted"><td /><td><s>{p.name}</s> <span class="mono muted"><s>{id}</s></span></td>
                    <td colSpan={4} class="muted">deleted (last there on day {p.last})</td></tr>
                ))}
              </tbody>
            </table></div>
          ) : null}
        </div>
      )}
    </details>
  );
}

function Imported({ item }: { item: ImportFields }) {
  if (!item.import) return null;
  return (
    <div class={`imported${item.import_broken ? " t-fail" : ""}`}>
      <img src={iconUrl("library")} width={14} height={14} alt="library" title="imported from the library" />
      {" "}from {A(item.import_author ?? item.import.slice(0, item.import.indexOf("/")))} <span class="mono">{item.import}</span>
      {item.import_version ? ` v${item.import_version}` : ""}{item.import_broken ? ` · broken${item.import_error ? `: ${item.import_error}` : ""}` : ""}
    </div>
  );
}

function Library({ data, day, seats, shown, onDay }: { data: RunData; day: number; seats: string[]; shown: string[];
  onDay: (d: number) => void }) {
  const entries = libraryOf(data.snaps[day], seats)
    .filter((e) => shown.includes(e.author) || e.importers.some((i) => shown.includes(i.seat)));
  const notes = (data.summary.programs.library ?? []).slice(1, day + 1).flat()
    .filter((n) => shown.includes(n.seat) || (n.author && shown.includes(n.author)) || n.importers?.some((s) => shown.includes(s)))
    .reverse();
  if (!entries.length && !notes.length) return null;
  const icon = (type: string) => type === "broken" ? "broken-signal" : "library";
  return (
    <section>
      <h2><img src={iconUrl("library")} width={22} height={22} alt="" /> Library</h2>
      {entries.length ? (
        <div class="scroll"><table class="prog-library">
          <thead><tr><th>Entry</th><th>Author</th><th>Published</th><th>Imported by</th></tr></thead>
          <tbody>
            {entries.map((e) => (
              <tr>
                <td>{e.kind === "signal" ? <img src={signalIcon("computed")} width={16} height={16} alt="signal" title="signal" /> : null}
                  <b>{e.name}</b> <span class="mono muted">{e.entry} v{e.version}</span> <span class="muted small">{e.kind}</span></td>
                <td>{A(e.author)}</td>
                <td><a class="day-link" onClick={() => onDay(e.published_day)}>day {e.published_day}</a>
                  {e.updated_day !== e.published_day && <span class="muted"> · changed day {e.updated_day}</span>}</td>
                <td>{e.importers.length ? e.importers.map((i) => (
                  <span class={i.broken ? "t-fail" : ""}>{A(i.seat)} <span class="mono muted">{i.localId}</span>{i.broken ? " (broken)" : ""} </span>
                )) : <span class="muted">nobody yet</span>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <p class="muted">Nothing is published on day {day}.</p>}
      {notes.length > 0 && (
        <ul class="prog-lineage">
          {notes.slice(0, 12).map((n) => (
            <li class={n.type === "broken" ? "t-fail" : ""}><img src={iconUrl(icon(n.type))} width={14} height={14} alt="" />
              {" "}<a class="day-link" onClick={() => onDay(n.day)}>day {n.day}</a> {libraryWords(n, A)}</li>
          ))}
          {notes.length > 12 && <li class="muted">and {notes.length - 12} earlier</li>}
        </ul>
      )}
    </section>
  );
}

function Edits({ data, day, shown, onDay }: { data: RunData; day: number; shown: string[]; onDay: (d: number) => void }) {
  const rows = data.summary.programs.edits.slice(1, day + 1).flat().filter((e) => shown.includes(e.seat)).reverse();
  const icon: Record<string, string> = { conflict: "conflict", broken: "broken-signal", write: "manual-action",
    saved: "program-edit", accepted: "program-edit", refused: "refused" };
  return (
    <section>
      <h2>Edits, through day {day}</h2>
      {rows.length === 0 ? <p class="empty">No program edits yet.</p> : (
        <div class="scroll"><table>
          <thead><tr><th class="num">Day</th><th>Agent</th><th>Edit</th></tr></thead>
          <tbody>{rows.map((e) => (
            <tr class={e.day === day ? "today" : ""}>
              <td class="num"><a class="day-link" onClick={() => onDay(e.day)}>{e.day}</a></td><td>{A(e.seat)}</td>
              <td class={e.kind === "refused" || e.kind === "conflict" || e.kind === "broken" ? "t-fail" : ""}>
                <img src={iconUrl(icon[e.kind]!)} width={14} height={14} alt="" /> {e.text}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

interface GNode { id: string; seat: string; kind: "signal" | "policy" | "wake"; label: string; sub: string; icon: string;
  on?: boolean; fired?: "applied" | "partial" | "refused"; rank: number; row: number }
interface GEdge { from: string; to: string; not?: boolean; cross: boolean }

function graphOf(data: RunData, day: number, seats: string[], crossOnly: boolean) {
  const snap = data.snaps[day];
  const nodes = new Map<string, GNode>();
  const edges: GEdge[] = [];
  const fired = new Map<string, Firing["outcome"]>();
  for (const f of data.summary.firings[day] ?? []) fired.set(f.policy.includes("/") ? f.policy : `${f.seat}/${f.policy}`, f.outcome);
  const reads = data.summary.programs.reads[day] ?? [];
  const progs = new Map(seats.map((s) => [s, programOf(snap, s)] as const));
  for (const [s, p] of progs) for (const g of p?.signals ?? [])
    nodes.set(`${s}/${g.id}`, { id: `${s}/${g.id}`, seat: s, kind: "signal", label: g.name, sub: `${g.id} · ${valueText(g.value)}`,
      icon: `signal-${g.kind}`, on: isOn(g.value), rank: 0, row: 0 });
  const policy = (s: string, id: string, name: string) => {
    const k = `${s}/${id}`;
    if (!nodes.has(k)) nodes.set(k, { id: k, seat: s, kind: "policy", label: name, sub: id, icon: "policy", fired: fired.get(k),
      rank: 0, row: 0 });
    return k;
  };
  for (const r of reads) {
    const to = r.by === "policy" ? policy(r.reader, r.id, r.label) : `${r.reader}/${r.id}`;
    edges.push({ from: `${r.owner}/${r.sid}`, to, not: r.negated, cross: r.owner !== r.reader });
  }
  for (const [s, p] of progs) {
    for (const pol of p?.policies ?? []) {
      for (const step of [...(pol.do ?? []), ...(pol.else ?? [])]) {
        if (!Array.isArray(step) || !["set_signal", "add_signal", "pulse", "clear_signal"].includes(String(step[0]))) continue;
        const g = typeof step[1] === "string" ? signalNamed(p, step[1]) : null;
        if (g) edges.push({ from: policy(s, pol.id, pol.name), to: `${s}/${g.id}`, cross: false });
      }
    }
    const wake = snap?.seats[s]?.auto?.wake_policy;
    for (const ref of wake?.signals ?? []) {
      const g = signalNamed(p, tailOf(ref));
      if (!g) continue;
      const k = `${s}/wake`;
      nodes.set(k, { id: k, seat: s, kind: "wake", label: "wake policy", sub: wake?.effort ? `${wake.effort} effort` : "",
        icon: "wake-policy", rank: 0, row: 0 });
      edges.push({ from: `${s}/${g.id}`, to: k, cross: false });
    }
  }
  let live = edges.filter((e) => nodes.has(e.from) && nodes.has(e.to) && e.from !== e.to);
  let activeNodes = [...nodes.values()];
  if (crossOnly) {
    live = live.filter((e) => e.cross);
    const keep = new Set<string>();
    for (const e of live) { keep.add(e.from); keep.add(e.to); }
    activeNodes = activeNodes.filter((n) => keep.has(n.id));
  }
  const byId = new Map(activeNodes.map((n) => [n.id, n]));
  for (let pass = 0; pass < activeNodes.length; pass++) {
    let moved = false;
    for (const e of live) {
      const a = byId.get(e.from)!, b = byId.get(e.to)!;
      if (b.rank < a.rank + 1) { b.rank = a.rank + 1; moved = true; }
    }
    if (!moved) break;
  }
  const order = (n: GNode) => seats.indexOf(n.seat) * 1e6 + (Number(n.id.replace(/^.*\/\D*/, "")) || 999999);
  const cols = new Map<number, GNode[]>();
  for (const n of activeNodes) (cols.get(n.rank) ?? cols.set(n.rank, []).get(n.rank)!).push(n);
  for (const col of cols.values()) col.sort((a, b) => order(a) - order(b)).forEach((n, i) => { n.row = i; });
  return { nodes: activeNodes, edges: live, cols: cols.size, rows: Math.max(1, ...[...cols.values()].map((c) => c.length)) };
}

function SignalGraph({ data, day, seats, agent, crossOnly, onDay, last }: { data: RunData; day: number; seats: string[]; agent: string;
  crossOnly: boolean; onDay: (d: number) => void; last: number }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const g = useMemo(() => (day >= 1 ? graphOf(data, day, seats, crossOnly) : null), [data, day, seats, crossOnly]);
  const settle = data.summary.programs.settle[day] ?? {};
  const COL = 220, ROW = 44, PAD = 26;
  const pos = (n: GNode) => ({ x: PAD + n.rank * COL, y: PAD + n.row * ROW });
  const byId = new Map(g?.nodes.map((n) => [n.id, n]) ?? []);
  const touched = (seat: string) => agent === ALL || seat === agent;

  const hoverSet = useMemo(() => {
    if (!hovered || !g) return null;
    const set = new Set<string>([hovered]);
    for (const e of g.edges) {
      if (e.from === hovered) set.add(e.to);
      if (e.to === hovered) set.add(e.from);
    }
    return set;
  }, [hovered, g]);
  const hoveredNode = hovered ? byId.get(hovered) : undefined;

  return (
    <section>
      <h2>Signal graph <span class="day-step">
        <button class="icon-btn" disabled={day <= 1} onClick={() => onDay(day - 1)} aria-label="Day before">‹</button>
        day {day}
        <button class="icon-btn" disabled={day >= last} onClick={() => onDay(day + 1)} aria-label="Next day">›</button></span>
        {crossOnly && <span class="prog-pill cross">cross-agent only</span>}
      </h2>
      <p class="muted small">
        {hoveredNode
          ? <><b>{A(hoveredNode.seat)}</b> · {hoveredNode.label} ({hoveredNode.sub}){hoveredNode.fired ? ` — ${hoveredNode.fired} today` : ""}</>
          : <>Every agent's signals and the policies that read or write them: signal → policy that reads it → signal it writes, across agents.
            Gold: fired on this day; red: refused. Hover a node to trace its connections.</>}
      </p>
      {!g || !g.nodes.length ? <p class="empty">{crossOnly ? "No cross-agent signal reads on this day." : "No signals on this day."}</p> : (
        <div class="scroll graph-scroll">
          <svg class="sig-graph" width={PAD * 2 + g.cols * COL} height={PAD * 2 + g.rows * ROW}
            onMouseLeave={() => setHovered(null)}>
            {g.edges.map((e) => {
              const a = byId.get(e.from)!, b = byId.get(e.to)!;
              const p = pos(a), q = pos(b);
              const x1 = p.x + 10, x2 = q.x - 10, mid = (x1 + x2) / 2;
              const lit = b.fired === "applied" || b.fired === "partial" || (a.fired && a.fired !== "refused");
              const inHover = !hoverSet || (e.from === hovered || e.to === hovered);
              const dim = !(touched(a.seat) || touched(b.seat)) || !inHover;
              const hot = !!hovered && (e.from === hovered || e.to === hovered);
              return <path class={`g-edge${e.cross ? " cross" : ""}${e.not ? " not" : ""}${lit ? " lit" : ""}${hot ? " hot" : ""}${dim ? " dim" : ""}`}
                d={`M${x1} ${p.y}C${mid} ${p.y} ${mid} ${q.y} ${x2} ${q.y}`} />;
            })}
            {g.nodes.map((n) => {
              const p = pos(n);
              const k = n.kind === "wake" ? undefined : settle[n.id];
              const dim = !touched(n.seat) || (!!hoverSet && !hoverSet.has(n.id));
              const isHot = hovered === n.id;
              return (
                <g class={`g-node k-${n.kind}${n.on ? " on" : ""}${n.fired ? ` f-${n.fired}` : ""}${isHot ? " hot" : ""}${dim ? " dim" : ""}`}
                  transform={`translate(${p.x} ${p.y})`}
                  onMouseEnter={() => setHovered(n.id)}
                  onMouseLeave={() => setHovered((cur) => (cur === n.id ? null : cur))}>
                  <title>{`${A(n.seat)}'s ${n.kind === "signal" ? "signal" : n.kind === "wake" ? "wake policy" : "policy"} ${n.label} (${n.sub})${
                    n.fired ? `: ${n.fired} today` : ""}${k ? `; settled ${ordinal(k)}` : ""}`}</title>
                  {n.kind === "signal" ? <circle r={10} class="bg" /> : <rect x={-10} y={-10} width={20} height={20} class="bg" transform="rotate(45)" />}
                  <image href={iconUrl(n.icon)} x={-8} y={-8} width={16} height={16} />
                  {k !== undefined && <text class="order" x={-14} y={-9}>{k}</text>}
                  <text class="lbl" x={15} y={-1}>{n.label}</text>
                  <text class="sub" x={15} y={11}>{A(n.seat)} · {n.sub}</text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </section>
  );
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

function Actions({ data, day, shown, seats, onDay }: { data: RunData; day: number; shown: string[]; seats: string[];
  onDay: (d: number) => void }) {
  const acts = data.summary.programs.actions;
  const days = data.summary.days;
  const one = shown.length === 1 ? shown[0]! : null;
  const first = acts[seats[0]!]?.[1];
  return (
    <section>
      <h2>Actions</h2>
      <p class="muted small">
        <img src={iconUrl("manual-action")} width={14} height={14} alt="" /> by hand ·{" "}
        <img src={iconUrl("policy")} width={14} height={14} alt="" /> shared actions used by policies ·{" "}
        <img src={iconUrl("policy-only-action")} width={14} height={14} alt="" /> policy-only actions used ·{" "}
        <img src={iconUrl("effort-medium")} width={14} height={14} alt="" /> the effort the agent thought at
        {first ? ` (each agent has ${first.shared} shared and ${first.only} policy-only actions a day${first.halls ? ", plus guild hall actions" : ""})` : ""}.</p>
      <div class="scroll"><table class="acts-table">
        <thead>
          {one ? <tr><th class="num">Day</th><th>Effort</th><th class="num">By hand</th><th class="num">Shared, by policies</th>
            <th class="num">Policy-only</th><th class="num">Guild hall</th><th class="num">Refused</th></tr>
            : <tr><th class="num">Day</th>{shown.map((s) => <th class="num" title="by hand / by policies (shared) / policy-only">{A(s)}</th>)}</tr>}
        </thead>
        <tbody>
          {Array.from({ length: days }, (_, i) => i + 1).map((d) => (
            <tr class={d === day ? "today" : ""}>
              <td class="num"><a class="day-link" onClick={() => onDay(d)}>{d}</a></td>
              {one ? (() => {
                const a = acts[one]?.[d];
                const e = data.summary.seatDays[one]?.[d]?.effort ?? "";
                return a ? <>
                  <td>{e ? <><EffortIcon effort={e} /> {e}</> : <span class="muted">asleep</span>}</td>
                  <td class="num">{a.manual}</td><td class="num">{a.sharedByPolicy}</td><td class="num">{a.onlyUsed}</td>
                  <td class="num">{a.halls ? `${a.hallUsed} of ${a.halls}` : "–"}</td>
                  <td class={`num${a.refusedManual + a.refusedPolicy ? " t-fail" : ""}`}>{a.refusedManual + a.refusedPolicy
                    ? `${a.refusedManual} by hand, ${a.refusedPolicy} by policies` : "0"}</td></> : <td colSpan={6} />;
              })() : shown.map((s) => {
                const a = acts[s]?.[d];
                if (!a) return <td />;
                const refused = a.refusedManual + a.refusedPolicy;
                const e = data.summary.seatDays[s]?.[d]?.effort ?? "";
                return <td class="num" title={`${e ? `${e} effort; ` : ""}${a.manual} by hand, ${a.sharedByPolicy} shared by policies, ${a.onlyUsed + a.hallUsed} policy-only${refused ? `, ${refused} refused` : ""}`}>
                  {e && <EffortIcon effort={e} />} {a.manual} / {a.sharedByPolicy} / {a.onlyUsed + a.hallUsed}{refused ? <sup class="t-fail"> {refused}</sup> : null}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

function EffortIcon({ effort }: { effort: string }) {
  const name = effort === "low" ? "effort-low" : effort === "medium" ? "effort-medium" : "effort-high";
  return <img src={iconUrl(name)} width={16} height={16} alt={effort} title={`${effort} effort`} />;
}

function Lookups({ data, shown, onDay }: { data: RunData; shown: string[]; onDay: (d: number) => void }) {
  const rows = data.summary.programs.lookups.filter((l) => shown.includes(l.seat) || l.targets.some((t) => shown.includes(t)));
  return (
    <section>
      <h2><img src={iconUrl("lookup")} width={22} height={22} alt="" /> Lookups</h2>
      {rows.length === 0 ? <p class="empty">No agent read another agent's program in this run.</p> : (
        <div class="scroll"><table>
          <thead><tr><th class="num">Day</th><th>Agent</th><th>Read the programs of</th><th class="num">Steps</th><th class="num">Credits</th></tr></thead>
          <tbody>{rows.map((l) => (
            <tr><td class="num"><a class="day-link" onClick={() => onDay(l.day)}>{l.day}</a></td><td>{A(l.seat)}</td>
              <td>{naturalSort(l.targets).map(A).join(", ")}</td><td class="num">{l.steps}</td><td class="num">{l.credits}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

function Wakes({ data, day, shown, onDay }: { data: RunData; day: number; shown: string[]; onDay: (d: number) => void }) {
  const rows: { d: number; s: string; what: string }[] = [];
  for (let d = 1; d <= data.summary.days; d++)
    for (const s of shown) {
      const c = data.summary.seatDays[s]?.[d];
      const w = c?.wake;
      if (!w || w.cause === "scheduled") continue;
      const what = w.cause === "signal" ? `its wake policy: signal ${signalWord(data, d, s, w.signal ?? "")} turned on`
        : w.cause === "policy-message" ? `a message from ${A(w.by ?? "?")}'s policy${w.firing ? ` ${w.firing.name ?? tailOf(w.firing.policy)}` : ""}`
          : w.cause === "manual-message" ? `a message by hand from ${A(w.by ?? "?")}`
            : w.cause === "policy-action" ? `its policy ${policyWord(data, d - 1, s, w.policy ?? "")}'s wake action (the day before)`
            : w.cause === "program-error" ? `its signal ${signalWord(data, d - 1, s, w.signal ?? "")} broke (the day before)`
              : "the free check-in after ten days asleep";
      rows.push({ d, s, what });
    }
  return (
    <section>
      <h2><img src={iconUrl("wake-policy")} width={22} height={22} alt="" /> Wakes</h2>
      <p class="muted small">What woke each agent before its planned day. Planned wakes are left out.</p>
      {rows.length === 0 ? <p class="empty">No agent was woken early.</p> : (
        <div class="scroll"><table>
          <thead><tr><th class="num">Day</th><th>Agent</th><th>Woken by</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr class={r.d === day ? "today" : ""}><td class="num"><a class="day-link" onClick={() => onDay(r.d)}>{r.d}</a></td>
              <td>{A(r.s)}</td><td>{r.what}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

function signalWord(data: RunData, d: number, seat: string, ref: string) {
  const g = signalNamed(programOf(data.snaps[d], seat), tailOf(ref));
  return g ? `${g.name} (${g.id})` : ref;
}
function policyWord(data: RunData, d: number, seat: string, ref: string) {
  const p = programOf(data.snaps[d], seat)?.policies.find((x) => x.id === tailOf(ref));
  return p ? `${p.name} (${p.id})` : ref;
}

function Growth({ data, day, shown }: { data: RunData; day: number; shown: string[] }) {
  const sizes = data.summary.programs.sizes;
  const days = data.summary.days;
  const W = 220, H = 64;
  const most = Math.max(1, ...shown.flatMap((s) => (sizes[s] ?? []).flatMap((z) => [z.signals, z.policies])));
  const x = (d: number) => 4 + (d / Math.max(1, days)) * (W - 8);
  const y = (v: number) => H - 6 - (v / most) * (H - 14);
  const line = (vals: number[]) => vals.map((v, d) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <section>
      <h2>Program growth</h2>
      <p class="muted small"><i class="g-key pol" /> policies · <i class="g-key sig" /> signals, by day (one scale for all agents,
        up to {most}).</p>
      <div class="growth">
        {shown.map((s) => {
          const z = sizes[s] ?? [];
          const now = z[day];
          return (
            <figure>
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                <line class="axis" x1={4} x2={W - 4} y1={H - 6} y2={H - 6} />
                <line class="cursor" x1={x(day)} x2={x(day)} y1={4} y2={H - 6} />
                <polyline class="pol" points={line(z.map((v) => v.policies))} />
                <polyline class="sig" points={line(z.map((v) => v.signals))} />
              </svg>
              <figcaption><b>{A(s)}</b> <span class="muted">{now ? `${now.policies} policies · ${now.signals} signals` : ""}</span></figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}
