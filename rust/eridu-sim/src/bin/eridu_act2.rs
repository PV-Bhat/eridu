//! Native Rust Act II (Day 100 -> Day 400) simulator binary (`eridu_act2`).
//!
//! Input JSON file:
//!   {
//!     "state": <Day-100 state with extra_traders & days=to_days applied>,
//!     "to_days": 400,
//!     "day_orders": {"101": ["Agent-3", ...], ...},
//!     "keyframes": [125, 150, ...],
//!     "emit_final": false,
//!     "check_ceiling": true
//!   }
//!
//! Output JSON on stdout:
//!   {
//!     "engine_id": "rust-parity-v13",
//!     "series": {"100": ..., "101": ..., ...},
//!     "stopped_at_ceiling": false,
//!     "elapsed_ms": 1234.5,
//!     "load_ms": 50.2,
//!     "buildings_end": 297189,
//!     "keyframes": {"125": {...}, ...},
//!     "final_state": {...} (when emit_final=true)
//!   }

use eridu_sim::act2_sim::Act2Engine;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::env;
use std::fs;
use std::time::Instant;

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage: eridu_act2 <input.json> [--out <output.json>]");
        std::process::exit(2);
    }
    let out_path = args
        .windows(2)
        .find(|w| w[0] == "--out")
        .map(|w| w[1].clone());

    let t_load0 = Instant::now();
    let raw = fs::read_to_string(&args[1]).expect("read input json");
    let mut doc: Value = serde_json::from_str(&raw).expect("parse input json");
    let obj = doc.as_object_mut().expect("root object");

    let state_val = obj.remove("state").expect("state");
    let to_days = obj.get("to_days").and_then(Value::as_i64).unwrap_or(400);
    let emit_final = obj.get("emit_final").and_then(Value::as_bool).unwrap_or(false);
    let check_ceiling = obj.get("check_ceiling").and_then(Value::as_bool).unwrap_or(true);
    let keyframes: HashSet<i64> = obj
        .get("keyframes")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default();
    let day_orders_raw = obj
        .remove("day_orders")
        .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
        .unwrap_or_default();

    let mut eng = Act2Engine::from_json(state_val);
    let load_ms = t_load0.elapsed().as_secs_f64() * 1000.0;

    let t_sim0 = Instant::now();
    let mut series = Map::new();
    let mut prev_score = eng.st.score();
    series.insert(eng.st.day.to_string(), Value::from(prev_score));
    let mut flat = 0i32;
    let mut stopped_at_ceiling = false;
    let mut kf_out = Map::new();
    let mut kf_ms = 0.0f64;

    while eng.st.day < to_days {
        let next_day = eng.st.day + 1;
        let order: Vec<usize> = if let Some(arr) = day_orders_raw.get(&next_day.to_string()).and_then(Value::as_array) {
            arr.iter()
                .filter_map(|x| x.as_str().and_then(|s| eng.st.resolve_seat(s)))
                .collect()
        } else {
            (0..eng.st.seats.len()).collect()
        };
        eng.step_day(&order);
        let d = eng.st.day;
        let sc = eng.st.score();
        series.insert(d.to_string(), Value::from(sc));
        if keyframes.contains(&d) {
            let tk = Instant::now();
            kf_out.insert(d.to_string(), eng.st.to_json());
            kf_ms += tk.elapsed().as_secs_f64() * 1000.0;
        }
        if check_ceiling {
            if prev_score > 0 && (sc as f64) < (prev_score as f64) * 1.001 {
                flat += 1;
            } else {
                flat = 0;
            }
            if flat >= 10 {
                stopped_at_ceiling = true;
                break;
            }
        }
        prev_score = sc;
    }
    let sim_ms = t_sim0.elapsed().as_secs_f64() * 1000.0 - kf_ms;

    let alive_blds = eng.st.buildings.iter().filter(|b| b.alive).count();
    let mut res = Map::new();
    res.insert("engine_id".into(), Value::String("rust-parity-v13".into()));
    res.insert("series".into(), Value::Object(series));
    res.insert("stopped_at_ceiling".into(), Value::Bool(stopped_at_ceiling));
    res.insert("load_ms".into(), json!(load_ms));
    res.insert("elapsed_ms".into(), json!(sim_ms));
    res.insert("buildings_end".into(), Value::from(alive_blds));
    res.insert("profile_ms".into(), json!({
        "open": eng.prof_open_s * 1000.0,
        "settle": eng.prof_settle_s * 1000.0,
        "policies": eng.prof_policies_s * 1000.0,
        "production": eng.prof_prod_s * 1000.0,
        "consumption": eng.prof_cons_s * 1000.0,
        "close": eng.prof_close_s * 1000.0,
    }));
    if !kf_out.is_empty() {
        res.insert("keyframes".into(), Value::Object(kf_out));
    }
    if emit_final {
        res.insert("final_state".into(), eng.st.to_json());
    }
    let out_str = serde_json::to_string(&Value::Object(res)).expect("serialize output");
    if let Some(p) = out_path {
        fs::write(p, out_str).expect("write output json");
    } else {
        println!("{out_str}");
    }
}
