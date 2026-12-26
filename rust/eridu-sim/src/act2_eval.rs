//! Compiled AST expression evaluator over `SimState` (zero-string-dispatch hot path).
//!
//! Preserves 100% of the verified 4,092/4,092 semantics from `vm.rs` (Python floor div/mod,
//! `i128` `INT_BOUND` checking, 3-valued Kleene `MISSING`, `bool != int`, exact `nodes_used`).

use crate::act2_state::{BType, Good, SimState};
use crate::rules as R;
use crate::vm::{div_floor, rem_floor, Val, VmError};
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    And, Or, Not, If, Exists, Default,
    Lt, Le, Gt, Ge, Eq, Ne,
    Add, Sub, Mul, FloorDiv, Mod, Min, Max, Abs, Clamp,
    Day, Days, DaysLeft, Me, SeatCount, ThisSeat,
    Stock, Coin, Cash, Debt, Workers, FreeWorkers, ActionsLeft, HallActions, Compute,
    HouseNeed, Reserve, Count, CountGe, Pending, BuildingSlots, CanAfford,
    Settlement, Shortage, Wealth, Score,
    CastleLevel, CastleNeeds,
    Monument, MonumentCount, ProjectNeeds, ProjectContributors, ProjectContributed,
    Listing, BestListing, ListingAvail,
    FirstOrder, OrderNeeds, OrderDeadline,
    TraderOpen, BestTrader, TraderPrice, TraderAvail, TraderAnnounced, TraderOpensIn,
    Flag, HasRequest, RequestQty, RequestFrom, Inbox, InboxFrom,
    Sig, Prev, Rose, SigExists,
    Refused, RefusedAll,
    FirstSeat, CountSeats,
    Var,
}

impl Op {
    pub fn from_str(s: &str) -> Option<Op> {
        Some(match s {
            "and" => Op::And, "or" => Op::Or, "not" => Op::Not, "if" => Op::If,
            "exists" => Op::Exists, "default" => Op::Default,
            "<" => Op::Lt, "<=" => Op::Le, ">" => Op::Gt, ">=" => Op::Ge,
            "==" => Op::Eq, "!=" => Op::Ne,
            "+" => Op::Add, "-" => Op::Sub, "*" => Op::Mul, "//" => Op::FloorDiv,
            "%" => Op::Mod, "min" => Op::Min, "max" => Op::Max, "abs" => Op::Abs, "clamp" => Op::Clamp,
            "day" => Op::Day, "days" => Op::Days, "days_left" => Op::DaysLeft,
            "me" => Op::Me, "seat_count" => Op::SeatCount, "this_seat" => Op::ThisSeat,
            "stock" => Op::Stock, "coin" => Op::Coin, "cash" => Op::Cash, "debt" => Op::Debt,
            "workers" => Op::Workers, "free_workers" => Op::FreeWorkers,
            "actions_left" => Op::ActionsLeft, "hall_actions" => Op::HallActions, "compute" => Op::Compute,
            "house_need" => Op::HouseNeed, "reserve" => Op::Reserve,
            "count" => Op::Count, "count_ge" => Op::CountGe, "pending" => Op::Pending,
            "building_slots" => Op::BuildingSlots, "can_afford" => Op::CanAfford,
            "settlement" => Op::Settlement, "shortage" => Op::Shortage,
            "wealth" => Op::Wealth, "score" => Op::Score,
            "castle_level" => Op::CastleLevel, "castle_needs" => Op::CastleNeeds,
            "monument" => Op::Monument, "monument_count" => Op::MonumentCount,
            "project_needs" => Op::ProjectNeeds, "project_contributors" => Op::ProjectContributors,
            "project_contributed" => Op::ProjectContributed,
            "listing" => Op::Listing, "best_listing" => Op::BestListing, "listing_avail" => Op::ListingAvail,
            "first_order" => Op::FirstOrder, "order_needs" => Op::OrderNeeds, "order_deadline" => Op::OrderDeadline,
            "trader_open" => Op::TraderOpen, "best_trader" => Op::BestTrader,
            "trader_price" => Op::TraderPrice, "trader_avail" => Op::TraderAvail,
            "trader_announced" => Op::TraderAnnounced, "trader_opens_in" => Op::TraderOpensIn,
            "flag" => Op::Flag,
            "has_request" => Op::HasRequest, "request_qty" => Op::RequestQty, "request_from" => Op::RequestFrom,
            "inbox" => Op::Inbox, "inbox_from" => Op::InboxFrom,
            "sig" => Op::Sig, "prev" => Op::Prev, "rose" => Op::Rose, "sig_exists" => Op::SigExists,
            "refused" => Op::Refused, "refused_all" => Op::RefusedAll,
            "first_seat" => Op::FirstSeat, "count_seats" => Op::CountSeats,
            "var" => Op::Var,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone)]
pub enum Expr {
    Lit(Val),
    Call(Op, Vec<Expr>),
    Unknown(String),
}

pub fn compile_expr(v: &Value) -> Expr {
    match v {
        Value::Null => Expr::Lit(Val::Null),
        Value::Bool(b) => Expr::Lit(Val::Bool(*b)),
        Value::Number(n) => Expr::Lit(Val::Int(n.as_i64().unwrap_or(0))),
        Value::String(s) => Expr::Lit(Val::Str(s.clone())),
        Value::Array(arr) => {
            if let Some(op_s) = arr.first().and_then(Value::as_str) {
                if let Some(op) = Op::from_str(op_s) {
                    let args = arr[1..].iter().map(compile_expr).collect();
                    return Expr::Call(op, args);
                }
                return Expr::Unknown(op_s.to_string());
            }
            Expr::Unknown(String::new())
        }
        _ => Expr::Unknown(String::new()),
    }
}

pub struct EvalRunCtx {
    pub seat: usize,
    pub signal_owner: Option<usize>,
    pub budget: usize,
    pub nodes_used: usize,
    pub actions_left: i64,
    pub hall_actions: i64,
    pub vars: HashMap<String, Val>,
    pub this_seat: Option<usize>,
    pub use_live_signals: bool,
}

impl EvalRunCtx {
    pub fn new(seat: usize, budget: usize, actions_left: i64, hall_actions: i64) -> Self {
        Self {
            seat,
            signal_owner: None,
            budget,
            nodes_used: 0,
            actions_left,
            hall_actions,
            vars: HashMap::new(),
            this_seat: None,
            use_live_signals: false,
        }
    }

    #[inline(always)]
    pub fn charge_one(&mut self) -> Result<(), VmError> {
        if self.nodes_used >= self.budget {
            return Err(VmError::BudgetExceeded(format!(
                "exceeded evaluation budget of {} nodes",
                self.budget
            )));
        }
        self.nodes_used += 1;
        Ok(())
    }
}

#[inline(always)]
fn check_bound(v: i128, op: &str) -> Result<i64, VmError> {
    if v < -(R::INT_BOUND as i128) || v > (R::INT_BOUND as i128) {
        return Err(VmError::EvalError(format!("{op}: integer {v} exceeds bound")));
    }
    Ok(v as i64)
}

#[inline(always)]
fn c_int(v: &Val, op: &str) -> Result<i64, VmError> {
    match v {
        Val::Int(n) => Ok(*n),
        _ => Err(VmError::EvalError(format!("{op}: expected integer"))),
    }
}

#[inline(always)]
fn c_bool(v: &Val, op: &str) -> Result<bool, VmError> {
    match v {
        Val::Bool(b) => Ok(*b),
        _ => Err(VmError::EvalError(format!("{op}: expected boolean"))),
    }
}

#[inline(always)]
fn c_str<'a>(v: &'a Val, op: &str) -> Result<&'a str, VmError> {
    match v {
        Val::Str(s) => Ok(s.as_str()),
        _ => Err(VmError::EvalError(format!("{op}: expected string"))),
    }
}

/// Evaluate a pre-compiled `Expr` against `SimState` (recursive, bounded by `MAX_PROGRAM_DEPTH = 200`).
pub fn eval_expr(expr: &Expr, st: &SimState, ctx: &mut EvalRunCtx) -> Result<Val, VmError> {
    ctx.charge_one()?;
    match expr {
        Expr::Lit(v) => Ok(v.clone()),
        Expr::Unknown(s) => Err(VmError::EvalError(format!("unknown operator {s:?}"))),
        Expr::Call(op, args) => match *op {
            Op::And => {
                let mut had_missing = false;
                for a in args {
                    match eval_expr(a, st, ctx)? {
                        Val::Missing => had_missing = true,
                        Val::Bool(false) => return Ok(Val::Bool(false)),
                        Val::Bool(true) => {}
                        _ => return Err(VmError::EvalError("and: expected boolean".into())),
                    }
                }
                Ok(if had_missing { Val::Missing } else { Val::Bool(true) })
            }
            Op::Or => {
                let mut had_missing = false;
                for a in args {
                    match eval_expr(a, st, ctx)? {
                        Val::Missing => had_missing = true,
                        Val::Bool(true) => return Ok(Val::Bool(true)),
                        Val::Bool(false) => {}
                        _ => return Err(VmError::EvalError("or: expected boolean".into())),
                    }
                }
                Ok(if had_missing { Val::Missing } else { Val::Bool(false) })
            }
            Op::If => {
                match eval_expr(&args[0], st, ctx)? {
                    Val::Missing => Ok(Val::Missing),
                    Val::Bool(true) => eval_expr(&args[1], st, ctx),
                    Val::Bool(false) => eval_expr(&args[2], st, ctx),
                    _ => Err(VmError::EvalError("if: expected boolean".into())),
                }
            }
            Op::Default => {
                let v = eval_expr(&args[0], st, ctx)?;
                match v {
                    Val::Null | Val::Missing => eval_expr(&args[1], st, ctx),
                    other => Ok(other),
                }
            }
            Op::FirstSeat => {
                let saved = ctx.this_seat;
                for si in 0..st.seats.len() {
                    ctx.this_seat = Some(si);
                    match eval_expr(&args[0], st, ctx) {
                        Ok(Val::Bool(true)) => {
                            ctx.this_seat = saved;
                            return Ok(Val::Str(st.seats[si].name.clone()));
                        }
                        Ok(Val::Bool(false)) | Ok(Val::Missing) => {}
                        Ok(_) => {
                            ctx.this_seat = saved;
                            return Err(VmError::EvalError("first_seat: expected boolean".into()));
                        }
                        Err(e) => {
                            ctx.this_seat = saved;
                            return Err(e);
                        }
                    }
                }
                ctx.this_seat = saved;
                Ok(Val::Null)
            }
            Op::CountSeats => {
                let saved = ctx.this_seat;
                let mut cnt = 0i64;
                for si in 0..st.seats.len() {
                    ctx.this_seat = Some(si);
                    match eval_expr(&args[0], st, ctx) {
                        Ok(Val::Bool(true)) => cnt += 1,
                        Ok(Val::Bool(false)) | Ok(Val::Missing) => {}
                        Ok(_) => {
                            ctx.this_seat = saved;
                            return Err(VmError::EvalError("count_seats: expected boolean".into()));
                        }
                        Err(e) => {
                            ctx.this_seat = saved;
                            return Err(e);
                        }
                    }
                }
                ctx.this_seat = saved;
                Ok(Val::Int(cnt))
            }
            _ => match args.len() {
                0 => eval_eager(*op, &[], st, ctx),
                1 => {
                    let a0 = eval_expr(&args[0], st, ctx)?;
                    eval_eager(*op, &[a0], st, ctx)
                }
                2 => {
                    let a0 = eval_expr(&args[0], st, ctx)?;
                    let a1 = eval_expr(&args[1], st, ctx)?;
                    eval_eager(*op, &[a0, a1], st, ctx)
                }
                3 => {
                    let a0 = eval_expr(&args[0], st, ctx)?;
                    let a1 = eval_expr(&args[1], st, ctx)?;
                    let a2 = eval_expr(&args[2], st, ctx)?;
                    eval_eager(*op, &[a0, a1, a2], st, ctx)
                }
                4 => {
                    let a0 = eval_expr(&args[0], st, ctx)?;
                    let a1 = eval_expr(&args[1], st, ctx)?;
                    let a2 = eval_expr(&args[2], st, ctx)?;
                    let a3 = eval_expr(&args[3], st, ctx)?;
                    eval_eager(*op, &[a0, a1, a2, a3], st, ctx)
                }
                _ => {
                    let mut av: Vec<Val> = Vec::with_capacity(args.len());
                    for a in args {
                        av.push(eval_expr(a, st, ctx)?);
                    }
                    eval_eager(*op, &av, st, ctx)
                }
            },
        },
    }
}

fn eval_eager(op: Op, args: &[Val], st: &SimState, ctx: &mut EvalRunCtx) -> Result<Val, VmError> {
    let seat = ctx.seat;
    let s = &st.seats[seat];

    if op == Op::Exists {
        return Ok(Val::Bool(!matches!(args[0], Val::Null | Val::Missing)));
    }
    if op == Op::Var {
        let name = c_str(&args[0], "var")?;
        return ctx
            .vars
            .get(name)
            .cloned()
            .ok_or_else(|| VmError::EvalError(format!("var: unknown {name:?}")));
    }
    if op == Op::SigExists {
        if args.iter().any(|a| matches!(a, Val::Missing)) {
            return Ok(Val::Bool(false));
        }
        return Ok(Val::Bool(read_signal_val(st, ctx, args, Op::SigExists) == Val::Bool(true)));
    }
    if args.iter().any(|a| matches!(a, Val::Missing)) {
        return Ok(if op == Op::Rose { Val::Bool(false) } else { Val::Missing });
    }

    match op {
        Op::Not => Ok(Val::Bool(!c_bool(&args[0], "not")?)),
        Op::Eq => Ok(Val::Bool(args[0] == args[1])),
        Op::Ne => Ok(Val::Bool(args[0] != args[1])),
        Op::Lt => Ok(Val::Bool(c_int(&args[0], "<")? < c_int(&args[1], "<")?)),
        Op::Le => Ok(Val::Bool(c_int(&args[0], "<=")? <= c_int(&args[1], "<=")?)),
        Op::Gt => Ok(Val::Bool(c_int(&args[0], ">")? > c_int(&args[1], ">")?)),
        Op::Ge => Ok(Val::Bool(c_int(&args[0], ">=")? >= c_int(&args[1], ">=")?)),
        Op::Add => {
            let mut acc: i128 = 0;
            for a in args {
                acc += c_int(a, "+")? as i128;
                check_bound(acc, "+")?;
            }
            Ok(Val::Int(acc as i64))
        }
        Op::Sub => {
            if args.len() == 1 {
                Ok(Val::Int(check_bound(-(c_int(&args[0], "-")? as i128), "-")?))
            } else {
                let d = (c_int(&args[0], "-")? as i128) - (c_int(&args[1], "-")? as i128);
                Ok(Val::Int(check_bound(d, "-")?))
            }
        }
        Op::Mul => {
            let mut acc: i128 = 1;
            for a in args {
                acc *= c_int(a, "*")? as i128;
                check_bound(acc, "*")?;
            }
            Ok(Val::Int(acc as i64))
        }
        Op::FloorDiv => {
            let a = c_int(&args[0], "//")?;
            let b = c_int(&args[1], "//")?;
            if b == 0 {
                return Err(VmError::EvalError("//: division by zero".into()));
            }
            Ok(Val::Int(check_bound(div_floor(a, b) as i128, "//")?))
        }
        Op::Mod => {
            let a = c_int(&args[0], "%")?;
            let b = c_int(&args[1], "%")?;
            if b == 0 {
                return Err(VmError::EvalError("%: modulo by zero".into()));
            }
            Ok(Val::Int(check_bound(rem_floor(a, b) as i128, "%")?))
        }
        Op::Min => {
            let mut m = c_int(&args[0], "min")?;
            for a in &args[1..] {
                m = m.min(c_int(a, "min")?);
            }
            Ok(Val::Int(m))
        }
        Op::Max => {
            let mut m = c_int(&args[0], "max")?;
            for a in &args[1..] {
                m = m.max(c_int(a, "max")?);
            }
            Ok(Val::Int(m))
        }
        Op::Abs => Ok(Val::Int(check_bound((c_int(&args[0], "abs")? as i128).abs(), "abs")?)),
        Op::Clamp => {
            let x = c_int(&args[0], "clamp")?;
            let lo = c_int(&args[1], "clamp")?;
            let hi = c_int(&args[2], "clamp")?;
            if lo > hi {
                return Err(VmError::EvalError("clamp: lo > hi".into()));
            }
            Ok(Val::Int(x.max(lo).min(hi)))
        }
        Op::Day => Ok(Val::Int(st.day)),
        Op::Days => Ok(Val::Int(st.days)),
        Op::DaysLeft => Ok(Val::Int(st.days - st.day)),
        Op::Me => Ok(Val::Str(s.name.clone())),
        Op::SeatCount => Ok(Val::Int(st.seats.len() as i64)),
        Op::ThisSeat => ctx
            .this_seat
            .map(|si| Val::Str(st.seats[si].name.clone()))
            .ok_or_else(|| VmError::EvalError("this_seat outside loop".into())),
        Op::Stock => {
            let g = Good::from_str(c_str(&args[0], "stock")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("stock: unknown good".into()))?;
            Ok(Val::Int(if g == Good::Coin { s.coin } else { s.stock[g as usize] }))
        }
        Op::Coin => Ok(Val::Int(s.coin - s.debt)),
        Op::Cash => Ok(Val::Int(s.coin)),
        Op::Debt => Ok(Val::Int(s.debt)),
        Op::Workers => Ok(Val::Int(s.workers)),
        Op::FreeWorkers => Ok(Val::Int((s.workers - st.seat_slots[seat]).max(0))),
        Op::ActionsLeft => Ok(Val::Int(ctx.actions_left)),
        Op::HallActions => Ok(Val::Int(ctx.hall_actions)),
        Op::Compute => Ok(Val::Int(s.auto.balance + s.auto.bonus)),
        Op::HouseNeed => {
            let g = Good::from_str(c_str(&args[0], "house_need")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("house_need: unknown good".into()))?;
            Ok(Val::Int(st.house_need_of(seat, g)))
        }
        Op::Reserve => {
            let g = Good::from_str(c_str(&args[0], "reserve")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("reserve: unknown good".into()))?;
            let r = s.auto.machine.as_ref().map(|m| m.reserves[g as usize]).unwrap_or(0);
            Ok(Val::Int(r))
        }
        Op::Count => {
            let bt = BType::from_str(c_str(&args[0], "count")?, st.switches.guild_halls, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("count: unknown building type".into()))?;
            if args.len() == 1 {
                Ok(Val::Int(st.count_built[seat][bt as usize]))
            } else {
                let lvl = c_int(&args[1], "count")?;
                if (0..=4).contains(&lvl) {
                    Ok(Val::Int(st.count_stl[seat][bt as usize][lvl as usize]))
                } else {
                    Ok(Val::Int(0))
                }
            }
        }
        Op::CountGe => {
            let bt = BType::from_str(c_str(&args[0], "count_ge")?, st.switches.guild_halls, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("count_ge: unknown building type".into()))?;
            let lvl = c_int(&args[1], "count_ge")?;
            Ok(Val::Int(st.count_ge(seat, bt, lvl)))
        }
        Op::Pending => {
            let bt = BType::from_str(c_str(&args[0], "pending")?, st.switches.guild_halls, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("pending: unknown building type".into()))?;
            Ok(Val::Int(st.count_pending_total[seat][bt as usize]))
        }
        Op::BuildingSlots => Ok(Val::Int(st.seat_slots[seat])),
        Op::CanAfford => {
            let bt = BType::from_str(c_str(&args[0], "can_afford")?, st.switches.guild_halls, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("can_afford: unknown building type".into()))?;
            let lvl = if args.len() == 2 { c_int(&args[1], "can_afford")? } else { 1 };
            let top = bt.max_level(st.switches.castle) as i64;
            if lvl < 1 || lvl > top {
                return Ok(Val::Bool(false));
            }
            let reserves = s.auto.machine.as_ref().map(|m| &m.reserves);
            for &(g, q) in bt.cost(lvl as u8) {
                let held = if g == Good::Coin { s.coin } else { s.stock[g as usize] };
                let res = reserves.map(|r| r[g as usize]).unwrap_or(0);
                if held - res < q {
                    return Ok(Val::Bool(false));
                }
            }
            Ok(Val::Bool(true))
        }
        Op::Settlement => {
            let g = Good::from_str(c_str(&args[0], "settlement")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("settlement: unknown good".into()))?;
            let tot: i64 = if g == Good::Coin {
                st.seats.iter().map(|x| x.coin - x.debt).sum()
            } else {
                st.seats.iter().map(|x| x.stock[g as usize]).sum()
            };
            Ok(Val::Int(tot))
        }
        Op::Shortage => Ok(Val::Int(st.shortage_total())),
        Op::Wealth => Ok(Val::Int(st.wealth())),
        Op::Score => Ok(Val::Int(st.score())),
        Op::CastleLevel => Ok(Val::Int(st.castle.as_ref().map(|c| c.level).unwrap_or(0))),
        Op::CastleNeeds => {
            let g = Good::from_str(c_str(&args[0], "castle_needs")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("castle_needs: unknown good".into()))?;
            let Some(ref c) = st.castle else { return Ok(Val::Int(0)); };
            let max_lvl = if st.switches.castle { 3 } else if st.switches.guild_halls { 1 } else { 0 };
            if c.level >= max_lvl {
                return Ok(Val::Int(0));
            }
            let bill = *c.bill.get(&g).unwrap_or(&0);
            let deliv = *c.delivered.get(&g).unwrap_or(&0);
            Ok(Val::Int((bill - deliv).max(0)))
        }
        Op::Monument => {
            if !st.switches.castle {
                return Err(VmError::EvalError("monument: castle off".into()));
            }
            let k = c_str(&args[0], "monument")?.trim().to_lowercase();
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError("monument: unknown".into()));
            }
            Ok(Val::Bool(st.has_monument(&k)))
        }
        Op::MonumentCount => {
            if !st.switches.castle {
                return Err(VmError::EvalError("monument_count: castle off".into()));
            }
            let k = c_str(&args[0], "monument_count")?.trim().to_lowercase();
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError("monument_count: unknown".into()));
            }
            Ok(Val::Int(st.monument_count(&k)))
        }
        Op::ProjectNeeds => {
            if !st.switches.castle {
                return Err(VmError::EvalError("project_needs: castle off".into()));
            }
            let k = c_str(&args[0], "project_needs")?.trim().to_lowercase();
            let g = Good::from_str(c_str(&args[1], "project_needs")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("project_needs: bad good".into()))?;
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError("project_needs: bad monument".into()));
            }
            let Some(ref mons) = st.monuments else { return Ok(Val::Int(0)); };
            let Some((req_clvl, _, _, repeatable)) = R::monument_spec(&k) else {
                return Ok(Val::Int(0));
            };
            let clvl = st.castle.as_ref().map(|c| c.level).unwrap_or(0);
            if clvl < req_clvl {
                return Ok(Val::Int(0));
            }
            let built_n = st.monument_count(&k);
            if !repeatable && built_n >= 1 {
                return Ok(Val::Int(0));
            }
            if let Some(proj) = mons.projects.get(&k) {
                let b = *proj.bill.get(&g).unwrap_or(&0);
                let d = *proj.delivered.get(&g).unwrap_or(&0);
                return Ok(Val::Int((b - d).max(0)));
            }
            Ok(Val::Int(R::monument_bill_good(&k, st.seats.len() as i64, built_n, g.as_str())))
        }
        Op::ProjectContributors => {
            let k = c_str(&args[0], "project_contributors")?.trim().to_lowercase();
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError("project_contributors: unknown".into()));
            }
            let n = st
                .monuments
                .as_ref()
                .and_then(|m| m.projects.get(&k))
                .map(|p| p.escrow.len() as i64)
                .unwrap_or(0);
            Ok(Val::Int(n))
        }
        Op::ProjectContributed => {
            let (who, k_raw) = if args.len() == 1 {
                (Some(seat), c_str(&args[0], "project_contributed")?)
            } else {
                let w = match &args[0] {
                    Val::Null => None,
                    Val::Str(x) => st.resolve_seat(x),
                    _ => return Err(VmError::EvalError("project_contributed: bad seat".into())),
                };
                (w, c_str(&args[1], "project_contributed")?)
            };
            let k = k_raw.trim().to_lowercase();
            if !R::is_valid_monument(&k) {
                return Err(VmError::EvalError("project_contributed: unknown".into()));
            }
            let Some(w) = who else { return Ok(Val::Bool(false)); };
            let ok = st
                .monuments
                .as_ref()
                .and_then(|m| m.projects.get(&k))
                .map(|p| p.escrow.contains_key(&w))
                .unwrap_or(false);
            Ok(Val::Bool(ok))
        }
        Op::Listing => {
            let g = Good::from_str(c_str(&args[1], "listing")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("listing: bad good".into()))?;
            let who = match &args[0] {
                Val::Null => return Ok(Val::Int(0)),
                Val::Str(x) => match st.resolve_seat(x) {
                    Some(o) => o,
                    None => return Ok(Val::Int(0)),
                },
                _ => return Err(VmError::EvalError("listing: bad seat".into())),
            };
            Ok(Val::Int(st.listing_available(who, g)))
        }
        Op::BestListing => {
            let g = Good::from_str(c_str(&args[0], "best_listing")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("best_listing: bad good".into()))?;
            let mut best: Option<(i64, usize)> = None;
            for oi in 0..st.seats.len() {
                if oi == seat {
                    continue;
                }
                let av = st.listing_available(oi, g);
                if av > 0 && best.map(|(b, _)| av > b).unwrap_or(true) {
                    best = Some((av, oi));
                }
            }
            Ok(best.map(|(_, oi)| Val::Str(st.seats[oi].name.clone())).unwrap_or(Val::Null))
        }
        Op::ListingAvail => {
            let g = Good::from_str(c_str(&args[0], "listing_avail")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("listing_avail: bad good".into()))?;
            let tot: i64 = (0..st.seats.len())
                .filter(|&oi| oi != seat)
                .map(|oi| st.listing_available(oi, g))
                .sum();
            Ok(Val::Int(tot))
        }
        Op::FirstOrder => {
            let g = Good::from_str(c_str(&args[0], "first_order")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("first_order: bad good".into()))?;
            let mut best: Option<(i64, u32, String)> = None;
            for &onum in &st.open_orders {
                let o = &st.orders[&onum];
                if o.status != "open" || o.opened >= st.day || st.day > o.deadline {
                    continue;
                }
                let need = *o.basket.get(&g).unwrap_or(&0) - *o.delivered.get(&g).unwrap_or(&0);
                if need > 0 {
                    let key = (o.deadline, o.onum);
                    if best.as_ref().map(|b| key < (b.0, b.1)).unwrap_or(true) {
                        best = Some((o.deadline, o.onum, o.id.clone()));
                    }
                }
            }
            Ok(best.map(|(_, _, id)| Val::Str(id)).unwrap_or(Val::Null))
        }
        Op::OrderNeeds => {
            if args.len() == 1 {
                let g = Good::from_str(c_str(&args[0], "order_needs")?, st.switches.castle)
                    .ok_or_else(|| VmError::EvalError("order_needs: bad good".into()))?;
                let mut tot = 0i64;
                for &onum in &st.open_orders {
                    let o = &st.orders[&onum];
                    if o.status != "open" || o.opened >= st.day || st.day > o.deadline {
                        continue;
                    }
                    tot += (*o.basket.get(&g).unwrap_or(&0) - *o.delivered.get(&g).unwrap_or(&0)).max(0);
                }
                Ok(Val::Int(tot))
            } else {
                let g = Good::from_str(c_str(&args[1], "order_needs")?, st.switches.castle)
                    .ok_or_else(|| VmError::EvalError("order_needs: bad good".into()))?;
                let oid = match &args[0] {
                    Val::Null => return Ok(Val::Int(0)),
                    Val::Str(x) => x.as_str(),
                    _ => return Err(VmError::EvalError("order_needs: bad oid".into())),
                };
                let onum = crate::act2_state::parse_id_num(oid);
                let Some(o) = st.orders.get(&onum) else { return Ok(Val::Int(0)); };
                if o.id != oid || o.status != "open" || o.opened >= st.day || st.day > o.deadline {
                    return Ok(Val::Int(0));
                }
                Ok(Val::Int((*o.basket.get(&g).unwrap_or(&0) - *o.delivered.get(&g).unwrap_or(&0)).max(0)))
            }
        }
        Op::OrderDeadline => {
            let oid = match &args[0] {
                Val::Null => return Ok(Val::Int(0)),
                Val::Str(x) => x.as_str(),
                _ => return Err(VmError::EvalError("order_deadline: bad oid".into())),
            };
            let onum = crate::act2_state::parse_id_num(oid);
            let Some(o) = st.orders.get(&onum) else { return Ok(Val::Int(0)); };
            if o.id != oid || o.status != "open" {
                return Ok(Val::Int(0));
            }
            Ok(Val::Int(o.deadline))
        }
        Op::TraderOpen => eval_trader_op(op, args, st),
        Op::BestTrader => eval_trader_op(op, args, st),
        Op::TraderPrice => eval_trader_op(op, args, st),
        Op::TraderAvail => eval_trader_op(op, args, st),
        Op::TraderAnnounced => eval_trader_op(op, args, st),
        Op::TraderOpensIn => eval_trader_op(op, args, st),
        Op::Flag => {
            let fname = c_str(&args[1], "flag")?;
            if !R::is_valid_flag(fname, st.switches.castle) {
                return Err(VmError::EvalError("flag: unknown".into()));
            }
            let who = match &args[0] {
                Val::Null => return Ok(Val::Bool(false)),
                Val::Str(x) => match st.resolve_seat(x) {
                    Some(o) => o,
                    None => return Ok(Val::Bool(false)),
                },
                _ => return Err(VmError::EvalError("flag: bad seat".into())),
            };
            let raised = st.seats[who].auto.flags.get(fname).map(|f| f.raised).unwrap_or(false);
            Ok(Val::Bool(raised))
        }
        Op::Sig | Op::Prev | Op::Rose => Ok(read_signal_val(st, ctx, args, op)),
        Op::HasRequest | Op::RequestQty | Op::RequestFrom | Op::Inbox | Op::InboxFrom => {
            eval_inbox(op, args, st, seat)
        }
        Op::Refused | Op::RefusedAll => eval_refused(op, args, st, seat),
        _ => Err(VmError::EvalError(format!("unhandled op {op:?}"))),
    }
}

fn eval_trader_op(op: Op, args: &[Val], st: &SimState) -> Result<Val, VmError> {
    match op {
        Op::TraderOpen => {
            if args.is_empty() {
                for &vnum in &st.today_open_traders {
                    let t = &st.traders[&vnum];
                    if t.price.keys().any(|&g| st.trader_available(t, g) > 0) {
                        return Ok(Val::Bool(true));
                    }
                }
                for (vid, g) in [("tavern", Good::Wine), ("pilgrims", Good::Bread), ("pilgrims", Good::Wine)] {
                    if st.standing_trader_avail(vid, g).map(|(_, a)| a > 0).unwrap_or(false) {
                        return Ok(Val::Bool(true));
                    }
                }
                Ok(Val::Bool(false))
            } else {
                let g = Good::from_str(c_str(&args[0], "trader_open")?, st.switches.castle)
                    .ok_or_else(|| VmError::EvalError("trader_open: bad good".into()))?;
                for &vnum in &st.today_open_traders {
                    let t = &st.traders[&vnum];
                    if t.price.contains_key(&g) && st.trader_available(t, g) > 0 {
                        return Ok(Val::Bool(true));
                    }
                }
                for vid in ["tavern", "pilgrims"] {
                    if st.standing_trader_avail(vid, g).map(|(_, a)| a > 0).unwrap_or(false) {
                        return Ok(Val::Bool(true));
                    }
                }
                Ok(Val::Bool(false))
            }
        }
        Op::BestTrader => {
            let g = Good::from_str(c_str(&args[0], "best_trader")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("best_trader: bad good".into()))?;
            let mut best: Option<((i64, i64, u32, String), String)> = None;
            for &vnum in &st.today_open_traders {
                let t = &st.traders[&vnum];
                if let Some(&p) = t.price.get(&g) {
                    if st.trader_available(t, g) > 0 {
                        let key = (-p, t.close, t.vnum, t.id.clone());
                        if best.as_ref().map(|(bk, _)| key < *bk).unwrap_or(true) {
                            best = Some((key, t.id.clone()));
                        }
                    }
                }
            }
            for vid in ["tavern", "pilgrims"] {
                if let Some((p, av)) = st.standing_trader_avail(vid, g) {
                    if av > 0 {
                        let key = (-p, st.day, 0u32, vid.to_string());
                        if best.as_ref().map(|(bk, _)| key < *bk).unwrap_or(true) {
                            best = Some((key, vid.to_string()));
                        }
                    }
                }
            }
            Ok(best.map(|(_, id)| Val::Str(id)).unwrap_or(Val::Null))
        }
        Op::TraderPrice => {
            if args.len() == 1 {
                let g = Good::from_str(c_str(&args[0], "trader_price")?, st.switches.castle)
                    .ok_or_else(|| VmError::EvalError("trader_price: bad good".into()))?;
                let mut best = 0i64;
                for &vnum in &st.today_open_traders {
                    let t = &st.traders[&vnum];
                    if let Some(&p) = t.price.get(&g) {
                        if st.trader_available(t, g) > 0 && p > best {
                            best = p;
                        }
                    }
                }
                for vid in ["tavern", "pilgrims"] {
                    if let Some((p, av)) = st.standing_trader_avail(vid, g) {
                        if av > 0 && p > best {
                            best = p;
                        }
                    }
                }
                Ok(Val::Int(best))
            } else {
                let g = Good::from_str(c_str(&args[1], "trader_price")?, st.switches.castle)
                    .ok_or_else(|| VmError::EvalError("trader_price: bad good".into()))?;
                let vid = match &args[0] {
                    Val::Null => return Ok(Val::Int(0)),
                    Val::Str(x) => x.as_str(),
                    _ => return Err(VmError::EvalError("trader_price: bad vid".into())),
                };
                if let Some((p, _)) = st.standing_trader_avail(vid, g) {
                    return Ok(Val::Int(p));
                }
                for &vnum in &st.today_visible_traders {
                    let t = &st.traders[&vnum];
                    if t.id == vid {
                        return Ok(Val::Int(*t.price.get(&g).unwrap_or(&0)));
                    }
                }
                Ok(Val::Int(0))
            }
        }
        Op::TraderAvail => {
            if args.len() == 1 {
                let g = Good::from_str(c_str(&args[0], "trader_avail")?, st.switches.castle)
                    .ok_or_else(|| VmError::EvalError("trader_avail: bad good".into()))?;
                let mut sum: i64 = st
                    .today_open_traders
                    .iter()
                    .map(|vnum| st.trader_available(&st.traders[vnum], g))
                    .sum();
                for vid in ["tavern", "pilgrims"] {
                    if let Some((_, av)) = st.standing_trader_avail(vid, g) {
                        sum += av;
                    }
                }
                Ok(Val::Int(sum))
            } else {
                let g = Good::from_str(c_str(&args[1], "trader_avail")?, st.switches.castle)
                    .ok_or_else(|| VmError::EvalError("trader_avail: bad good".into()))?;
                let vid = match &args[0] {
                    Val::Null => return Ok(Val::Int(0)),
                    Val::Str(x) => x.as_str(),
                    _ => return Err(VmError::EvalError("trader_avail: bad vid".into())),
                };
                if let Some((_, av)) = st.standing_trader_avail(vid, g) {
                    return Ok(Val::Int(av));
                }
                for &vnum in &st.today_open_traders {
                    let t = &st.traders[&vnum];
                    if t.id == vid {
                        return Ok(Val::Int(st.trader_available(t, g)));
                    }
                }
                Ok(Val::Int(0))
            }
        }
        Op::TraderAnnounced => {
            let g = Good::from_str(c_str(&args[0], "trader_announced")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("trader_announced: bad good".into()))?;
            for &vnum in &st.today_announced_traders {
                if st.traders[&vnum].price.contains_key(&g) {
                    return Ok(Val::Bool(true));
                }
            }
            Ok(Val::Bool(false))
        }
        Op::TraderOpensIn => {
            let g = Good::from_str(c_str(&args[0], "trader_opens_in")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("trader_opens_in: bad good".into()))?;
            for &vnum in &st.today_open_traders {
                let t = &st.traders[&vnum];
                if t.price.contains_key(&g) && st.trader_available(t, g) > 0 {
                    return Ok(Val::Int(0));
                }
            }
            for vid in ["tavern", "pilgrims"] {
                if st.standing_trader_avail(vid, g).map(|(_, av)| av > 0).unwrap_or(false) {
                    return Ok(Val::Int(0));
                }
            }
            let mut min_w: Option<i64> = None;
            for &vnum in &st.today_announced_traders {
                let t = &st.traders[&vnum];
                if t.price.contains_key(&g) {
                    let w = t.open - st.day;
                    min_w = Some(min_w.map(|m| m.min(w)).unwrap_or(w));
                }
            }
            Ok(Val::Int(min_w.unwrap_or(-1)))
        }
        _ => unreachable!(),
    }
}

fn read_signal_val(st: &SimState, ctx: &EvalRunCtx, args: &[Val], op: Op) -> Val {
    let default_ret = if matches!(op, Op::Rose | Op::SigExists) { Val::Bool(false) } else { Val::Missing };
    let (owner_idx, sname) = if args.len() == 1 {
        let Val::Str(ref s) = args[0] else { return default_ret; };
        if let Some((o, n)) = s.split_once('/') {
            let Some(oi) = st.resolve_seat(o) else { return default_ret; };
            (oi, n)
        } else {
            (ctx.signal_owner.unwrap_or(ctx.seat), s.as_str())
        }
    } else {
        let Val::Str(ref o) = args[0] else { return default_ret; };
        let Val::Str(ref n) = args[1] else { return default_ret; };
        let Some(oi) = st.resolve_seat(o) else { return default_ret; };
        (oi, n.as_str())
    };
    let Some(ref m) = st.seats[owner_idx].auto.machine else { return default_ret; };
    let sid = if m.signals.contains_key(sname) {
        sname
    } else if let Some(id) = m.sig_name_to_id.get(sname) {
        id.as_str()
    } else {
        return default_ret;
    };
    let sig = &m.signals[sid];
    match op {
        Op::SigExists => Val::Bool(!sig.import_broken && !sig.broken && sig.value.is_some()),
        Op::Rose => Val::Bool(sig.rose),
        Op::Prev => sig.prev_value.clone().unwrap_or(Val::Missing),
        Op::Sig => {
            if sig.import_broken || sig.broken {
                return Val::Missing;
            }
            if ctx.use_live_signals {
                sig.live_value.clone().or_else(|| sig.value.clone()).unwrap_or(Val::Missing)
            } else {
                sig.value.clone().unwrap_or(Val::Missing)
            }
        }
        _ => default_ret,
    }
}

fn eval_inbox(op: Op, args: &[Val], st: &SimState, seat: usize) -> Result<Val, VmError> {
    let (who_filter, tag, g) = match op {
        Op::HasRequest | Op::RequestQty => {
            let g = Good::from_str(c_str(&args[1], "req")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("req: bad good".into()))?;
            let wf = match &args[0] {
                Val::Null => return Ok(if op == Op::HasRequest { Val::Bool(false) } else { Val::Int(0) }),
                Val::Str(x) => {
                    if x.trim().eq_ignore_ascii_case("any") {
                        None
                    } else {
                        match st.resolve_seat(x) {
                            Some(o) => Some(o),
                            None => return Ok(if op == Op::HasRequest { Val::Bool(false) } else { Val::Int(0) }),
                        }
                    }
                }
                _ => return Err(VmError::EvalError("req: bad seat".into())),
            };
            (wf, "request", g)
        }
        Op::RequestFrom => {
            let g = Good::from_str(c_str(&args[0], "request_from")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("request_from: bad good".into()))?;
            (None, "request", g)
        }
        Op::Inbox => {
            let t = c_str(&args[0], "inbox")?;
            let g = Good::from_str(c_str(&args[1], "inbox")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("inbox: bad good".into()))?;
            if !R::TAGS.contains(&t) {
                return Err(VmError::EvalError("inbox: bad tag".into()));
            }
            (None, t, g)
        }
        Op::InboxFrom => {
            let t = c_str(&args[1], "inbox_from")?;
            let g = Good::from_str(c_str(&args[2], "inbox_from")?, st.switches.castle)
                .ok_or_else(|| VmError::EvalError("inbox_from: bad good".into()))?;
            if !R::TAGS.contains(&t) {
                return Err(VmError::EvalError("inbox_from: bad tag".into()));
            }
            let wf = match &args[0] {
                Val::Null => return Ok(Val::Int(0)),
                Val::Str(x) => {
                    if x.trim().eq_ignore_ascii_case("any") {
                        None
                    } else {
                        match st.resolve_seat(x) {
                            Some(o) => Some(o),
                            None => return Ok(Val::Int(0)),
                        }
                    }
                }
                _ => return Err(VmError::EvalError("inbox_from: bad seat".into())),
            };
            (wf, t, g)
        }
        _ => unreachable!(),
    };

    let unfilled_only = tag == "request";
    let mut matches: Vec<(u32, usize, i64)> = Vec::new();
    for &mnum in &st.tagged_messages {
        let m = &st.messages[&mnum];
        let Some((ref mk, mg, mn)) = m.tag else { continue; };
        if mk != tag || mg != g {
            continue;
        }
        if unfilled_only && m.filled {
            continue;
        }
        if tag == "request" && m.from == seat {
            continue;
        }
        if let Some(wf) = who_filter {
            if m.from != wf {
                continue;
            }
        }
        let Some(deliv) = m.delivery.get(&seat) else { continue; };
        if matches!(deliv.as_str(), "expired" | "not shown" | "game ended") {
            continue;
        }
        if m.broadcast {
            if m.due != st.day {
                continue;
            }
        } else if m.due > st.day {
            continue;
        }
        matches.push((m.mnum, m.from, mn));
    }
    matches.sort_unstable_by_key(|x| x.0);
    match op {
        Op::HasRequest => Ok(Val::Bool(!matches.is_empty())),
        Op::RequestQty => Ok(Val::Int(matches.first().map(|x| x.2).unwrap_or(0))),
        Op::RequestFrom => Ok(matches
            .first()
            .map(|x| Val::Str(st.seats[x.1].name.clone()))
            .unwrap_or(Val::Null)),
        Op::Inbox | Op::InboxFrom => Ok(Val::Int(matches.len() as i64)),
        _ => unreachable!(),
    }
}

fn eval_refused(op: Op, args: &[Val], st: &SimState, seat: usize) -> Result<Val, VmError> {
    let (pol_ref, n_days, why) = if op == Op::Refused {
        let pr = c_str(&args[0], "refused")?;
        let nd = c_int(&args[1], "refused")?;
        let w = if args.len() == 3 { Some(c_str(&args[2], "refused")?) } else { None };
        (Some(pr), nd, w)
    } else {
        let nd = c_int(&args[0], "refused_all")?;
        let w = if args.len() == 2 { Some(c_str(&args[1], "refused_all")?) } else { None };
        (None, nd, w)
    };
    if n_days < 1 {
        return Err(VmError::EvalError("refused: days must be >= 1".into()));
    }
    let Some(ref m) = st.seats[seat].auto.machine else { return Ok(Val::Int(0)); };
    let lo = st.day - n_days;
    let hi = st.day;
    let count_slice = |days: &[i64]| -> i64 {
        let p_hi = days.partition_point(|&d| d < hi);
        let p_lo = days.partition_point(|&d| d < lo);
        p_hi.saturating_sub(p_lo) as i64
    };
    if let Some(pr) = pol_ref {
        let pid = if m.policies.contains_key(pr) || m.refused.contains_key(pr) {
            pr
        } else if let Some(id) = m.pol_name_to_id.get(pr) {
            id.as_str()
        } else {
            return Err(VmError::EvalError(format!("refused: no policy {pr:?}")));
        };
        let slice = if let Some(w) = why {
            m.refused_by_reason
                .get(pid)
                .and_then(|cats| cats.get(w))
                .map(Vec::as_slice)
                .unwrap_or(&[])
        } else {
            m.refused.get(pid).map(Vec::as_slice).unwrap_or(&[])
        };
        Ok(Val::Int(count_slice(slice)))
    } else {
        let mut tot = 0i64;
        if let Some(w) = why {
            for cats in m.refused_by_reason.values() {
                if let Some(arr) = cats.get(w) {
                    tot += count_slice(arr);
                }
            }
        } else {
            for arr in m.refused.values() {
                tot += count_slice(arr);
            }
        }
        Ok(Val::Int(tot))
    }
}
