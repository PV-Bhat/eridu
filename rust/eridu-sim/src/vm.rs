//! Deterministic E10/E11 expression VM with 0-delta parity against `eridu/machine.py`.
//!
//! Enforces:
//! - Exact 5-variant runtime values (`Bool`, `Int`, `Str`, `Null`, `Missing`)
//! - Exact Python floor division (`//`) and modulo (`%`) toward `-inf`
//! - Exact `i128` checked arithmetic against `INT_BOUND = (1 << 53) - 1`
//! - Exact 3-valued Kleene `and` / `or` / `if` / `default` / `exists`
//! - Exact per-frame node budget counting (`nodes_used >= budget`)
//! - Exact `first_seat` / `count_seats` scoping and O(1) indexed state queries

use crate::rules as R;
use indexmap::IndexMap;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Val {
    Bool(bool),
    Int(i64),
    Str(String),
    Null,
    Missing,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VmError {
    BudgetExceeded(String),
    EvalError(String),
}

impl Val {
    pub fn to_json(&self) -> Value {
        match self {
            Val::Bool(b) => Value::Bool(*b),
            Val::Int(n) => Value::from(*n),
            Val::Str(s) => Value::String(s.clone()),
            Val::Null => Value::Null,
            Val::Missing => Value::String("__MISSING__".into()),
        }
    }

    pub fn from_json_literal(v: &Value) -> Result<Self, VmError> {
        match v {
            Value::Null => Ok(Val::Null),
            Value::Bool(b) => Ok(Val::Bool(*b)),
            Value::Number(n) => n
                .as_i64()
                .map(Val::Int)
                .ok_or_else(|| VmError::EvalError(format!("non-integer literal {v}"))),
            Value::String(s) => Ok(Val::Str(s.clone())),
            _ => Err(VmError::EvalError(format!("unsupported literal {v}"))),
        }
    }
}

#[inline(always)]
pub fn div_floor(a: i64, b: i64) -> i64 {
    let q = a / b;
    let r = a % b;
    if r != 0 && ((a ^ b) < 0) {
        q - 1
    } else {
        q
    }
}

#[inline(always)]
pub fn rem_floor(a: i64, b: i64) -> i64 {
    let r = a % b;
    if r != 0 && ((r ^ b) < 0) {
        r + b
    } else {
        r
    }
}

#[inline(always)]
fn check_bound_i128(v: i128, op: &str) -> Result<i64, VmError> {
    if v < -(R::INT_BOUND as i128) || v > (R::INT_BOUND as i128) {
        return Err(VmError::EvalError(format!(
            "{op}: integer {v} exceeds serialization bound +/-{}",
            R::INT_BOUND
        )));
    }
    Ok(v as i64)
}

#[inline(always)]
fn check_int(v: &Val, op: &str) -> Result<i64, VmError> {
    match v {
        Val::Int(n) => Ok(*n),
        _ => Err(VmError::EvalError(format!("{op}: expected integer"))),
    }
}

#[inline(always)]
fn check_bool(v: &Val, op: &str) -> Result<bool, VmError> {
    match v {
        Val::Bool(b) => Ok(*b),
        _ => Err(VmError::EvalError(format!("{op}: expected boolean"))),
    }
}

#[inline(always)]
fn check_str<'a>(v: &'a Val, op: &str) -> Result<&'a str, VmError> {
    match v {
        Val::Str(s) => Ok(s.as_str()),
        _ => Err(VmError::EvalError(format!("{op}: expected string"))),
    }
}

fn order_num(id: &str) -> i64 {
    let digits: String = id.chars().skip_while(|c| !c.is_ascii_digit()).take_while(|c| c.is_ascii_digit()).collect();
    digits.parse::<i64>().unwrap_or(0)
}

/// Pre-indexed read-only view of an ERiDU state snapshot for O(1) expression evaluation.
pub struct StateView {
    pub raw: Value,
    pub day: i64,
    pub days: i64,
    pub seats: Vec<String>,
    pub seat_casefold: HashMap<String, String>,
    pub castle_on: bool,
    pub guild_halls_on: bool,
    pub thrift_on: bool,
    pub compute_price: i64,
    pub compute_charged: i64,
    pub start_wealth: i64,
    pub total_wealth: i64,
    pub total_score: i64,
    pub shortage_count: i64,
    pub watchtower_count: i64,
    /// `(seat, btype, level)` -> count of buildings with `level == lvl`
    pub bld_by_stl: HashMap<(String, String, i64), i64>,
    /// `(seat, btype)` -> count with `level >= 1`
    pub bld_by_st: HashMap<(String, String), i64>,
    /// `(seat, btype, lvl)` -> count matching `count_ge(bt, lvl)`
    pub bld_ge: HashMap<(String, String, i64), i64>,
    /// `(seat, btype)` -> count with `pending != null`
    pub bld_pending: HashMap<(String, String), i64>,
    /// `seat` -> total non-house worker slots (`level >= 1`)
    pub seat_slots: HashMap<String, i64>,
    /// `(seat, good)` -> total house_need (houses lvl>=1 + great houses)
    pub seat_house_need: HashMap<(String, String), i64>,
    /// `good` -> settlement stock sum (for coin: sum(coin - debt))
    pub settlement_totals: HashMap<String, i64>,
    /// `monument_kind` -> built count
    pub monument_counts: HashMap<String, i64>,
}

impl StateView {
    pub fn from_state(state: Value) -> Self {
        let day = state.get("day").and_then(Value::as_i64).unwrap_or(0);
        let days = state.get("days").and_then(Value::as_i64).unwrap_or(0);
        let seats: Vec<String> = state
            .get("seats")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
            .unwrap_or_default();
        let mut seat_casefold = HashMap::new();
        for s in &seats {
            seat_casefold.insert(s.to_lowercase(), s.clone());
        }
        let sw = state.get("switches");
        let castle_on = sw.and_then(|s| s.get("castle")).and_then(Value::as_bool).unwrap_or(false);
        let guild_halls_on = sw.and_then(|s| s.get("guild_halls")).and_then(Value::as_bool).unwrap_or(false);
        let thrift_on = sw.and_then(|s| s.get("thrift")).and_then(Value::as_bool).unwrap_or(false);
        let compute_price = sw.and_then(|s| s.get("compute_price")).and_then(Value::as_i64).unwrap_or(0);
        let compute_charged = state.get("compute_charged").and_then(Value::as_i64).unwrap_or(0);
        let start_wealth = state.get("start_wealth").and_then(Value::as_i64).unwrap_or(0);

        let mut bld_by_stl: HashMap<(String, String, i64), i64> = HashMap::new();
        let mut bld_by_st: HashMap<(String, String), i64> = HashMap::new();
        let mut bld_ge: HashMap<(String, String, i64), i64> = HashMap::new();
        let mut bld_pending: HashMap<(String, String), i64> = HashMap::new();
        let mut seat_slots: HashMap<String, i64> = HashMap::new();
        let mut seat_house_need: HashMap<(String, String), i64> = HashMap::new();
        let mut bld_bv_total = 0i64;
        let mut shortage_count = 0i64;

        let goods_list: &[&str] = if castle_on { &R::GOODS } else { &R::BASE_GOODS };

        if let Some(blds) = state.get("buildings").and_then(Value::as_object) {
            for b in blds.values() {
                let owner = b.get("owner").and_then(Value::as_str).unwrap_or("");
                let bt = b.get("type").and_then(Value::as_str).unwrap_or("");
                let level = b.get("level").and_then(Value::as_i64).unwrap_or(0);
                let pending = b.get("pending").and_then(Value::as_str);
                let active = b.get("active").and_then(Value::as_i64);

                if let Some(paid) = b.get("paid").and_then(Value::as_object) {
                    for (g, qv) in paid {
                        bld_bv_total += qv.as_i64().unwrap_or(0) * R::price_of(g);
                    }
                }

                if level >= 1 {
                    *bld_by_st.entry((owner.to_string(), bt.to_string())).or_insert(0) += 1;
                }
                *bld_by_stl.entry((owner.to_string(), bt.to_string(), level)).or_insert(0) += 1;
                if pending.is_some() {
                    *bld_pending.entry((owner.to_string(), bt.to_string())).or_insert(0) += 1;
                }
                let eff_top = match pending {
                    Some("upgrade") => level + 1,
                    Some("build") => level.max(1),
                    _ => level,
                };
                for lvl in 1..=eff_top.min(4) {
                    *bld_ge.entry((owner.to_string(), bt.to_string(), lvl)).or_insert(0) += 1;
                }
                if bt == "house" {
                    if level >= 1 {
                        if active.unwrap_or(0) < level {
                            shortage_count += 1;
                        }
                        for &g in goods_list {
                            let need = R::house_need_for_level(level, g);
                            if need > 0 {
                                *seat_house_need.entry((owner.to_string(), g.to_string())).or_insert(0) += need;
                            }
                        }
                    }
                } else if level >= 1 {
                    *seat_slots.entry(owner.to_string()).or_insert(0) += R::slots_for_level(level);
                }
            }
        }

        let mut monument_counts: HashMap<String, i64> = HashMap::new();
        let mut mon_bv_total = 0i64;
        if let Some(built) = state
            .get("monuments")
            .and_then(|m| m.get("built"))
            .and_then(Value::as_array)
        {
            for m in built {
                let kind = m.get("kind").and_then(Value::as_str).unwrap_or("");
                *monument_counts.entry(kind.to_string()).or_insert(0) += 1;
                mon_bv_total += m.get("book_value").and_then(Value::as_i64).unwrap_or(0);
                if kind == "great house" {
                    let owner = m.get("owner").and_then(Value::as_str).unwrap_or("");
                    for &g in goods_list {
                        let need = R::GREAT_HOUSE_EQUIVALENT * R::house_need_for_level(R::HOUSE_MAX_LEVEL, g);
                        if need > 0 {
                            *seat_house_need.entry((owner.to_string(), g.to_string())).or_insert(0) += need;
                        }
                    }
                    if let Some(act) = m.get("active").and_then(Value::as_array) {
                        for a in act {
                            if a.as_i64().unwrap_or(0) < R::HOUSE_MAX_LEVEL {
                                shortage_count += 1;
                            }
                        }
                    }
                }
            }
        }
        let watchtower_count = *monument_counts.get("watchtower").unwrap_or(&0);

        let mut settlement_totals: HashMap<String, i64> = HashMap::new();
        let mut seat_holdings_wealth = 0i64;
        if let Some(seat_obj) = state.get("seat").and_then(Value::as_object) {
            for seat in &seats {
                if let Some(s) = seat_obj.get(seat) {
                    let coin = s.get("coin").and_then(Value::as_i64).unwrap_or(0);
                    let debt = s.get("debt").and_then(Value::as_i64).unwrap_or(0);
                    *settlement_totals.entry("coin".to_string()).or_insert(0) += coin - debt;
                    seat_holdings_wealth += coin - debt;
                    if let Some(st) = s.get("stock").and_then(Value::as_object) {
                        for (g, qv) in st {
                            let q = qv.as_i64().unwrap_or(0);
                            *settlement_totals.entry(g.clone()).or_insert(0) += q;
                            seat_holdings_wealth += q * R::price_of(g);
                        }
                    }
                }
            }
        }

        // Escrow valuation across open orders, castle, monument projects
        let mut escrow_wealth = 0i64;
        let mut sum_escrow = |esc: &serde_json::Map<String, Value>| {
            for bag in esc.values() {
                if let Some(bm) = bag.as_object() {
                    for (g, qv) in bm {
                        escrow_wealth += qv.as_i64().unwrap_or(0) * R::price_of(g);
                    }
                }
            }
        };
        if let Some(orders) = state.get("orders").and_then(Value::as_object) {
            for o in orders.values() {
                if o.get("status").and_then(Value::as_str) == Some("open") {
                    if let Some(esc) = o.get("escrow").and_then(Value::as_object) {
                        sum_escrow(esc);
                    }
                }
            }
        }
        if let Some(esc) = state.get("castle").and_then(|c| c.get("escrow")).and_then(Value::as_object) {
            sum_escrow(esc);
        }
        if let Some(projs) = state.get("monuments").and_then(|m| m.get("projects")).and_then(Value::as_object) {
            for p in projs.values() {
                if let Some(esc) = p.get("escrow").and_then(Value::as_object) {
                    sum_escrow(esc);
                }
            }
        }

        let castle_bv = state.get("castle").and_then(|c| c.get("book_value")).and_then(Value::as_i64).unwrap_or(0);
        let total_wealth = seat_holdings_wealth + escrow_wealth + bld_bv_total + castle_bv + mon_bv_total;
        let c_cost = if thrift_on { compute_price * compute_charged } else { 0 };
        let total_score = total_wealth - start_wealth - c_cost;

        StateView {
            raw: state,
            day,
            days,
            seats,
            seat_casefold,
            castle_on,
            guild_halls_on,
            thrift_on,
            compute_price,
            compute_charged,
            start_wealth,
            total_wealth,
            total_score,
            shortage_count,
            watchtower_count,
            bld_by_stl,
            bld_by_st,
            bld_ge,
            bld_pending,
            seat_slots,
            seat_house_need,
            settlement_totals,
            monument_counts,
        }
    }

    pub fn resolve_seat_name(&self, raw: &str) -> Option<&str> {
        let key = raw.trim().trim_start_matches('@').to_lowercase();
        self.seat_casefold.get(&key).map(String::as_str)
    }

    fn seat_obj(&self, seat: &str) -> Option<&Value> {
        self.raw.get("seat").and_then(|m| m.get(seat))
    }

    fn listing_available(&self, other: &str, good: &str) -> i64 {
        let s = match self.seat_obj(other) {
            Some(v) => v,
            None => return 0,
        };
        let listing = match s.get("listings").and_then(|m| m.get(good)) {
            Some(v) => v,
            None => return 0,
        };
        let rem = listing.get("remaining").and_then(Value::as_i64).unwrap_or(0);
        let keep = listing.get("keep").and_then(Value::as_i64).unwrap_or(0);
        let held = if good == "coin" {
            s.get("coin").and_then(Value::as_i64).unwrap_or(0)
        } else {
            s.get("stock").and_then(|m| m.get(good)).and_then(Value::as_i64).unwrap_or(0)
        };
        rem.min((held - keep).max(0))
    }

    fn effective_announce(&self, visit: &Value) -> i64 {
        let sched = visit.get("announce").and_then(Value::as_i64).unwrap_or(0);
        if self.watchtower_count <= 0 {
            return sched;
        }
        // Check watchtower completion days if present; exact fallback matches traders.effective_announce
        let mut earliest = sched;
        if let Some(built) = self.raw.get("monuments").and_then(|m| m.get("built")).and_then(Value::as_array) {
            let mut wt_days: Vec<i64> = built
                .iter()
                .filter(|m| m.get("kind").and_then(Value::as_str) == Some("watchtower"))
                .filter_map(|m| m.get("completed_day").and_then(Value::as_i64))
                .collect();
            wt_days.sort();
            for (k, cday) in wt_days.into_iter().enumerate() {
                let target = (sched - ((k as i64) + 1) * R::WATCHTOWER_NOTICE).max(1);
                let eff = target.max(cday + 1);
                if eff < earliest {
                    earliest = eff;
                }
            }
        }
        earliest
    }

    /// Collect all standing + scheduled trader visits visible on `self.day`.
    fn all_trader_visits(&self) -> Vec<(String, i64, i64, i64, IndexMap<String, i64>, IndexMap<String, i64>, IndexMap<String, i64>, bool)> {
        let mut out = Vec::new();
        if let Some(traders) = self.raw.get("traders").and_then(Value::as_object) {
            for (vid, v) in traders {
                let ann = self.effective_announce(v);
                let open = v.get("open").and_then(Value::as_i64).unwrap_or(0);
                let close = v.get("close").and_then(Value::as_i64).unwrap_or(0);
                let flat = v.get("flat").and_then(Value::as_bool).unwrap_or(false);
                let price = obj_to_i64_map(v.get("price"));
                let quota = obj_to_i64_map(v.get("quota"));
                let sold = obj_to_i64_map(v.get("sold"));
                out.push((vid.clone(), ann, open, close, price, quota, sold, flat));
            }
        }
        // Standing visits from completed tavern / temple monuments
        if let Some(mons) = self.raw.get("monuments") {
            let n = self.seats.len() as i64;
            let daily = mons.get("daily");
            let has_tavern = *self.monument_counts.get("tavern").unwrap_or(&0) > 0;
            let has_temple = *self.monument_counts.get("temple").unwrap_or(&0) > 0;
            if has_tavern {
                let mut price = IndexMap::new();
                price.insert("wine".into(), R::TAVERN_PRICE);
                let mut quota = IndexMap::new();
                quota.insert("wine".into(), n * R::TAVERN_QUOTA_PER_SEAT);
                let sold = obj_to_i64_map(daily.and_then(|d| d.get("tavern")));
                out.push(("tavern".into(), self.day, self.day, self.day, price, quota, sold, false));
            }
            if has_temple {
                let mut price = IndexMap::new();
                price.insert("bread".into(), 7);
                price.insert("wine".into(), 14);
                let mut quota = IndexMap::new();
                quota.insert("bread".into(), n * R::PILGRIMS_QUOTA_PER_SEAT);
                quota.insert("wine".into(), n * R::PILGRIMS_QUOTA_PER_SEAT);
                let sold = obj_to_i64_map(daily.and_then(|d| d.get("pilgrims")));
                out.push(("pilgrims".into(), self.day, self.day, self.day, price, quota, sold, false));
            }
        }
        out
    }

    fn trader_available_qty(&self, open: i64, close: i64, quota: &IndexMap<String, i64>, sold: &IndexMap<String, i64>, flat: bool, good: &str) -> i64 {
        if self.day < open || self.day > close {
            return 0;
        }
        let q = *quota.get(good).unwrap_or(&0);
        if q <= 0 {
            return 0;
        }
        let s = *sold.get(good).unwrap_or(&0);
        if flat {
            let duration = (close - open + 1).max(1);
            let elapsed = self.day - open + 1;
            let released = (q * elapsed) / duration;
            (released - s).max(0)
        } else {
            (q - s).max(0)
        }
    }

    fn lookup_signal(&self, owner: &str, name: &str) -> Option<&Value> {
        let sigs = self
            .seat_obj(owner)?
            .get("auto")?
            .get("machine")?
            .get("signals")?
            .as_object()?;
        if let Some(sig) = sigs.get(name) {
            return Some(sig);
        }
        for sig in sigs.values() {
            if sig.get("name").and_then(Value::as_str) == Some(name) {
                return Some(sig);
            }
        }
        None
    }
}

fn obj_to_i64_map(v: Option<&Value>) -> IndexMap<String, i64> {
    let mut out = IndexMap::new();
    if let Some(m) = v.and_then(Value::as_object) {
        for (k, val) in m {
            out.insert(k.clone(), val.as_i64().unwrap_or(0));
        }
    }
    out
}

pub struct EvalCtx<'a> {
    pub view: &'a StateView,
    pub seat: String,
    pub signal_owner: Option<String>,
    pub budget: usize,
    pub nodes_used: usize,
    pub actions_left: i64,
    pub hall_actions: i64,
    pub reserves: HashMap<String, i64>,
    pub vars: HashMap<String, Val>,
    pub this_seat: Option<String>,
}

impl<'a> EvalCtx<'a> {
    pub fn new(view: &'a StateView, seat: &str) -> Self {
        Self {
            view,
            seat: seat.to_string(),
            signal_owner: None,
            budget: R::seat_node_budget(view.seats.len()),
            nodes_used: 0,
            actions_left: 0,
            hall_actions: 0,
            reserves: HashMap::new(),
            vars: HashMap::new(),
            this_seat: None,
        }
    }

    #[inline(always)]
    fn charge_one(&mut self) -> Result<(), VmError> {
        if self.nodes_used >= self.budget {
            return Err(VmError::BudgetExceeded(format!(
                "seat {} exceeded budget {}",
                self.seat, self.budget
            )));
        }
        self.nodes_used += 1;
        Ok(())
    }
}

enum Frame<'a> {
    Eval(&'a Value),
    Apply { op: &'a str, n_args: usize },
    AndNext { args: &'a [Value], idx: usize, had_missing: bool },
    OrNext { args: &'a [Value], idx: usize, had_missing: bool },
    IfBranch { then_e: &'a Value, else_e: &'a Value },
    DefaultNext { fallback: &'a Value },
    SeatLoopNext {
        op: &'a str,
        body: &'a Value,
        idx: usize,
        count: i64,
        saved_this: Option<String>,
    },
}

/// Iterative, stack-safe expression evaluator with 0-delta parity against `eridu/machine.py:evaluate`.
pub fn evaluate(expr: &Value, ctx: &mut EvalCtx<'_>) -> Result<Val, VmError> {
    let mut stack: Vec<Frame<'_>> = vec![Frame::Eval(expr)];
    let mut vals: Vec<Val> = Vec::with_capacity(32);

    while let Some(frame) = stack.pop() {
        match frame {
            Frame::Eval(node) => {
                ctx.charge_one()?;
                match node {
                    Value::Array(arr) => {
                        if arr.is_empty() {
                            return Err(VmError::EvalError("empty expression list".into()));
                        }
                        let op = arr[0]
                            .as_str()
                            .ok_or_else(|| VmError::EvalError("operator must be string".into()))?;
                        let args = &arr[1..];
                        match op {
                            "and" => {
                                if args.is_empty() {
                                    return Err(VmError::EvalError("and requires >= 1 arg".into()));
                                }
                                stack.push(Frame::AndNext { args, idx: 0, had_missing: false });
                                stack.push(Frame::Eval(&args[0]));
                            }
                            "or" => {
                                if args.is_empty() {
                                    return Err(VmError::EvalError("or requires >= 1 arg".into()));
                                }
                                stack.push(Frame::OrNext { args, idx: 0, had_missing: false });
                                stack.push(Frame::Eval(&args[0]));
                            }
                            "if" => {
                                if args.len() != 3 {
                                    return Err(VmError::EvalError("if requires 3 args".into()));
                                }
                                stack.push(Frame::IfBranch { then_e: &args[1], else_e: &args[2] });
                                stack.push(Frame::Eval(&args[0]));
                            }
                            "default" => {
                                if args.len() != 2 {
                                    return Err(VmError::EvalError("default requires 2 args".into()));
                                }
                                stack.push(Frame::DefaultNext { fallback: &args[1] });
                                stack.push(Frame::Eval(&args[0]));
                            }
                            "first_seat" | "count_seats" => {
                                if args.len() != 1 {
                                    return Err(VmError::EvalError(format!("{op} requires 1 arg")));
                                }
                                if ctx.view.seats.is_empty() {
                                    vals.push(if op == "first_seat" { Val::Null } else { Val::Int(0) });
                                } else {
                                    let saved = ctx.this_seat.clone();
                                    ctx.this_seat = Some(ctx.view.seats[0].clone());
                                    stack.push(Frame::SeatLoopNext {
                                        op,
                                        body: &args[0],
                                        idx: 0,
                                        count: 0,
                                        saved_this: saved,
                                    });
                                    stack.push(Frame::Eval(&args[0]));
                                }
                            }
                            _ => {
                                stack.push(Frame::Apply { op, n_args: args.len() });
                                for arg in args.iter().rev() {
                                    stack.push(Frame::Eval(arg));
                                }
                            }
                        }
                    }
                    _ => vals.push(Val::from_json_literal(node)?),
                }
            }
            Frame::AndNext { args, idx, mut had_missing } => {
                let v = vals.pop().unwrap();
                match v {
                    Val::Missing => had_missing = true,
                    Val::Bool(false) => {
                        vals.push(Val::Bool(false));
                        continue;
                    }
                    Val::Bool(true) => {}
                    _ => return Err(VmError::EvalError("and: expected boolean".into())),
                }
                let next_idx = idx + 1;
                if next_idx < args.len() {
                    stack.push(Frame::AndNext { args, idx: next_idx, had_missing });
                    stack.push(Frame::Eval(&args[next_idx]));
                } else {
                    vals.push(if had_missing { Val::Missing } else { Val::Bool(true) });
                }
            }
            Frame::OrNext { args, idx, mut had_missing } => {
                let v = vals.pop().unwrap();
                match v {
                    Val::Missing => had_missing = true,
                    Val::Bool(true) => {
                        vals.push(Val::Bool(true));
                        continue;
                    }
                    Val::Bool(false) => {}
                    _ => return Err(VmError::EvalError("or: expected boolean".into())),
                }
                let next_idx = idx + 1;
                if next_idx < args.len() {
                    stack.push(Frame::OrNext { args, idx: next_idx, had_missing });
                    stack.push(Frame::Eval(&args[next_idx]));
                } else {
                    vals.push(if had_missing { Val::Missing } else { Val::Bool(false) });
                }
            }
            Frame::IfBranch { then_e, else_e } => {
                let cond = vals.pop().unwrap();
                match cond {
                    Val::Missing => vals.push(Val::Missing),
                    Val::Bool(true) => stack.push(Frame::Eval(then_e)),
                    Val::Bool(false) => stack.push(Frame::Eval(else_e)),
                    _ => return Err(VmError::EvalError("if: expected boolean".into())),
                }
            }
            Frame::DefaultNext { fallback } => {
                let v = vals.pop().unwrap();
                match v {
                    Val::Null | Val::Missing => stack.push(Frame::Eval(fallback)),
                    other => vals.push(other),
                }
            }
            Frame::SeatLoopNext { op, body, idx, mut count, saved_this } => {
                let v = vals.pop().unwrap();
                let matched = match v {
                    Val::Missing => false,
                    Val::Bool(b) => b,
                    _ => {
                        ctx.this_seat = saved_this;
                        return Err(VmError::EvalError(format!("{op}: expected boolean")));
                    }
                };
                if matched {
                    if op == "first_seat" {
                        let seat_name = ctx.view.seats[idx].clone();
                        ctx.this_seat = saved_this;
                        vals.push(Val::Str(seat_name));
                        continue;
                    }
                    count += 1;
                }
                let next_idx = idx + 1;
                if next_idx < ctx.view.seats.len() {
                    ctx.this_seat = Some(ctx.view.seats[next_idx].clone());
                    stack.push(Frame::SeatLoopNext { op, body, idx: next_idx, count, saved_this });
                    stack.push(Frame::Eval(body));
                } else {
                    ctx.this_seat = saved_this;
                    vals.push(if op == "first_seat" { Val::Null } else { Val::Int(count) });
                }
            }
            Frame::Apply { op, n_args } => {
                let start = vals.len() - n_args;
                let args: Vec<Val> = vals.drain(start..).collect();
                let res = eval_eager(op, &args, ctx)?;
                vals.push(res);
            }
        }
    }
    Ok(vals.pop().unwrap_or(Val::Null))
}

fn eval_eager(op: &str, args: &[Val], ctx: &mut EvalCtx<'_>) -> Result<Val, VmError> {
    let v = ctx.view;
    let seat = ctx.seat.as_str();

    // Ops that handle MISSING specially before generic propagation:
    if op == "exists" {
        return Ok(Val::Bool(!matches!(args[0], Val::Null | Val::Missing)));
    }
    if op == "var" {
        let name = check_str(&args[0], "var")?;
        return ctx
            .vars
            .get(name)
            .cloned()
            .ok_or_else(|| VmError::EvalError(format!("var: unknown variable {name:?}")));
    }
    if op == "sig_exists" {
        if args.iter().any(|a| matches!(a, Val::Missing)) {
            return Ok(Val::Bool(false));
        }
        let (owner_raw, sname) = if args.len() == 1 {
            let s = match &args[0] {
                Val::Str(x) => x.as_str(),
                _ => return Ok(Val::Bool(false)),
            };
            if let Some((o, n)) = s.split_once('/') {
                (o, n)
            } else {
                (ctx.signal_owner.as_deref().unwrap_or(seat), s)
            }
        } else {
            let o = match &args[0] {
                Val::Str(x) => x.as_str(),
                _ => return Ok(Val::Bool(false)),
            };
            let n = match &args[1] {
                Val::Str(x) => x.as_str(),
                _ => return Ok(Val::Bool(false)),
            };
            (o, n)
        };
        let owner = match v.resolve_seat_name(owner_raw) {
            Some(o) => o,
            None => return Ok(Val::Bool(false)),
        };
        let sig = match v.lookup_signal(owner, sname) {
            Some(s) => s,
            None => return Ok(Val::Bool(false)),
        };
        let broken = sig.get("import_broken").and_then(Value::as_bool).unwrap_or(false)
            || sig.get("broken").and_then(Value::as_bool).unwrap_or(false);
        let val = sig.get("value");
        return Ok(Val::Bool(!broken && val.is_some() && !val.unwrap().is_null()));
    }

    // Generic MISSING propagation (machine.py:1491-1494)
    if args.iter().any(|a| matches!(a, Val::Missing)) {
        return Ok(if op == "rose" { Val::Bool(false) } else { Val::Missing });
    }

    match op {
        "not" => Ok(Val::Bool(!check_bool(&args[0], "not")?)),
        "==" => Ok(Val::Bool(args[0] == args[1])),
        "!=" => Ok(Val::Bool(args[0] != args[1])),
        "<" => Ok(Val::Bool(check_int(&args[0], op)? < check_int(&args[1], op)?)),
        "<=" => Ok(Val::Bool(check_int(&args[0], op)? <= check_int(&args[1], op)?)),
        ">" => Ok(Val::Bool(check_int(&args[0], op)? > check_int(&args[1], op)?)),
        ">=" => Ok(Val::Bool(check_int(&args[0], op)? >= check_int(&args[1], op)?)),
        "+" => {
            let mut acc: i128 = 0;
            for a in args {
                acc += check_int(a, "+")? as i128;
                check_bound_i128(acc, "+")?;
            }
            Ok(Val::Int(acc as i64))
        }
        "-" => {
            if args.len() == 1 {
                let x = -(check_int(&args[0], "-")? as i128);
                Ok(Val::Int(check_bound_i128(x, "-")?))
            } else {
                let x = (check_int(&args[0], "-")? as i128) - (check_int(&args[1], "-")? as i128);
                Ok(Val::Int(check_bound_i128(x, "-")?))
            }
        }
        "*" => {
            let mut acc: i128 = 1;
            for a in args {
                acc *= check_int(a, "*")? as i128;
                check_bound_i128(acc, "*")?;
            }
            Ok(Val::Int(acc as i64))
        }
        "//" => {
            let a = check_int(&args[0], "//")?;
            let b = check_int(&args[1], "//")?;
            if b == 0 {
                return Err(VmError::EvalError("//: division by zero".into()));
            }
            let q = div_floor(a, b);
            Ok(Val::Int(check_bound_i128(q as i128, "//")?))
        }
        "%" => {
            let a = check_int(&args[0], "%")?;
            let b = check_int(&args[1], "%")?;
            if b == 0 {
                return Err(VmError::EvalError("%: modulo by zero".into()));
            }
            let r = rem_floor(a, b);
            Ok(Val::Int(check_bound_i128(r as i128, "%")?))
        }
        "min" => {
            let mut best = check_int(&args[0], "min")?;
            for a in &args[1..] {
                best = best.min(check_int(a, "min")?);
            }
            Ok(Val::Int(best))
        }
        "max" => {
            let mut best = check_int(&args[0], "max")?;
            for a in &args[1..] {
                best = best.max(check_int(a, "max")?);
            }
            Ok(Val::Int(best))
        }
        "abs" => {
            let x = (check_int(&args[0], "abs")? as i128).abs();
            Ok(Val::Int(check_bound_i128(x, "abs")?))
        }
        "clamp" => {
            let x = check_int(&args[0], "clamp")?;
            let lo = check_int(&args[1], "clamp")?;
            let hi = check_int(&args[2], "clamp")?;
            if lo > hi {
                return Err(VmError::EvalError("clamp: lo > hi".into()));
            }
            Ok(Val::Int(x.max(lo).min(hi)))
        }
        // Time & identity
        "day" => Ok(Val::Int(v.day)),
        "days" => Ok(Val::Int(v.days)),
        "days_left" => Ok(Val::Int(v.days - v.day)),
        "me" => Ok(Val::Str(seat.to_string())),
        "seat_count" => Ok(Val::Int(v.seats.len() as i64)),
        "this_seat" => ctx
            .this_seat
            .clone()
            .map(Val::Str)
            .ok_or_else(|| VmError::EvalError("this_seat used outside loop".into())),
        // Own state
        "stock" => {
            let g = check_str(&args[0], "stock")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("stock: unknown good {g:?}")));
            }
            let s = v.seat_obj(seat).unwrap();
            let q = if g == "coin" {
                s.get("coin").and_then(Value::as_i64).unwrap_or(0)
            } else {
                s.get("stock").and_then(|m| m.get(g)).and_then(Value::as_i64).unwrap_or(0)
            };
            Ok(Val::Int(q))
        }
        "coin" => {
            let s = v.seat_obj(seat).unwrap();
            let c = s.get("coin").and_then(Value::as_i64).unwrap_or(0);
            let d = s.get("debt").and_then(Value::as_i64).unwrap_or(0);
            Ok(Val::Int(c - d))
        }
        "cash" => Ok(Val::Int(v.seat_obj(seat).unwrap().get("coin").and_then(Value::as_i64).unwrap_or(0))),
        "debt" => Ok(Val::Int(v.seat_obj(seat).unwrap().get("debt").and_then(Value::as_i64).unwrap_or(0))),
        "workers" => Ok(Val::Int(v.seat_obj(seat).unwrap().get("workers").and_then(Value::as_i64).unwrap_or(0))),
        "free_workers" => {
            let w = v.seat_obj(seat).unwrap().get("workers").and_then(Value::as_i64).unwrap_or(0);
            let slots = *v.seat_slots.get(seat).unwrap_or(&0);
            Ok(Val::Int((w - slots).max(0)))
        }
        "actions_left" => Ok(Val::Int(ctx.actions_left)),
        "hall_actions" => Ok(Val::Int(ctx.hall_actions)),
        "compute" => {
            let a = v.seat_obj(seat).unwrap().get("auto").unwrap();
            let bal = a.get("balance").and_then(Value::as_i64).unwrap_or(0);
            let bon = a.get("bonus").and_then(Value::as_i64).unwrap_or(0);
            Ok(Val::Int(bal + bon))
        }
        "house_need" => {
            let g = check_str(&args[0], "house_need")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("house_need: unknown good {g:?}")));
            }
            Ok(Val::Int(*v.seat_house_need.get(&(seat.to_string(), g.to_string())).unwrap_or(&0)))
        }
        "reserve" => {
            let g = check_str(&args[0], "reserve")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("reserve: unknown good {g:?}")));
            }
            Ok(Val::Int(*ctx.reserves.get(g).unwrap_or(&0)))
        }
        "count" => {
            let bt = check_str(&args[0], "count")?;
            if !R::is_valid_building_type(bt, v.guild_halls_on, v.castle_on) {
                return Err(VmError::EvalError(format!("count: unknown building type {bt:?}")));
            }
            if args.len() == 1 {
                Ok(Val::Int(*v.bld_by_st.get(&(seat.to_string(), bt.to_string())).unwrap_or(&0)))
            } else {
                let lvl = check_int(&args[1], "count")?;
                Ok(Val::Int(*v.bld_by_stl.get(&(seat.to_string(), bt.to_string(), lvl)).unwrap_or(&0)))
            }
        }
        "count_ge" => {
            let bt = check_str(&args[0], "count_ge")?;
            if !R::is_valid_building_type(bt, v.guild_halls_on, v.castle_on) {
                return Err(VmError::EvalError(format!("count_ge: unknown building type {bt:?}")));
            }
            let lvl = check_int(&args[1], "count_ge")?;
            if lvl <= 0 {
                // Every owned building of type bt has level >= 0
                let total: i64 = (0..=4)
                    .map(|l| *v.bld_by_stl.get(&(seat.to_string(), bt.to_string(), l)).unwrap_or(&0))
                    .sum();
                Ok(Val::Int(total))
            } else {
                Ok(Val::Int(*v.bld_ge.get(&(seat.to_string(), bt.to_string(), lvl)).unwrap_or(&0)))
            }
        }
        "pending" => {
            let bt = check_str(&args[0], "pending")?;
            if !R::is_valid_building_type(bt, v.guild_halls_on, v.castle_on) {
                return Err(VmError::EvalError(format!("pending: unknown building type {bt:?}")));
            }
            Ok(Val::Int(*v.bld_pending.get(&(seat.to_string(), bt.to_string())).unwrap_or(&0)))
        }
        "building_slots" => Ok(Val::Int(*v.seat_slots.get(seat).unwrap_or(&0))),
        "can_afford" => {
            let bt = check_str(&args[0], "can_afford")?;
            if !R::is_valid_building_type(bt, v.guild_halls_on, v.castle_on) {
                return Err(VmError::EvalError(format!("can_afford: unknown building type {bt:?}")));
            }
            let lvl = if args.len() == 2 { check_int(&args[1], "can_afford")? } else { 1 };
            let top = R::max_level_for(bt, v.castle_on);
            if lvl < 1 || lvl > top {
                return Ok(Val::Bool(false));
            }
            let s = v.seat_obj(seat).unwrap();
            let cost = R::building_cost(bt, lvl);
            for &(g, q) in cost {
                let held = if g == "coin" {
                    s.get("coin").and_then(Value::as_i64).unwrap_or(0)
                } else {
                    s.get("stock").and_then(|m| m.get(g)).and_then(Value::as_i64).unwrap_or(0)
                };
                let res = *ctx.reserves.get(g).unwrap_or(&0);
                if held - res < q {
                    return Ok(Val::Bool(false));
                }
            }
            Ok(Val::Bool(true))
        }
        // Settlement totals
        "settlement" => {
            let g = check_str(&args[0], "settlement")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("settlement: unknown good {g:?}")));
            }
            Ok(Val::Int(*v.settlement_totals.get(g).unwrap_or(&0)))
        }
        "shortage" => Ok(Val::Int(v.shortage_count)),
        "wealth" => Ok(Val::Int(v.total_wealth)),
        "score" => Ok(Val::Int(v.total_score)),
        // Castle & monuments
        "castle_level" => Ok(Val::Int(
            v.raw.get("castle").and_then(|c| c.get("level")).and_then(Value::as_i64).unwrap_or(0),
        )),
        "castle_needs" => {
            let g = check_str(&args[0], "castle_needs")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("castle_needs: unknown good {g:?}")));
            }
            let castle = match v.raw.get("castle") {
                Some(c) => c,
                None => return Ok(Val::Int(0)),
            };
            let lvl = castle.get("level").and_then(Value::as_i64).unwrap_or(0);
            let max_lvl = if v.castle_on { 3 } else if v.guild_halls_on { 1 } else { 0 };
            if lvl >= max_lvl {
                return Ok(Val::Int(0));
            }
            let need = castle.get("bill").and_then(|b| b.get(g)).and_then(Value::as_i64).unwrap_or(0);
            let deliv = castle.get("delivered").and_then(|d| d.get(g)).and_then(Value::as_i64).unwrap_or(0);
            Ok(Val::Int((need - deliv).max(0)))
        }
        "monument" => {
            let k = check_str(&args[0], "monument")?.trim().to_lowercase();
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError(format!("monument: unknown monument {k:?}")));
            }
            Ok(Val::Bool(*v.monument_counts.get(&k).unwrap_or(&0) > 0))
        }
        "monument_count" => {
            let k = check_str(&args[0], "monument_count")?.trim().to_lowercase();
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError(format!("monument_count: unknown monument {k:?}")));
            }
            Ok(Val::Int(*v.monument_counts.get(&k).unwrap_or(&0)))
        }
        "project_needs" => {
            let k = check_str(&args[0], "project_needs")?.trim().to_lowercase();
            let g = check_str(&args[1], "project_needs")?;
            if !R::is_valid_monument(&k) || !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError("project_needs: invalid arg".into()));
            }
            let Some(mons) = v.raw.get("monuments") else { return Ok(Val::Int(0)); };
            let Some((req_clvl, _mult, _nw, repeatable)) = R::monument_spec(&k) else {
                return Ok(Val::Int(0));
            };
            let clvl = v.raw.get("castle").and_then(|c| c.get("level")).and_then(Value::as_i64).unwrap_or(0);
            if clvl < req_clvl {
                return Ok(Val::Int(0));
            }
            let built_n = *v.monument_counts.get(&k).unwrap_or(&0);
            if !repeatable && built_n >= 1 {
                return Ok(Val::Int(0));
            }
            if let Some(p) = mons.get("projects").and_then(|ps| ps.get(&k)) {
                let bill = p.get("bill").and_then(|b| b.get(g)).and_then(Value::as_i64).unwrap_or(0);
                let deliv = p.get("delivered").and_then(|d| d.get(g)).and_then(Value::as_i64).unwrap_or(0);
                return Ok(Val::Int((bill - deliv).max(0)));
            }
            Ok(Val::Int(R::monument_bill_good(&k, v.seats.len() as i64, built_n, g)))
        }
        "project_contributors" => {
            let k = check_str(&args[0], "project_contributors")?.trim().to_lowercase();
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError("project_contributors: invalid monument".into()));
            }
            let proj = v.raw.get("monuments").and_then(|m| m.get("projects")).and_then(|p| p.get(&k));
            let Some(esc) = proj.and_then(|p| p.get("escrow")).and_then(Value::as_object) else {
                return Ok(Val::Int(0));
            };
            let cnt = esc
                .values()
                .filter(|bag| bag.as_object().map(|m| m.values().any(|q| q.as_i64().unwrap_or(0) > 0)).unwrap_or(false))
                .count();
            Ok(Val::Int(cnt as i64))
        }
        "project_contributed" => {
            let (who, k_raw) = if args.len() == 1 {
                (Some(seat), check_str(&args[0], "project_contributed")?)
            } else {
                let w = match &args[0] {
                    Val::Null => None,
                    Val::Str(s) => v.resolve_seat_name(s),
                    _ => return Err(VmError::EvalError("project_contributed: expected str or null".into())),
                };
                (w, check_str(&args[1], "project_contributed")?)
            };
            let k = k_raw.trim().to_lowercase();
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError("project_contributed: invalid monument".into()));
            }
            let Some(w) = who else { return Ok(Val::Bool(false)); };
            let bag = v
                .raw
                .get("monuments")
                .and_then(|m| m.get("projects"))
                .and_then(|p| p.get(&k))
                .and_then(|p| p.get("escrow"))
                .and_then(|e| e.get(w))
                .and_then(Value::as_object);
            let ok = bag.map(|m| m.values().any(|q| q.as_i64().unwrap_or(0) > 0)).unwrap_or(false);
            Ok(Val::Bool(ok))
        }
        // Listings
        "listing" => {
            let g = check_str(&args[1], "listing")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError("listing: invalid good".into()));
            }
            let who = match &args[0] {
                Val::Null => return Ok(Val::Int(0)),
                Val::Str(s) => match v.resolve_seat_name(s) {
                    Some(o) => o,
                    None => return Ok(Val::Int(0)),
                },
                _ => return Err(VmError::EvalError("listing: expected str or null".into())),
            };
            Ok(Val::Int(v.listing_available(who, g)))
        }
        "best_listing" => {
            let g = check_str(&args[0], "best_listing")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError("best_listing: invalid good".into()));
            }
            let mut best: Option<(i64, &str)> = None;
            for other in &v.seats {
                if other == seat {
                    continue;
                }
                let av = v.listing_available(other, g);
                if av > 0 && best.map(|(b, _)| av > b).unwrap_or(true) {
                    best = Some((av, other.as_str()));
                }
            }
            Ok(best.map(|(_, s)| Val::Str(s.to_string())).unwrap_or(Val::Null))
        }
        "listing_avail" => {
            let g = check_str(&args[0], "listing_avail")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError("listing_avail: invalid good".into()));
            }
            let sum: i64 = v
                .seats
                .iter()
                .filter(|o| o.as_str() != seat)
                .map(|o| v.listing_available(o, g))
                .sum();
            Ok(Val::Int(sum))
        }
        // Orders
        "first_order" => {
            let g = check_str(&args[0], "first_order")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError("first_order: invalid good".into()));
            }
            let mut best: Option<(i64, i64, String)> = None;
            if let Some(orders) = v.raw.get("orders").and_then(Value::as_object) {
                for o in orders.values() {
                    if o.get("status").and_then(Value::as_str) != Some("open") {
                        continue;
                    }
                    let opened = o.get("opened").and_then(Value::as_i64).unwrap_or(0);
                    let deadline = o.get("deadline").and_then(Value::as_i64).unwrap_or(0);
                    if opened >= v.day || v.day > deadline {
                        continue;
                    }
                    let need = o.get("basket").and_then(|b| b.get(g)).and_then(Value::as_i64).unwrap_or(0)
                        - o.get("delivered").and_then(|d| d.get(g)).and_then(Value::as_i64).unwrap_or(0);
                    if need > 0 {
                        let oid = o.get("id").and_then(Value::as_str).unwrap_or("").to_string();
                        let key = (deadline, order_num(&oid), oid);
                        if best.as_ref().map(|b| (key.0, key.1) < (b.0, b.1)).unwrap_or(true) {
                            best = Some(key);
                        }
                    }
                }
            }
            Ok(best.map(|(_, _, oid)| Val::Str(oid)).unwrap_or(Val::Null))
        }
        "order_needs" => {
            if args.len() == 1 {
                let g = check_str(&args[0], "order_needs")?;
                if !R::is_valid_good(g, v.castle_on) {
                    return Err(VmError::EvalError("order_needs: invalid good".into()));
                }
                let mut total = 0i64;
                if let Some(orders) = v.raw.get("orders").and_then(Value::as_object) {
                    for o in orders.values() {
                        if o.get("status").and_then(Value::as_str) != Some("open") {
                            continue;
                        }
                        let opened = o.get("opened").and_then(Value::as_i64).unwrap_or(0);
                        let deadline = o.get("deadline").and_then(Value::as_i64).unwrap_or(0);
                        if opened >= v.day || v.day > deadline {
                            continue;
                        }
                        let need = o.get("basket").and_then(|b| b.get(g)).and_then(Value::as_i64).unwrap_or(0)
                            - o.get("delivered").and_then(|d| d.get(g)).and_then(Value::as_i64).unwrap_or(0);
                        total += need.max(0);
                    }
                }
                Ok(Val::Int(total))
            } else {
                let g = check_str(&args[1], "order_needs")?;
                if !R::is_valid_good(g, v.castle_on) {
                    return Err(VmError::EvalError("order_needs: invalid good".into()));
                }
                let oid = match &args[0] {
                    Val::Null => return Ok(Val::Int(0)),
                    Val::Str(s) => s.as_str(),
                    _ => return Err(VmError::EvalError("order_needs: expected str or null".into())),
                };
                let o = match v.raw.get("orders").and_then(|m| m.get(oid)) {
                    Some(x) => x,
                    None => return Ok(Val::Int(0)),
                };
                if o.get("status").and_then(Value::as_str) != Some("open")
                    || o.get("opened").and_then(Value::as_i64).unwrap_or(0) >= v.day
                    || v.day > o.get("deadline").and_then(Value::as_i64).unwrap_or(0)
                {
                    return Ok(Val::Int(0));
                }
                let need = o.get("basket").and_then(|b| b.get(g)).and_then(Value::as_i64).unwrap_or(0)
                    - o.get("delivered").and_then(|d| d.get(g)).and_then(Value::as_i64).unwrap_or(0);
                Ok(Val::Int(need.max(0)))
            }
        }
        "order_deadline" => {
            let oid = match &args[0] {
                Val::Null => return Ok(Val::Int(0)),
                Val::Str(s) => s.as_str(),
                _ => return Err(VmError::EvalError("order_deadline: expected str or null".into())),
            };
            let o = match v.raw.get("orders").and_then(|m| m.get(oid)) {
                Some(x) => x,
                None => return Ok(Val::Int(0)),
            };
            if o.get("status").and_then(Value::as_str) != Some("open") {
                return Ok(Val::Int(0));
            }
            Ok(Val::Int(o.get("deadline").and_then(Value::as_i64).unwrap_or(0)))
        }
        // Traders
        "trader_open" => {
            let visits = v.all_trader_visits();
            if args.is_empty() {
                let any = visits.iter().any(|(_, _, open, close, price, quota, sold, flat)| {
                    v.day >= *open && v.day <= *close
                        && price.keys().any(|g| v.trader_available_qty(*open, *close, quota, sold, *flat, g) > 0)
                });
                Ok(Val::Bool(any))
            } else {
                let g = check_str(&args[0], "trader_open")?;
                if !R::is_valid_good(g, v.castle_on) {
                    return Err(VmError::EvalError("trader_open: invalid good".into()));
                }
                let any = visits.iter().any(|(_, _, open, close, price, quota, sold, flat)| {
                    price.contains_key(g) && v.trader_available_qty(*open, *close, quota, sold, *flat, g) > 0
                });
                Ok(Val::Bool(any))
            }
        }
        "best_trader" => {
            let g = check_str(&args[0], "best_trader")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError("best_trader: invalid good".into()));
            }
            let visits = v.all_trader_visits();
            let mut best: Option<((i64, i64, i64, String), String)> = None;
            for (vid, _ann, open, close, price, quota, sold, flat) in visits {
                if let Some(&eff) = price.get(g) {
                    if v.trader_available_qty(open, close, &quota, &sold, flat, g) > 0 {
                        let key = (-eff, close, order_num(&vid), vid.clone());
                        if best.as_ref().map(|(bk, _)| key < *bk).unwrap_or(true) {
                            best = Some((key, vid));
                        }
                    }
                }
            }
            Ok(best.map(|(_, vid)| Val::Str(vid)).unwrap_or(Val::Null))
        }
        "trader_price" => {
            let visits = v.all_trader_visits();
            if args.len() == 1 {
                let g = check_str(&args[0], "trader_price")?;
                if !R::is_valid_good(g, v.castle_on) {
                    return Err(VmError::EvalError("trader_price: invalid good".into()));
                }
                let best = visits
                    .iter()
                    .filter_map(|(_, _, open, close, price, quota, sold, flat)| {
                        let p = *price.get(g)?;
                        if v.trader_available_qty(*open, *close, quota, sold, *flat, g) > 0 {
                            Some(p)
                        } else {
                            None
                        }
                    })
                    .max()
                    .unwrap_or(0);
                Ok(Val::Int(best))
            } else {
                let g = check_str(&args[1], "trader_price")?;
                if !R::is_valid_good(g, v.castle_on) {
                    return Err(VmError::EvalError("trader_price: invalid good".into()));
                }
                let vid = match &args[0] {
                    Val::Null => return Ok(Val::Int(0)),
                    Val::Str(s) => s.as_str(),
                    _ => return Err(VmError::EvalError("trader_price: expected str or null".into())),
                };
                for (id, ann, _open, close, price, _quota, _sold, _flat) in visits {
                    if id == vid && ann <= v.day && v.day <= close {
                        return Ok(Val::Int(*price.get(g).unwrap_or(&0)));
                    }
                }
                Ok(Val::Int(0))
            }
        }
        "trader_avail" => {
            let visits = v.all_trader_visits();
            if args.len() == 1 {
                let g = check_str(&args[0], "trader_avail")?;
                if !R::is_valid_good(g, v.castle_on) {
                    return Err(VmError::EvalError("trader_avail: invalid good".into()));
                }
                let sum: i64 = visits
                    .iter()
                    .map(|(_, _, open, close, _price, quota, sold, flat)| {
                        v.trader_available_qty(*open, *close, quota, sold, *flat, g)
                    })
                    .sum();
                Ok(Val::Int(sum))
            } else {
                let g = check_str(&args[1], "trader_avail")?;
                if !R::is_valid_good(g, v.castle_on) {
                    return Err(VmError::EvalError("trader_avail: invalid good".into()));
                }
                let vid = match &args[0] {
                    Val::Null => return Ok(Val::Int(0)),
                    Val::Str(s) => s.as_str(),
                    _ => return Err(VmError::EvalError("trader_avail: expected str or null".into())),
                };
                for (id, _ann, open, close, _price, quota, sold, flat) in visits {
                    if id == vid {
                        return Ok(Val::Int(v.trader_available_qty(open, close, &quota, &sold, flat, g)));
                    }
                }
                Ok(Val::Int(0))
            }
        }
        "trader_announced" => {
            let g = check_str(&args[0], "trader_announced")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError("trader_announced: invalid good".into()));
            }
            let any = v.all_trader_visits().iter().any(|(_, ann, open, close, price, _, _, _)| {
                price.contains_key(g) && *ann <= v.day && v.day < *open && *open <= *close
            });
            Ok(Val::Bool(any))
        }
        "trader_opens_in" => {
            let g = check_str(&args[0], "trader_opens_in")?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError("trader_opens_in: invalid good".into()));
            }
            let visits = v.all_trader_visits();
            let open_now = visits.iter().any(|(_, _, open, close, price, quota, sold, flat)| {
                price.contains_key(g) && v.trader_available_qty(*open, *close, quota, sold, *flat, g) > 0
            });
            if open_now {
                return Ok(Val::Int(0));
            }
            let min_wait = visits
                .iter()
                .filter_map(|(_, ann, open, close, price, _, _, _)| {
                    if price.contains_key(g) && *ann <= v.day && v.day < *open && *open <= *close {
                        Some(*open - v.day)
                    } else {
                        None
                    }
                })
                .min();
            Ok(Val::Int(min_wait.unwrap_or(-1)))
        }
        // Flags
        "flag" => {
            let fname = check_str(&args[1], "flag")?;
            if !R::is_valid_flag(fname, v.castle_on) {
                return Err(VmError::EvalError(format!("flag: unknown flag {fname:?}")));
            }
            let who = match &args[0] {
                Val::Null => return Ok(Val::Bool(false)),
                Val::Str(s) => match v.resolve_seat_name(s) {
                    Some(o) => o,
                    None => return Ok(Val::Bool(false)),
                },
                _ => return Err(VmError::EvalError("flag: expected str or null".into())),
            };
            let raised = v
                .seat_obj(who)
                .and_then(|s| s.get("auto"))
                .and_then(|a| a.get("flags"))
                .and_then(|f| f.get(fname))
                .and_then(|x| x.get("raised"))
                .and_then(Value::as_bool)
                .unwrap_or(false);
            Ok(Val::Bool(raised))
        }
        // Signals
        "sig" | "prev" | "rose" => {
            let (owner_raw, sname) = if args.len() == 1 {
                match &args[0] {
                    Val::Null => return Ok(if op == "rose" { Val::Bool(false) } else { Val::Missing }),
                    Val::Str(s) => {
                        if let Some((o, n)) = s.split_once('/') {
                            (o, n)
                        } else {
                            (ctx.signal_owner.as_deref().unwrap_or(seat), s.as_str())
                        }
                    }
                    _ => return Err(VmError::EvalError(format!("{op}: expected str"))),
                }
            } else {
                let o = match &args[0] {
                    Val::Null => return Ok(if op == "rose" { Val::Bool(false) } else { Val::Missing }),
                    Val::Str(s) => s.as_str(),
                    _ => return Err(VmError::EvalError(format!("{op}: expected str or null"))),
                };
                let n = match &args[1] {
                    Val::Null => return Ok(if op == "rose" { Val::Bool(false) } else { Val::Missing }),
                    Val::Str(s) => s.as_str(),
                    _ => return Err(VmError::EvalError(format!("{op}: expected str"))),
                };
                (o, n)
            };
            let owner = match v.resolve_seat_name(owner_raw) {
                Some(o) => o,
                None => return Ok(if op == "rose" { Val::Bool(false) } else { Val::Missing }),
            };
            let sig = match v.lookup_signal(owner, sname) {
                Some(s) => s,
                None => return Ok(if op == "rose" { Val::Bool(false) } else { Val::Missing }),
            };
            if op == "rose" {
                return Ok(Val::Bool(sig.get("rose").and_then(Value::as_bool).unwrap_or(false)));
            }
            if op == "prev" {
                let pv = sig.get("prev");
                return match pv {
                    None | Some(Value::Null) => Ok(Val::Missing),
                    Some(Value::Bool(b)) => Ok(Val::Bool(*b)),
                    Some(Value::Number(n)) => Ok(Val::Int(n.as_i64().unwrap_or(0))),
                    _ => Ok(Val::Missing),
                };
            }
            let broken = sig.get("import_broken").and_then(Value::as_bool).unwrap_or(false)
                || sig.get("broken").and_then(Value::as_bool).unwrap_or(false);
            if broken {
                return Ok(Val::Missing);
            }
            match sig.get("value") {
                None | Some(Value::Null) => Ok(Val::Missing),
                Some(Value::Bool(b)) => Ok(Val::Bool(*b)),
                Some(Value::Number(n)) => Ok(Val::Int(n.as_i64().unwrap_or(0))),
                _ => Ok(Val::Missing),
            }
        }
        // Messages / inbox
        "has_request" | "request_qty" | "request_from" | "inbox" | "inbox_from" => {
            eval_inbox_op(op, args, ctx)
        }
        // Refusals
        "refused" | "refused_all" => eval_refused_op(op, args, ctx),
        _ => Err(VmError::EvalError(format!("unknown operator {op:?}"))),
    }
}

fn eval_inbox_op(op: &str, args: &[Val], ctx: &EvalCtx<'_>) -> Result<Val, VmError> {
    let v = ctx.view;
    let seat = ctx.seat.as_str();
    let (who_filter, tag, good) = match op {
        "has_request" | "request_qty" => {
            let g = check_str(&args[1], op)?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("{op}: invalid good {g:?}")));
            }
            let wf = match &args[0] {
                Val::Null => return Ok(if op == "has_request" { Val::Bool(false) } else { Val::Int(0) }),
                Val::Str(s) => {
                    if s.trim().eq_ignore_ascii_case("any") {
                        None
                    } else {
                        match v.resolve_seat_name(s) {
                            Some(o) => Some(o),
                            None => return Ok(if op == "has_request" { Val::Bool(false) } else { Val::Int(0) }),
                        }
                    }
                }
                _ => return Err(VmError::EvalError(format!("{op}: expected str or null"))),
            };
            (wf, "request", g)
        }
        "request_from" => {
            let g = check_str(&args[0], op)?;
            if !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("{op}: invalid good {g:?}")));
            }
            (None, "request", g)
        }
        "inbox" => {
            let t = check_str(&args[0], op)?;
            let g = check_str(&args[1], op)?;
            if !R::TAGS.contains(&t) || !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("{op}: invalid tag or good")));
            }
            (None, t, g)
        }
        "inbox_from" => {
            let t = check_str(&args[1], op)?;
            let g = check_str(&args[2], op)?;
            if !R::TAGS.contains(&t) || !R::is_valid_good(g, v.castle_on) {
                return Err(VmError::EvalError(format!("{op}: invalid tag or good")));
            }
            let wf = match &args[0] {
                Val::Null => return Ok(Val::Int(0)),
                Val::Str(s) => {
                    if s.trim().eq_ignore_ascii_case("any") {
                        None
                    } else {
                        match v.resolve_seat_name(s) {
                            Some(o) => Some(o),
                            None => return Ok(Val::Int(0)),
                        }
                    }
                }
                _ => return Err(VmError::EvalError(format!("{op}: expected str or null"))),
            };
            (wf, t, g)
        }
        _ => unreachable!(),
    };

    let unfilled_only = tag == "request";
    let mut matches: Vec<(i64, String, i64)> = Vec::new();
    if let Some(msgs) = v.raw.get("messages").and_then(Value::as_object) {
        for (mid, m) in msgs {
            let mt = match m.get("tag").and_then(Value::as_object) {
                Some(t) => t,
                None => continue,
            };
            if mt.get("kind").and_then(Value::as_str) != Some(tag) {
                continue;
            }
            if mt.get("good").and_then(Value::as_str) != Some(good) {
                continue;
            }
            if unfilled_only && m.get("filled").and_then(Value::as_bool).unwrap_or(false) {
                continue;
            }
            let from = m.get("from").and_then(Value::as_str).unwrap_or("");
            if tag == "request" && from == seat {
                continue;
            }
            if let Some(wf) = who_filter {
                if from != wf {
                    continue;
                }
            }
            let delivery = m.get("delivery").and_then(|d| d.get(seat)).and_then(Value::as_str);
            if matches!(delivery, None | Some("expired") | Some("not shown") | Some("game ended")) {
                continue;
            }
            let due = m.get("due").and_then(Value::as_i64).unwrap_or(i64::MAX);
            let broadcast = m.get("broadcast").and_then(Value::as_bool).unwrap_or(false);
            if broadcast {
                if due != v.day {
                    continue;
                }
            } else if due > v.day {
                continue;
            }
            let num = mt.get("number").and_then(Value::as_i64).unwrap_or(0);
            matches.push((order_num(mid), from.to_string(), num));
        }
    }
    matches.sort_by_key(|x| x.0);

    match op {
        "has_request" => Ok(Val::Bool(!matches.is_empty())),
        "request_qty" => Ok(Val::Int(matches.first().map(|x| x.2).unwrap_or(0))),
        "request_from" => Ok(matches.first().map(|x| Val::Str(x.1.clone())).unwrap_or(Val::Null)),
        "inbox" | "inbox_from" => Ok(Val::Int(matches.len() as i64)),
        _ => unreachable!(),
    }
}

fn eval_refused_op(op: &str, args: &[Val], ctx: &EvalCtx<'_>) -> Result<Val, VmError> {
    let v = ctx.view;
    let seat = ctx.seat.as_str();
    let (pol_ref, n_days, why) = if op == "refused" {
        let pr = check_str(&args[0], op)?;
        let nd = check_int(&args[1], op)?;
        let w = if args.len() == 3 { Some(check_str(&args[2], op)?) } else { None };
        (Some(pr), nd, w)
    } else {
        let nd = check_int(&args[0], op)?;
        let w = if args.len() == 2 { Some(check_str(&args[1], op)?) } else { None };
        (None, nd, w)
    };
    if n_days < 1 {
        return Err(VmError::EvalError(format!("{op}: days must be >= 1")));
    }
    let m = match v.seat_obj(seat).and_then(|s| s.get("auto")).and_then(|a| a.get("machine")) {
        Some(x) => x,
        None => return Ok(Val::Int(0)),
    };
    let fails = m.get("refused").and_then(Value::as_object);
    let by_reason = m.get("refused_by_reason").and_then(Value::as_object);
    let pols = m.get("policies").and_then(Value::as_object);

    let count_in_window = |arr: Option<&Value>| -> i64 {
        let Some(items) = arr.and_then(Value::as_array) else { return 0; };
        let lo = v.day - n_days;
        let hi = v.day;
        let p_hi = items.partition_point(|x| x.as_i64().unwrap_or(0) < hi);
        let p_lo = items.partition_point(|x| x.as_i64().unwrap_or(0) < lo);
        (p_hi.saturating_sub(p_lo)) as i64
    };

    if let Some(pr) = pol_ref {
        let mut pid: Option<String> = None;
        if pols.map(|p| p.contains_key(pr)).unwrap_or(false)
            || fails.map(|f| f.contains_key(pr)).unwrap_or(false)
        {
            pid = Some(pr.to_string());
        } else if let Some(pm) = pols {
            for (k, p) in pm {
                if p.get("name").and_then(Value::as_str) == Some(pr) {
                    pid = Some(k.clone());
                    break;
                }
            }
        }
        let Some(target_pid) = pid else {
            return Err(VmError::EvalError(format!("refused: no policy {pr:?}")));
        };
        let list = if let Some(w) = why {
            by_reason.and_then(|br| br.get(&target_pid)).and_then(|cats| cats.get(w))
        } else {
            fails.and_then(|f| f.get(&target_pid))
        };
        Ok(Val::Int(count_in_window(list)))
    } else {
        let mut total = 0i64;
        if let Some(w) = why {
            if let Some(br) = by_reason {
                for cats in br.values() {
                    total += count_in_window(cats.get(w));
                }
            }
        } else if let Some(f) = fails {
            for arr in f.values() {
                total += count_in_window(Some(arr));
            }
        }
        Ok(Val::Int(total))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn python_floor_div_and_mod() {
        assert_eq!(div_floor(-1, 2), -1);
        assert_eq!(rem_floor(-1, 2), 1);
        assert_eq!(div_floor(1, -2), -1);
        assert_eq!(rem_floor(1, -2), -1);
        assert_eq!(div_floor(-5, -2), 2);
        assert_eq!(rem_floor(-5, -2), -1);
        assert_eq!(div_floor(-4, 2), -2);
        assert_eq!(rem_floor(-4, 2), 0);
    }

    #[test]
    fn kleene_three_valued_logic_and_bounds() {
        let state = json!({
            "day": 10, "days": 100, "seats": ["Agent-1"], "switches": {"castle": true, "guild_halls": true},
            "seat": {"Agent-1": {"coin": 50, "debt": 0, "stock": {"bread": 10}, "workers": 4, "listings": {},
                "auto": {"balance": 5, "bonus": 0, "flags": {}, "machine": {"signals": {}, "policies": {}}}}},
            "buildings": {}, "orders": {}, "messages": {}, "traders": {}, "start_wealth": 0
        });
        let view = StateView::from_state(state);
        let mut ctx = EvalCtx::new(&view, "Agent-1");

        // and(MISSING, false) == false (Kleene)
        let e1 = json!(["and", ["sig", "nonexistent"], false]);
        assert_eq!(evaluate(&e1, &mut ctx).unwrap(), Val::Bool(false));

        // or(MISSING, true) == true (Kleene)
        let e2 = json!(["or", ["sig", "nonexistent"], true]);
        assert_eq!(evaluate(&e2, &mut ctx).unwrap(), Val::Bool(true));

        // and(MISSING, true) == MISSING
        let e3 = json!(["and", ["sig", "nonexistent"], true]);
        assert_eq!(evaluate(&e3, &mut ctx).unwrap(), Val::Missing);

        // bool != int
        let e4 = json!(["==", true, 1]);
        assert_eq!(evaluate(&e4, &mut ctx).unwrap(), Val::Bool(false));

        // INT_BOUND overflow traps
        let e5 = json!(["*", 1000000000i64, 1000000000i64]);
        assert!(matches!(evaluate(&e5, &mut ctx), Err(VmError::EvalError(_))));
    }
}
