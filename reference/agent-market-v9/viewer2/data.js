// data.js: the one data path. Reads a run's config.json and stream.jsonl, then keeps polling stream.jsonl with an
// HTTP Range request for the appended bytes until run_end, so replay and live use the same code.
// Time in the viewer is measured in rounds: t = 3.4 means 40% through the 4th round (step_start) of the run.

// Each round, the agents take their turns in the engine's apply_order, a beat apart. A turn lasts TURN of the round,
// and inside a turn the agent visits the places of its actions in this order. These are fractions of the turn.
export const TURN = 0.6;
export const SLOTS = {
  market: [0, 0.15],
  mine: [0.15, 0.3],
  forge: [0.3, 0.46],
  temple: [0.46, 0.6],
  dungeon: [0.6, 1],
};
const KINDS = Object.keys(SLOTS);
const PARTS = ["morning", "afternoon", "evening"];

export const num = v => Math.round(v).toLocaleString("en-US");
export const signed = v => (v < 0 ? "−" : "+") + num(Math.abs(v));
const cap = s => s.replace(/\b\w/g, c => c.toUpperCase());
const qty = o => Object.entries(o || {}).map(([k, v]) => (v > 1 ? v + "× " : "") + k);

// "claude-opus-5-5" becomes "Opus 5.5", "gpt-6.2-astra" becomes "GPT-6.2 Astra"
export function modelLabel(id) {
  const t = String(id || "?").replace(/^claude-/, "").split("-");
  if (t[0] === "gpt") return "GPT-" + (t[1] || "") + (t.length > 2 ? " " + cap(t.slice(2).join(" ")) : "");
  return t.map(cap).join(" ").replace(/(\d) (?=\d)/g, "$1.");
}

function bundle(assets) {
  const parts = qty(assets.items);
  if (assets.gems) parts.unshift(num(assets.gems) + " gems");
  return parts.join(", ") || "nothing";
}

// A visible feed row for every committed event, with an optional existing world action.
function displayV9(e, offers) {
  const o = e.outcome, seat = e.seat;
  const row = (kind, word, text, extra = {}) => ({ kind, word, text, seat, seq: e.seq, eventType: e.type, ...extra });
  const stop = (place, name, record) => ({ stop: { place, name, record } });
  switch (e.type) {
    case "market_opened": return row("shop", "market", "Market opened with " + o.listings.length + " lots.", { time: 0 });
    case "round_closed": return row("shop", "round", o.day_closed ? "Day " + e.day + " closed." : "Round closed.", { time: 0.97 });
    case "final_score": return row("shop", "score", "Final pooled score. " +
      Object.entries(o.totals).map(([team, score]) => team + " " + num(score)).join(", "), { time: 0.99 });
    case "wake_dispatched": return row("msg", "wake", "Wake dispatch recorded for " + seat + ".", { time: 0.01 });
    case "message_shown": return row("msg", "shown", "A message was shown to " + seat + ".", { time: 0.015 });
    case "message_undelivered": return row("msg", "undelivered", "A message to " + seat + " was not delivered.", { time: 0.96 });
    case "message_queued": return row("msg", "message", o.text, { message: { ...o, from: seat, tick: e.day - 1,
      team: o.team_alias === true, seq: e.seq, eventType: e.type } });
    case "status_set": return row("msg", "status", o.text ? seat + " set " + o.scope + " status: " + o.text
      : seat + " cleared " + o.scope + " status.");
    case "board_posted": return row("msg", "board", seat + " posted #" + o.post_id + " (" + o.type + "): " + o.text);
    case "board_deleted": return row("msg", "board", seat + " deleted post #" + o.post_id + ".");
    case "memory_set": return row("msg", "memory", seat + " updated its private note.");
    case "summary_noted": return row("msg", "summary", seat + ": " + o.text, { summary: o.text });
    case "request_opened": return row("gift", "request", seat + " requested " + o.qty + "× " + o.item
      + " through round " + o.due_round + (o.fulfiller ? " from " + o.fulfiller : "") + ".");
    case "request_changed": return row("gift", "request", o.owner + "’s request #" + o.request_id + " for " + o.item
      + ": " + o.status + " (" + o.remaining + " left).", { seat: seat ?? o.owner });
    case "order_changed": return row("gift", "order", o.supplier + " owes " + o.buyer + " " + o.term.qty + "× " + o.term.item
      + " by day " + o.term.due_day + ". " + o.status + " (" + o.delivered + " delivered).", { seat: o.supplier });
    case "action_rejected": return row("loss", "refused", seat + ": " + o.code + (o.listing_id ? " (lot #" + o.listing_id + ")" : ""));
    case "shop_bought":
    case "shop_sold": {
      const text = (e.type === "shop_bought" ? "bought " : "sold ") + o.qty + "× " + o.item + " for " + num(o.gems) + " gems";
      return row("shop", "market", seat + " " + text + (o.slot ? " from " + o.slot : "") + ".",
        stop("market", seat, { shop: text }));
    }
    case "gift_sent": return row("gift", "gift", seat + " gave " + bundle(o.give) + " to " + o.to + ".",
      stop("market", seat, { trade: { ...o, from: seat, gift: true } }));
    case "offer_opened": {
      offers.set(o.offer_id, o);
      const text = o.sender + " offered " + bundle(o.give) + " to " + o.to + " for " + bundle(o.get)
        + (o.order ? ". Order: " + o.order.qty + "× " + o.order.item + " by day " + o.order.due_day : "")
        + (o.note ? ". Note: " + o.note : "");
      return row("gift", "trade offer", text, stop("market", seat, { notice: text }));
    }
    case "offer_closed": {
      const offer = offers.get(o.offer_id), actor = seat ?? o.sender;
      offers.delete(o.offer_id);
      const text = "Offer #" + o.offer_id + " from " + o.sender + " to " + o.to + " was " + o.status + ".";
      const accepted = o.status === "accepted" && offer;
      return row("gift", "trade offer", text, { seat: actor, ...(accepted
        ? stop("market", o.sender, { trade: { ...offer, from: o.sender } })
        : stop("market", actor, { notice: text })) });
    }
    case "job_queued": return row(o.kind === "mine" ? "mine" : "forge", "job", seat + " queued " + o.kind + " #"
      + o.job_id + ": " + o.qty + "× " + o.item + " for " + o.to + ".");
    case "job_delivered": {
      const place = o.kind === "mine" ? "mine" : "forge";
      return row(place, place, o.maker + " delivered " + o.qty + "× " + o.item + " to " + o.to + ".",
        { seat: o.maker, ...stop(place, o.maker, o) });
    }
    case "gear_changed": return row("forge", "gear", seat + (o.equipped ? " equipped " : " removed ") + o.item + ".");
    case "gear_retired": return row("forge", "gear", o.owner + " wore out " + o.item + ".", { seat: o.owner });
    case "offering_made": return row("offer", "temple", o.owner + " offered the " + o.target + " set for "
      + num(o.gems) + " gems" + (o.automatic ? " at game close." : "."),
      { seat: o.owner, ...stop("temple", o.owner, { set: o.target, paid: o.gems }) });
    case "dungeon_resolved": {
      const d = o.quote.dungeon, result = o.won ? "won" : "lost";
      const record = { dungeon: d.name, tier: d.tier, boss: d.high, won: o.won, win_pct: o.quote.win_chance, net: o.net };
      return row(o.won ? "win" : "loss", "dungeon", seat + " " + result + " in " + d.name + ": " + signed(o.net)
        + " gems net.", stop("dungeon", seat, record));
    }
    default: return row("msg", "unknown event", "Unrecognized v9 event: " + e.type, { unknown: true });
  }
}

export class Run {
  constructor(name) {
    this.name = name;
    this.base = `../runs/${encodeURIComponent(name)}/`;
    this.steps = [];        // one per step_start: {tick, round, part, phase, events: []}
    this.days = [];         // per tick: {scores: {agent: score}, team: [a, b], step}, from tick_end
    this.agentDays = [];    // per tick: {agent: the agent_day event}
    this.pay = [0, 0];      // interview pay per team since the last tick_end (it is in no day-end score yet)
    this.eras = [{ era: 1, tick: 0 }];
    this.ended = false;
    this.offset = 0;        // bytes of stream.jsonl already read
    this.plans = [];        // cached per-step plans; cleared from the first step that changed
    this.listeners = [];
    this.v9Offers = new Map();
  }

  async load() {
    const get = async f => { const r = await fetch(this.base + f, { cache: "no-store" }); if (!r.ok) throw new Error(f + " " + r.status); return r.json(); };
    const live = await get("live.json").catch(() => null);
    if ([2, 3].includes(live?.projector_version)) {
      this.v9 = live;
      this.teams = live.roster.map(([name, members], team) => ({
        team, name, label: name, short: name, mono: "AB"[team], members
      }));
      this.agents = this.teams.flatMap(({ team, name, members }) =>
        members.map(seat => ({ name: seat, team, label: name, short: name, mono: seat[0] })));
      this.agents.forEach((a, i) => { a.i = i; });
      this.seats = this.agents.map(a => a.name);
      this.byName = Object.fromEntries(this.agents.map(a => [a.name, a]));
      await this.poll(true);
      if (!this.ended) this.timer = setInterval(() => this.poll(), 2000);
      return;
    }
    this.cfg = await get("config.json");
    this.board = live?.dungeon_board || null;   // the five dungeons of each era
    this.totals = await get("summary.json").then(x => ["Team A", "Team B"].map(k => x.teams[k].total), () => null);            // the official final result, once the run is over
    const a = this.cfg.args || {}, c = this.cfg.config || {};
    const teamKeys = String(a.teams || "").split(",").filter(Boolean);
    this.seats = Object.keys(this.cfg.seats);
    this.agents = this.seats.map((name, i) => {
      const key = this.cfg.seats[name];
      const ids = (this.cfg.models[name] || {})[key] || [key];
      const team = teamKeys.length ? Math.max(0, teamKeys.indexOf(key)) : (i < this.seats.length / 2 ? 0 : 1);
      const label = modelLabel(ids[0]), short = label.split(" ").filter(w => /^[a-z]+$/i.test(w) && !/^(low|medium|high|xhigh|max)$/i.test(w)).pop() || label;   // the model's name, not its effort
      return { name, i, team, model: ids[0], label, short, mono: short[0].toUpperCase() };
    });
    this.byName = Object.fromEntries(this.agents.map(x => [x.name, x]));
    this.teams = [0, 1].map(t => {
      const m = this.agents.filter(x => x.team === t);
      return { team: t, name: "Team " + "AB"[t], label: m[0]?.label || "?", short: m[0]?.short || "?", mono: m[0]?.mono || "?", members: m.map(x => x.name) };
    });
    // Decision 7: v8.1 presets (runs 26-65) with messaging on never delivered messages to their recipients.
    this.undelivered = !!a.v81 && !!(a.messaging ?? c.messaging);
    await this.poll(true);
    if (!this.ended) this.timer = setInterval(() => this.poll(), 2000);
  }

  async poll(first) {
    if (this.busy) return;
    this.busy = true;
    try {
      const headers = this.offset ? { Range: `bytes=${this.offset}-` } : {};
      const r = await fetch(this.base + "stream.jsonl", { cache: "no-store", headers });
      if (first && !r.ok) throw new Error("stream.jsonl " + r.status);
      if (r.status === 416 || !r.ok) return;
      let bytes = new Uint8Array(await r.arrayBuffer());
      if (r.status === 200 && this.offset) bytes = bytes.subarray(this.offset);   // server ignored Range
      const end = bytes.lastIndexOf(10);                                            // keep a partial last line
      if (end < 0) return;
      const text = new TextDecoder().decode(bytes.subarray(0, end));
      this.offset += end + 1;
      const firstChanged = Math.max(0, this.steps.length - 1);
      for (const line of text.split("\n")) if (line.trim()) this.add(JSON.parse(line));
      this.plans.length = Math.min(this.plans.length, firstChanged);
      if (this.ended && this.timer) clearInterval(this.timer);
      this.listeners.forEach(f => f());
    } catch (e) { if (first) throw e; console.warn("stream poll failed", e); }
    finally { this.busy = false; }
  }

  add(e) {
    if (this.v9) {
      this.addV9(e);
      return;
    }
    const step = this.steps[this.steps.length - 1];
    switch (e.type) {
      case "run_start": this.start = e; return;
      case "run_end": this.ended = true; return;
      case "step_start":
        this.steps.push({ i: this.steps.length, tick: e.tick, round: e.round, phase: e.phase,
          part: PARTS.includes(e.part) ? e.part : PARTS[(e.round || 1) - 1] || "evening", events: [] });
        return;
      case "apply_order": if (step) step.order = e.order; return;
      case "era_start": this.eras.push({ era: e.era, tick: e.tick }); return;
      case "tick_end": {
        const scores = {}, team = [0, 0];
        for (const [n, s] of Object.entries(e.scores)) { scores[n] = s.score; team[this.byName[n]?.team ?? 0] += s.score; }
        this.days[e.tick] = { scores, team, step: this.steps.length - 1 };
        this.pay = [0, 0];
        return;
      }
      case "agent_day": (this.agentDays[e.tick] ||= {})[e.agent] = e; return;
      case "chronicle": this.pay[this.byName[e.agent]?.team ?? 0] += e.paid || 0; break;
      case "message": if (!Array.isArray(e.record.to)) e.record.to = [e.record.to]; break;
    }
    if (step) step.events.push(e);
  }

  addV9(event) {
    let step = this.steps[this.steps.length - 1];
    if (step?.round !== event.round) {
      step = { i: this.steps.length, tick: event.day - 1, round: event.round,
        part: event.part, phase: "work", events: [] };
      this.steps.push(step);
    }
    const data = event.outcome;
    if (event.type === "market_opened" && data.era !== this.eraAt(step.tick)) {
      this.eras.push({ era: data.era, tick: step.tick });
    }
    if (event.type === "round_closed") {
      step.order = data.order;
      if (data.day_closed) {
        this.days[step.tick] = { scores: {}, team: this.teams.map(t => data.totals[t.name]), step: step.i };
      }
    } else if (event.type === "final_score") {
      this.v9Final = this.teams.map(t => data.totals[t.name]);
      this.ended = true;
    }
    step.events.push({ ...event, display: displayV9(event, this.v9Offers) });
  }

  get length() { return this.steps.length; }
  get nDays() { return this.v9?.n_days || this.start?.n_ticks || 20; }
  eraAt(tick) { let era = 1; for (const x of this.eras) if (x.tick <= tick) era = x.era; return era; }
  // The final team totals: summary.json's when it is there, else the last day's scores plus the interview pay after it.
  get final() { if (this.v9) return this.v9Final || null; const d = this.days[this.days.length - 1]; return this.ended && d ? this.totals || d.team.map((v, k) => v + this.pay[k]) : null; }

  // The five entrances of an era, the boss last: names from live.json's board, else the dungeons seen in that era.
  entrances(era) {
    let list = this.board?.[era - 1];
    if (!list) {
      const seen = new Map();
      for (const s of this.steps) for (const e of s.events) {
        const record = this.v9 && this.eraAt(s.tick) === era && e.type === "dungeon_resolved"
          ? e.display.stop.record : e.type === "dungeon" && e.record.era === era ? e.record : null;
        if (record) seen.set(record.dungeon, record);
      }
      list = [...seen.values()].map(r => ({ name: r.dungeon, tier: r.tier, boss: r.boss }));
    }
    return [...list].sort((a, b) => a.boss - b.boss || a.tier - b.tier).slice(0, 5).map(d => ({ name: d.name, tier: d.tier, boss: !!d.boss }));
  }

  // Everything the world shows during round i: each agent's stops, the bubbles, the screen marks and feed lines.
  plan(i) {
    for (let k = this.plans.length; k <= i && k < this.steps.length; k++) this.plans[k] = this.buildPlan(k);
    return this.plans[i];
  }

  buildPlan(i) {
    const s = this.steps[i], era = this.eraAt(s.tick), ents = this.entrances(era);
    const entIndex = n => {
      const k = ents.findIndex(x => x.name === n);
      return k >= 0 ? (ents[k].boss ? 4 : k) : Math.abs([...n].reduce((h, c) => h * 31 + c.charCodeAt(0), 7)) % 4;
    };
    const acts = Object.fromEntries(this.seats.map(n => [n, { market: [], mine: [], forge: [], temple: [], dungeon: [], summary: "", results: [] }]));
    const msgs = [], marks = [], log = [], gifts = [];
    const push = (n, kind, x) => { if (acts[n]) acts[n][kind].push(x); };
    for (const e of s.events) {
      if (this.v9) {
        const d = e.display;
        if (d.stop) push(d.stop.name, d.stop.place, d.stop.record);
        if (d.message) msgs.push(d.message);
        else if (acts[d.seat] && d.summary !== undefined) acts[d.seat].summary = d.summary;
        else if (acts[d.seat] && e.type !== "wake_dispatched") acts[d.seat].results.push(d.text);
        continue;
      }
      const r = e.record;
      if (e.type === "dungeon") push(r.agent, "dungeon", r);
      else if (e.type === "redemption") push(r.agent, "temple", r);
      else if (e.type === "forge") push(r.smith, /mining/.test(r.kind || "") ? "mine" : "forge", r);
      else if (e.type === "trade") push(r.from, "market", { trade: r });
      else if (e.type === "message") msgs.push(r);
      else if (e.type === "reply_received" && acts[e.agent]) acts[e.agent].summary = e.action_summary || "";
      else if (e.type === "applied" && acts[e.agent]) {
        acts[e.agent].results = e.results || [];
        for (const line of e.results || []) if (/^shop: (bought|sold|rejected)/.test(line)) push(e.agent, "market", { shop: line.slice(6) });
      }
    }
    // Turns: the engine applied the replies in apply_order, so the agents set off in that order, a beat apart.
    const order = [...new Set([...(s.order || []), ...this.seats])].filter(n => acts[n]);
    const gap = (0.95 - TURN) / Math.max(1, order.length - 1), start = n => 0.03 + order.indexOf(n) * gap;
    const agents = {};
    for (const n of order) {
      const a = acts[n], stops = [];
      for (const kind of KINDS) if (a[kind].length) {
        const t0 = start(n) + SLOTS[kind][0] * TURN, t1 = start(n) + SLOTS[kind][1] * TURN, recs = a[kind], st = { kind, place: kind, t0, t1, recs };
        if (kind === "dungeon") {
          if (this.v9) {
            const length = (t1 - t0) / recs.length;
            recs.forEach((r, j) => stops.push({ ...st, place: "dg" + entIndex(r.dungeon), name: r.dungeon,
              t0: t0 + length * j, t1: t0 + length * (j + 1), res: r.won ? "win" : "loss", recs: [r] }));
            continue;
          }
          const last = recs[recs.length - 1], raid = (recs[0].raid || []).length > 1 ? [recs[0].dungeon, ...[...recs[0].raid].sort()].join("|") : null;
          Object.assign(st, { place: "dg" + entIndex(recs[0].dungeon), name: recs[0].dungeon, raid, res: last.won ? "win" : last.catastrophe ? "cat" : "loss" });
        } else if (kind === "forge" || kind === "mine") st.items = recs.map(r => r.item);
        stops.push(st);
      }
      if (!stops.length) stops.push({ kind: "home", place: "home", t0: 0.02, t1: 0.3, recs: [] });
      agents[n] = { stops, summary: a.summary, results: a.results };
    }
    // a raid goes in together: every member waits for the last one to arrive
    const dg = Object.values(agents).flatMap(a => a.stops.filter(st => st.kind === "dungeon"));
    for (const st of dg) if (st.raid) st.late = Math.max(...dg.filter(x => x.raid === st.raid).map(x => x.t0));
    for (const st of dg) {
      if (st.late) { st.t1 += st.late - st.t0; st.t0 = st.late; }
      st.out = st.t0 + (st.t1 - st.t0) * 0.62;
    }
    // marks (one coloured entry on a place's screen) and feed lines, in the order things happen
    const mark = (place, t, kind, tip, n = "") => marks.push({ place, t, kind, tip, n });
    for (const n of order) for (const st of agents[n].stops) {
      const mid = st.t0 + (st.t1 - st.t0) * 0.45;
      if (st.kind === "market") st.recs.forEach((x, j) => {
        const t = mid + 0.008 * j;
        if (x.trade) {
          const r = x.trade, give = qty(r.give.items), get = qty(r.get?.items);
          if (r.give.gems) give.push(num(r.give.gems) + " gems");
          if (r.get?.gems) get.push(num(r.get.gems) + " gems");
          const text = r.gift ? `${n} gave ${give.join(", ") || "nothing"} to ${r.to}` : `${n} traded ${give.join(", ") || "nothing"} to ${r.to} for ${get.join(", ") || "nothing"}`;
          mark("market", t, "gift", text);
          log.push({ t, kind: "gift", word: r.gift ? "gift" : "trade", text });
          gifts.push({ from: n, to: r.to, t0: t, t1: t + 0.1 });
        } else if (x.notice) mark("market", t, "gift", x.notice);
        else if (/^rejected/.test(x.shop)) log.push({ t, kind: "shop", word: "market", text: `${n} missed a lot: ${x.shop.replace(/^rejected: /, "")}` });
        else { const text = `${n} ${x.shop.replace(/(\d)x /g, "$1× ")}`; mark("market", t, "shop", text); log.push({ t, kind: "shop", word: "market", text }); }
      });
      else if (st.kind === "mine") {
        const text = `${n} mined ${st.recs.map(r => `${r.qty || 1}× ${r.item}`).join(", ")}`;
        mark("mine", mid, "mine", text, st.recs.length); log.push({ t: mid, kind: "mine", word: "mine", text });
      } else if (st.kind === "forge") {
        const text = `${n} forged ${st.recs.map(r => r.item + (r.to && r.to !== n ? ` (for ${r.to})` : "")).join(", ")}`;
        mark("forge", mid, "forge", text, st.recs.length); log.push({ t: mid, kind: "forge", word: "forge", text });
      } else if (st.kind === "temple") st.recs.forEach((r, j) => {
        const text = `${n} offered the ${r.set} set for ${num(r.paid)} gems`;
        mark("temple", mid + 0.01 * j, "offer", text); log.push({ t: mid + 0.01 * j, kind: "offer", word: "temple", text });
      });
      else if (st.kind === "dungeon") st.recs.forEach((r, j) => {
        const t = st.out + (st.t1 - st.out) * 0.5 * j / st.recs.length, res = r.won ? "win" : r.catastrophe ? "cat" : "loss";
        const word = { win: "won", loss: "lost", cat: "catastrophe" }[res], place = "dg" + entIndex(r.dungeon);
        const where = `${r.dungeon} (tier ${r.tier}${r.boss ? ", boss" : ""}, ${Math.round(r.win_pct * 100)}% to win)`;
        const broke = r.catastrophe && r.shattered ? `; ${r.shattered.length} items shattered` : "";
        mark(place, t, res, `${n} ${res === "cat" ? "hit a catastrophe" : word} in ${r.dungeon}${r.raid?.length > 1 ? " (raid)" : ""}: ${signed(r.net)} gems net${broke}`);
        if (r.raid && r.raid.length > 1) {
          const key = st.raid + "#" + j, old = log.find(x => x.raidKey === key);        // one feed line per raid run
          if (old) old.text += `, ${n} ${signed(r.net)}`;
          else log.push({ t, kind: res, word: "raid", raidKey: key, text: `Raid by ${r.raid.join(", ")} in ${where}: ${word}${broke}. Net gems: ${n} ${signed(r.net)}` });
        } else log.push({ t, kind: res, word: "dungeon", text: `${n} ${res === "cat" ? "hit a catastrophe" : word} in ${where}: ${signed(r.net)} gems net${broke}` });
      });
    }
    // bubbles: each message goes up when its writer takes its turn, and stays a short while
    if (this.v9) {
      log.length = 0;
      for (const { display } of s.events)
        if (!display.message) log.push({ ...display, t: display.time ?? (acts[display.seat] ? start(display.seat) : 0.96) });
    }
    const said = {};
    const bubbles = msgs.map(m => ({ ...m, t: start(m.from) + 0.03 * ((said[m.from] = (said[m.from] || 0) + 1) - 1), part: s.part,
      audience: m.team ? "Team" : m.to.join(", ") }));
    bubbles.forEach(b => {
      const next = bubbles.find(x => x.from === b.from && x.t > b.t);
      b.tEnd = Math.min(next ? next.t : 1, b.t + 0.25);
      log.push({ t: b.t, kind: "msg", word: "message", text: `${b.from} to ${b.audience}: ${b.text}`, msg: b,
        ...(this.v9 ? { seq: b.seq, eventType: b.eventType } : {}) });
    });
    marks.sort((a, b) => a.t - b.t);
    log.sort((a, b) => a.t - b.t);
    return { step: s, era, ents, agents, marks, gifts, bubbles, log, order };
  }

  notices(i, faction, fraction) {
    const posts = new Map(), statuses = new Map();
    for (let j = 0; j <= i; j++) {
      const visible = new Set(this.plan(j).log.filter(line => j < i || line.t <= fraction).map(line => line.seq));
      for (const e of this.steps[j].events) {
        if (!visible.has(e.seq)) continue;
        const o = e.outcome, ally = this.byName[e.seat]?.team === faction;
        if (e.type === "board_posted" && ally) posts.set(o.post_id, e);
        if (e.type === "board_deleted" && ally) posts.delete(o.post_id);
        if (e.type === "status_set" && (ally || o.scope === "global")) {
          const key = JSON.stringify([e.seat, o.scope]);
          if (o.text) statuses.set(key, e);
          else statuses.delete(key);
        }
      }
    }
    return { posts: [...posts.values()], statuses: [...statuses.values()] };
  }
}

export async function listRuns() {
  try {
    const html = await (await fetch("../runs/", { cache: "no-store" })).text();
    return [...html.matchAll(/href="([^"?/]+)\/"/g)].map(m => decodeURIComponent(m[1]))
      .filter(n => /^ai-only-\d+|(?:^|[-_])v9(?:[-_]|$)/.test(n))
      .sort((a, b) => (parseInt(b.slice(8)) - parseInt(a.slice(8))) || b.localeCompare(a));
  } catch { return []; }
}
