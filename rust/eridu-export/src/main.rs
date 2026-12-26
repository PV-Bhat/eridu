use eridu_export::{build_snapshot, write_snapshot_file};
use serde_json::Value;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::time::Instant;

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("Usage: eridu-export <state.json> <out.json[.gz]> [--gzip] [--runs N]");
        std::process::exit(2);
    }
    let in_path = PathBuf::from(&args[1]);
    let out_path = PathBuf::from(&args[2]);
    let gzip = args.iter().any(|a| a == "--gzip");
    let runs: usize = args
        .windows(2)
        .find(|w| w[0] == "--runs")
        .and_then(|w| w[1].parse().ok())
        .unwrap_or(1);

    let raw = fs::read_to_string(&in_path).expect("read state json");
    let state: Value = serde_json::from_str(&raw).expect("parse state json");

    let mut times_ms = Vec::with_capacity(runs);
    let mut last_bytes = 0usize;
    for _ in 0..runs {
        let t0 = Instant::now();
        let snap = build_snapshot(&state);
        last_bytes = write_snapshot_file(&snap, &out_path, gzip).expect("write snapshot");
        times_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
    }
    let out = serde_json::json!({
        "runs": runs,
        "bytes": last_bytes,
        "gzip": gzip,
        "times_ms": times_ms,
    });
    println!("{}", out);
}
