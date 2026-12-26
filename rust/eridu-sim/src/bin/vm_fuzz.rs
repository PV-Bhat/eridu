//! Differential fuzzing CLI for `eridu-sim` expression VM.
//! Reads `{ "state": ..., "cases": [{"seat": ..., "expr": ..., "actions_left": ..., "hall_actions": ..., "vars": ..., "reserves": ...}, ...] }`
//! from a JSON file and outputs per-case `{ "status": "ok"|"eval_error"|"budget", "value": ..., "nodes_used": ... }`.

use eridu_sim::vm::{evaluate, EvalCtx, StateView, Val, VmError};
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::time::Instant;

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage: vm_fuzz <input.json> [--repeat N]");
        std::process::exit(2);
    }
    let repeat: usize = args
        .windows(2)
        .find(|w| w[0] == "--repeat")
        .and_then(|w| w[1].parse().ok())
        .unwrap_or(1);

    let raw = fs::read_to_string(&args[1]).expect("read fuzz json");
    let doc: Value = serde_json::from_str(&raw).expect("parse fuzz json");
    let state = doc.get("state").cloned().expect("state field");
    let cases = doc.get("cases").and_then(Value::as_array).expect("cases array");

    let t_idx0 = Instant::now();
    let view = StateView::from_state(state);
    let idx_ms = t_idx0.elapsed().as_secs_f64() * 1000.0;

    let t_eval0 = Instant::now();
    let mut results = Vec::with_capacity(cases.len());
    for rep in 0..repeat {
        if rep == repeat - 1 {
            results.clear();
        }
        for c in cases {
            let seat = c.get("seat").and_then(Value::as_str).unwrap_or("");
            let expr = c.get("expr").unwrap_or(&Value::Null);
            let mut ctx = EvalCtx::new(&view, seat);
            if let Some(al) = c.get("actions_left").and_then(Value::as_i64) {
                ctx.actions_left = al;
            }
            if let Some(ha) = c.get("hall_actions").and_then(Value::as_i64) {
                ctx.hall_actions = ha;
            }
            if let Some(so) = c.get("signal_owner").and_then(Value::as_str) {
                ctx.signal_owner = Some(so.to_string());
            }
            if let Some(b) = c.get("budget").and_then(Value::as_u64) {
                ctx.budget = b as usize;
            }
            if let Some(res_obj) = c.get("reserves").and_then(Value::as_object) {
                for (k, v) in res_obj {
                    ctx.reserves.insert(k.clone(), v.as_i64().unwrap_or(0));
                }
            }
            if let Some(vars_obj) = c.get("vars").and_then(Value::as_object) {
                for (k, v) in vars_obj {
                    if let Ok(val) = Val::from_json_literal(v) {
                        ctx.vars.insert(k.clone(), val);
                    }
                }
            }
            let r = evaluate(expr, &mut ctx);
            if rep == repeat - 1 {
                let row = match r {
                    Ok(val) => json!({"status": "ok", "value": val.to_json(), "nodes_used": ctx.nodes_used}),
                    Err(VmError::BudgetExceeded(msg)) => json!({"status": "budget", "error": msg, "nodes_used": ctx.nodes_used}),
                    Err(VmError::EvalError(msg)) => json!({"status": "eval_error", "error": msg, "nodes_used": ctx.nodes_used}),
                };
                results.push(row);
            }
        }
    }
    let eval_ms = t_eval0.elapsed().as_secs_f64() * 1000.0;

    let out = json!({
        "index_ms": idx_ms,
        "eval_ms": eval_ms,
        "repeat": repeat,
        "count": results.len(),
        "results": results,
    });
    println!("{}", out);
}
