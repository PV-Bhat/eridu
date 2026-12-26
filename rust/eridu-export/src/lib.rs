//! Native Rust incremental live observer snapshot + gzip packer (Surface B, Arm B3).
//!
//! Reads a raw engine closed-day state JSON from a file path (or stdin), computes the exact
//! allowlisted `observer.snapshot(state)` projection (ledger, wealth, score, escrow, buildings
//! book_value, orders, messages, traders, castle, monuments, library, compute_surplus), and
//! writes either uncompressed JSON or gzipped JSON directly to disk.

use flate2::write::GzEncoder;
use flate2::Compression;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

fn price_of(good: &str) -> i64 {
    match good {
        "grain" | "flax" | "timber" | "clay" | "coin" => 1,
        "bread" | "cloth" | "bricks" | "furniture" => 3,
        "wine" => 6,
        _ => 0,
    }
}

fn book_value(b: &Value) -> i64 {
    let mut sum = 0i64;
    if let Some(paid) = b.get("paid").and_then(Value::as_object) {
        for (g, q) in paid {
            sum += q.as_i64().unwrap_or(0) * price_of(g);
        }
    }
    sum
}

/// Build the exact public snapshot matching `eridu/observer.py:snapshot(state)`.
pub fn build_snapshot(state: &Value) -> Value {
    let seats_arr = state
        .get("seats")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let seat_names: Vec<String> = seats_arr
        .iter()
        .filter_map(|v| v.as_str().map(str::to_string))
        .collect();

    // Single pass over buildings to accumulate per-seat building book value AND output buildings map.
    let mut bld_bv_by_seat: BTreeMap<String, i64> = BTreeMap::new();
    let mut out_buildings = Map::new();
    if let Some(blds) = state.get("buildings").and_then(Value::as_object) {
        for (bid, b) in blds {
            let bv = book_value(b);
            if let Some(owner) = b.get("owner").and_then(Value::as_str) {
                *bld_bv_by_seat.entry(owner.to_string()).or_insert(0) += bv;
            }
            let mut ob = Map::new();
            for k in ["id", "owner", "type", "level", "pending", "active", "staffed"] {
                if let Some(v) = b.get(k) {
                    ob.insert(k.to_string(), v.clone());
                }
            }
            ob.insert("book_value".to_string(), Value::from(bv));
            out_buildings.insert(bid.clone(), Value::Object(ob));
        }
    }

    // Single pass over orders/castle/monuments for escrow per seat.
    let mut escrow_by_seat: BTreeMap<String, BTreeMap<String, i64>> = BTreeMap::new();
    let mut add_escrow = |escrow_obj: &Map<String, Value>| {
        for (seat, goods_val) in escrow_obj {
            if let Some(goods) = goods_val.as_object() {
                let entry = escrow_by_seat.entry(seat.clone()).or_default();
                for (g, qv) in goods {
                    let q = qv.as_i64().unwrap_or(0);
                    *entry.entry(g.clone()).or_insert(0) += q;
                }
            }
        }
    };
    if let Some(orders) = state.get("orders").and_then(Value::as_object) {
        for o in orders.values() {
            if o.get("status").and_then(Value::as_str) == Some("open") {
                if let Some(esc) = o.get("escrow").and_then(Value::as_object) {
                    add_escrow(esc);
                }
            }
        }
    }
    if let Some(esc) = state
        .get("castle")
        .and_then(|c| c.get("escrow"))
        .and_then(Value::as_object)
    {
        add_escrow(esc);
    }
    if let Some(projs) = state
        .get("monuments")
        .and_then(|m| m.get("projects"))
        .and_then(Value::as_object)
    {
        for proj in projs.values() {
            if let Some(esc) = proj.get("escrow").and_then(Value::as_object) {
                add_escrow(esc);
            }
        }
    }

    let mut out_seats = Map::new();
    let mut total_wealth = 0i64;
    let mut compute_surplus = 0i64;
    let value_first = state
        .get("switches")
        .and_then(|s| s.get("value_first"))
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let seat_map = state.get("seat").and_then(Value::as_object);
    for seat in &seat_names {
        let s = match seat_map.and_then(|m| m.get(seat)) {
            Some(v) => v,
            None => continue,
        };
        let coin = s.get("coin").and_then(Value::as_i64).unwrap_or(0);
        let debt = s.get("debt").and_then(Value::as_i64).unwrap_or(0);
        let mut stock_val = 0i64;
        if let Some(st) = s.get("stock").and_then(Value::as_object) {
            for (g, qv) in st {
                stock_val += qv.as_i64().unwrap_or(0) * price_of(g);
            }
        }
        let esc_map = escrow_by_seat.get(seat);
        let mut esc_json = Map::new();
        let mut esc_val = 0i64;
        if let Some(em) = esc_map {
            for (g, &q) in em {
                esc_val += q * price_of(g);
                esc_json.insert(g.clone(), Value::from(q));
            }
        }
        let bld_val = *bld_bv_by_seat.get(seat).unwrap_or(&0);
        let seat_w = coin - debt + stock_val + esc_val + bld_val;
        total_wealth += seat_w;

        let mut ledger = Map::new();
        ledger.insert("coin".into(), Value::from(coin));
        ledger.insert("debt".into(), Value::from(debt));
        ledger.insert("stock".into(), Value::from(stock_val));
        ledger.insert("escrow".into(), Value::from(esc_val));
        ledger.insert("buildings".into(), Value::from(bld_val));

        let mut auto_out = Map::new();
        if let Some(a) = s.get("auto").and_then(Value::as_object) {
            if value_first {
                compute_surplus += a.get("balance").and_then(Value::as_i64).unwrap_or(0)
                    + a.get("bonus").and_then(Value::as_i64).unwrap_or(0);
            }
            for k in [
                "signals",
                "signals_v",
                "policies",
                "policies_v",
                "values",
                "rose",
                "sleep",
                "wake_policy",
                "awake",
                "balance",
                "bonus",
                "effort",
                "plan",
                "machine",
            ] {
                if let Some(v) = a.get(k) {
                    auto_out.insert(k.to_string(), v.clone());
                }
            }
            let mut flags_raised: Vec<String> = Vec::new();
            if let Some(flags) = a.get("flags").and_then(Value::as_object) {
                for (fname, fobj) in flags {
                    if fobj.get("raised").and_then(Value::as_bool).unwrap_or(false) {
                        flags_raised.push(fname.clone());
                    }
                }
            }
            flags_raised.sort();
            auto_out.insert(
                "flags".into(),
                Value::Array(flags_raised.into_iter().map(Value::String).collect()),
            );
        }

        let mut post_out = Map::new();
        if let Some(p) = s.get("post").and_then(Value::as_object) {
            post_out.insert("text".into(), p.get("text").cloned().unwrap_or(Value::String(String::new())));
            post_out.insert("version".into(), p.get("version").cloned().unwrap_or(Value::from(0)));
            let mut readers_out = Map::new();
            if let Some(rd) = p.get("readers").and_then(Value::as_object) {
                for (ver, arr) in rd {
                    let mut names: Vec<String> = arr
                        .as_array()
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
                        .unwrap_or_default();
                    names.sort();
                    readers_out.insert(ver.clone(), Value::Array(names.into_iter().map(Value::String).collect()));
                }
            }
            post_out.insert("readers".into(), Value::Object(readers_out));
        }

        let mut seat_out = Map::new();
        seat_out.insert("coin".into(), Value::from(coin));
        seat_out.insert("debt".into(), Value::from(debt));
        seat_out.insert("stock".into(), s.get("stock").cloned().unwrap_or(Value::Object(Map::new())));
        seat_out.insert("escrow".into(), Value::Object(esc_json));
        seat_out.insert("workers".into(), s.get("workers").cloned().unwrap_or(Value::from(0)));
        seat_out.insert("priority".into(), s.get("priority").cloned().unwrap_or(Value::Array(Vec::new())));
        seat_out.insert("listings".into(), s.get("listings").cloned().unwrap_or(Value::Object(Map::new())));
        seat_out.insert("subscribe".into(), s.get("subscribe").cloned().unwrap_or(Value::Array(Vec::new())));
        seat_out.insert("post".into(), Value::Object(post_out));
        seat_out.insert("ledger".into(), Value::Object(ledger));
        seat_out.insert("wealth".into(), Value::from(seat_w));
        seat_out.insert("auto".into(), Value::Object(auto_out));
        out_seats.insert(seat.clone(), Value::Object(seat_out));
    }

    if let Some(bv) = state
        .get("castle")
        .and_then(|c| c.get("book_value"))
        .and_then(Value::as_i64)
    {
        total_wealth += bv;
    }
    if let Some(built) = state
        .get("monuments")
        .and_then(|m| m.get("built"))
        .and_then(Value::as_array)
    {
        for m in built {
            total_wealth += m.get("book_value").and_then(Value::as_i64).unwrap_or(0);
        }
    }

    let start_wealth = state.get("start_wealth").and_then(Value::as_i64).unwrap_or(0);
    let sw = state.get("switches");
    let compute_cost = if sw.and_then(|s| s.get("thrift")).and_then(Value::as_bool).unwrap_or(false) {
        sw.and_then(|s| s.get("compute_price")).and_then(Value::as_i64).unwrap_or(0)
            * state.get("compute_charged").and_then(Value::as_i64).unwrap_or(0)
    } else {
        0
    };
    let score = total_wealth - start_wealth - compute_cost;

    let mut out_orders = Map::new();
    if let Some(orders) = state.get("orders").and_then(Value::as_object) {
        for (oid, o) in orders {
            let mut oo = Map::new();
            for k in ["id", "opened", "deadline", "basket", "delivered", "escrow", "status", "payout"] {
                if let Some(v) = o.get(k) {
                    oo.insert(k.to_string(), v.clone());
                }
            }
            out_orders.insert(oid.clone(), Value::Object(oo));
        }
    }

    let mut out_messages = Map::new();
    if let Some(msgs) = state.get("messages").and_then(Value::as_object) {
        for (mid, m) in msgs {
            let mut om = Map::new();
            for k in ["id", "from", "day", "text", "broadcast", "to", "due", "delivery", "policy", "tag", "group"] {
                if let Some(v) = m.get(k) {
                    om.insert(k.to_string(), v.clone());
                }
            }
            om.insert(
                "source".into(),
                m.get("source").cloned().unwrap_or_else(|| Value::String("manual".into())),
            );
            out_messages.insert(mid.clone(), Value::Object(om));
        }
    }

    let mut snap = Map::new();
    snap.insert("day".into(), state.get("day").cloned().unwrap_or(Value::from(0)));
    snap.insert("seats".into(), Value::Object(out_seats));
    snap.insert("buildings".into(), Value::Object(out_buildings));
    snap.insert("orders".into(), Value::Object(out_orders));
    snap.insert("messages".into(), Value::Object(out_messages));
    snap.insert("traders".into(), state.get("traders").cloned().unwrap_or(Value::Object(Map::new())));
    snap.insert("wealth".into(), Value::from(total_wealth));
    snap.insert("score".into(), Value::from(score));
    for opt_k in ["castle", "monuments", "library"] {
        if let Some(v) = state.get(opt_k) {
            snap.insert(opt_k.to_string(), v.clone());
        }
    }
    if value_first {
        snap.insert("compute_surplus".into(), Value::from(compute_surplus));
    }
    Value::Object(snap)
}

pub fn write_snapshot_file(snap: &Value, out_path: &Path, gzip: bool) -> std::io::Result<usize> {
    let bytes = serde_json::to_vec(snap)?;
    if gzip {
        let f = File::create(out_path)?;
        let mut enc = GzEncoder::new(BufWriter::new(f), Compression::fast());
        enc.write_all(&bytes)?;
        enc.finish()?;
    } else {
        let mut f = BufWriter::new(File::create(out_path)?);
        f.write_all(&bytes)?;
        f.flush()?;
    }
    Ok(bytes.len())
}
