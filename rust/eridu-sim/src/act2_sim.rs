//! Full Act II deterministic simulation engine (`open_day` + `resolve_day` with `{seat: {}}`).
//!
//! Designed for 0-delta parity against canonical `eridu/engine.py` + `eridu/machine.py` across
//! all five v13 reference cities while running 300 days on 300k-420k buildings in seconds.

use crate::act2_eval::{compile_expr, eval_expr, EvalRunCtx, Expr};
use crate::act2_state::{
    parse_id_num, val_opt_to_json, BType, BuiltMonument, FlagState, Good, Listing, MessageData,
    MonumentProject, OrderData, Pending, SimState, NUM_GOODS,
};
use crate::rules as R;
use crate::vm::{Val, VmError};
use indexmap::IndexMap;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::rc::Rc;
use std::time::Instant;

const ECON_VERBS: [&str; 8] = ["build", "upgrade", "demolish", "give", "take", "deliver", "sell", "fill"];
const MARKET_FREE_VERBS: [&str; 3] = ["give", "take", "fill"];
const NO_SNAP_VERBS: [&str; 7] = [
    "priority", "raise_flag", "clear_flag", "set_signal", "add_signal", "pulse", "clear_signal",
];

const HOUSE_TAX: [i64; 5] = [0, 1, 3, 7, 15];
const HOUSE_WORKERS: [i64; 5] = [0, 2, 5, 9, 14];
const UPKEEP: [i64; 4] = [0, 1, 2, 3];
const RATE: [i64; 4] = [0, 2, 3, 4];
const SLOTS: [i64; 4] = [0, 2, 4, 6];

#[derive(Debug, Clone)]
pub enum ForSource {
    Range(Expr),
    Buildings(Expr, Option<Expr>),
    Orders(Expr),
    Agents(Expr),
    Listings(Expr),
}

#[derive(Debug, Clone)]
pub enum CompiledStep {
    If(Expr, Rc<[CompiledStep]>, Rc<[CompiledStep]>),
    While(Expr, Rc<[CompiledStep]>),
    Let(String, Expr),
    For(String, ForSource, Rc<[CompiledStep]>),
    Try(Rc<[CompiledStep]>),
    Break,
    Return,
    WriteOp(String, String, Option<Expr>), // verb, ref, val_expr
    Priority(Vec<String>),
    FlagOp(String, String, Option<Expr>), // verb, flag_name, bool_expr
    GroupMessage(Vec<Expr>, Expr),
    Action(String, Vec<Expr>),
}

fn compile_steps(steps: &[Value]) -> Rc<[CompiledStep]> {
    let mut out = Vec::with_capacity(steps.len());
    for st in steps {
        let Some(arr) = st.as_array() else { continue; };
        let Some(verb_raw) = arr.first().and_then(Value::as_str) else { continue; };
        let verb = verb_raw.trim().to_ascii_lowercase();
        match verb.as_str() {
            "if" => {
                let cond = compile_expr(&arr[1]);
                let th = arr.get(2).and_then(Value::as_array).map(|a| compile_steps(a)).unwrap_or_else(|| Rc::from([]));
                let el = arr.get(3).and_then(Value::as_array).map(|a| compile_steps(a)).unwrap_or_else(|| Rc::from([]));
                out.push(CompiledStep::If(cond, th, el));
            }
            "while" => {
                let cond = compile_expr(&arr[1]);
                let body = arr.get(2).and_then(Value::as_array).map(|a| compile_steps(a)).unwrap_or_else(|| Rc::from([]));
                out.push(CompiledStep::While(cond, body));
            }
            "let" => {
                let name = arr[1].as_str().unwrap_or("").to_string();
                let val_e = compile_expr(&arr[2]);
                out.push(CompiledStep::Let(name, val_e));
            }
            "for" => {
                let vname = arr[1].as_str().unwrap_or("").to_string();
                let src_arr = arr[2].as_array().unwrap();
                let skind = src_arr[0].as_str().unwrap_or("").trim().to_ascii_lowercase();
                let fsrc = match skind.as_str() {
                    "range" => ForSource::Range(compile_expr(&src_arr[1])),
                    "buildings" => ForSource::Buildings(
                        compile_expr(&src_arr[1]),
                        src_arr.get(2).map(compile_expr),
                    ),
                    "orders" => ForSource::Orders(compile_expr(&src_arr[1])),
                    "agents" => ForSource::Agents(compile_expr(&src_arr[1])),
                    "listings" => ForSource::Listings(compile_expr(&src_arr[1])),
                    _ => ForSource::Range(Expr::Lit(Val::Int(0))),
                };
                let body = arr.get(3).and_then(Value::as_array).map(|a| compile_steps(a)).unwrap_or_else(|| Rc::from([]));
                out.push(CompiledStep::For(vname, fsrc, body));
            }
            "try" => {
                let body = arr.get(1).and_then(Value::as_array).map(|a| compile_steps(a)).unwrap_or_else(|| Rc::from([]));
                out.push(CompiledStep::Try(body));
            }
            "break" => out.push(CompiledStep::Break),
            "return" => out.push(CompiledStep::Return),
            "set_signal" | "add_signal" | "pulse" | "clear_signal" => {
                let r = arr[1].as_str().unwrap_or("").to_string();
                let ve = arr.get(2).map(compile_expr);
                out.push(CompiledStep::WriteOp(verb, r, ve));
            }
            "priority" => {
                let items = arr
                    .get(1)
                    .and_then(Value::as_array)
                    .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
                    .unwrap_or_default();
                out.push(CompiledStep::Priority(items));
            }
            "raise_flag" | "clear_flag" => {
                let fname = arr[1].as_str().unwrap_or("").to_string();
                out.push(CompiledStep::FlagOp(verb, fname, None));
            }
            "flag" => {
                let fname = arr[1].as_str().unwrap_or("").to_string();
                let be = compile_expr(&arr[2]);
                out.push(CompiledStep::FlagOp(verb, fname, Some(be)));
            }
            "group_message" => {
                let recs = arr
                    .get(1)
                    .and_then(Value::as_array)
                    .map(|a| a.iter().map(compile_expr).collect())
                    .unwrap_or_default();
                let txt = compile_expr(&arr[2]);
                out.push(CompiledStep::GroupMessage(recs, txt));
            }
            _ => {
                let args = arr[1..].iter().map(compile_expr).collect();
                out.push(CompiledStep::Action(verb, args));
            }
        }
    }
    out.into()
}

pub struct CompiledPolicy {
    pub when: Expr,
    pub do_steps: Rc<[CompiledStep]>,
    pub else_steps: Rc<[CompiledStep]>,
}

pub struct Act2Engine {
    pub st: SimState,
    pub sig_exprs: HashMap<(usize, String), Expr>,
    pub pol_compiled: HashMap<(usize, String), CompiledPolicy>,
    pub plan_components: Vec<Vec<((usize, String), Vec<(usize, String)>)>>,
    /// Remaining policies not in any component with writes (or broken imports), in sorted `(seat_name, pol_name)` order.
    pub tail_policies: Vec<(usize, String)>,
    // Reusable O(1) stamp buffers for `exec_priority` (zero hashing, zero alloc)
    prio_stamp: Vec<u32>,
    listed_stamp: Vec<u32>,
    stamp_gen: u32,
    // Phase timing accumulators (seconds)
    pub prof_open_s: f64,
    pub prof_settle_s: f64,
    pub prof_policies_s: f64,
    pub prof_prod_s: f64,
    pub prof_cons_s: f64,
    pub prof_close_s: f64,
}

impl Act2Engine {
    pub fn from_json(raw: Value) -> Self {
        let st = SimState::from_json(raw);
        let mut sig_exprs = HashMap::new();
        let mut pol_compiled = HashMap::new();

        for (si, s) in st.seats.iter().enumerate() {
            if let Some(ref m) = s.auto.machine {
                for (sid, sig) in &m.signals {
                    if let Some(ref ex) = sig.expr_raw {
                        sig_exprs.insert((si, sid.clone()), compile_expr(ex));
                    }
                }
                for (pid, pol) in &m.policies {
                    pol_compiled.insert(
                        (si, pid.clone()),
                        CompiledPolicy {
                            when: compile_expr(&pol.when_raw),
                            do_steps: compile_steps(&pol.do_raw),
                            else_steps: compile_steps(&pol.else_raw),
                        },
                    );
                }
            }
        }

        let mut plan_components = Vec::new();
        if let Some(comps) = st.machine_plan.get("components").and_then(Value::as_array) {
            for comp in comps {
                let mut cvec = Vec::new();
                if let Some(pairs) = comp.as_array() {
                    for pair in pairs {
                        if let Some(pa) = pair.as_array() {
                            if pa.len() >= 2 {
                                if let Some((sn, kn)) = parse_node_pair(&pa[0], &st) {
                                    let mut kids = Vec::new();
                                    if let Some(ka) = pa[1].as_array() {
                                        for k in ka {
                                            if let Some(kn_pair) = parse_node_pair(k, &st) {
                                                kids.push(kn_pair);
                                            }
                                        }
                                    }
                                    cvec.push(((sn, kn), kids));
                                }
                            }
                        }
                    }
                }
                plan_components.push(cvec);
            }
        }

        // Remaining policies sorted by seat name (lexicographic, matching `for seat in sorted(machines)`),
        // then by `policies[k]["name"]`.
        let mut seat_order_lex: Vec<usize> = (0..st.seats.len()).collect();
        seat_order_lex.sort_by(|&a, &b| st.seats[a].name.cmp(&st.seats[b].name));
        let mut tail_policies = Vec::new();
        for si in seat_order_lex {
            if let Some(ref m) = st.seats[si].auto.machine {
                let mut keys: Vec<(&str, &str)> = m
                    .policies
                    .iter()
                    .filter(|(_, p)| p.import_broken || (p.writes_do.is_empty() && p.writes_else.is_empty()))
                    .map(|(k, p)| (k.as_str(), p.name.as_str()))
                    .collect();
                keys.sort_by(|a, b| a.1.cmp(b.1));
                for (k, _) in keys {
                    tail_policies.push((si, k.to_string()));
                }
            }
        }

        Act2Engine {
            st,
            sig_exprs,
            pol_compiled,
            plan_components,
            tail_policies,
            prio_stamp: Vec::new(),
            listed_stamp: Vec::new(),
            stamp_gen: 0,
            prof_open_s: 0.0,
            prof_settle_s: 0.0,
            prof_policies_s: 0.0,
            prof_prod_s: 0.0,
            prof_cons_s: 0.0,
            prof_close_s: 0.0,
        }
    }

    #[inline]
    fn bump_eid(&mut self) -> Option<String> {
        if self.st.switches.machines {
            let n = self.st.next_eid;
            self.st.next_eid = n + 1;
            Some(format!("d{}:e{n}", self.st.day))
        } else {
            None
        }
    }

    #[inline]
    fn bump_eid_fast(&mut self) {
        if self.st.switches.machines {
            self.st.next_eid += 1;
        }
    }

    #[inline]
    fn bump_flow_fast(&mut self, qty: i64) {
        if qty != 0 && self.st.switches.machines {
            self.st.next_eid += 1;
        }
    }

    pub fn step_day(&mut self, day_order: &[usize]) {
        let t0 = Instant::now();
        self.open_day(day_order);
        self.prof_open_s += t0.elapsed().as_secs_f64();
        self.resolve_day_empty(day_order);
    }

    fn open_day(&mut self, day_order: &[usize]) {
        self.st.day += 1;
        let day = self.st.day;
        let n_seats = self.st.seats.len();
        self.st.today_order = day_order.to_vec();
        self.st.last_contested.clear();
        self.st.next_eid = 1;

        if self.st.switches.guild_halls {
            for si in 0..n_seats {
                let mut tot = 0i64;
                for lvl in 1..=3 {
                    for &bn in &self.st.by_stl[si][BType::GuildHall as usize][lvl] {
                        let idx = self.st.bnum_to_idx[bn as usize] as usize;
                        tot += self.st.buildings[idx].staffed as i64;
                    }
                }
                self.st.today_hall_actions[si] = tot;
            }
        }
        if let Some(ref mut mons) = self.st.monuments {
            mons.daily.clear();
        }

        // day_started
        self.bump_eid_fast();

        // Tax + workers per seat (fixed order)
        let has_gh = self
            .st
            .monuments
            .as_ref()
            .map(|m| !m.built.is_empty())
            .unwrap_or(false);
        for si in 0..n_seats {
            let act_counts = self.st.seat_house_active[si];
            let mut tax = act_counts[1] * HOUSE_TAX[1]
                + act_counts[2] * HOUSE_TAX[2]
                + act_counts[3] * HOUSE_TAX[3]
                + act_counts[4] * HOUSE_TAX[4];
            let mut workers_h = act_counts[1] * HOUSE_WORKERS[1]
                + act_counts[2] * HOUSE_WORKERS[2]
                + act_counts[3] * HOUSE_WORKERS[3]
                + act_counts[4] * HOUSE_WORKERS[4];
            if has_gh {
                if let Some(ref mons) = self.st.monuments {
                    for m in &mons.built {
                        if m.kind == "great house" && m.owner == si {
                            if let Some(ref acts) = m.active {
                                for &a in acts {
                                    tax += HOUSE_TAX[a as usize];
                                    workers_h += HOUSE_WORKERS[a as usize];
                                }
                            }
                        }
                    }
                }
            }
            self.st.receive_coin(si, tax);
            self.bump_flow_fast(tax);
            self.st.seats[si].workers = workers_h.max(2);
            self.bump_eid_fast(); // population_changed
        }

        // Traders announce / open + daily trader index refresh
        self.st.refresh_today_traders();
        let mut tvnums: Vec<u32> = self.st.today_visible_traders.clone();
        tvnums.sort_unstable();
        for vnum in tvnums {
            let (ann, open, close) = {
                let t = &self.st.traders[&vnum];
                (self.st.effective_announce(t), t.open, t.close)
            };
            if ann == day && day <= close {
                self.bump_eid_fast();
            }
            if open == day {
                self.bump_eid_fast();
            }
        }

        // A.activate
        for si in 0..n_seats {
            let fp = std::mem::take(&mut self.st.seats[si].auto.flag_pending);
            for (fname, raised) in fp {
                let entry = self.st.seats[si]
                    .auto
                    .flags
                    .entry(fname)
                    .or_insert(FlagState { raised: false, version: 0 });
                if entry.raised != raised {
                    entry.raised = raised;
                    entry.version += 1;
                    self.bump_eid_fast();
                }
            }
            let sleep_pend = self.st.seats[si].auto.sleep_pending.take();
            if let Some(pending) = sleep_pend {
                let keep_existing = match &self.st.seats[si].auto.sleep {
                    None => false,
                    Some(cur) => {
                        !(cur.get("until").and_then(Value::as_str) == Some("wake_policy")
                            && pending.get("until").and_then(Value::as_str) != Some("wake_policy"))
                    }
                };
                if !keep_existing {
                    let since = self.st.seats[si]
                        .auto
                        .sleep
                        .as_ref()
                        .and_then(|s| s.get("since"))
                        .and_then(Value::as_i64)
                        .unwrap_or(day);
                    let mut obj = pending.as_object().cloned().unwrap_or_default();
                    obj.insert("since".into(), Value::from(since));
                    self.st.seats[si].auto.sleep = Some(Value::Object(obj));
                    self.bump_eid_fast();
                }
            }
            if let Some(en) = self.st.seats[si].auto.effort_next.take() {
                self.st.seats[si].auto.effort = en;
            }
        }

        // A.wake_gate
        let thrift = self.st.switches.thrift;
        let machines_on = self.st.switches.machines;
        let sleep_on = self.st.switches.sleep;
        let mut awake = Vec::new();
        for si in 0..n_seats {
            self.st.seats[si].auto.wake_effort = None;
            self.st.seats[si].auto.trigger = None;
            self.st.seats[si].auto.free_wake = false;
            let wp = if machines_on {
                self.st.seats[si].auto.machine.as_mut().and_then(|m| m.wake_pending.take())
            } else {
                None
            };
            let sleep_opt = if sleep_on { self.st.seats[si].auto.sleep.clone() } else { None };
            let Some(sleep) = sleep_opt else {
                awake.push(si);
                self.st.seats[si].auto.awake = true;
                if let Some(w) = wp {
                    if let Some(ef) = w.get("effort").and_then(Value::as_str) {
                        self.st.seats[si].auto.wake_effort = Some(ef.to_string());
                    }
                }
                continue;
            };
            let mut cause: Option<String> = None;
            let mut effort: Option<String> = None;
            let mut trigger: Option<String> = None;
            if let Some(until) = sleep.get("until").and_then(Value::as_i64) {
                if until <= day {
                    cause = Some("scheduled".into());
                }
            }
            if cause.is_none() {
                if let Some(ref w) = wp {
                    cause = Some(format!("policy:{}", w.get("policy").and_then(Value::as_str).unwrap_or("")));
                    effort = w.get("effort").and_then(Value::as_str).map(str::to_string);
                }
            }
            let wake_pol = self.st.seats[si].auto.wake_policy.clone();
            let policy_effort = if thrift {
                Some(
                    wake_pol
                        .as_ref()
                        .and_then(|w| w.get("effort"))
                        .and_then(Value::as_str)
                        .unwrap_or("low")
                        .to_string(),
                )
            } else {
                None
            };
            if cause.is_none() {
                if let Some(sigs_arr) = wake_pol.as_ref().and_then(|w| w.get("signals")).and_then(Value::as_array) {
                    if machines_on {
                        if let Some(ref m) = self.st.seats[si].auto.machine {
                            for r in sigs_arr {
                                if let Some(rs) = r.as_str() {
                                    let sig = m
                                        .signals
                                        .get(rs)
                                        .or_else(|| m.sig_name_to_id.get(rs).and_then(|id| m.signals.get(id)));
                                    if let Some(sg) = sig {
                                        if sg.rose {
                                            cause = Some(format!("wake_policy:signal:{}/{}", self.st.seats[si].name, sg.sid));
                                            effort = policy_effort.clone();
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if cause.is_none() {
                if let Some(from_val) = wake_pol.as_ref().and_then(|w| w.get("from")) {
                    let from_any = from_val.as_str() == Some("any");
                    let from_list: Vec<usize> = from_val
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(|x| x.as_str().and_then(|s| self.st.resolve_seat(s)))
                                .collect()
                        })
                        .unwrap_or_default();
                    let source_any = wake_pol
                        .as_ref()
                        .and_then(|w| w.get("source"))
                        .and_then(Value::as_str)
                        .unwrap_or("any")
                        == "any";
                    let since = sleep.get("since").and_then(Value::as_i64).unwrap_or(0);
                    let mut mids: Vec<u32> = self.st.active_messages.clone();
                    mids.sort_unstable();
                    for mid in mids {
                        let m = &self.st.messages[&mid];
                        if m.broadcast
                            || m.delivery.get(&si).map(String::as_str) != Some("queued")
                            || m.from == si
                            || (!from_any && !from_list.contains(&m.from))
                            || m.day < since
                            || m.due > day
                            || (!source_any && m.source != "manual")
                        {
                            continue;
                        }
                        let by_pol = m.source == "policy";
                        cause = Some(format!("wake_policy:message:{}", self.st.seats[m.from].name));
                        effort = policy_effort.clone();
                        trigger = Some(m.id.clone());
                        if by_pol {
                            self.st.seats[si].auto.policy_wake_day = Some(day);
                        }
                        break;
                    }
                }
            }
            if cause.is_none() && machines_on {
                if let Some(ref m) = self.st.seats[si].auto.machine {
                    if let Some(ref brk) = m.broke {
                        for b in brk {
                            if b.get("day").and_then(Value::as_i64) == Some(day - 1) {
                                if let Some(sid) = b.get("signal").and_then(Value::as_str) {
                                    if let Some(sg) = m.signals.get(sid) {
                                        if Some(sg.version) == b.get("version").and_then(Value::as_i64) {
                                            cause = Some(format!("program_error:{}/{}", self.st.seats[si].name, sid));
                                            effort = policy_effort.clone();
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if cause.is_none() && thrift {
                let since = sleep.get("since").and_then(Value::as_i64).unwrap_or(day);
                if day - since >= 10 {
                    cause = Some("checkin".into());
                    effort = Some("low".into());
                }
            }
            if let Some(c) = cause {
                self.st.seats[si].auto.sleep = None;
                self.st.seats[si].auto.awake = true;
                self.st.seats[si].auto.wake_effort = effort;
                self.st.seats[si].auto.trigger = trigger;
                self.st.seats[si].auto.free_wake = c == "checkin";
                awake.push(si);
                self.bump_eid_fast();
            } else {
                self.st.seats[si].auto.awake = false;
                self.bump_eid_fast();
            }
        }
        self.st.today_awake = awake.clone();

        // M.begin_day
        if machines_on {
            for si in 0..n_seats {
                let seat_awake = self.st.seats[si].auto.awake;
                let Some(ref mut m) = self.st.seats[si].auto.machine else { continue; };
                m.nodes_used_yesterday = m.nodes_used;
                m.nodes_used = 0;
                m.budget_hit_yesterday = m.budget_hit;
                m.budget_hit = false;
                m.paused.clear();
                for sig in m.signals.values_mut() {
                    let mut yest = sig.value.clone();
                    sig.yesterday = json!({
                        "value": val_opt_to_json(&yest),
                        "prev_value": val_opt_to_json(&sig.prev_value),
                        "rose": sig.rose,
                    });
                    if sig.import_broken {
                        sig.prev_value = None;
                        sig.prev_eid = sig.eval_eid.clone();
                        sig.rose = false;
                        sig.start_value = None;
                        sig.value = None;
                        sig.live_value = None;
                        sig.next_value = None;
                        continue;
                    }
                    if sig.fresh && yest.is_none() {
                        yest = match sig.initial.as_ref() {
                            Some(Value::Bool(b)) => Some(Val::Bool(*b)),
                            Some(Value::Number(n)) => n.as_i64().map(Val::Int),
                            _ => Some(Val::Bool(false)),
                        };
                    }
                    sig.prev_value = yest.clone();
                    sig.prev_eid = sig.eval_eid.clone();
                    sig.rose = false;
                    sig.start_value = if sig.kind == "pulse" { Some(Val::Bool(false)) } else { yest };
                    if sig.kind != "computed" {
                        sig.value = sig.start_value.clone();
                        sig.live_value = sig.start_value.clone();
                    }
                }
                // note_wake: clears problems and snapshots problems_shown when seat is awake
                if seat_awake {
                    let woke_day = m.extra.get("woke_day").cloned().unwrap_or(Value::Null);
                    let prev_prob = m.problems.take();
                    let mut ps = match prev_prob {
                        Some(Value::Object(map)) => map,
                        _ => {
                            let mut map = Map::new();
                            map.insert("groups".into(), Value::Array(Vec::new()));
                            map.insert("budget".into(), Value::Array(Vec::new()));
                            map
                        }
                    };
                    ps.insert("since".into(), woke_day);
                    m.extra.insert("problems_shown".into(), Value::Object(ps));
                    m.extra.insert("woke_day".into(), Value::from(day));
                }
            }
        }

        // A.compute
        if self.st.switches.compute {
            self.run_compute_ledger(&awake);
        }
    }

    fn run_compute_ledger(&mut self, awake: &[usize]) {
        const GRANT: i64 = 2;
        const BALANCE_CAP: i64 = 8;
        const INFLOW_CAP: i64 = 4;
        let n = self.st.seats.len();
        let thrift = self.st.switches.thrift;
        let value_first = self.st.switches.value_first;
        let routing = self.st.switches.routing;
        let transfers = self.st.switches.transfers;
        let bank_bonus = self.st.switches.bank_bonus;

        let awake_set: HashSet<usize> = awake.iter().copied().collect();
        let mut fresh = vec![GRANT; n];
        let mut opening = vec![0i64; n];
        for i in 0..n {
            opening[i] = self.st.seats[i].auto.balance + self.st.seats[i].auto.bonus;
        }
        let mut offers: Vec<(usize, usize, i64)> = Vec::new();
        for i in 0..n {
            let is_awake = awake_set.contains(&i);
            let free = is_awake && self.st.seats[i].auto.free_wake;
            let plan_give = if routing {
                self.st.seats[i]
                    .auto
                    .plan
                    .as_ref()
                    .and_then(|p| p.get("give"))
                    .and_then(Value::as_str)
                    .and_then(|s| self.st.resolve_seat(s))
            } else {
                None
            };
            let gp1 = std::mem::take(&mut self.st.seats[i].auto.give_pending);
            let gp2 = std::mem::take(&mut self.st.seats[i].auto.give_policy);
            if thrift {
                let held = fresh[i] + if value_first { self.st.seats[i].auto.balance } else { 0 };
                let mut budget = held - if is_awake && !free { 1 } else { 0 };
                for pending in [if transfers { gp1 } else { BTreeMap::new() }, gp2] {
                    for (to_s, ask) in pending {
                        if let Some(to) = self.st.resolve_seat(&to_s) {
                            let mv = ask.min(budget);
                            if mv > 0 {
                                offers.push((i, to, mv));
                                budget -= mv;
                            }
                        }
                    }
                }
                if !is_awake {
                    if let Some(to) = plan_give {
                        let mv = budget.min(fresh[i]);
                        if mv > 0 {
                            offers.push((i, to, mv));
                        }
                    }
                }
            } else if !is_awake {
                if let Some(to) = plan_give {
                    offers.push((i, to, fresh[i]));
                }
            } else if transfers && !gp1.is_empty() {
                let mut budget = fresh[i] - 1;
                for (to_s, ask) in gp1 {
                    if let Some(to) = self.st.resolve_seat(&to_s) {
                        let mv = ask.min(budget);
                        if mv > 0 {
                            offers.push((i, to, mv));
                            budget -= mv;
                        }
                    }
                }
            }
        }
        let mut inflow = vec![0i64; n];
        let mut sent = vec![0i64; n];
        let mut returned = vec![0i64; n];
        let mut received = vec![0i64; n];
        for (sender, to, ask) in offers {
            let moved = if value_first {
                ask
            } else {
                let r = &self.st.seats[to].auto;
                let room = BALANCE_CAP - (r.balance + r.bonus + fresh[to]);
                ask.min(INFLOW_CAP - inflow[to]).min(room).max(0)
            };
            let from_fresh = moved.min(fresh[sender]);
            fresh[sender] -= from_fresh;
            self.st.seats[sender].auto.balance -= moved - from_fresh;
            sent[sender] += moved;
            returned[sender] += ask - moved;
            received[to] += moved;
            inflow[to] += moved;
            self.st.seats[to].auto.balance += moved;
            self.bump_eid_fast(); // compute_transfer
        }
        for i in 0..n {
            self.st.seats[i].auto.balance += fresh[i];
            let mut spent = 0i64;
            let mut effort_s = String::new();
            let mut saved = 0i64;
            let mut bonus_add = 0i64;
            if awake_set.contains(&i) && self.st.seats[i].auto.free_wake {
                effort_s = "low".into();
            } else if awake_set.contains(&i) {
                let cap = self.st.seats[i]
                    .auto
                    .wake_effort
                    .as_deref()
                    .unwrap_or(&self.st.seats[i].auto.effort);
                let cap_price = effort_price(cap);
                let avail = self.st.seats[i].auto.balance + self.st.seats[i].auto.bonus;
                let (ef, cost) = [("high", 4), ("medium", 2), ("low", 1)]
                    .into_iter()
                    .find(|&(_, p)| p <= cap_price && p <= avail)
                    .unwrap_or(("low", 1));
                let from_bonus = self.st.seats[i].auto.bonus.min(cost);
                self.st.seats[i].auto.bonus -= from_bonus;
                self.st.seats[i].auto.balance -= cost - from_bonus;
                spent = cost;
                effort_s = ef.into();
                self.st.compute_charged += cost;
            } else {
                saved = fresh[i];
                if fresh[i] == GRANT && bank_bonus > 0 {
                    bonus_add = bank_bonus;
                    self.st.seats[i].auto.bonus += bonus_add;
                }
            }
            let mut lost = 0i64;
            let over = if value_first {
                0
            } else {
                self.st.seats[i].auto.balance + self.st.seats[i].auto.bonus - BALANCE_CAP
            };
            if over > 0 {
                let cut = self.st.seats[i].auto.bonus.min(over);
                self.st.seats[i].auto.bonus -= cut;
                self.st.seats[i].auto.balance -= over - cut;
                lost = over;
            }
            let closing = self.st.seats[i].auto.balance + self.st.seats[i].auto.bonus;
            self.bump_eid_fast(); // compute_changed
            let row = json!({
                "day": self.st.day, "grant": GRANT, "spent": spent, "effort": effort_s,
                "saved": saved, "sent": sent[i], "received": received[i], "returned": returned[i],
                "lost": lost, "bonus": bonus_add, "opening": opening[i], "closing": closing
            });
            let led = &mut self.st.seats[i].auto.ledger;
            led.push(row);
            if led.len() > 3 {
                let drop_n = led.len() - 3;
                led.drain(0..drop_n);
            }
        }
    }

    fn resolve_day_empty(&mut self, day_order: &[usize]) {
        if self.st.switches.machines {
            self.run_policies_machines(day_order);
        }
        let tp = Instant::now();
        self.production();
        self.prof_prod_s += tp.elapsed().as_secs_f64();
        if self.st.day < self.st.days {
            let tc = Instant::now();
            self.consumption();
            self.prof_cons_s += tc.elapsed().as_secs_f64();
        }
        let tcl = Instant::now();
        self.close_day();
        self.prof_close_s += tcl.elapsed().as_secs_f64();
    }

    fn run_policies_machines(&mut self, day_order: &[usize]) {
        let day = self.st.day;
        let n_seats = self.st.seats.len();
        let shared_cap = self.st.shared_actions();
        let pol_cap = self.st.switches.policy_actions;
        let seat_budget = R::seat_node_budget(n_seats);

        let mut allowances: Vec<(i64, i64)> = Vec::with_capacity(n_seats);
        for si in 0..n_seats {
            let halls = self.st.today_hall_actions[si];
            allowances.push((shared_cap.max(0) + pol_cap + halls, halls));
        }

        // ---- _settle_fast ----
        let ts = Instant::now();
        let queued = self.settle_machines(&allowances, seat_budget);
        self.prof_settle_s += ts.elapsed().as_secs_f64();
        let tpol = Instant::now();

        let market_up = self.st.has_monument("market");
        let econ_cost = |verb: &str| -> i64 {
            if !ECON_VERBS.contains(&verb) {
                return 0;
            }
            if market_up && MARKET_FREE_VERBS.contains(&verb) {
                return 0;
            }
            1
        };

        // Check if any fixed-list policy needs snapshot (rare in E11, but handle cleanly)
        let mut need_snap = false;
        for q in queued.values() {
            if q.stop > 0 && !q.is_program {
                let pol = &self.st.seats[q.seat].auto.machine.as_ref().unwrap().policies[&q.pid];
                let raw_steps = if q.branch_do { &pol.do_raw } else { &pol.else_raw };
                for idx in 0..q.stop {
                    if let Some(v) = raw_steps[idx].as_array().and_then(|a| a.first()).and_then(Value::as_str) {
                        if !NO_SNAP_VERBS.contains(&v.trim().to_ascii_lowercase().as_str()) {
                            need_snap = true;
                            break;
                        }
                    }
                }
            }
            if need_snap {
                break;
            }
        }
        let snap_state = if need_snap { Some(self.snapshot_for_fixed_list()) } else { None };

        for (turn, &si) in day_order.iter().enumerate() {
            let (mut actions_left, hall_extra) = allowances[si];
            let had = actions_left;
            let pol_order = self.st.seats[si].auto.machine.as_ref().unwrap().policy_order.clone();
            let mut asked = 0i64;
            for pid in &pol_order {
                if let Some(q) = queued.get(&(si, pid.clone())) {
                    if q.stop > 0 && !q.is_program {
                        let pol = &self.st.seats[si].auto.machine.as_ref().unwrap().policies[pid];
                        let raw_steps = if q.branch_do { &pol.do_raw } else { &pol.else_raw };
                        for idx in 0..q.stop {
                            if let Some(v) = raw_steps[idx].as_array().and_then(|a| a.first()).and_then(Value::as_str) {
                                if econ_cost(&v.trim().to_ascii_lowercase()) > 0 {
                                    asked += 1;
                                }
                            }
                        }
                    }
                }
            }
            let mut no_actions: Vec<String> = Vec::new();

            for pid in &pol_order {
                let Some(q) = queued.get(&(si, pid.clone())) else { continue; };
                let (pol_name, sig_owner) = {
                    let p = &self.st.seats[si].auto.machine.as_ref().unwrap().policies[pid];
                    let so = p.import_author.as_deref().and_then(|a| self.st.resolve_seat(a));
                    (p.name.clone(), so)
                };
                let pub_policy = format!("{}/{pid}", self.st.seats[si].name);
                let policy_eid = q.eid.clone();
                let mut steps_ok = q.steps_ok;
                let mut reason = q.reason.clone();
                let mut failed_step = q.failed_step;
                let mut first: Option<String> = None;
                let branch_name = if q.branch_do { "do" } else { "else" };
                let compiled_steps = {
                    let cp = &self.pol_compiled[&(si, pid.clone())];
                    if q.branch_do { cp.do_steps.clone() } else { cp.else_steps.clone() }
                };

                if !q.is_program {
                    let used_so_far = self.st.seats[si].auto.machine.as_ref().unwrap().nodes_used;
                    // Fixed-list policies read `actions_left` from the seat's starting allowance (`had`), matching Python `_make_context`!
                    let mut ctx = EvalRunCtx::new(si, seat_budget.saturating_sub(used_so_far), had, hall_extra);
                    ctx.signal_owner = sig_owner;
                    ctx.use_live_signals = true;
                    let eval_st: &SimState = snap_state.as_ref().unwrap_or(&self.st);
                    // Wait: if snap_state is None, we can't borrow self.st while mutating, so evaluate args first!
                    let _ = eval_st;
                    for idx in 0..q.stop {
                        let step = &compiled_steps[idx];
                        if matches!(step, CompiledStep::WriteOp(..)) {
                            continue;
                        }
                        let verb = step_verb(step);
                        let scost = econ_cost(verb);
                        if scost > 0 && actions_left <= 0 {
                            failed_step = Some(idx);
                            reason = "no actions left".into();
                            no_actions.push(pid.clone());
                            break;
                        }
                        if ctx.nodes_used >= ctx.budget {
                            self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                            failed_step = Some(idx);
                            reason = format!("exceeded evaluation budget of {} nodes", ctx.budget);
                            break;
                        }
                        ctx.nodes_used += 1;
                        if scost > 0 {
                            actions_left -= scost;
                        }
                        let eval_res = if let Some(ref sn) = snap_state {
                            eval_step_args(step, sn, &mut ctx)
                        } else {
                            eval_step_args(step, &self.st, &mut ctx)
                        };
                        match eval_res {
                            Err(VmError::BudgetExceeded(msg)) => {
                                self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                failed_step = Some(idx);
                                reason = msg.chars().take(200).collect();
                                break;
                            }
                            Err(VmError::EvalError(msg)) => {
                                failed_step = Some(idx);
                                reason = msg.chars().take(200).collect();
                                break;
                            }
                            Ok(eargs) => {
                                match self.exec_policy_action(si, turn, verb, &eargs, &pub_policy, &policy_eid) {
                                    Ok(()) => steps_ok += 1,
                                    Err(msg) => {
                                        let m200: String = msg.chars().take(200).collect();
                                        first = self.got_there_first(si, verb, &eargs, &m200);
                                        failed_step = Some(idx);
                                        reason = m200;
                                        break;
                                    }
                                }
                            }
                        }
                    }
                    let m = self.st.seats[si].auto.machine.as_mut().unwrap();
                    m.nodes_used += ctx.nodes_used;
                    let outcome = if reason.is_empty() {
                        "applied"
                    } else if steps_ok > 0 {
                        "partial"
                    } else {
                        "refused"
                    };
                    let entry = json!({
                        "branch": branch_name, "outcome": outcome, "reason": reason,
                        "steps_ok": steps_ok, "steps_total": q.steps_total, "failed_step": failed_step
                    });
                    record_policy_history(m, pid, day, entry, &pol_name, first.as_deref());
                    continue;
                }

                // ---- Imperative Program Steps against live state ----
                let used_so_far = self.st.seats[si].auto.machine.as_ref().unwrap().nodes_used;
                let mut ctx = EvalRunCtx::new(si, seat_budget.saturating_sub(used_so_far), actions_left, hall_extra);
                ctx.signal_owner = sig_owner;
                ctx.use_live_signals = true;

                let mut loops_by_path: IndexMap<String, (String, usize, String, String)> = IndexMap::new();
                let mut steps_attempted = steps_ok;
                let mut refusals: Vec<(Option<usize>, String, Option<String>)> = Vec::new();
                let mut hit_no_actions = false;

                enum ForItems {
                    Range(i64),
                    Bnums(Vec<u32>),
                    Vals(Vec<Val>),
                }

                enum ProgFrame {
                    Seq {
                        steps: Rc<[CompiledStep]>,
                        idx: usize,
                        limit: usize,
                        base_path: String,
                        top_i: Option<usize>,
                    },
                    ForLoop {
                        lpath: String,
                        vname: String,
                        prev_val: Option<Val>,
                        cur: i64,
                        items: ForItems,
                        body: Rc<[CompiledStep]>,
                        passes: usize,
                        top_i: usize,
                    },
                    WhileLoop {
                        lpath: String,
                        cond: Expr,
                        body: Rc<[CompiledStep]>,
                        passes: usize,
                        top_i: usize,
                    },
                    Try,
                }

                let close_loop = |frame: ProgFrame,
                                  ended: &str,
                                  ended_step: &str,
                                  vars: &mut HashMap<String, Val>,
                                  loops: &mut IndexMap<String, (String, usize, String, String)>| {
                    let (lpath, lkind, passes) = match frame {
                        ProgFrame::ForLoop { lpath, vname, prev_val, passes, .. } => {
                            if let Some(pv) = prev_val {
                                vars.insert(vname, pv);
                            } else {
                                vars.remove(&vname);
                            }
                            (lpath, "for", passes)
                        }
                        ProgFrame::WhileLoop { lpath, passes, .. } => (lpath, "while", passes),
                        _ => return,
                    };
                    if let Some(rec) = loops.get_mut(&lpath) {
                        rec.1 += passes;
                        rec.2 = ended.to_string();
                        rec.3 = ended_step.to_string();
                    } else {
                        loops.insert(lpath, (lkind.to_string(), passes, ended.to_string(), ended_step.to_string()));
                    }
                };

                let mut frames: Vec<ProgFrame> = vec![ProgFrame::Seq {
                    steps: Rc::clone(&compiled_steps),
                    idx: 0,
                    limit: q.stop,
                    base_path: branch_name.to_string(),
                    top_i: None,
                }];

                let abort_all = |frames: &mut Vec<ProgFrame>,
                                 ended: &str,
                                 ended_step: &str,
                                 vars: &mut HashMap<String, Val>,
                                 loops: &mut IndexMap<String, (String, usize, String, String)>| {
                    while let Some(f) = frames.pop() {
                        if matches!(f, ProgFrame::ForLoop { .. } | ProgFrame::WhileLoop { .. }) {
                            close_loop(f, ended, ended_step, vars, loops);
                        }
                    }
                };

                let handle_refusal = |frames: &mut Vec<ProgFrame>,
                                      cur_top: usize,
                                      step_path: &str,
                                      msg: String,
                                      first_s: Option<String>,
                                      is_no_actions: bool,
                                      hit_na: &mut bool,
                                      na_list: &mut Vec<String>,
                                      pid_s: &str,
                                      refusals_v: &mut Vec<(Option<usize>, String, Option<String>)>,
                                      vars: &mut HashMap<String, Val>,
                                      loops: &mut IndexMap<String, (String, usize, String, String)>| {
                    refusals_v.push((Some(cur_top), msg, first_s));
                    if is_no_actions {
                        if !*hit_na {
                            *hit_na = true;
                            na_list.push(pid_s.to_string());
                        }
                        let outer_loop = frames
                            .iter()
                            .position(|f| matches!(f, ProgFrame::ForLoop { .. } | ProgFrame::WhileLoop { .. }));
                        if let Some(oi) = outer_loop {
                            let had_inner_try = frames[oi..].iter().any(|f| matches!(f, ProgFrame::Try));
                            while frames.len() > oi {
                                let f = frames.pop().unwrap();
                                if matches!(f, ProgFrame::ForLoop { .. } | ProgFrame::WhileLoop { .. }) {
                                    close_loop(f, "actions", step_path, vars, loops);
                                }
                            }
                            if had_inner_try {
                                return;
                            }
                            if frames.iter().any(|f| matches!(f, ProgFrame::Try)) {
                                while let Some(f) = frames.pop() {
                                    if matches!(f, ProgFrame::Try) {
                                        break;
                                    }
                                }
                            } else {
                                frames.clear();
                            }
                            return;
                        }
                    }
                    while let Some(f) = frames.pop() {
                        match f {
                            ProgFrame::ForLoop { .. } | ProgFrame::WhileLoop { .. } => {
                                close_loop(f, "refusal", step_path, vars, loops);
                            }
                            ProgFrame::Try => return,
                            _ => {}
                        }
                    }
                };

                while let Some(frame) = frames.pop() {
                    match frame {
                        ProgFrame::Try => continue,
                        ProgFrame::ForLoop {
                            lpath, vname, prev_val, cur, items, body, passes, top_i,
                        } => {
                            let item_opt = match &items {
                                ForItems::Range(lim) => {
                                    if cur >= *lim { None } else { Some(Val::Int(cur)) }
                                }
                                ForItems::Bnums(v) => {
                                    v.get(cur as usize).map(|&b| Val::Str(format!("b{b}")))
                                }
                                ForItems::Vals(v) => v.get(cur as usize).cloned(),
                            };
                            let Some(item) = item_opt else {
                                close_loop(
                                    ProgFrame::ForLoop { lpath: lpath.clone(), vname, prev_val, cur, items, body, passes, top_i },
                                    "condition",
                                    &lpath,
                                    &mut ctx.vars,
                                    &mut loops_by_path,
                                );
                                continue;
                            };
                            if ctx.nodes_used >= ctx.budget {
                                self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                close_loop(
                                    ProgFrame::ForLoop { lpath: lpath.clone(), vname, prev_val, cur, items, body, passes, top_i },
                                    "budget",
                                    &lpath,
                                    &mut ctx.vars,
                                    &mut loops_by_path,
                                );
                                abort_all(&mut frames, "budget", &lpath, &mut ctx.vars, &mut loops_by_path);
                                refusals.push((Some(top_i), format!("exceeded evaluation budget of {} nodes", ctx.budget), None));
                                break;
                            }
                            ctx.nodes_used += 1;
                            ctx.vars.insert(vname.clone(), item);
                            let body_rc = Rc::clone(&body);
                            let body_len = body_rc.len();
                            let bpath = format!("{lpath}.for.body");
                            frames.push(ProgFrame::ForLoop {
                                lpath, vname, prev_val, cur: cur + 1, items, body, passes: passes + 1, top_i,
                            });
                            frames.push(ProgFrame::Seq { steps: body_rc, idx: 0, limit: body_len, base_path: bpath, top_i: Some(top_i) });
                        }
                        ProgFrame::WhileLoop { lpath, cond, body, passes, top_i } => {
                            ctx.actions_left = actions_left;
                            let cpath = format!("{lpath}.while.cond");
                            let cond_res = if ctx.nodes_used >= ctx.budget {
                                Err(VmError::BudgetExceeded(format!("exceeded evaluation budget of {} nodes", ctx.budget)))
                            } else {
                                ctx.nodes_used += 1;
                                eval_expr(&cond, &self.st, &mut ctx)
                            };
                            match cond_res {
                                Err(VmError::BudgetExceeded(msg)) => {
                                    self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                    close_loop(
                                        ProgFrame::WhileLoop { lpath, cond, body, passes, top_i },
                                        "budget",
                                        &cpath,
                                        &mut ctx.vars,
                                        &mut loops_by_path,
                                    );
                                    abort_all(&mut frames, "budget", &cpath, &mut ctx.vars, &mut loops_by_path);
                                    refusals.push((Some(top_i), msg.chars().take(200).collect(), None));
                                    break;
                                }
                                Err(VmError::EvalError(msg)) => {
                                    close_loop(
                                        ProgFrame::WhileLoop { lpath, cond, body, passes, top_i },
                                        "refusal",
                                        &cpath,
                                        &mut ctx.vars,
                                        &mut loops_by_path,
                                    );
                                    handle_refusal(
                                        &mut frames, top_i, &cpath, msg.chars().take(200).collect(), None, false,
                                        &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                    );
                                }
                                Ok(Val::Bool(true)) => {
                                    let body_rc = Rc::clone(&body);
                                    let body_len = body_rc.len();
                                    let bpath = format!("{lpath}.while.body");
                                    frames.push(ProgFrame::WhileLoop { lpath, cond, body, passes: passes + 1, top_i });
                                    frames.push(ProgFrame::Seq { steps: body_rc, idx: 0, limit: body_len, base_path: bpath, top_i: Some(top_i) });
                                }
                                Ok(Val::Bool(false)) => {
                                    close_loop(
                                        ProgFrame::WhileLoop { lpath: lpath.clone(), cond, body, passes, top_i },
                                        "condition",
                                        &lpath,
                                        &mut ctx.vars,
                                        &mut loops_by_path,
                                    );
                                }
                                Ok(Val::Missing) => {
                                    close_loop(
                                        ProgFrame::WhileLoop { lpath, cond, body, passes, top_i },
                                        "refusal",
                                        &cpath,
                                        &mut ctx.vars,
                                        &mut loops_by_path,
                                    );
                                    handle_refusal(
                                        &mut frames, top_i, &cpath, "while condition depends on a missing or broken signal".into(), None, false,
                                        &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                    );
                                }
                                Ok(_) => {
                                    close_loop(
                                        ProgFrame::WhileLoop { lpath, cond, body, passes, top_i },
                                        "refusal",
                                        &cpath,
                                        &mut ctx.vars,
                                        &mut loops_by_path,
                                    );
                                    handle_refusal(
                                        &mut frames, top_i, &cpath, "while: expected boolean".into(), None, false,
                                        &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                    );
                                }
                            }
                        }
                        ProgFrame::Seq { steps, idx, limit, base_path, top_i } => {
                            if idx >= limit {
                                continue;
                            }
                            let cur_top = top_i.unwrap_or(idx);
                            if idx + 1 < limit {
                                frames.push(ProgFrame::Seq {
                                    steps: Rc::clone(&steps),
                                    idx: idx + 1,
                                    limit,
                                    base_path: base_path.clone(),
                                    top_i,
                                });
                            }
                            let step = &steps[idx];
                            if matches!(step, CompiledStep::WriteOp(..)) {
                                continue;
                            }
                            ctx.actions_left = actions_left;
                            if ctx.nodes_used >= ctx.budget {
                                let step_path = format!("{base_path}[{idx}]");
                                self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                abort_all(&mut frames, "budget", &step_path, &mut ctx.vars, &mut loops_by_path);
                                refusals.push((Some(cur_top), format!("exceeded evaluation budget of {} nodes", ctx.budget), None));
                                break;
                            }
                            ctx.nodes_used += 1;

                            match step {
                                CompiledStep::Let(vname, expr) => match eval_expr(expr, &self.st, &mut ctx) {
                                    Ok(v) => {
                                        ctx.vars.insert(vname.clone(), v);
                                    }
                                    Err(VmError::BudgetExceeded(msg)) => {
                                        let lp = format!("{base_path}[{idx}].let");
                                        self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                        abort_all(&mut frames, "budget", &lp, &mut ctx.vars, &mut loops_by_path);
                                        refusals.push((Some(cur_top), msg.chars().take(200).collect(), None));
                                        break;
                                    }
                                    Err(VmError::EvalError(msg)) => {
                                        let lp = format!("{base_path}[{idx}].let");
                                        handle_refusal(
                                            &mut frames, cur_top, &lp, msg.chars().take(200).collect(), None, false,
                                            &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                        );
                                    }
                                },
                                CompiledStep::If(cond, th, el) => {
                                    match eval_expr(cond, &self.st, &mut ctx) {
                                        Ok(Val::Bool(true)) => {
                                            frames.push(ProgFrame::Seq {
                                                steps: Rc::clone(th), idx: 0, limit: th.len(), base_path: format!("{base_path}[{idx}].if.then"), top_i: Some(cur_top),
                                            });
                                        }
                                        Ok(Val::Bool(false)) => {
                                            if !el.is_empty() {
                                                frames.push(ProgFrame::Seq {
                                                    steps: Rc::clone(el), idx: 0, limit: el.len(), base_path: format!("{base_path}[{idx}].if.else"), top_i: Some(cur_top),
                                                });
                                            }
                                        }
                                        Ok(Val::Missing) => {
                                            let cpath = format!("{base_path}[{idx}].if.cond");
                                            handle_refusal(
                                                &mut frames, cur_top, &cpath, "if condition depends on a missing or broken signal".into(), None, false,
                                                &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                            );
                                        }
                                        Ok(_) => {
                                            let cpath = format!("{base_path}[{idx}].if.cond");
                                            handle_refusal(
                                                &mut frames, cur_top, &cpath, "if: expected boolean".into(), None, false,
                                                &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                            );
                                        }
                                        Err(VmError::BudgetExceeded(msg)) => {
                                            let cpath = format!("{base_path}[{idx}].if.cond");
                                            self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                            abort_all(&mut frames, "budget", &cpath, &mut ctx.vars, &mut loops_by_path);
                                            refusals.push((Some(cur_top), msg.chars().take(200).collect(), None));
                                            break;
                                        }
                                        Err(VmError::EvalError(msg)) => {
                                            let cpath = format!("{base_path}[{idx}].if.cond");
                                            handle_refusal(
                                                &mut frames, cur_top, &cpath, msg.chars().take(200).collect(), None, false,
                                                &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                            );
                                        }
                                    }
                                }
                                CompiledStep::For(vname, fsrc, body) => {
                                    match self.eval_for_source_fast(fsrc, &mut ctx) {
                                        Ok(for_items) => {
                                            let step_path = format!("{base_path}[{idx}]");
                                            let prev_val = ctx.vars.get(vname).cloned();
                                            let items = match for_items {
                                                EvalForOut::Range(lim) => ForItems::Range(lim),
                                                EvalForOut::Bnums(v) => ForItems::Bnums(v),
                                                EvalForOut::Vals(v) => ForItems::Vals(v),
                                            };
                                            frames.push(ProgFrame::ForLoop {
                                                lpath: step_path, vname: vname.clone(), prev_val, cur: 0, items, body: Rc::clone(body), passes: 0, top_i: cur_top,
                                            });
                                        }
                                        Err(VmError::BudgetExceeded(msg)) => {
                                            let spath = format!("{base_path}[{idx}].for.source");
                                            self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                            abort_all(&mut frames, "budget", &spath, &mut ctx.vars, &mut loops_by_path);
                                            refusals.push((Some(cur_top), msg.chars().take(200).collect(), None));
                                            break;
                                        }
                                        Err(VmError::EvalError(msg)) => {
                                            let spath = format!("{base_path}[{idx}].for.source");
                                            handle_refusal(
                                                &mut frames, cur_top, &spath, msg.chars().take(200).collect(), None, false,
                                                &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                            );
                                        }
                                    }
                                }
                                CompiledStep::While(cond, body) => {
                                    let step_path = format!("{base_path}[{idx}]");
                                    frames.push(ProgFrame::WhileLoop { lpath: step_path, cond: cond.clone(), body: Rc::clone(body), passes: 0, top_i: cur_top });
                                }
                                CompiledStep::Try(body) => {
                                    frames.push(ProgFrame::Try);
                                    frames.push(ProgFrame::Seq {
                                        steps: Rc::clone(body), idx: 0, limit: body.len(), base_path: format!("{base_path}[{idx}].try.body"), top_i: Some(cur_top),
                                    });
                                }
                                CompiledStep::Break => {
                                    let step_path = format!("{base_path}[{idx}]");
                                    while let Some(f) = frames.pop() {
                                        if matches!(f, ProgFrame::ForLoop { .. } | ProgFrame::WhileLoop { .. }) {
                                            close_loop(f, "break", &step_path, &mut ctx.vars, &mut loops_by_path);
                                            break;
                                        }
                                    }
                                }
                                CompiledStep::Return => {
                                    let step_path = format!("{base_path}[{idx}]");
                                    abort_all(&mut frames, "return", &step_path, &mut ctx.vars, &mut loops_by_path);
                                    break;
                                }
                                act_step => {
                                    steps_attempted += 1;
                                    let verb = step_verb(act_step);
                                    let scost = econ_cost(verb);
                                    if scost > 0 {
                                        asked += 1;
                                        if actions_left <= 0 {
                                            let step_path = format!("{base_path}[{idx}]");
                                            handle_refusal(
                                                &mut frames, cur_top, &step_path, "no actions left".into(), None, true,
                                                &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                            );
                                            continue;
                                        }
                                        actions_left -= scost;
                                    }
                                    match eval_step_args(act_step, &self.st, &mut ctx) {
                                        Err(VmError::BudgetExceeded(msg)) => {
                                            let step_path = format!("{base_path}[{idx}]");
                                            self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                            abort_all(&mut frames, "budget", &step_path, &mut ctx.vars, &mut loops_by_path);
                                            refusals.push((Some(cur_top), msg.chars().take(200).collect(), None));
                                            break;
                                        }
                                        Err(VmError::EvalError(msg)) => {
                                            let step_path = format!("{base_path}[{idx}]");
                                            handle_refusal(
                                                &mut frames, cur_top, &step_path, msg.chars().take(200).collect(), None, false,
                                                &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                            );
                                        }
                                        Ok(eargs) => match self.exec_policy_action(si, turn, verb, &eargs, &pub_policy, &policy_eid) {
                                            Ok(()) => steps_ok += 1,
                                            Err(msg) => {
                                                let step_path = format!("{base_path}[{idx}]");
                                                let m200: String = msg.chars().take(200).collect();
                                                let first_s = self.got_there_first(si, verb, &eargs, &m200);
                                                handle_refusal(
                                                    &mut frames, cur_top, &step_path, m200, first_s, false,
                                                    &mut hit_no_actions, &mut no_actions, pid, &mut refusals, &mut ctx.vars, &mut loops_by_path,
                                                );
                                            }
                                        },
                                    }
                                }
                            }
                        }
                    }
                }

                let m = self.st.seats[si].auto.machine.as_mut().unwrap();
                m.nodes_used += ctx.nodes_used;
                if !reason.is_empty() {
                    refusals.push((failed_step, reason.clone(), None));
                }
                if let Some((fs, r, f)) = refusals.first() {
                    failed_step = *fs;
                    reason = r.clone();
                    first = f.clone();
                }
                let outcome = if reason.is_empty() {
                    "applied"
                } else if steps_ok > 0 {
                    "partial"
                } else {
                    "refused"
                };
                let mut hist_obj = Map::new();
                hist_obj.insert("branch".into(), Value::String(branch_name.into()));
                hist_obj.insert("outcome".into(), Value::String(outcome.into()));
                hist_obj.insert("reason".into(), Value::String(reason.clone()));
                hist_obj.insert("steps_ok".into(), Value::from(steps_ok));
                hist_obj.insert("steps_total".into(), Value::from(steps_attempted));
                hist_obj.insert("failed_step".into(), failed_step.map(Value::from).unwrap_or(Value::Null));
                if !loops_by_path.is_empty() {
                    let larr: Vec<Value> = loops_by_path
                        .into_iter()
                        .map(|(lp, (lk, p, en, es))| {
                            json!({"path": lp, "kind": lk, "passes": p, "ended": en, "ended_step": es})
                        })
                        .collect();
                    hist_obj.insert("loops".into(), Value::Array(larr));
                }
                record_policy_history(m, pid, day, Value::Object(hist_obj), &pol_name, first.as_deref());
                for (r_step, r_reason, r_first) in refusals.into_iter().skip(1) {
                    let ent = json!({"outcome": outcome, "reason": r_reason, "failed_step": r_step});
                    note_problem(m, pid, &pol_name, day, &ent, r_first.as_deref());
                }
            }

            if !no_actions.is_empty() {
                let m = self.st.seats[si].auto.machine.as_mut().unwrap();
                let probs = m.problems.get_or_insert_with(|| json!({"groups": [], "budget": []}));
                if let Some(arr) = probs.get_mut("budget").and_then(Value::as_array_mut) {
                    arr.push(json!({"day": day, "policies": no_actions, "asked": asked, "had": had}));
                }
            }
        }
        self.prof_policies_s += tpol.elapsed().as_secs_f64();
    }

    fn settle_machines(
        &mut self,
        allowances: &[(i64, i64)],
        seat_budget: usize,
    ) -> HashMap<(usize, String), QueuedPolicy> {
        let mut queued: HashMap<(usize, String), QueuedPolicy> = HashMap::new();
        let mut decided: HashSet<(usize, String)> = HashSet::new();
        let mut firing_nodes: HashMap<String, (usize, String)> = HashMap::new();

        let comps = self.plan_components.clone();
        for comp in comps {
            let mut succ: IndexMap<(usize, String), Vec<(usize, String)>> = IndexMap::new();
            let mut is_loop = false;
            for (n, kids) in comp {
                if !kids.is_empty() {
                    is_loop = true;
                }
                succ.insert(n, kids);
            }
            if is_loop {
                for (si, key) in succ.keys() {
                    if let Some(sig) = self.st.seats[*si].auto.machine.as_mut().and_then(|m| m.signals.get_mut(key)) {
                        if sig.kind == "computed" {
                            sig.value = Some(Val::Bool(false));
                        } else {
                            let (v, _) = combined_write(sig);
                            sig.value = v;
                        }
                    }
                }
            }
            let mut work: VecDeque<(usize, String)> = succ.keys().cloned().collect();
            let mut pending: HashSet<(usize, String)> = work.iter().cloned().collect();
            while let Some(node) = work.pop_front() {
                pending.remove(&node);
                if !decided.contains(&node) {
                    let changed = self.attempt_settle_node(
                        &node,
                        !is_loop,
                        allowances,
                        seat_budget,
                        &mut queued,
                        &mut decided,
                        &mut firing_nodes,
                    );
                    if changed {
                        if let Some(kids) = succ.get(&node) {
                            for nxt in kids {
                                if !pending.contains(nxt) && !decided.contains(nxt) {
                                    pending.insert(nxt.clone());
                                    work.push_back(nxt.clone());
                                }
                            }
                        }
                    }
                }
            }
            let nodes: Vec<(usize, String)> = succ.keys().cloned().collect();
            for node in nodes {
                let (si, ref key) = node;
                if key.starts_with('p') {
                    if !decided.contains(&node) {
                        self.attempt_settle_node(
                            &node,
                            true,
                            allowances,
                            seat_budget,
                            &mut queued,
                            &mut decided,
                            &mut firing_nodes,
                        );
                    }
                    continue;
                }
                let writes = {
                    let sig = self.st.seats[si].auto.machine.as_mut().unwrap().signals.get_mut(key).unwrap();
                    sig.fresh = false;
                    std::mem::take(&mut sig.staged_writes)
                };
                if writes.is_empty() {
                    continue;
                }
                let (val, refusal) = {
                    let sig = self.st.seats[si].auto.machine.as_mut().unwrap().signals.get_mut(key).unwrap();
                    sig.staged_writes = writes.clone();
                    let r = combined_write(sig);
                    sig.staged_writes.clear();
                    r
                };
                if let Some(ref ref_msg) = refusal {
                    if ref_msg == "conflicting writes" {
                        let eid = self.bump_eid();
                        let sig = self.st.seats[si].auto.machine.as_mut().unwrap().signals.get_mut(key).unwrap();
                        sig.eval_eid = eid;
                    }
                    for (_, _, _, _, _, writer_eid, sidx) in &writes {
                        if let Some(pnode) = firing_nodes.get(writer_eid) {
                            if let Some(qp) = queued.get_mut(pnode) {
                                qp.stop = qp.stop.min(*sidx);
                                qp.steps_ok = qp.steps_ok.saturating_sub(1);
                                if qp.failed_step.map(|f| *sidx < f).unwrap_or(true) {
                                    qp.failed_step = Some(*sidx);
                                    qp.reason = if ref_msg == "conflicting writes" {
                                        format!("{ref_msg} to {}/{key}", self.st.seats[si].name)
                                    } else {
                                        ref_msg.clone()
                                    };
                                }
                            }
                        }
                    }
                } else {
                    let eid = self.bump_eid();
                    let sig = self.st.seats[si].auto.machine.as_mut().unwrap().signals.get_mut(key).unwrap();
                    sig.value = val.clone();
                    sig.live_value = val.clone();
                    sig.next_value = val;
                    sig.eval_eid = eid.clone();
                    sig.last_write_eid = eid;
                    sig.last_write_day = Some(self.st.day);
                }
            }
        }

        let tails = self.tail_policies.clone();
        for node in tails {
            self.attempt_settle_node(
                &node,
                true,
                allowances,
                seat_budget,
                &mut queued,
                &mut decided,
                &mut firing_nodes,
            );
        }

        // note_breaks (matches M.note_breaks exactly)
        let day = self.st.day;
        for si in 0..self.st.seats.len() {
            let Some(ref mut m) = self.st.seats[si].auto.machine else { continue; };
            let mut sids: Vec<String> = m.signals.keys().cloned().collect();
            sids.sort_by_key(|k| parse_id_num(k));
            let mut broke_today = Vec::new();
            for sid in sids {
                if let Some(sig) = m.signals.get_mut(&sid) {
                    if !sig.broken {
                        sig.extra.remove("broken_v");
                    } else if sig.extra.get("broken_v").and_then(Value::as_i64) != Some(sig.version) {
                        sig.extra.insert("broken_v".into(), Value::from(sig.version));
                        broke_today.push(json!({
                            "signal": sid, "name": sig.name, "version": sig.version, "day": day,
                            "error": sig.error, "eid": sig.eval_eid
                        }));
                    }
                }
            }
            if !broke_today.is_empty() || m.broke.as_ref().map(|v| !v.is_empty()).unwrap_or(false) {
                m.broke = Some(broke_today);
            }
        }

        queued
    }

    #[allow(clippy::too_many_arguments)]
    fn attempt_settle_node(
        &mut self,
        node: &(usize, String),
        final_pass: bool,
        allowances: &[(i64, i64)],
        seat_budget: usize,
        queued: &mut HashMap<(usize, String), QueuedPolicy>,
        decided: &mut HashSet<(usize, String)>,
        firing_nodes: &mut HashMap<String, (usize, String)>,
    ) -> bool {
        let (si, ref key) = *node;
        let is_policy = key.starts_with('p');
        let day = self.st.day;

        // Check import_broken / paused
        if is_policy {
            let (imp_b, imp_err, imp_ref, pname, paused) = {
                let m = self.st.seats[si].auto.machine.as_ref().unwrap();
                let p = &m.policies[key];
                (p.import_broken, p.import_error.clone(), p.import_ref.clone().unwrap_or_default(), p.name.clone(), m.paused.contains(key))
            };
            if imp_b {
                let err: String = if imp_err.is_empty() { format!("import {imp_ref} is broken") } else { imp_err }.chars().take(200).collect();
                self.bump_eid_fast();
                let m = self.st.seats[si].auto.machine.as_mut().unwrap();
                let hist = m.history.entry(key.clone()).or_default();
                hist.push(json!({"day": day, "outcome": "broken", "reason": err}));
                hist.retain(|h| h.get("day").and_then(Value::as_i64).unwrap_or(0) > day - 3);
                if hist.len() > 6 {
                    let drop_n = hist.len() - 6;
                    hist.drain(0..drop_n);
                }
                decided.insert(node.clone());
                return false;
            }
            if paused {
                let m = self.st.seats[si].auto.machine.as_mut().unwrap();
                record_policy_history(m, key, day, json!({"outcome": "paused", "reason": "paused today"}), &pname, None);
                decided.insert(node.clone());
                return false;
            }
        } else {
            let (imp_b, imp_err, imp_ref, before_some) = {
                let sig = &self.st.seats[si].auto.machine.as_ref().unwrap().signals[key];
                (sig.import_broken, sig.import_error.clone(), sig.import_ref.clone().unwrap_or_default(), sig.value.is_some())
            };
            if imp_b {
                let err: String = if imp_err.is_empty() { format!("import {imp_ref} is broken") } else { imp_err }.chars().take(200).collect();
                let eid = self.bump_eid();
                let sig = self.st.seats[si].auto.machine.as_mut().unwrap().signals.get_mut(key).unwrap();
                sig.value = None;
                sig.live_value = None;
                sig.next_value = None;
                sig.broken = true;
                sig.error = err;
                sig.rose = false;
                sig.cycle_fallback = false;
                sig.eval_eid = eid;
                decided.insert(node.clone());
                return before_some;
            }
        }

        let used_so_far = self.st.seats[si].auto.machine.as_ref().unwrap().nodes_used;
        let sig_owner = if is_policy {
            self.st.seats[si].auto.machine.as_ref().unwrap().policies[key]
                .import_author
                .as_deref()
                .and_then(|a| self.st.resolve_seat(a))
        } else {
            self.st.seats[si].auto.machine.as_ref().unwrap().signals[key]
                .import_author
                .as_deref()
                .and_then(|a| self.st.resolve_seat(a))
        };
        let mut ctx = EvalRunCtx::new(si, seat_budget.saturating_sub(used_so_far), allowances[si].0, allowances[si].1);
        ctx.signal_owner = sig_owner;

        let mut err = String::new();
        let mut val_out: Option<Val> = None;
        let eval_result: Result<Option<Val>, VmError> = (|| {
            if ctx.budget == 0 {
                return Err(VmError::BudgetExceeded("daily evaluation budget exceeded".into()));
            }
            ctx.nodes_used = 1;
            if is_policy {
                let when_e = &self.pol_compiled[node].when;
                let v = eval_expr(when_e, &self.st, &mut ctx)?;
                match v {
                    Val::Missing => Err(VmError::EvalError("condition depends on a missing or broken signal".into())),
                    Val::Bool(b) => Ok(Some(Val::Bool(b))),
                    _ => Err(VmError::EvalError("when: expected boolean".into())),
                }
            } else {
                let kind = self.st.seats[si].auto.machine.as_ref().unwrap().signals[key].kind.clone();
                if kind == "computed" {
                    let ex = &self.sig_exprs[node];
                    let v = eval_expr(ex, &self.st, &mut ctx)?;
                    match v {
                        Val::Bool(_) | Val::Int(_) => Ok(Some(v)),
                        _ => Err(VmError::EvalError("computed signal needs a boolean or integer; value missing or invalid".into())),
                    }
                } else {
                    let sig = &self.st.seats[si].auto.machine.as_ref().unwrap().signals[key];
                    let (v, refusal) = combined_write(sig);
                    if let Some(r) = refusal {
                        if r != "conflicting writes" {
                            err = r;
                        }
                    }
                    Ok(v)
                }
            }
        })();

        match eval_result {
            Ok(v) => val_out = v,
            Err(VmError::BudgetExceeded(msg)) => {
                self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                err = msg;
            }
            Err(VmError::EvalError(msg)) => err = msg,
        }
        self.st.seats[si].auto.machine.as_mut().unwrap().nodes_used += ctx.nodes_used;

        let budget_hit = self.st.seats[si].auto.machine.as_ref().unwrap().budget_hit;
        if is_policy && budget_hit && !err.is_empty() {
            self.bump_eid_fast();
            let pname = self.st.seats[si].auto.machine.as_ref().unwrap().policies[key].name.clone();
            let m = self.st.seats[si].auto.machine.as_mut().unwrap();
            record_policy_history(m, key, day, json!({"outcome": "skipped", "reason": err}), &pname, None);
            decided.insert(node.clone());
            return false;
        }

        if !is_policy {
            let eid = self.bump_eid();
            let sig = self.st.seats[si].auto.machine.as_mut().unwrap().signals.get_mut(key).unwrap();
            let before = sig.value.clone();
            if !err.is_empty() && sig.kind != "computed" {
                val_out = combined_write(sig).0;
            }
            let broken = !err.is_empty() && sig.kind == "computed";
            let v = if broken { None } else { val_out };
            sig.value = v.clone();
            sig.live_value = v.clone();
            sig.next_value = v.clone();
            sig.broken = broken;
            sig.error = err;
            sig.rose = is_truthy(&v) && !is_truthy(&sig.prev_value);
            sig.cycle_fallback = false;
            sig.eval_eid = eid;
            if (broken && budget_hit) || (!final_pass && sig.kind == "computed" && v == Some(Val::Bool(true))) {
                decided.insert(node.clone());
            }
            return before != v;
        }

        let matched = val_out == Some(Val::Bool(true));
        if (!err.is_empty() || !matched) && !final_pass && !budget_hit {
            self.bump_eid_fast();
            return false;
        }
        decided.insert(node.clone());
        let branch_do = matched || !err.is_empty();
        let (steps_len, is_prog, w_idx) = {
            let p = &self.st.seats[si].auto.machine.as_ref().unwrap().policies[key];
            if branch_do {
                (p.do_raw.len(), p.do_is_program, p.writes_do.clone())
            } else {
                (p.else_raw.len(), p.else_is_program, p.writes_else.clone())
            }
        };
        if steps_len == 0 && err.is_empty() {
            self.bump_eid_fast();
            return false;
        }
        let eid = self.bump_eid().unwrap_or_default();
        firing_nodes.insert(eid.clone(), node.clone());
        let mut qp = QueuedPolicy {
            seat: si,
            pid: key.clone(),
            eid: eid.clone(),
            branch_do,
            stop: if err.is_empty() { steps_len } else { 0 },
            steps_ok: 0,
            steps_total: steps_len,
            failed_step: None,
            reason: err.clone(),
            is_program: err.is_empty() && is_prog,
        };

        if err.is_empty() && !w_idx.is_empty() {
            let cp = if branch_do {
                self.pol_compiled[node].do_steps.clone()
            } else {
                self.pol_compiled[node].else_steps.clone()
            };
            let pub_pol = format!("{}/{key}", self.st.seats[si].name);
            let prior_nodes = ctx.nodes_used;
            for idx in w_idx {
                if let CompiledStep::WriteOp(ref wverb, ref wref, ref wexpr) = cp[idx] {
                    if ctx.nodes_used >= ctx.budget {
                        self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                        qp.stop = idx;
                        qp.failed_step = Some(idx);
                        qp.reason = "daily evaluation budget exceeded".into();
                        break;
                    }
                    ctx.nodes_used += 1;
                    let arg_v = if let Some(ex) = wexpr {
                        match eval_expr(ex, &self.st, &mut ctx) {
                            Ok(Val::Missing) => {
                                qp.stop = idx;
                                qp.failed_step = Some(idx);
                                qp.reason = "signal write value depends on a missing or broken signal".into();
                                break;
                            }
                            Ok(v) => Some(v),
                            Err(VmError::BudgetExceeded(msg)) => {
                                self.st.seats[si].auto.machine.as_mut().unwrap().budget_hit = true;
                                qp.stop = idx;
                                qp.failed_step = Some(idx);
                                qp.reason = msg;
                                break;
                            }
                            Err(VmError::EvalError(msg)) => {
                                qp.stop = idx;
                                qp.failed_step = Some(idx);
                                qp.reason = msg;
                                break;
                            }
                        }
                    } else {
                        None
                    };
                    let (target_seat, sname) = if let Some((o, n)) = wref.split_once('/') {
                        (self.st.resolve_seat(o), n)
                    } else {
                        (Some(si), wref.as_str())
                    };
                    if let Some(tsi) = target_seat {
                        if let Some(m) = self.st.seats[tsi].auto.machine.as_mut() {
                            let sid_opt = if m.signals.contains_key(sname) {
                                Some(sname.to_string())
                            } else {
                                m.sig_name_to_id.get(sname).cloned()
                            };
                            if let Some(sid) = sid_opt {
                                if let Some(sig) = m.signals.get_mut(&sid) {
                                    let wop = match wverb.as_str() {
                                        "set_signal" => "set",
                                        "add_signal" => "add",
                                        "pulse" => "pulse",
                                        _ => "clear",
                                    };
                                    sig.staged_writes.push((wop.into(), arg_v, si, "policy".into(), pub_pol.clone(), eid.clone(), idx));
                                    qp.steps_ok += 1;
                                    continue;
                                }
                            }
                        }
                    }
                    qp.stop = idx;
                    qp.failed_step = Some(idx);
                    qp.reason = format!("unknown signal {wref:?}");
                    break;
                }
            }
            let spent = ctx.nodes_used - prior_nodes;
            self.st.seats[si].auto.machine.as_mut().unwrap().nodes_used += spent;
        }
        queued.insert(node.clone(), qp);
        true
    }

    fn eval_for_source_fast(&mut self, src: &ForSource, ctx: &mut EvalRunCtx) -> Result<EvalForOut, VmError> {
        match src {
            ForSource::Range(ex) => {
                let v = eval_expr(ex, &self.st, ctx)?;
                match v {
                    Val::Missing => Err(VmError::EvalError("for range depends on a missing or broken signal".into())),
                    Val::Int(n) => Ok(EvalForOut::Range(n.max(0))),
                    _ => Err(VmError::EvalError("range: expected integer".into())),
                }
            }
            ForSource::Buildings(bt_e, lvl_e) => {
                let bv = eval_expr(bt_e, &self.st, ctx)?;
                let Val::Str(bts) = bv else {
                    return Err(VmError::EvalError("for buildings depends on a missing or broken signal".into()));
                };
                let btl = bts.trim().to_ascii_lowercase();
                let bt = BType::from_str(&btl, self.st.switches.guild_halls, self.st.switches.castle)
                    .ok_or_else(|| VmError::EvalError(format!("buildings: unknown building type '{btl}'")))?;
                let mut bnums: Vec<u32> = Vec::new();
                if let Some(le) = lvl_e {
                    let lv = eval_expr(le, &self.st, ctx)?;
                    let Val::Int(lvl) = lv else {
                        return Err(VmError::EvalError("for buildings level depends on a missing or broken signal".into()));
                    };
                    if (0..=4).contains(&lvl) {
                        self.st.ensure_stl_sorted(ctx.seat, bt as usize, lvl as usize);
                        bnums.extend_from_slice(&self.st.by_stl[ctx.seat][bt as usize][lvl as usize]);
                    }
                } else {
                    for lvl in 1..=4 {
                        self.st.ensure_stl_sorted(ctx.seat, bt as usize, lvl);
                        bnums.extend_from_slice(&self.st.by_stl[ctx.seat][bt as usize][lvl]);
                    }
                    bnums.sort_unstable();
                }
                Ok(EvalForOut::Bnums(bnums))
            }
            ForSource::Orders(ge) => {
                let gv = eval_expr(ge, &self.st, ctx)?;
                let Val::Str(gs) = gv else {
                    return Err(VmError::EvalError("for orders depends on a missing or broken signal".into()));
                };
                let gl = gs.trim().to_ascii_lowercase();
                let g = Good::from_str(&gl, self.st.switches.castle)
                    .ok_or_else(|| VmError::EvalError(format!("orders: unknown good '{gl}'")))?;
                let mut matches: Vec<(i64, u32, String)> = Vec::new();
                for &onum in &self.st.open_orders {
                    let o = &self.st.orders[&onum];
                    if o.status == "open" && o.opened < self.st.day && self.st.day <= o.deadline {
                        if *o.basket.get(&g).unwrap_or(&0) - *o.delivered.get(&g).unwrap_or(&0) > 0 {
                            matches.push((o.deadline, o.onum, o.id.clone()));
                        }
                    }
                }
                matches.sort_unstable_by_key(|x| (x.0, x.1));
                Ok(EvalForOut::Vals(matches.into_iter().map(|x| Val::Str(x.2)).collect()))
            }
            ForSource::Agents(cond) => {
                let saved = ctx.this_seat;
                let mut items = Vec::new();
                for oi in 0..self.st.seats.len() {
                    ctx.this_seat = Some(oi);
                    match eval_expr(cond, &self.st, ctx) {
                        Ok(Val::Bool(true)) => items.push(Val::Str(self.st.seats[oi].name.clone())),
                        Ok(Val::Bool(false)) | Ok(Val::Missing) => {}
                        Ok(_) => {
                            ctx.this_seat = saved;
                            return Err(VmError::EvalError("agents: expected boolean".into()));
                        }
                        Err(e) => {
                            ctx.this_seat = saved;
                            return Err(e);
                        }
                    }
                }
                ctx.this_seat = saved;
                Ok(EvalForOut::Vals(items))
            }
            ForSource::Listings(ge) => {
                let gv = eval_expr(ge, &self.st, ctx)?;
                let Val::Str(gs) = gv else {
                    return Err(VmError::EvalError("for listings depends on a missing or broken signal".into()));
                };
                let gl = gs.trim().to_ascii_lowercase();
                let g = Good::from_str(&gl, self.st.switches.castle)
                    .ok_or_else(|| VmError::EvalError(format!("listings: unknown good '{gl}'")))?;
                let mut items = Vec::new();
                for oi in 0..self.st.seats.len() {
                    if oi != ctx.seat && self.st.listing_available(oi, g) > 0 {
                        items.push(Val::Str(self.st.seats[oi].name.clone()));
                    }
                }
                Ok(EvalForOut::Vals(items))
            }
        }
    }

    fn exec_policy_action(
        &mut self,
        seat: usize,
        turn: usize,
        verb: &str,
        args: &[Val],
        pub_policy: &str,
        _policy_eid: &str,
    ) -> Result<(), String> {
        let reserves = self.st.seats[seat].auto.machine.as_ref().map(|m| m.reserves).unwrap_or([0; NUM_GOODS]);
        let has_reserves = reserves.iter().any(|&r| r > 0);
        let day = self.st.day;

        if ECON_VERBS.contains(&verb) {
            if verb == "fill" {
                let g = parse_good_val(&args[0], self.st.switches.castle)?;
                let max_q = parse_int_val(&args[1], "fill")?;
                if max_q < 1 {
                    return Err("fill expects a good and positive max quantity".into());
                }
                let mut eligible: Vec<(u32, usize, i64)> = Vec::new();
                for &mnum in &self.st.tagged_messages {
                    let m = &self.st.messages[&mnum];
                    let Some((ref mk, mg, mn)) = m.tag else { continue; };
                    if mk != "request" || mg != g || m.filled || m.from == seat {
                        continue;
                    }
                    let Some(deliv) = m.delivery.get(&seat) else { continue; };
                    if matches!(deliv.as_str(), "expired" | "not shown" | "game ended") {
                        continue;
                    }
                    if m.broadcast { if m.due != day { continue; } } else if m.due > day { continue; }
                    if mn > 0 && mn <= max_q {
                        eligible.push((m.mnum, m.from, mn));
                    }
                }
                eligible.sort_unstable_by_key(|x| x.0);
                let Some((mnum, dst, qty)) = eligible.first().copied() else {
                    return Err(format!("no eligible request for {} up to {max_q}", g.as_str()));
                };
                return self.exec_give(seat, dst, g, qty, &reserves, has_reserves, Some(mnum));
            }
            if args.iter().any(|v| matches!(v, Val::Null)) {
                return Err(format!("{verb}: target or argument evaluated to null"));
            }
            return match verb {
                "build" => self.exec_build(seat, &args[0], &reserves, has_reserves),
                "upgrade" => self.exec_upgrade(seat, &args[0], &reserves, has_reserves),
                "demolish" => self.exec_demolish(seat, &args[0]),
                "give" => {
                    let dst = self.resolve_other_seat(seat, &args[0])?;
                    let g = parse_good_val(&args[1], self.st.switches.castle)?;
                    let qty = parse_qty_val(&args[2], false)?;
                    self.exec_give(seat, dst, g, qty, &reserves, has_reserves, None)
                }
                "take" => {
                    let other = self.resolve_other_seat(seat, &args[0])?;
                    let g = parse_good_val(&args[1], self.st.switches.castle)?;
                    let qty = parse_qty_val(&args[2], false)?;
                    self.exec_take(seat, other, g, qty)
                }
                "sell" => {
                    let vid = match &args[0] {
                        Val::Str(s) => s.trim().to_ascii_lowercase(),
                        _ => return Err("sell: bad trader".into()),
                    };
                    let g = parse_good_val(&args[1], self.st.switches.castle)?;
                    let qty = parse_qty_val(&args[2], false)?;
                    self.exec_sell(seat, &vid, g, qty, &reserves, has_reserves)
                }
                "deliver" => {
                    let target = match &args[0] {
                        Val::Str(s) => s.trim().to_ascii_lowercase(),
                        _ => return Err("deliver: bad target".into()),
                    };
                    let g = parse_good_val(&args[1], self.st.switches.castle)?;
                    let qty = parse_qty_val(&args[2], false)?;
                    self.exec_deliver(seat, turn, &target, g, qty, &reserves, has_reserves)
                }
                _ => Err(format!("unknown action {verb:?}")),
            };
        }

        match verb {
            "list" => {
                let g = parse_good_val(&args[0], self.st.switches.castle)?;
                let qty = parse_qty_val(&args[1], true)?;
                let keep = if args.len() == 3 { parse_qty_val(&args[2], true)? } else { 0 };
                if qty == 0 {
                    self.st.seats[seat].listings.shift_remove(&g);
                } else {
                    self.st.seats[seat].listings.insert(g, Listing { remaining: qty, keep });
                }
                self.bump_eid_fast();
                Ok(())
            }
            "priority" => {
                let items: Vec<String> = args.iter().filter_map(|v| match v { Val::Str(s) => Some(s.clone()), _ => None }).collect();
                self.exec_priority(seat, &items);
                Ok(())
            }
            "flag" | "raise_flag" | "clear_flag" => {
                if !self.st.switches.flags {
                    return Err("flags are switched off".into());
                }
                let Val::Str(ref fname) = args[0] else { return Err("flag: expected string".into()); };
                if !R::is_valid_flag(fname, self.st.switches.castle) {
                    return Err(format!("unknown flag {fname:?}"));
                }
                let up = if verb == "raise_flag" {
                    true
                } else if verb == "clear_flag" {
                    false
                } else {
                    match args.get(1) {
                        Some(Val::Bool(b)) => *b,
                        _ => return Err("flag: expected boolean".into()),
                    }
                };
                let mut raised: HashSet<String> = self.st.seats[seat]
                    .auto
                    .flags
                    .iter()
                    .filter(|(_, f)| f.raised)
                    .map(|(k, _)| k.clone())
                    .collect();
                let mut ch = self.st.seats[seat].auto.flag_pending.clone();
                ch.insert(fname.clone(), up);
                for (k, &v) in &ch {
                    if v { raised.insert(k.clone()); } else { raised.remove(k); }
                }
                if raised.len() > 4 {
                    return Err("at most 4 raised flags".into());
                }
                self.st.seats[seat].auto.flag_pending = ch;
                Ok(())
            }
            "broadcast" => {
                let Val::Str(ref text) = args[0] else { return Err("broadcast: expected string".into()); };
                if text.trim().is_empty() || text.len() > 400 {
                    return Err("bad broadcast text".into());
                }
                let mnum = self.st.next_message;
                self.st.next_message += 1;
                let mid = format!("m{mnum}");
                let recips: Vec<usize> = (0..self.st.seats.len()).filter(|&i| i != seat).collect();
                let mut delivery = IndexMap::new();
                let mut waits = IndexMap::new();
                for &r in &recips {
                    delivery.insert(r, "queued".into());
                    waits.insert(r, 0);
                }
                self.st.messages.insert(
                    mnum,
                    MessageData {
                        mnum,
                        id: mid,
                        from: seat,
                        day,
                        text: text.clone(),
                        broadcast: true,
                        to: recips,
                        due: day + 1,
                        source: "policy".into(),
                        policy: Some(pub_policy.to_string()),
                        group: false,
                        delivery,
                        waits,
                        shown_day: IndexMap::new(),
                        tag: None,
                        filled: false,
                        filled_day: None,
                        extra: Map::new(),
                    },
                );
                self.st.active_messages.push(mnum);
                self.bump_eid_fast();
                Ok(())
            }
            "send" | "tell" | "group_message" | "post" | "compute" | "wake" | "sleep" => {
                // Handle cleanly if encountered
                if verb == "compute" {
                    let to = self.resolve_other_seat(seat, &args[0])?;
                    let cr = parse_int_val(&args[1], "compute")?;
                    if cr < 1 {
                        return Err("compute credits must be >= 1".into());
                    }
                    let name = self.st.seats[to].name.clone();
                    *self.st.seats[seat].auto.give_policy.entry(name).or_insert(0) += cr;
                }
                Ok(())
            }
            _ => Err(format!("unknown policy action {verb:?}")),
        }
    }

    fn exec_build(&mut self, seat: usize, arg: &Val, reserves: &[i64; NUM_GOODS], has_res: bool) -> Result<(), String> {
        let Val::Str(ref raw) = arg else { return Err("unknown building type".into()); };
        let kind_s = raw.trim().to_ascii_lowercase();
        let Some(bt) = BType::from_str(&kind_s, self.st.switches.guild_halls, self.st.switches.castle) else {
            return Err(format!("unknown building type {raw:?}"));
        };
        let clvl = self.st.castle.as_ref().map(|c| c.level).unwrap_or(0);
        if bt == BType::GuildHall && clvl < 1 {
            return Err("guild halls unlock at castle level 1".into());
        }
        if bt == BType::Winery && clvl < 2 {
            return Err("wineries unlock at castle level 2".into());
        }
        let cost = bt.cost(1);
        let s = &self.st.seats[seat];
        for &(g, q) in cost {
            let held = if g == Good::Coin { s.coin } else { s.stock[g as usize] };
            if held < q {
                return Err(format!("not enough to build a {}: it needs {}", bt.as_str(), fmt_cost(cost)));
            }
        }
        if has_res {
            for &(g, q) in cost {
                let held = if g == Good::Coin { s.coin } else { s.stock[g as usize] };
                if held - reserves[g as usize] < q {
                    return Err(format!("building a {} would cross your reserves", bt.as_str()));
                }
            }
        }
        for &(g, q) in cost {
            if g == Good::Coin {
                self.st.seats[seat].coin -= q;
            } else {
                self.st.seats[seat].stock[g as usize] -= q;
            }
            self.bump_flow_fast(q);
        }
        self.st.add_building(seat, bt, cost);
        self.bump_eid_fast(); // building_placed
        Ok(())
    }

    fn resolve_target_building(&mut self, seat: usize, arg: &Val) -> Result<u32, String> {
        let Val::Str(ref raw) = arg else { return Err("unknown building".into()); };
        let t = raw.trim();
        let tl = t.to_ascii_lowercase();
        if tl.starts_with('b') && tl[1..].bytes().all(|c| c.is_ascii_digit()) && tl.len() > 1 {
            let bnum = parse_id_num(&tl);
            if let Some(b) = self.st.get_building(bnum) {
                if b.owner != seat {
                    return Err(format!("{t} is not yours"));
                }
                if b.pending != Pending::None {
                    return Err(format!("{t} has a build or upgrade pending today"));
                }
                return Ok(bnum);
            }
        }
        if let Some((head, lvl_s)) = t.rsplit_once(' ') {
            if (lvl_s.starts_with('L') || lvl_s.starts_with('l')) && lvl_s.len() >= 2 && lvl_s.len() <= 3 {
                if let Ok(lvl) = lvl_s[1..].parse::<usize>() {
                    let kind_s = head.trim().to_ascii_lowercase();
                    if let Some(bt) = BType::from_str(&kind_s, self.st.switches.guild_halls, self.st.switches.castle) {
                        if let Some(bnum) = self.st.first_non_pending(seat, bt, lvl) {
                            return Ok(bnum);
                        }
                    }
                }
            }
        }
        Err(format!("no building of yours matches '{t}' with no action pending today"))
    }

    fn exec_upgrade(&mut self, seat: usize, arg: &Val, reserves: &[i64; NUM_GOODS], has_res: bool) -> Result<(), String> {
        let bnum = self.resolve_target_building(seat, arg)?;
        let (bt, lvl) = {
            let b = self.st.get_building(bnum).unwrap();
            (b.btype, b.level)
        };
        let top = bt.max_level(self.st.switches.castle);
        if lvl >= top {
            return Err(format!("b{bnum} is already at level {top}"));
        }
        if bt == BType::House && lvl + 1 == 4 && !self.st.has_monument("church") {
            return Err("level-4 houses unlock when the church is built".into());
        }
        let price = bt.cost(lvl + 1);
        let s = &self.st.seats[seat];
        for &(g, q) in price {
            let held = if g == Good::Coin { s.coin } else { s.stock[g as usize] };
            if held < q {
                return Err(format!("not enough to upgrade b{bnum}: it needs {}", fmt_cost(price)));
            }
        }
        if has_res {
            for &(g, q) in price {
                let held = if g == Good::Coin { s.coin } else { s.stock[g as usize] };
                if held - reserves[g as usize] < q {
                    return Err(format!("upgrading b{bnum} would cross your reserves"));
                }
            }
        }
        for &(g, q) in price {
            if g == Good::Coin {
                self.st.seats[seat].coin -= q;
            } else {
                self.st.seats[seat].stock[g as usize] -= q;
            }
            self.bump_flow_fast(q);
        }
        self.st.start_upgrade(bnum, price);
        self.bump_eid_fast(); // building_state_changed
        Ok(())
    }

    fn exec_demolish(&mut self, seat: usize, arg: &Val) -> Result<(), String> {
        let bnum = self.resolve_target_building(seat, arg)?;
        let (_bv, refund) = self.st.demolish_building(bnum);
        let goods: &[Good] = if self.st.switches.castle { &Good::STOCK_ALL } else { &Good::BASE_STOCK };
        for &g in goods {
            let q = refund[g as usize];
            if q > 0 {
                self.st.seats[seat].stock[g as usize] += q;
                self.bump_flow_fast(q);
            }
        }
        self.bump_eid_fast(); // building_state_changed
        Ok(())
    }

    fn resolve_other_seat(&self, seat: usize, arg: &Val) -> Result<usize, String> {
        let Val::Str(ref s) = arg else { return Err("unknown seat".into()); };
        let Some(other) = self.st.resolve_seat(s) else { return Err(format!("unknown seat {s:?}")); };
        if other == seat {
            return Err("cannot target yourself".into());
        }
        Ok(other)
    }

    #[allow(clippy::too_many_arguments)]
    fn exec_give(
        &mut self,
        seat: usize,
        dst: usize,
        g: Good,
        qty: i64,
        reserves: &[i64; NUM_GOODS],
        has_res: bool,
        fill_mnum: Option<u32>,
    ) -> Result<(), String> {
        let held = if g == Good::Coin { self.st.seats[seat].coin } else { self.st.seats[seat].stock[g as usize] };
        if held < qty {
            return Err(format!("you have less than {qty} {}", g.as_str()));
        }
        if has_res && held - reserves[g as usize] < qty {
            return Err(format!("giving {qty} {} would cross your reserves", g.as_str()));
        }
        let req_mnum = if fill_mnum.is_some() {
            fill_mnum
        } else {
            let day = self.st.day;
            let mut found: Option<u32> = None;
            let mut best_mnum = u32::MAX;
            for m in self.st.messages.values() {
                let Some((ref mk, mg, mn)) = m.tag else { continue; };
                if mk != "request" || mg != g || m.filled || m.from != dst || mn <= 0 || mn > qty {
                    continue;
                }
                let Some(deliv) = m.delivery.get(&seat) else { continue; };
                if matches!(deliv.as_str(), "expired" | "not shown" | "game ended") { continue; }
                if m.broadcast { if m.due != day { continue; } } else if m.due > day { continue; }
                if m.mnum < best_mnum {
                    best_mnum = m.mnum;
                    found = Some(m.mnum);
                }
            }
            found
        };
        self.move_good(seat, dst, g, qty);
        if let Some(mnum) = req_mnum {
            if let Some(m) = self.st.messages.get_mut(&mnum) {
                m.filled = true;
                m.filled_day = Some(self.st.day);
                if m.delivery.get(&seat).map(String::as_str) == Some("queued") {
                    m.delivery.insert(seat, "policy_filled".into());
                    if !m.broadcast {
                        self.st.inbox_waiting[seat] -= 1;
                    }
                }
            }
        }
        let log_txt = format!("{} gave you {qty} {}", self.st.seats[seat].name, g.as_str());
        self.st.seats[dst].log.push(json!({"day": self.st.day, "kind": "in", "text": log_txt}));
        Ok(())
    }

    fn exec_take(&mut self, seat: usize, other: usize, g: Good, qty: i64) -> Result<(), String> {
        let Some(l) = self.st.seats[other].listings.get(&g).cloned() else {
            return Err(format!("{} has no listing for {}", self.st.seats[other].name, g.as_str()));
        };
        let held = if g == Good::Coin { self.st.seats[other].coin } else { self.st.seats[other].stock[g as usize] };
        let fill = qty.min(l.remaining).min((held - l.keep).max(0));
        if fill == 0 {
            return Err(format!("{}'s {} listing has nothing available", self.st.seats[other].name, g.as_str()));
        }
        let rem = l.remaining - fill;
        if rem == 0 {
            self.st.seats[other].listings.shift_remove(&g);
        } else {
            self.st.seats[other].listings.get_mut(&g).unwrap().remaining = rem;
        }
        self.move_good(other, seat, g, fill);
        let log_txt = format!("{} took {fill} {} from your listing", self.st.seats[seat].name, g.as_str());
        self.st.seats[other].log.push(json!({"day": self.st.day, "kind": "in", "text": log_txt}));
        Ok(())
    }

    fn move_good(&mut self, src: usize, dst: usize, g: Good, qty: i64) {
        if g == Good::Coin {
            self.st.seats[src].coin -= qty;
            self.st.receive_coin(dst, qty);
        } else {
            self.st.seats[src].stock[g as usize] -= qty;
            self.st.seats[dst].stock[g as usize] += qty;
        }
        self.bump_flow_fast(-qty);
        self.bump_flow_fast(qty);
    }

    fn exec_sell(&mut self, seat: usize, vid: &str, g: Good, qty: i64, reserves: &[i64; NUM_GOODS], has_res: bool) -> Result<(), String> {
        let day = self.st.day;
        // Standing trader (tavern / pilgrims)?
        if vid == "tavern" || vid == "pilgrims" {
            let Some((price, avail)) = self.st.standing_trader_avail(vid, g) else {
                return Err(format!("no trader {vid:?} is buying today"));
            };
            let mut held = if g == Good::Coin { 0 } else { self.st.seats[seat].stock[g as usize] };
            if has_res {
                held = (held - reserves[g as usize]).max(0);
            }
            let fill = qty.min(held).min(avail);
            if fill == 0 {
                return Err(if avail == 0 {
                    format!("{vid} buys no more {} today", g.as_str())
                } else {
                    format!("you have no spare {}", g.as_str())
                });
            }
            let coin = fill * price;
            self.st.seats[seat].stock[g as usize] -= fill;
            let daily = self.st.monuments.as_mut().unwrap().daily.entry(vid.to_string()).or_default();
            *daily.entry(g).or_insert(0) += fill;
            self.st.receive_coin(seat, coin);
            self.bump_flow_fast(-fill);
            self.bump_flow_fast(coin);
            self.bump_eid_fast(); // trader_sale
            self.st.last_contested.insert((3, vid.to_string(), g), seat);
            return Ok(());
        }

        let vnum = parse_id_num(vid);
        let Some(t) = self.st.traders.get(&vnum) else {
            return Err(format!("no trader {vid:?} is buying today"));
        };
        if t.id != vid || day < t.open || day > t.close {
            return Err(format!("no trader {vid:?} is buying today"));
        }
        if !t.quota.contains_key(&g) {
            return Err(format!("{vid} does not buy {}", g.as_str()));
        }
        let avail = self.st.trader_available(t, g);
        let mut held = if g == Good::Coin { 0 } else { self.st.seats[seat].stock[g as usize] };
        if has_res {
            held = (held - reserves[g as usize]).max(0);
        }
        let fill = qty.min(held).min(avail);
        if fill == 0 {
            return Err(if avail == 0 {
                format!("{vid} buys no more {} today", g.as_str())
            } else {
                format!("you have no spare {}", g.as_str())
            });
        }
        let t_mut = self.st.traders.get_mut(&vnum).unwrap();
        let sold_before = *t_mut.sold.get(&g).unwrap_or(&0);
        let price = *t_mut.price.get(&g).unwrap_or(&0);
        let prem = *t_mut.premium.get(&g).unwrap_or(&0);
        let coin = fill * price + (prem.min(sold_before + fill) - prem.min(sold_before)).max(0);
        *t_mut.sold.entry(g).or_insert(0) += fill;
        self.st.seats[seat].stock[g as usize] -= fill;
        self.st.receive_coin(seat, coin);
        self.bump_flow_fast(-fill);
        self.bump_flow_fast(coin);
        self.bump_eid_fast(); // trader_sale
        self.st.last_contested.insert((3, vid.to_string(), g), seat);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn exec_deliver(
        &mut self,
        seat: usize,
        turn: usize,
        target: &str,
        g: Good,
        qty: i64,
        reserves: &[i64; NUM_GOODS],
        has_res: bool,
    ) -> Result<(), String> {
        let day = self.st.day;
        if target == "castle" {
            let max_lvl = if self.st.switches.castle { 3 } else if self.st.switches.guild_halls { 1 } else { 0 };
            let Some(ref c) = self.st.castle else { return Err("castle works are switched off".into()); };
            if c.level >= max_lvl {
                return Err(format!("castle level {max_lvl} is already complete"));
            }
            let nxt = c.level + 1;
            let Some(&bill_q) = c.bill.get(&g) else {
                return Err(format!("castle level {nxt} does not need {}", g.as_str()));
            };
            let still = bill_q - *c.delivered.get(&g).unwrap_or(&0);
            let mut held = if g == Good::Coin { self.st.seats[seat].coin } else { self.st.seats[seat].stock[g as usize] };
            if has_res { held = (held - reserves[g as usize]).max(0); }
            let fill = qty.min(held).min(still);
            if fill == 0 {
                return Err(if still == 0 {
                    format!("castle level {nxt} needs no more {}", g.as_str())
                } else {
                    format!("you have no {}", g.as_str())
                });
            }
            if g == Good::Coin { self.st.seats[seat].coin -= fill; } else { self.st.seats[seat].stock[g as usize] -= fill; }
            self.bump_flow_fast(-fill);
            let cm = self.st.castle.as_mut().unwrap();
            *cm.delivered.entry(g).or_insert(0) += fill;
            *cm.escrow.entry(seat).or_default().entry(g).or_insert(0) += fill;
            self.bump_eid_fast(); // castle_progressed
            self.st.last_contested.insert((0, String::new(), g), seat);
            return Ok(());
        }

        if self.st.switches.castle && R::is_valid_monument(target) {
            let Some((req_clvl, _, _, repeatable)) = R::monument_spec(target) else {
                return Err("unknown monument".into());
            };
            let clvl = self.st.castle.as_ref().map(|c| c.level).unwrap_or(0);
            if clvl < req_clvl {
                return Err(format!("{target} unlocks at castle level {req_clvl}"));
            }
            let built_n = self.st.monument_count(target);
            if !repeatable && built_n >= 1 {
                return Err(format!("{target} is already built"));
            }
            let n_seats = self.st.seats.len() as i64;
            let (bill, delivered, escrow, is_new) = {
                let mons = self.st.monuments.as_ref().unwrap();
                if let Some(p) = mons.projects.get(target) {
                    (p.bill.clone(), p.delivered.clone(), p.escrow.clone(), false)
                } else {
                    let mut b = IndexMap::new();
                    for gg in Good::ALL {
                        let q = R::monument_bill_good(target, n_seats, built_n, gg.as_str());
                        if q > 0 {
                            b.insert(gg, q);
                        }
                    }
                    (b, IndexMap::new(), IndexMap::new(), true)
                }
            };
            let Some(&bill_q) = bill.get(&g) else {
                return Err(format!("{target} project does not need {}", g.as_str()));
            };
            let still = (bill_q - *delivered.get(&g).unwrap_or(&0)).max(0);
            let (cap_qty, cap_reason) = monument_delivery_cap(target, &bill, &delivered, &escrow, seat, g, n_seats);
            let mut held = if g == Good::Coin { self.st.seats[seat].coin } else { self.st.seats[seat].stock[g as usize] };
            if has_res { held = (held - reserves[g as usize]).max(0); }
            let fill = qty.min(held).min(cap_qty);
            if fill == 0 {
                if still == 0 {
                    return Err(format!("{target} project needs no more {}", g.as_str()));
                }
                if cap_qty == 0 && !cap_reason.is_empty() {
                    return Err(cap_reason);
                }
                return Err(format!("you have no {}", g.as_str()));
            }
            if is_new {
                self.st.monuments.as_mut().unwrap().projects.insert(
                    target.to_string(),
                    MonumentProject {
                        kind: target.to_string(),
                        opened_day: day,
                        opener: seat,
                        bill,
                        delivered: IndexMap::new(),
                        escrow: IndexMap::new(),
                        contributors: Vec::new(),
                    },
                );
                self.bump_eid_fast(); // monument_opened
            }
            if g == Good::Coin { self.st.seats[seat].coin -= fill; } else { self.st.seats[seat].stock[g as usize] -= fill; }
            self.bump_flow_fast(-fill);
            let n_total_seats = self.st.seats.len();
            let proj = self.st.monuments.as_mut().unwrap().projects.get_mut(target).unwrap();
            *proj.delivered.entry(g).or_insert(0) += fill;
            *proj.escrow.entry(seat).or_default().entry(g).or_insert(0) += fill;
            if !proj.contributors.contains(&seat) {
                proj.contributors = (0..n_total_seats).filter(|si| proj.escrow.contains_key(si)).collect();
            }
            self.bump_eid_fast(); // monument_progressed
            self.st.last_contested.insert((1, target.to_string(), g), seat);
            return Ok(());
        }

        // Order delivery
        let onum = parse_id_num(target);
        let Some(o) = self.st.orders.get(&onum) else {
            return Err(format!("unknown order {target:?}"));
        };
        if o.id != target || o.status != "open" || o.opened >= day || day > o.deadline {
            return Err(format!("{target} is not open for delivery"));
        }
        let Some(&bq) = o.basket.get(&g) else {
            return Err(format!("{target} does not need {}", g.as_str()));
        };
        let still = bq - *o.delivered.get(&g).unwrap_or(&0);
        let mut held = if g == Good::Coin { 0 } else { self.st.seats[seat].stock[g as usize] };
        if has_res { held = (held - reserves[g as usize]).max(0); }
        let fill = qty.min(held).min(still);
        if fill == 0 {
            return Err(if still == 0 {
                format!("{target} needs no more {}", g.as_str())
            } else {
                format!("you have no {}", g.as_str())
            });
        }
        self.st.seats[seat].stock[g as usize] -= fill;
        self.bump_flow_fast(-fill);
        let om = self.st.orders.get_mut(&onum).unwrap();
        *om.delivered.entry(g).or_insert(0) += fill;
        *om.escrow.entry(seat).or_default().entry(g).or_insert(0) += fill;
        om.first.entry(seat).or_insert((day, turn));
        self.bump_eid_fast(); // commission_progressed
        self.st.last_contested.insert((2, target.to_string(), g), seat);
        Ok(())
    }

    fn exec_priority(&mut self, seat: usize, items: &[String]) {
        if self.st.seats[seat].priority.is_empty() {
            return;
        }
        let prio_len = self.st.seats[seat].priority.len();
        let need_len = self.st.bnum_to_idx.len();
        if self.prio_stamp.len() < need_len {
            self.prio_stamp.resize(need_len, 0);
            self.listed_stamp.resize(need_len, 0);
        }
        self.stamp_gen = self.stamp_gen.wrapping_add(1);
        if self.stamp_gen == 0 {
            self.prio_stamp.fill(0);
            self.listed_stamp.fill(0);
            self.stamp_gen = 1;
        }
        let gen = self.stamp_gen;
        for &bn in &self.st.seats[seat].priority {
            self.prio_stamp[bn as usize] = gen;
        }
        let mut listed: Vec<u32> = Vec::with_capacity(prio_len);

        for raw in items {
            let key = raw.trim().to_ascii_lowercase();
            if key.starts_with('b') && key.len() > 1 && key[1..].bytes().all(|c| c.is_ascii_digit()) {
                let bn = parse_id_num(&key) as usize;
                if bn < self.prio_stamp.len() && self.prio_stamp[bn] == gen && self.listed_stamp[bn] != gen {
                    self.listed_stamp[bn] = gen;
                    listed.push(bn as u32);
                }
            } else if key != "house" {
                if let Some(bt) = BType::from_str(&key, self.st.switches.guild_halls, self.st.switches.castle) {
                    for lvl in [3usize, 2, 1] {
                        self.st.ensure_stl_sorted(seat, bt as usize, lvl);
                        for &bn in &self.st.by_stl[seat][bt as usize][lvl] {
                            let bu = bn as usize;
                            if self.prio_stamp[bu] == gen && self.listed_stamp[bu] != gen {
                                self.listed_stamp[bu] = gen;
                                listed.push(bn);
                            }
                        }
                    }
                }
            }
        }
        if listed.len() < prio_len {
            for &bn in &self.st.seats[seat].priority {
                if self.listed_stamp[bn as usize] != gen {
                    listed.push(bn);
                }
            }
        }
        self.st.seats[seat].priority = listed;
    }

    fn got_there_first(&self, seat: usize, verb: &str, args: &[Val], reason: &str) -> Option<String> {
        if args.len() < 2 {
            return None;
        }
        let (Val::Str(t_raw), Val::Str(g_raw)) = (&args[0], &args[1]) else { return None; };
        let target = t_raw.trim().to_ascii_lowercase();
        let g = Good::from_str(&g_raw.trim().to_ascii_lowercase(), self.st.switches.castle)?;
        let key = if verb == "deliver" && reason.contains("needs no more") {
            if target == "castle" {
                (0u8, String::new(), g)
            } else if R::is_valid_monument(&target) {
                (1u8, target, g)
            } else {
                (2u8, target, g)
            }
        } else if verb == "sell" && reason.contains("buys no more") {
            (3u8, target, g)
        } else {
            return None;
        };
        self.st.last_contested.get(&key).and_then(|&who| {
            if who == seat { None } else { Some(self.st.seats[who].name.clone()) }
        })
    }

    fn snapshot_for_fixed_list(&self) -> SimState {
        // Lightweight O(N + open_orders + active_messages) snapshot — NEVER clones buildings, policies,
        // priority lists, closed orders, or expired messages.
        let seats = self.st.seats.iter().map(|s| s.lightweight_clone()).collect();
        let mut orders = IndexMap::with_capacity(self.st.open_orders.len());
        for &onum in &self.st.open_orders {
            if let Some(o) = self.st.orders.get(&onum) {
                orders.insert(onum, o.clone());
            }
        }
        let mut traders = IndexMap::with_capacity(self.st.today_visible_traders.len());
        for &vnum in &self.st.today_visible_traders {
            if let Some(t) = self.st.traders.get(&vnum) {
                traders.insert(vnum, t.clone());
            }
        }
        let mut messages = IndexMap::with_capacity(self.st.tagged_messages.len());
        for &mnum in &self.st.tagged_messages {
            if let Some(m) = self.st.messages.get(&mnum) {
                messages.insert(mnum, m.clone());
            }
        }
        SimState {
            day: self.st.day,
            days: self.st.days,
            seed: String::new(),
            switches: self.st.switches.clone(),
            start_wealth: self.st.start_wealth,
            compute_charged: self.st.compute_charged,
            next_building: self.st.next_building,
            next_order: self.st.next_order,
            next_message: self.st.next_message,
            seats,
            seat_casefold: self.st.seat_casefold.clone(),
            buildings: Vec::new(),
            bnum_to_idx: Vec::new(),
            orders,
            open_orders: self.st.open_orders.clone(),
            traders,
            today_open_traders: self.st.today_open_traders.clone(),
            today_announced_traders: self.st.today_announced_traders.clone(),
            today_visible_traders: self.st.today_visible_traders.clone(),
            messages,
            active_messages: Vec::new(),
            tagged_messages: self.st.tagged_messages.clone(),
            inbox_waiting: self.st.inbox_waiting.clone(),
            castle: self.st.castle.clone(),
            monuments: self.st.monuments.clone(),
            library: None,
            machine_plan: Value::Null,
            extra_top: Map::new(),
            by_stl: Vec::new(),
            dirty_stl: Vec::new(),
            count_stl: self.st.count_stl.clone(),
            count_built: self.st.count_built.clone(),
            count_pending_build: self.st.count_pending_build.clone(),
            count_pending_upg: self.st.count_pending_upg.clone(),
            count_pending_total: self.st.count_pending_total.clone(),
            seat_slots: self.st.seat_slots.clone(),
            seat_bld_bv: self.st.seat_bld_bv.clone(),
            seat_house_active: self.st.seat_house_active.clone(),
            seat_house_need: self.st.seat_house_need.clone(),
            shortage: self.st.shortage,
            pending_bids: Vec::new(),
            today_hall_actions: self.st.today_hall_actions.clone(),
            today_order: self.st.today_order.clone(),
            today_awake: self.st.today_awake.clone(),
            next_eid: self.st.next_eid,
            last_contested: HashMap::new(),
        }
    }

    // ---------------- Phase 5: Production ----------------
    fn production(&mut self) {
        let n_seats = self.st.seats.len();
        let machines = self.st.switches.machines;
        let mut staffed_idx: Vec<usize> = Vec::with_capacity(1024);

        for si in 0..n_seats {
            let mut left = self.st.seats[si].workers;
            let mut coin = self.st.seats[si].coin;
            let mut debt = self.st.seats[si].debt;
            let mut eid_bumps = 0u64;
            staffed_idx.clear();

            // 1. Staffing & upkeep in priority order
            let prio_len = self.st.seats[si].priority.len();
            for p_i in 0..prio_len {
                let bnum = self.st.seats[si].priority[p_i];
                let idx = self.st.bnum_to_idx[bnum as usize] as usize;
                let b = &mut self.st.buildings[idx];
                if left <= 0 {
                    b.staffed = 0;
                    continue;
                }
                let lvl = b.level as usize;
                let st = SLOTS[lvl].min(left);
                b.staffed = st as u8;
                left -= st;
                staffed_idx.push(idx);
                let up = UPKEEP[lvl];
                if coin >= up {
                    coin -= up;
                } else {
                    debt += up - coin;
                    coin = 0;
                }
                eid_bumps += 1;
            }
            self.st.seats[si].coin = coin;
            self.st.seats[si].debt = debt;
            eid_bumps += 1; // staffing event

            // 2. Extractors
            let stock = &mut self.st.seats[si].stock;
            for &idx in &staffed_idx {
                let b = &self.st.buildings[idx];
                if let Some(g) = b.btype.extractor_good() {
                    let made = (b.staffed as i64) * RATE[b.level as usize];
                    stock[g as usize] += made;
                    if made > 0 {
                        eid_bumps += 1;
                    }
                }
            }
            // 3. Processors (includes Winery)
            for &idx in &staffed_idx {
                let b = &self.st.buildings[idx];
                if let Some((inputs, out_g)) = b.btype.processor_recipe() {
                    let cap = (b.staffed as i64) * RATE[b.level as usize];
                    let mut made = cap;
                    for &ig in inputs {
                        made = made.min(stock[ig as usize]);
                    }
                    if made > 0 {
                        for &ig in inputs {
                            stock[ig as usize] -= made;
                            eid_bumps += 1;
                        }
                        stock[out_g as usize] += made;
                        eid_bumps += 1;
                    }
                }
            }
            if machines {
                self.st.next_eid += eid_bumps;
            }
        }
    }

    // ---------------- Phase 6: Consumption ----------------
    fn consumption(&mut self) {
        let n_seats = self.st.seats.len();
        let machines = self.st.switches.machines;
        let has_gh = self.st.monuments.as_ref().map(|m| !m.built.is_empty()).unwrap_or(false);

        for si in 0..n_seats {
            let mut eid_bumps = 0u64;
            // Level 4 houses
            self.st.ensure_stl_sorted(si, BType::House as usize, 4);
            let h4_len = self.st.by_stl[si][BType::House as usize][4].len();
            for hi in 0..h4_len {
                let bnum = self.st.by_stl[si][BType::House as usize][4][hi];
                let idx = self.st.bnum_to_idx[bnum as usize] as usize;
                let old_a = self.st.buildings[idx].active.unwrap_or(0);
                let (new_a, flows) = feed_house_tier(&mut self.st.seats[si].stock, 4);
                eid_bumps += flows;
                if new_a != old_a {
                    self.st.buildings[idx].active = Some(new_a);
                    self.st.on_house_active_change(si, 4, old_a, new_a);
                    eid_bumps += 1;
                }
            }

            // Great houses (owned by seat)
            if has_gh {
                let built_len = self.st.monuments.as_ref().unwrap().built.len();
                for mi in 0..built_len {
                    let is_mine = {
                        let m = &self.st.monuments.as_ref().unwrap().built[mi];
                        m.kind == "great house" && m.owner == si
                    };
                    if !is_mine {
                        continue;
                    }
                    for slot in 0..(R::GREAT_HOUSE_EQUIVALENT as usize) {
                        let (new_a, flows) = feed_house_tier(&mut self.st.seats[si].stock, 4);
                        eid_bumps += flows;
                        if let Some(ref mut act) = self.st.monuments.as_mut().unwrap().built[mi].active {
                            act[slot] = new_a;
                        }
                    }
                }
            }

            // Level 3 & Level 2 houses
            for lvl in [3usize, 2] {
                self.st.ensure_stl_sorted(si, BType::House as usize, lvl);
                let hlen = self.st.by_stl[si][BType::House as usize][lvl].len();
                for hi in 0..hlen {
                    let bnum = self.st.by_stl[si][BType::House as usize][lvl][hi];
                    let idx = self.st.bnum_to_idx[bnum as usize] as usize;
                    let old_a = self.st.buildings[idx].active.unwrap_or(0);
                    let (new_a, flows) = feed_house_tier(&mut self.st.seats[si].stock, lvl as u8);
                    eid_bumps += flows;
                    if new_a != old_a {
                        self.st.buildings[idx].active = Some(new_a);
                        self.st.on_house_active_change(si, lvl as u8, old_a, new_a);
                        eid_bumps += 1;
                    }
                }
            }

            // Level 1 houses (ultra-hot fast path: only bread)
            self.st.ensure_stl_sorted(si, BType::House as usize, 1);
            let h1_len = self.st.by_stl[si][BType::House as usize][1].len();
            let mut bread = self.st.seats[si].stock[Good::Bread as usize];
            for hi in 0..h1_len {
                let bnum = self.st.by_stl[si][BType::House as usize][1][hi];
                let idx = self.st.bnum_to_idx[bnum as usize] as usize;
                let old_a = self.st.buildings[idx].active.unwrap_or(0);
                let new_a = if bread >= 1 {
                    bread -= 1;
                    eid_bumps += 1;
                    1u8
                } else {
                    0u8
                };
                if new_a != old_a {
                    self.st.buildings[idx].active = Some(new_a);
                    self.st.on_house_active_change(si, 1, old_a, new_a);
                    eid_bumps += 1;
                }
            }
            self.st.seats[si].stock[Good::Bread as usize] = bread;

            if machines {
                self.st.next_eid += eid_bumps;
            }
        }
    }

    // ---------------- Phase 7: Close ----------------
    fn close_day(&mut self) {
        let day = self.st.day;
        let last = day == self.st.days;

        // 1. Complete pending buildings sorted by bnum
        let mut pb = std::mem::take(&mut self.st.pending_bids);
        pb.sort_unstable();
        for bnum in pb {
            let pend = match self.st.get_building(bnum) {
                Some(b) => b.pending,
                None => continue,
            };
            match pend {
                Pending::Build => {
                    self.st.complete_build(bnum);
                    self.bump_eid_fast();
                }
                Pending::Upgrade => {
                    self.st.complete_upgrade(bnum);
                    self.bump_eid_fast();
                }
                Pending::None => {}
            }
        }

        // 2. Closing traders
        let mut tvnums: Vec<u32> = self.st.traders.keys().copied().collect();
        tvnums.sort_unstable();
        for vnum in tvnums {
            if self.st.traders[&vnum].close == day {
                self.bump_eid_fast();
            }
        }

        // 3. Orders: settle then expire
        self.st.open_orders.sort_unstable();
        let oids = self.st.open_orders.clone();
        let mut still_open = Vec::with_capacity(oids.len());
        let mut settled = Vec::new();
        for onum in &oids {
            let is_complete = {
                let o = &self.st.orders[onum];
                o.status == "open"
                    && o.basket.len() == o.delivered.len()
                    && o.basket.iter().all(|(g, &q)| o.delivered.get(g) == Some(&q))
            };
            if is_complete {
                settled.push(*onum);
            } else {
                still_open.push(*onum);
            }
        }
        for onum in settled {
            self.settle_order(onum);
        }
        let mut remaining_open = Vec::with_capacity(still_open.len());
        for onum in still_open {
            let exp = {
                let o = &self.st.orders[&onum];
                o.status == "open" && (o.deadline <= day || last)
            };
            if exp {
                self.expire_order(onum);
            } else {
                remaining_open.push(onum);
            }
        }
        self.st.open_orders = remaining_open;

        // Open new orders
        if !last {
            let want = (self.st.seats.len() + 2) / 3;
            while self.st.open_orders.len() < want {
                let onum = self.st.next_order;
                self.st.next_order += 1;
                let mut basket = IndexMap::new();
                basket.insert(Good::Bread, 10);
                basket.insert(Good::Cloth, 6);
                basket.insert(Good::Furniture, 4);
                self.st.orders.insert(
                    onum,
                    OrderData {
                        onum,
                        id: format!("o{onum}"),
                        opened: day,
                        deadline: day + 6,
                        basket,
                        delivered: IndexMap::new(),
                        escrow: IndexMap::new(),
                        first: IndexMap::new(),
                        status: "open".into(),
                        payout: None,
                    },
                );
                self.st.open_orders.push(onum);
                self.bump_eid_fast();
            }
        }

        // 4. Close castle
        self.close_castle(last);

        // 5. Close monuments
        self.close_monuments(last);

        // 6. Close messages & prune notices/logs
        self.close_messages(last);
        let cutoff = day - 3;
        for s in &mut self.st.seats {
            s.notices.retain(|n| n.get("day").and_then(Value::as_i64).unwrap_or(0) > cutoff);
            s.log.retain(|l| l.get("day").and_then(Value::as_i64).unwrap_or(0) > cutoff);
        }

        // 7. day_committed
        self.bump_eid_fast();
    }

    fn settle_order(&mut self, onum: u32) {
        let day = self.st.day;
        let goods_list: &[Good] = if self.st.switches.castle { &Good::STOCK_ALL } else { &Good::BASE_STOCK };
        let (contributors, pay, escrow_rows, oid) = {
            let o = &self.st.orders[&onum];
            let contribs: Vec<usize> = (0..self.st.seats.len()).filter(|si| o.escrow.contains_key(si)).collect();
            let mut vals: HashMap<usize, i64> = HashMap::new();
            let mut total = 0i64;
            for &si in &contribs {
                let v: i64 = o.escrow[&si].iter().map(|(&g, &q)| q * g.price()).sum();
                vals.insert(si, v);
                total += v;
            }
            let mut pay: IndexMap<usize, i64> = IndexMap::new();
            let mut sum_pay = 0i64;
            for &si in &contribs {
                let p = (90 * vals[&si]) / total;
                pay.insert(si, p);
                sum_pay += p;
            }
            let mut rest = 90 - sum_pay;
            let mut by_first = contribs.clone();
            by_first.sort_by_key(|si| o.first.get(si).copied().unwrap_or((i64::MAX, usize::MAX)));
            for si in by_first {
                if rest == 0 {
                    break;
                }
                *pay.get_mut(&si).unwrap() += 1;
                rest -= 1;
            }
            let mut rows = Vec::new();
            for &si in &contribs {
                for &g in goods_list {
                    if let Some(&q) = o.escrow[&si].get(&g) {
                        if q > 0 {
                            rows.push((si, g, q));
                        }
                    }
                }
            }
            (contribs, pay, rows, o.id.clone())
        };
        for (_, _, q) in escrow_rows {
            self.bump_flow_fast(-q);
        }
        for &si in &contributors {
            let coin = pay[&si];
            self.st.receive_coin(si, coin);
            self.bump_flow_fast(coin);
            self.st.seats[si].log.push(json!({
                "day": day, "kind": "in", "text": format!("{oid} completed: you got {coin} coin")
            }));
        }
        let om = self.st.orders.get_mut(&onum).unwrap();
        om.status = "settled".into();
        om.payout = Some(pay);
        self.bump_eid_fast(); // commission_closed
    }

    fn expire_order(&mut self, onum: u32) {
        let day = self.st.day;
        let goods_list: &[Good] = if self.st.switches.castle { &Good::STOCK_ALL } else { &Good::BASE_STOCK };
        let (rows, contribs, oid) = {
            let o = &self.st.orders[&onum];
            let contribs: Vec<usize> = (0..self.st.seats.len()).filter(|si| o.escrow.contains_key(si)).collect();
            let mut rows = Vec::new();
            for &si in &contribs {
                for &g in goods_list {
                    if let Some(&q) = o.escrow[&si].get(&g) {
                        if q > 0 {
                            rows.push((si, g, q));
                        }
                    }
                }
            }
            (rows, contribs, o.id.clone())
        };
        for (si, g, q) in rows {
            self.st.seats[si].stock[g as usize] += q;
            self.bump_flow_fast(q);
        }
        for si in contribs {
            self.st.seats[si].log.push(json!({
                "day": day, "kind": "in", "text": format!("{oid} expired: your delivered goods came back")
            }));
        }
        self.st.orders.get_mut(&onum).unwrap().status = "expired".into();
        self.bump_eid_fast(); // commission_closed
    }

    fn close_castle(&mut self, last: bool) {
        let max_lvl = if self.st.switches.castle { 3 } else if self.st.switches.guild_halls { 1 } else { 0 };
        let Some(ref c) = self.st.castle else { return; };
        if c.level >= max_lvl {
            return;
        }
        let tradable: &[Good] = if self.st.switches.castle { &Good::ALL } else { &Good::ALL[..9] };
        let complete = c.bill.iter().all(|(g, &q)| *c.delivered.get(g).unwrap_or(&0) >= q);
        if complete {
            let nxt = c.level + 1;
            let n_seats = self.st.seats.len();
            let mut flow_cnt = 0u64;
            for si in 0..n_seats {
                if let Some(bag) = c.escrow.get(&si) {
                    for &g in tradable {
                        if *bag.get(&g).unwrap_or(&0) > 0 {
                            flow_cnt += 1;
                        }
                    }
                }
            }
            let bv: i64 = c.bill.iter().map(|(&g, &q)| q * g.price()).sum();
            let total_bv = c.book_value + bv;
            let next_bill = if nxt < max_lvl {
                castle_l1_bill(n_seats as i64)
            } else {
                c.bill.clone()
            };
            if self.st.switches.machines {
                self.st.next_eid += flow_cnt + 1;
            }
            let cm = self.st.castle.as_mut().unwrap();
            cm.level = nxt;
            cm.book_value = total_bv;
            cm.bill = next_bill;
            cm.delivered.clear();
            cm.escrow.clear();
        } else if last && !c.escrow.is_empty() {
            let n_seats = self.st.seats.len();
            let escrow = c.escrow.clone();
            for si in 0..n_seats {
                if let Some(bag) = escrow.get(&si) {
                    for &g in tradable {
                        let q = *bag.get(&g).unwrap_or(&0);
                        if q > 0 {
                            if g == Good::Coin {
                                self.st.receive_coin(si, q);
                            } else {
                                self.st.seats[si].stock[g as usize] += q;
                            }
                            self.bump_flow_fast(q);
                        }
                    }
                }
            }
            let cm = self.st.castle.as_mut().unwrap();
            cm.delivered.clear();
            cm.escrow.clear();
            self.bump_eid_fast();
        }
    }

    fn close_monuments(&mut self, last: bool) {
        if self.st.monuments.is_none() {
            return;
        }
        let day = self.st.day;
        let n_seats = self.st.seats.len();
        let tradable: &[Good] = if self.st.switches.castle { &Good::ALL } else { &Good::ALL[..9] };
        let mut kinds: Vec<String> = self.st.monuments.as_ref().unwrap().projects.keys().cloned().collect();
        kinds.sort();

        for kind in kinds {
            let proj = self.st.monuments.as_ref().unwrap().projects[&kind].clone();
            let bill_met = proj.bill.iter().all(|(g, &q)| *proj.delivered.get(g).unwrap_or(&0) >= q);
            let contributors: Vec<usize> = (0..n_seats).filter(|si| proj.escrow.contains_key(si)).collect();
            let missing_c = monument_missing_contributors(&kind, &proj.escrow, n_seats as i64);
            if bill_met && missing_c == 0 {
                for si in 0..n_seats {
                    if let Some(bag) = proj.escrow.get(&si) {
                        for &g in tradable {
                            if *bag.get(&g).unwrap_or(&0) > 0 {
                                self.bump_flow_fast(1);
                            }
                        }
                    }
                }
                let base: i64 = proj.bill.iter().map(|(&g, &q)| q * g.price()).sum();
                let bv = base + (base * 5) / 100;
                let entry = BuiltMonument {
                    kind: kind.clone(),
                    completed_day: day,
                    book_value: bv,
                    contributors: contributors.clone(),
                    owner: proj.opener,
                    active: if kind == "great house" { Some(vec![0; 2]) } else { None },
                };
                let mons = self.st.monuments.as_mut().unwrap();
                mons.built.push(entry);
                mons.projects.shift_remove(&kind);
                self.bump_eid_fast(); // monument_completed
                for si in contributors {
                    self.st.seats[si].log.push(json!({
                        "day": day, "kind": "in", "text": format!("{kind} completed (book value {bv})")
                    }));
                }
            } else if last && !proj.escrow.is_empty() {
                for si in 0..n_seats {
                    if let Some(bag) = proj.escrow.get(&si) {
                        for &g in tradable {
                            let q = *bag.get(&g).unwrap_or(&0);
                            if q > 0 {
                                if g == Good::Coin {
                                    self.st.receive_coin(si, q);
                                } else {
                                    self.st.seats[si].stock[g as usize] += q;
                                }
                                self.bump_flow_fast(q);
                            }
                        }
                    }
                }
                self.st.monuments.as_mut().unwrap().projects.shift_remove(&kind);
                self.bump_eid_fast(); // monument_refunded
                for si in contributors {
                    self.st.seats[si].log.push(json!({
                        "day": day, "kind": "in", "text": format!("{kind} project unfinished: your delivered goods came back")
                    }));
                }
            }
        }
    }

    fn close_messages(&mut self, last: bool) {
        let day = self.st.day;
        self.st.active_messages.sort_unstable();
        let active = std::mem::take(&mut self.st.active_messages);
        let mut next_active = Vec::with_capacity(active.len());

        for mnum in active {
            let mut still_active = false;
            let mut notices_to_add: Vec<(usize, Value)> = Vec::new();
            let mut exp_bumps = 0u64;
            let awake_flags: Vec<bool> = self.st.seats.iter().map(|s| s.auto.awake).collect();
            let seat_names: Vec<String> = self.st.seats.iter().map(|s| s.name.clone()).collect();

            if let Some(m) = self.st.messages.get_mut(&mnum) {
                for &r in &m.to {
                    if m.delivery.get(&r).map(String::as_str) != Some("queued") {
                        continue;
                    }
                    if m.broadcast && day >= m.due {
                        m.delivery.insert(r, "not shown".into());
                        continue;
                    }
                    let w = m.waits.entry(r).or_insert(0);
                    if !m.broadcast && m.due <= day && awake_flags[r] {
                        *w += 1;
                    }
                    if !m.broadcast && *w >= 3 {
                        m.delivery.insert(r, "expired".into());
                        self.st.inbox_waiting[r] -= 1;
                        exp_bumps += 1;
                        notices_to_add.push((
                            m.from,
                            json!({"day": day, "kind": "expired", "message": m.id, "recipient": seat_names[r]}),
                        ));
                    } else if last {
                        m.delivery.insert(r, "game ended".into());
                        if !m.broadcast {
                            self.st.inbox_waiting[r] -= 1;
                        }
                    } else {
                        still_active = true;
                    }
                }
                if m.broadcast && day == m.due {
                    let reach = m.delivery.values().filter(|v| v.as_str() == "shown").count();
                    notices_to_add.push((
                        m.from,
                        json!({"day": day, "kind": "reach", "message": m.id, "shown": reach, "of": m.delivery.len()}),
                    ));
                }
                if m.broadcast && m.due > day {
                    still_active = true;
                }
            }
            if self.st.switches.machines {
                self.st.next_eid += exp_bumps;
            }
            for (si, n) in notices_to_add {
                self.st.seats[si].notices.push(n);
            }
            if still_active {
                next_active.push(mnum);
            }
        }
        self.st.active_messages = next_active;
    }
}

enum EvalForOut {
    Range(i64),
    Bnums(Vec<u32>),
    Vals(Vec<Val>),
}

fn fmt_cost(cost: &[(Good, i64)]) -> String {
    let mut parts = Vec::with_capacity(cost.len());
    for g in Good::ALL {
        for &(cg, q) in cost {
            if cg == g {
                parts.push(format!("{q} {}", g.as_str()));
            }
        }
    }
    parts.join(", ")
}

struct QueuedPolicy {
    seat: usize,
    pid: String,
    eid: String,
    branch_do: bool,
    stop: usize,
    steps_ok: usize,
    steps_total: usize,
    failed_step: Option<usize>,
    reason: String,
    is_program: bool,
}

fn parse_node_pair(v: &Value, st: &SimState) -> Option<(usize, String)> {
    let a = v.as_array()?;
    let sn = a.first()?.as_str()?;
    let kn = a.get(1)?.as_str()?;
    let si = st.resolve_seat(sn)?;
    Some((si, kn.to_string()))
}

fn effort_price(e: &str) -> i64 {
    match e {
        "high" => 4,
        "medium" => 2,
        _ => 1,
    }
}

fn is_truthy(v: &Option<Val>) -> bool {
    match v {
        None | Some(Val::Null) | Some(Val::Missing) => false,
        Some(Val::Bool(b)) => *b,
        Some(Val::Int(n)) => *n != 0,
        Some(Val::Str(s)) => !s.is_empty(),
    }
}

fn combined_write(sig: &crate::act2_state::SignalData) -> (Option<Val>, Option<String>) {
    if sig.staged_writes.is_empty() {
        return (sig.start_value.clone(), None);
    }
    // Simple exact handling for latch / pulse / counter
    if sig.kind == "pulse" {
        return (Some(Val::Bool(true)), None);
    }
    if sig.kind == "counter" {
        let mut cur = match sig.start_value { Some(Val::Int(n)) => n, _ => 0 };
        let mut sets: Vec<i64> = Vec::new();
        for (op, val, _, _, _, _, _) in &sig.staged_writes {
            match op.as_str() {
                "set" => if let Some(Val::Int(n)) = val { sets.push(*n); },
                "add" => if let Some(Val::Int(n)) = val { cur += *n; },
                "clear" => sets.push(0),
                _ => {}
            }
        }
        if !sets.is_empty() {
            if sets.iter().any(|&x| x != sets[0]) {
                return (sig.start_value.clone(), Some("conflicting writes".into()));
            }
            cur = sets[0];
        }
        return (Some(Val::Int(cur)), None);
    }
    // latch
    let mut vals: Vec<bool> = Vec::new();
    for (op, val, _, _, _, _, _) in &sig.staged_writes {
        match op.as_str() {
            "set" => if let Some(Val::Bool(b)) = val { vals.push(*b); },
            "clear" => vals.push(false),
            _ => {}
        }
    }
    if vals.is_empty() {
        return (sig.start_value.clone(), None);
    }
    if vals.iter().any(|&x| x != vals[0]) {
        return (sig.start_value.clone(), Some("conflicting writes".into()));
    }
    (Some(Val::Bool(vals[0])), None)
}

fn step_verb(step: &CompiledStep) -> &str {
    match step {
        CompiledStep::Priority(_) => "priority",
        CompiledStep::FlagOp(v, _, _) => v.as_str(),
        CompiledStep::GroupMessage(_, _) => "group_message",
        CompiledStep::Action(v, _) => v.as_str(),
        CompiledStep::WriteOp(v, _, _) => v.as_str(),
        _ => "",
    }
}

fn eval_step_args(step: &CompiledStep, st: &SimState, ctx: &mut EvalRunCtx) -> Result<Vec<Val>, VmError> {
    match step {
        CompiledStep::Priority(items) => Ok(items.iter().cloned().map(Val::Str).collect()),
        CompiledStep::FlagOp(_, fname, None) => Ok(vec![Val::Str(fname.clone())]),
        CompiledStep::FlagOp(_, fname, Some(be)) => {
            let bv = eval_expr(be, st, ctx)?;
            if matches!(bv, Val::Missing) {
                return Err(VmError::EvalError("action argument depends on a missing or broken signal".into()));
            }
            Ok(vec![Val::Str(fname.clone()), bv])
        }
        CompiledStep::Action(_, exprs) => {
            let mut out = Vec::with_capacity(exprs.len());
            for ex in exprs {
                let v = eval_expr(ex, st, ctx)?;
                if matches!(v, Val::Missing) {
                    return Err(VmError::EvalError("action argument depends on a missing or broken signal".into()));
                }
                out.push(v);
            }
            Ok(out)
        }
        _ => Ok(Vec::new()),
    }
}

fn parse_good_val(v: &Val, castle: bool) -> Result<Good, String> {
    let Val::Str(ref s) = v else { return Err("expected good string".into()); };
    let low = s.trim().to_ascii_lowercase();
    Good::from_str(&low, castle).ok_or_else(|| format!("unknown good {s:?}"))
}

fn parse_int_val(v: &Val, op: &str) -> Result<i64, String> {
    match v {
        Val::Int(n) => Ok(*n),
        _ => Err(format!("{op}: expected integer")),
    }
}

fn parse_qty_val(v: &Val, allow_zero: bool) -> Result<i64, String> {
    let Val::Int(n) = v else { return Err("the quantity must be a whole number".into()); };
    let lo = if allow_zero { 0 } else { 1 };
    if *n < lo || *n > 1_000_000 {
        return Err(format!("the quantity must be from {lo} to 1,000,000"));
    }
    Ok(*n)
}

#[inline(always)]
fn feed_house_tier(stock: &mut [i64; 9], built_lvl: u8) -> (u8, u64) {
    let br = stock[Good::Bread as usize];
    let cl = stock[Good::Cloth as usize];
    let fu = stock[Good::Furniture as usize];
    let wi = stock[Good::Wine as usize];
    if built_lvl >= 4 && br >= 2 && cl >= 1 && fu >= 1 && wi >= 1 {
        stock[Good::Bread as usize] = br - 2;
        stock[Good::Cloth as usize] = cl - 1;
        stock[Good::Furniture as usize] = fu - 1;
        stock[Good::Wine as usize] = wi - 1;
        return (4, 4);
    }
    if built_lvl >= 3 && br >= 2 && cl >= 1 && fu >= 1 {
        stock[Good::Bread as usize] = br - 2;
        stock[Good::Cloth as usize] = cl - 1;
        stock[Good::Furniture as usize] = fu - 1;
        return (3, 3);
    }
    if built_lvl >= 2 && br >= 1 && cl >= 1 {
        stock[Good::Bread as usize] = br - 1;
        stock[Good::Cloth as usize] = cl - 1;
        return (2, 2);
    }
    if br >= 1 {
        stock[Good::Bread as usize] = br - 1;
        return (1, 1);
    }
    (0, 0)
}

fn castle_l1_bill(n_seats: i64) -> IndexMap<Good, i64> {
    let mut m = IndexMap::new();
    m.insert(Good::Timber, 5 * n_seats);
    m.insert(Good::Bread, 10 * n_seats);
    m.insert(Good::Cloth, 6 * n_seats);
    m.insert(Good::Bricks, 6 * n_seats);
    m.insert(Good::Furniture, 4 * n_seats);
    m.insert(Good::Coin, 5 * n_seats);
    m
}

fn monument_missing_contributors(
    kind: &str,
    escrow: &IndexMap<usize, IndexMap<Good, i64>>,
    n_seats: i64,
) -> i64 {
    let mut missing = 0i64;
    let min_c = 2i64.min(n_seats);
    let cnt = escrow.values().filter(|b| b.values().any(|&q| q > 0)).count() as i64;
    if cnt < min_c {
        missing += min_c - cnt;
    }
    if kind == "temple" {
        let min_w = 3i64.min(n_seats);
        let wcnt = escrow.values().filter(|b| *b.get(&Good::Wine).unwrap_or(&0) > 0).count() as i64;
        if wcnt < min_w {
            missing += min_w - wcnt;
        }
    }
    missing
}

fn monument_delivery_cap(
    kind: &str,
    bill: &IndexMap<Good, i64>,
    delivered: &IndexMap<Good, i64>,
    escrow: &IndexMap<usize, IndexMap<Good, i64>>,
    seat: usize,
    good: Good,
    n_seats: i64,
) -> (i64, String) {
    let still = (*bill.get(&good).unwrap_or(&0) - *delivered.get(&good).unwrap_or(&0)).max(0);
    if still == 0 {
        return (0, String::new());
    }
    let mut cap = still;
    let mut blocked = String::new();
    let rules: &[(&[Good], i64, &str)] = if kind == "temple" {
        &[(&[], 2, "contributor"), (&[Good::Wine], 3, "wine contributor")]
    } else {
        &[(&[], 2, "contributor")]
    };
    for &(pool, raw_min, label) in rules {
        let min_c = raw_min.min(n_seats);
        if !pool.is_empty() && !pool.contains(&good) {
            continue;
        }
        let mut existing: HashSet<usize> = HashSet::new();
        for (&s, bag) in escrow {
            let has_any = if pool.is_empty() {
                bill.keys().any(|g| *bag.get(g).unwrap_or(&0) > 0)
            } else {
                pool.iter().any(|g| *bag.get(g).unwrap_or(&0) > 0)
            };
            if has_any {
                existing.insert(s);
            }
        }
        existing.insert(seat);
        let missing_after = (min_c - existing.len() as i64).max(0);
        if missing_after <= 0 {
            continue;
        }
        let pool_rem: i64 = if pool.is_empty() {
            bill.iter().map(|(g, &b)| (b - *delivered.get(g).unwrap_or(&0)).max(0)).sum()
        } else {
            pool.iter()
                .filter_map(|g| bill.get(g).map(|&b| (b - *delivered.get(g).unwrap_or(&0)).max(0)))
                .sum()
        };
        let allowed = (pool_rem - missing_after).max(0);
        if allowed < cap {
            cap = allowed;
            if cap == 0 {
                let pl = if missing_after == 1 { "" } else { "s" };
                blocked = format!("{kind} project needs {missing_after} more {label}{pl}");
            }
        }
    }
    (cap, blocked)
}

fn classify_refusal(reason: &str) -> &'static str {
    if reason == "no actions left" {
        return "no_actions";
    }
    if reason.contains("needs no more ")
        || reason.contains("buys no more ")
        || reason.ends_with("is already complete")
        || reason.ends_with("is already built")
    {
        return "taken";
    }
    if reason.starts_with("not enough to build ")
        || reason.starts_with("not enough to upgrade ")
        || reason.starts_with("you have less than ")
        || reason.starts_with("you have no ")
        || reason.ends_with("would cross your reserves")
    {
        return "cannot_afford";
    }
    if reason.contains(" has no listing for ") || reason.ends_with(" listing has nothing available") {
        return "listing";
    }
    if reason.ends_with("depends on a missing or broken signal") {
        return "broken";
    }
    "other"
}

fn replace_digits_hash(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_num = false;
    for ch in s.chars() {
        if ch.is_ascii_digit() {
            if !in_num {
                out.push('#');
                in_num = true;
            }
        } else {
            in_num = false;
            out.push(ch);
        }
    }
    out
}

fn record_policy_history(
    m: &mut crate::act2_state::MachineData,
    pid: &str,
    day: i64,
    mut entry: Value,
    name: &str,
    first: Option<&str>,
) {
    let outcome = entry.get("outcome").and_then(Value::as_str).unwrap_or("").to_string();
    if let Some(obj) = entry.as_object_mut() {
        obj.insert("day".into(), Value::from(day));
    }
    let hist = m.history.entry(pid.to_string()).or_default();
    hist.push(entry.clone());
    hist.retain(|h| h.get("day").and_then(Value::as_i64).unwrap_or(0) > day - 3);
    if hist.len() > 6 {
        let drop_n = hist.len() - 6;
        hist.drain(0..drop_n);
    }
    if matches!(outcome.as_str(), "refused" | "partial" | "skipped") {
        note_problem(m, pid, name, day, &entry, first);
    }
}

fn note_problem(
    m: &mut crate::act2_state::MachineData,
    pid: &str,
    name: &str,
    day: i64,
    entry: &Value,
    first: Option<&str>,
) {
    let days = m.refused.entry(pid.to_string()).or_default();
    if days.last() != Some(&day) {
        days.push(day);
    }
    let r_raw = entry.get("reason").and_then(Value::as_str).unwrap_or("");
    let cat = classify_refusal(r_raw);
    let why_days = m
        .refused_by_reason
        .entry(pid.to_string())
        .or_default()
        .entry(cat.to_string())
        .or_default();
    if why_days.last() != Some(&day) {
        why_days.push(day);
    }
    let step = entry.get("failed_step").and_then(Value::as_u64);
    let out_s = entry.get("outcome").and_then(Value::as_str).unwrap_or("");
    let reason = format!(
        "{}{}",
        step.map(|s| format!("step {s}: ")).unwrap_or_default(),
        if !r_raw.is_empty() { r_raw } else { out_s }
    );
    let key = replace_digits_hash(&reason);
    let probs = m.problems.get_or_insert_with(|| json!({"groups": [], "budget": []}));
    if let Some(groups) = probs.get_mut("groups").and_then(Value::as_array_mut) {
        let pos = groups.iter().position(|g| {
            g.get("pid").and_then(Value::as_str) == Some(pid)
                && g.get("key").and_then(Value::as_str) == Some(key.as_str())
        });
        let grp = if let Some(i) = pos {
            &mut groups[i]
        } else {
            groups.push(json!({"pid": pid, "key": key, "days": [], "first": {}}));
            groups.last_mut().unwrap()
        };
        if let Some(go) = grp.as_object_mut() {
            go.insert("name".into(), Value::String(name.to_string()));
            go.insert("reason".into(), Value::String(reason));
            if let Some(da) = go.get_mut("days").and_then(Value::as_array_mut) {
                if da.last().and_then(Value::as_i64) != Some(day) {
                    da.push(Value::from(day));
                }
            }
            if let Some(f) = first {
                if let Some(fm) = go.get_mut("first").and_then(Value::as_object_mut) {
                    let prev = fm.get(f).and_then(Value::as_i64).unwrap_or(0);
                    fm.insert(f.to_string(), Value::from(prev + 1));
                }
            }
        }
    }
}
