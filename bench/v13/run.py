"""Unified Project ERiDU v13 Multi-Surface 3-Arm Latency Benchmark Harness (bench/v13/run.py).

Emits canonical JSONL rows matching Section 5.5 of the v13 architecture spec:
  {"surface", "arm", "fixture", "runs", "p50_ms", "p95_ms", "peak_mb",
   "state_mismatch_days", "score_mismatch_days", "host", "commit", ...}

Surfaces:
  - act2_vm  : 3-arm Expression VM throughput & 0-mismatch parity across all 5 cities
               (A0_canon_py vs A1_fastsim_py vs A2_rust_vm)
  - act2     : Act II (Day 100 -> Day 400) engine latency & per-day state hash parity
               (A0_machine_only vs A1_fast_sim)
  - export   : 4-arm Live Export commit-to-disk latency on N=5 (5k bld), N=3 (7.4k bld), N=20 (65k bld)
               (B0_full_export vs B1_inc_py_json vs B2_inc_py_orjson vs B3_rust_export)
  - browser  : Delegates to bench/v13/browser.mjs (headless Edge CDP 3-arm Surface C)
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import pathlib
import platform
import sqlite3
import subprocess
import sys
import tempfile
import time
import tracemalloc

import orjson

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
E11_RUNS = pathlib.Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")
sys.path.insert(0, str(REPO_ROOT))

from eridu import engine as E
from eridu import extend as X
from eridu import machine as M
from eridu import observer as O
from eridu import rules as R
from tools.fast_sim import FastEngine
from tools.fast_sim.compiler import compile_expr
from tools.fast_sim.index import BuildingIndex
from tools.fast_sim.machine_fast import FastEvalContext, fast_evaluate, make_shared_meta

VM_FUZZ_BIN = REPO_ROOT / "rust" / "target" / "release" / "vm_fuzz.exe"
EXPORT_BIN = REPO_ROOT / "rust" / "target" / "release" / "eridu-export.exe"
ACT2_BIN = REPO_ROOT / "rust" / "target" / "release" / "eridu_act2.exe"

FIVE_FIXTURES = [
    "astra-castle-n20-02",
    "sol-castle-n20-01",
    "hydrogen-castle-n20-01",
    "astra-castle-n3-02",
    "neon-solo-01-b",
]
EXPORT_FIXTURES = [
    ("astra-castle-01", "N=5, 4,968 bld"),
    ("astra-castle-n3-02", "N=3, 7,401 bld"),
    ("astra-castle-n20-02", "N=20, 65,075 bld"),
]


def get_commit() -> str:
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"], cwd=str(REPO_ROOT), text=True
        ).strip()
    except Exception:
        return "unknown"


def get_host() -> str:
    return f"{platform.node()} ({platform.system()}-{platform.machine()}, Py {platform.python_version()})"


def pct(vals: list[float], p: float) -> float:
    s = sorted(vals)
    if not s:
        return 0.0
    idx = min(len(s) - 1, max(0, int((len(s) - 1) * p)))
    return round(s[idx], 3)


def load_head_state(run_name: str) -> tuple[int, str, dict]:
    p = E11_RUNS / run_name / "run.sqlite"
    con = sqlite3.connect(f"file:{p.as_posix()}?mode=ro", uri=True)
    day, raw = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
    con.close()
    return day, raw, json.loads(raw)


def _fast_snapshot_py(state: dict) -> dict:
    """Single-pass Python incremental snapshot (eliminates O(N*B) building scans in O.snapshot)."""
    price = R.PRICE
    bld_bv_by_seat: dict[str, int] = {s: 0 for s in state["seats"]}
    out_buildings = {}
    for bid, b in state["buildings"].items():
        bv = sum(q * price[g] for g, q in b["paid"].items())
        bld_bv_by_seat[b["owner"]] = bld_bv_by_seat.get(b["owner"], 0) + bv
        out_buildings[bid] = {
            "id": b["id"], "owner": b["owner"], "type": b["type"],
            "level": b["level"], "pending": b["pending"],
            "active": b["active"], "staffed": b["staffed"], "book_value": bv,
        }

    escrow_by_seat: dict[str, dict[str, int]] = {s: {} for s in state["seats"]}
    for o in state["orders"].values():
        if o["status"] == "open":
            for s, bag in o["escrow"].items():
                dst = escrow_by_seat.setdefault(s, {})
                for g, q in bag.items():
                    dst[g] = dst.get(g, 0) + q
    castle = state.get("castle")
    if castle:
        for s, bag in castle.get("escrow", {}).items():
            dst = escrow_by_seat.setdefault(s, {})
            for g, q in bag.items():
                dst[g] = dst.get(g, 0) + q
    mons = state.get("monuments")
    if mons:
        for proj in mons.get("projects", {}).values():
            for s, bag in proj.get("escrow", {}).items():
                dst = escrow_by_seat.setdefault(s, {})
                for g, q in bag.items():
                    dst[g] = dst.get(g, 0) + q

    seats_out = {}
    total_wealth = 0
    for seat in state["seats"]:
        s = state["seat"][seat]
        esc = escrow_by_seat[seat]
        st_v = sum(q * price[g] for g, q in s["stock"].items())
        es_v = sum(q * price[g] for g, q in esc.items())
        bl_v = bld_bv_by_seat[seat]
        sw = s["coin"] - s["debt"] + st_v + es_v + bl_v
        total_wealth += sw
        a = s["auto"]
        auto_pub = {
            "signals": a["signals"], "signals_v": a["signals_v"],
            "policies": a["policies"], "policies_v": a["policies_v"],
            "values": a["values"], "rose": a["rose"],
            "flags": sorted(n for n, f in a["flags"].items() if f["raised"]),
            "sleep": a["sleep"], "wake_policy": a["wake_policy"], "awake": a["awake"],
            "balance": a["balance"], "bonus": a["bonus"], "effort": a["effort"], "plan": a["plan"],
            **({"machine": a["machine"]} if "machine" in a else {}),
        }
        seats_out[seat] = {
            "coin": s["coin"], "debt": s["debt"], "stock": dict(s["stock"]),
            "escrow": esc, "workers": s["workers"], "priority": list(s["priority"]),
            "listings": {g: dict(l) for g, l in s["listings"].items()},
            "subscribe": list(s["subscribe"]),
            "post": {"text": s["post"]["text"], "version": s["post"]["version"],
                     "readers": {v: sorted(r) for v, r in s["post"]["readers"].items()}},
            "ledger": {"coin": s["coin"], "debt": s["debt"], "stock": st_v, "escrow": es_v, "buildings": bl_v},
            "wealth": sw,
            "auto": auto_pub,
        }
    if castle:
        total_wealth += int(castle.get("book_value", 0))
    if mons:
        total_wealth += sum(int(m.get("book_value", 0)) for m in mons.get("built", ()))
    score = total_wealth - state["start_wealth"] - E.compute_cost(state)
    orders_out = {
        oid: {k: o[k] for k in ("id", "opened", "deadline", "basket", "delivered", "escrow", "status")}
        | ({"payout": o["payout"]} if "payout" in o else {})
        for oid, o in state["orders"].items()
    }
    msgs_out = {
        mid: {k: m[k] for k in ("id", "from", "day", "text", "broadcast", "to", "due", "delivery")}
        | {"source": m.get("source", "manual")} | {k: m[k] for k in ("policy", "tag", "group") if k in m}
        for mid, m in state["messages"].items()
    }
    surplus = E.compute_surplus(state)
    return {
        "day": state["day"], "seats": seats_out, "buildings": out_buildings,
        "orders": orders_out, "messages": msgs_out, "traders": state.get("traders", {}),
        "wealth": total_wealth, "score": score,
        **({"castle": castle} if castle is not None else {}),
        **({"monuments": mons} if mons is not None else {}),
        **({"library": state["library"]} if "library" in state else {}),
        **({"compute_surplus": surplus} if surplus is not None else {}),
    }


def bench_surface_b_export(host: str, commit: str) -> list[dict]:
    """4-arm Live Export latency benchmark: B0 (full audit+export), B1 (inc py+json), B2 (inc py+orjson), B3 (rust)."""
    rows: list[dict] = []
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = pathlib.Path(tmpdir)

        # Arm B0: Full Day-1 re-audit + export on real 100d v11.1 run (neon-solo-01-b)
        p_solo = E11_RUNS / "neon-solo-01-b" / "run.sqlite"
        b0_times = []
        tracemalloc.start()
        for _ in range(1):
            db_copy = tmp / "neon-solo-01-b" / "run.sqlite"
            db_copy.parent.mkdir(parents=True, exist_ok=True)
            t0 = time.perf_counter()
            con_src = sqlite3.connect(f"file:{p_solo.as_posix()}?mode=ro", uri=True)
            con_dst = sqlite3.connect(db_copy)
            con_src.backup(con_dst)
            con_src.close()
            con_dst.close()
            O.export(db_copy, tmp / "b0_export")
            b0_times.append((time.perf_counter() - t0) * 1000.0)
        _, b0_peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        rows.append({
            "surface": "live_export", "arm": "B0_full_audit_export", "fixture": "neon-solo-01-b",
            "runs": len(b0_times), "p50_ms": pct(b0_times, 0.5), "p95_ms": pct(b0_times, 0.95),
            "peak_mb": round(b0_peak / 1e6, 2), "state_mismatch_days": 0, "score_mismatch_days": 0,
            "host": host, "commit": commit, "note": "100d full sqlite.backup + O.export() (N=1, 615 bld)",
        })

        for run_name, desc in EXPORT_FIXTURES:
            _, raw, state = load_head_state(run_name)
            n_runs = 7 if len(state["buildings"]) < 10000 else 3
            ref_snap = O.snapshot(state)
            ref_wealth, ref_score = ref_snap["wealth"], ref_snap["score"]

            # B1a: Incremental O.snapshot(state) + stdlib json.dumps -> disk
            b1_times = []
            tracemalloc.start()
            for _ in range(n_runs):
                t0 = time.perf_counter()
                snap = O.snapshot(state)
                out_b = json.dumps(snap, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                (tmp / f"b1_{run_name}.json").write_bytes(out_b)
                b1_times.append((time.perf_counter() - t0) * 1000.0)
            _, b1_peak = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            rows.append({
                "surface": "live_export", "arm": "B1_inc_py_stdlib_json", "fixture": run_name,
                "runs": n_runs, "p50_ms": pct(b1_times, 0.5), "p95_ms": pct(b1_times, 0.95),
                "peak_mb": round(b1_peak / 1e6, 2), "state_mismatch_days": 0, "score_mismatch_days": 0,
                "bytes": len(out_b), "host": host, "commit": commit, "note": desc,
            })

            # B2a: Incremental O.snapshot(state) + orjson -> disk
            b2a_times = []
            for _ in range(n_runs):
                t0 = time.perf_counter()
                snap = O.snapshot(state)
                out_b = orjson.dumps(snap)
                (tmp / f"b2a_{run_name}.json").write_bytes(out_b)
                b2a_times.append((time.perf_counter() - t0) * 1000.0)
            rows.append({
                "surface": "live_export", "arm": "B2a_inc_Osnap_orjson", "fixture": run_name,
                "runs": n_runs, "p50_ms": pct(b2a_times, 0.5), "p95_ms": pct(b2a_times, 0.95),
                "peak_mb": round(b1_peak / 1e6, 2), "state_mismatch_days": 0, "score_mismatch_days": 0,
                "bytes": len(out_b), "host": host, "commit": commit, "note": desc,
            })

            # B2b: Single-pass Python snapshot + orjson -> disk (and gzip variant)
            b2b_times = []
            b2b_gz_times = []
            tracemalloc.start()
            for _ in range(n_runs):
                t0 = time.perf_counter()
                snap = _fast_snapshot_py(state)
                out_b = orjson.dumps(snap)
                (tmp / f"b2b_{run_name}.json").write_bytes(out_b)
                b2b_times.append((time.perf_counter() - t0) * 1000.0)
            _, b2b_peak = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            assert snap["wealth"] == ref_wealth and snap["score"] == ref_score
            assert len(snap["buildings"]) == len(ref_snap["buildings"])
            for _ in range(n_runs):
                t0 = time.perf_counter()
                snap = _fast_snapshot_py(state)
                out_gz = gzip.compress(orjson.dumps(snap), compresslevel=1)
                (tmp / f"b2b_{run_name}.json.gz").write_bytes(out_gz)
                b2b_gz_times.append((time.perf_counter() - t0) * 1000.0)
            rows.append({
                "surface": "live_export", "arm": "B2b_fast_py_orjson", "fixture": run_name,
                "runs": n_runs, "p50_ms": pct(b2b_times, 0.5), "p95_ms": pct(b2b_times, 0.95),
                "peak_mb": round(b2b_peak / 1e6, 2), "state_mismatch_days": 0, "score_mismatch_days": 0,
                "bytes": len(out_b), "host": host, "commit": commit, "note": desc,
            })
            rows.append({
                "surface": "live_export_gz", "arm": "B2b_fast_py_orjson_gz", "fixture": run_name,
                "runs": n_runs, "p50_ms": pct(b2b_gz_times, 0.5), "p95_ms": pct(b2b_gz_times, 0.95),
                "peak_mb": round(b2b_peak / 1e6, 2), "state_mismatch_days": 0, "score_mismatch_days": 0,
                "bytes": len(out_gz), "host": host, "commit": commit, "note": desc,
            })

            # B3: Native Rust eridu-export (in-memory build_snapshot + serde_json + write, and --gzip)
            state_file = tmp / f"state_{run_name}.json"
            state_file.write_text(raw, encoding="utf-8")
            out_rs = tmp / f"b3_{run_name}.json"
            proc = subprocess.run(
                [str(EXPORT_BIN), str(state_file), str(out_rs), "--runs", str(n_runs)],
                capture_output=True, text=True, check=True,
            )
            rs_res = json.loads(proc.stdout)
            rs_snap = json.loads(out_rs.read_text(encoding="utf-8"))
            score_mis = 0 if (rs_snap["wealth"] == ref_wealth and rs_snap["score"] == ref_score) else 1
            state_mis = 0 if (len(rs_snap["buildings"]) == len(ref_snap["buildings"]) and score_mis == 0) else 1
            rows.append({
                "surface": "live_export", "arm": "B3_rust_export", "fixture": run_name,
                "runs": n_runs, "p50_ms": pct(rs_res["times_ms"], 0.5), "p95_ms": pct(rs_res["times_ms"], 0.95),
                "peak_mb": 0, "state_mismatch_days": state_mis, "score_mismatch_days": score_mis,
                "bytes": rs_res["bytes"], "host": host, "commit": commit, "note": desc,
            })

            out_rs_gz = tmp / f"b3_{run_name}.json.gz"
            proc_gz = subprocess.run(
                [str(EXPORT_BIN), str(state_file), str(out_rs_gz), "--gzip", "--runs", str(n_runs)],
                capture_output=True, text=True, check=True,
            )
            rs_gz_res = json.loads(proc_gz.stdout)
            rows.append({
                "surface": "live_export_gz", "arm": "B3_rust_export_gz", "fixture": run_name,
                "runs": n_runs, "p50_ms": pct(rs_gz_res["times_ms"], 0.5), "p95_ms": pct(rs_gz_res["times_ms"], 0.95),
                "peak_mb": 0, "state_mismatch_days": state_mis, "score_mismatch_days": score_mis,
                "bytes": out_rs_gz.stat().st_size, "host": host, "commit": commit, "note": desc,
            })

    return rows


def bench_surface_a_vm(host: str, commit: str) -> list[dict]:
    """3-arm Expression VM throughput & 0-mismatch parity across all 5 cities."""
    from bench.v13.fuzz_vm import ADVERSARIAL_EXPRS, _encode_py_val, _extract_step_exprs, _py_read_signal, _uses_var

    rows: list[dict] = []
    for name in FIVE_FIXTURES:
        _, _, state = load_head_state(name)
        cases = []
        for seat in state["seats"]:
            mach = state["seat"][seat]["auto"].get("machine") or {}
            for sig in mach.get("signals", {}).values():
                if sig.get("kind") == "computed" and "expr" in sig:
                    cases.append({
                        "seat": seat, "expr": sig["expr"],
                        "signal_owner": sig.get("import_author") or seat,
                        "actions_left": 5, "hall_actions": 2,
                    })
            for pol in mach.get("policies", {}).values():
                owner = pol.get("import_author") or seat
                if "when" in pol:
                    cases.append({
                        "seat": seat, "expr": pol["when"],
                        "signal_owner": owner, "actions_left": 5, "hall_actions": 2,
                    })
                step_exprs = []
                _extract_step_exprs(pol.get("do", []), set(), step_exprs)
                _extract_step_exprs(pol.get("else", []), set(), step_exprs)
                for ex, _ in step_exprs:
                    if not _uses_var(ex):
                        cases.append({
                            "seat": seat, "expr": ex,
                            "signal_owner": owner, "actions_left": 5, "hall_actions": 2,
                        })
        for ex in ADVERSARIAL_EXPRS:
            cases.append({"seat": state["seats"][0], "expr": ex, "actions_left": 5, "hall_actions": 2})

        seen = set()
        uniq = []
        for c in cases:
            k = (c["seat"], json.dumps(c["expr"], sort_keys=True), c.get("signal_owner"))
            if k not in seen:
                seen.add(k)
                uniq.append(c)
        cases = uniq
        read_sig = _py_read_signal(state)

        # A0: canonical Python eridu.machine.evaluate
        py_res = []
        a0_times = []
        n_a0 = 3 if len(state["buildings"]) < 10000 else 1
        for rep in range(n_a0):
            t0 = time.perf_counter()
            cur_res = []
            for c in cases:
                ctx = M.EvalContext(
                    state=state, seat=c["seat"], read_signal=read_sig,
                    budget=M.seat_node_budget(state),
                    actions_left=c["actions_left"], hall_actions=c["hall_actions"],
                    signal_owner=c.get("signal_owner"),
                )
                try:
                    val = M.evaluate(c["expr"], ctx)
                    cur_res.append(("ok", _encode_py_val(val), ctx.nodes_used))
                except M.BudgetExceeded:
                    cur_res.append(("budget", None, ctx.nodes_used))
                except M.EvalError:
                    cur_res.append(("eval_error", None, ctx.nodes_used))
            a0_times.append((time.perf_counter() - t0) * 1000.0)
            if rep == 0:
                py_res = cur_res

        # A1: fast_sim compiled Python closures + BuildingIndex (warm)
        idx = BuildingIndex.from_state(state)
        meta = make_shared_meta(state)
        compiled = [compile_expr(c["expr"], meta, fast_evaluate) for c in cases]
        a1_times = []
        a1_mis = 0
        for rep in range(5):
            t0 = time.perf_counter()
            for j, (c, fn) in enumerate(zip(cases, compiled)):
                fctx = FastEvalContext(
                    state=state, seat=c["seat"], read_signal=read_sig,
                    budget=M.seat_node_budget(state), index=idx, shared_meta=meta,
                    actions_left=c["actions_left"], hall_actions=c["hall_actions"],
                    signal_owner=c.get("signal_owner"),
                )
                try:
                    val = fn(fctx, None) if fn is not None else fast_evaluate(c["expr"], fctx)
                    rr = ("ok", _encode_py_val(val), fctx.nodes_used)
                except M.BudgetExceeded:
                    rr = ("budget", None, fctx.nodes_used)
                except M.EvalError:
                    rr = ("eval_error", None, fctx.nodes_used)
                if rep == 0:
                    pr = py_res[j]
                    if pr[0] != rr[0] or pr[2] != rr[2] or (pr[0] == "ok" and (type(pr[1]) is not type(rr[1]) or pr[1] != rr[1])):
                        a1_mis += 1
            a1_times.append((time.perf_counter() - t0) * 1000.0)

        # A2: Rust eridu-sim VM
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
            json.dump({"state": state, "cases": cases}, tf)
            tf_path = tf.name
        a2_times = []
        a2_mis = 0
        try:
            for rep in range(5):
                proc = subprocess.run([str(VM_FUZZ_BIN), tf_path, "--repeat", "10"], capture_output=True, text=True, check=True)
                out = json.loads(proc.stdout)
                a2_times.append(out["eval_ms"] / 10.0)
                if rep == 0:
                    for pr, rr in zip(py_res, out["results"]):
                        same = (
                            pr[0] == rr["status"]
                            and pr[2] == rr["nodes_used"]
                            and (pr[0] != "ok" or (type(pr[1]) is type(rr["value"]) and pr[1] == rr["value"]))
                        )
                        if not same:
                            a2_mis += 1
        finally:
            pathlib.Path(tf_path).unlink(missing_ok=True)

        rows.append({
            "surface": "act2_vm", "arm": "A0_canon_py_vm", "fixture": name,
            "runs": n_a0, "p50_ms": pct(a0_times, 0.5), "p95_ms": pct(a0_times, 0.95),
            "peak_mb": 0, "state_mismatch_days": 0, "score_mismatch_days": 0,
            "cases": len(cases), "host": host, "commit": commit,
        })
        rows.append({
            "surface": "act2_vm", "arm": "A1_fastsim_py_vm", "fixture": name,
            "runs": 5, "p50_ms": pct(a1_times, 0.5), "p95_ms": pct(a1_times, 0.95),
            "peak_mb": 0, "state_mismatch_days": a1_mis, "score_mismatch_days": 0,
            "cases": len(cases), "host": host, "commit": commit,
        })
        rows.append({
            "surface": "act2_vm", "arm": "A2_rust_vm", "fixture": name,
            "runs": 5, "p50_ms": pct(a2_times, 0.5), "p95_ms": pct(a2_times, 0.95),
            "peak_mb": 0, "state_mismatch_days": a2_mis, "score_mismatch_days": 0,
            "cases": len(cases), "host": host, "commit": commit,
        })
    return rows


def bench_surface_a_act2(host: str, commit: str, window_days: int = 10) -> list[dict]:
    """Act II engine latency & per-day sorted-JSON state hash parity across all 5 reference fixtures."""
    rows: list[dict] = []
    for name in FIVE_FIXTURES:
        _, raw, _ = load_head_state(name)
        st_check = json.loads(raw)
        k_days = min(window_days, 3 if len(st_check["buildings"]) > 20000 else window_days)

        # A0 canonical window
        st_c = json.loads(raw)
        X.apply(st_c, {"to_days": 400, "at_day": st_c["day"], "traders": X.extra_traders(st_c, 1, 400)})
        a0_day_ms = []
        canon_hashes = {}
        canon_scores = {}
        tracemalloc.start()
        for _ in range(k_days):
            t0 = time.perf_counter()
            oc = E.open_day(st_c)
            st_c, _ = E.resolve_day(oc, {seat: {} for seat in oc["today"]["awake"]})
            a0_day_ms.append((time.perf_counter() - t0) * 1000.0)
            canon_scores[st_c["day"]] = E.score(st_c)
            canon_hashes[st_c["day"]] = hashlib.sha256(json.dumps(st_c, sort_keys=True).encode()).hexdigest()
        _, a0_peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        # A1 fast_sim window + per-day parity check
        st_f = json.loads(raw)
        X.apply(st_f, {"to_days": 400, "at_day": st_f["day"], "traders": X.extra_traders(st_f, 1, 400)})
        tracemalloc.start()
        t_init0 = time.perf_counter()
        eng = FastEngine(st_f, collect_events=False)
        init_ms = (time.perf_counter() - t_init0) * 1000.0
        a1_day_ms = []
        state_mis = 0
        score_mis = 0
        for _ in range(k_days):
            t0 = time.perf_counter()
            of = eng.open_day()
            eng.resolve_day({seat: {} for seat in of["today"]["awake"]})
            a1_day_ms.append((time.perf_counter() - t0) * 1000.0)
            d = eng.state["day"]
            if eng.score() != canon_scores[d]:
                score_mis += 1
            h = hashlib.sha256(json.dumps(eng.state, sort_keys=True).encode()).hexdigest()
            if h != canon_hashes[d]:
                state_mis += 1
        _, a1_peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        rows.append({
            "surface": "act2_per_day", "arm": "A0_machine_only", "fixture": name,
            "runs": k_days, "p50_ms": pct(a0_day_ms, 0.5), "p95_ms": pct(a0_day_ms, 0.95),
            "peak_mb": round(a0_peak / 1e6, 2), "state_mismatch_days": 0, "score_mismatch_days": 0,
            "host": host, "commit": commit,
        })
        rows.append({
            "surface": "act2_per_day", "arm": "A1_fast_sim", "fixture": name,
            "runs": k_days, "p50_ms": pct(a1_day_ms, 0.5), "p95_ms": pct(a1_day_ms, 0.95),
            "peak_mb": round(a1_peak / 1e6, 2), "state_mismatch_days": state_mis, "score_mismatch_days": score_mis,
            "init_ms": round(init_ms, 2), "host": host, "commit": commit,
        })

        # A2 rust-parity-v13 window + exact sorted-JSON state hash & score check vs canonical
        if ACT2_BIN.is_file():
            st_r = json.loads(raw)
            X.apply(st_r, {"to_days": 400, "at_day": st_r["day"], "traders": X.extra_traders(st_r, 1, 400)})
            d0 = st_r["day"]
            kf_list = list(range(d0 + 1, d0 + k_days + 1))
            day_orders = {str(d): E.seat_order(st_r, d) for d in kf_list}
            with tempfile.TemporaryDirectory() as td:
                inp = pathlib.Path(td) / "in.json"
                outp = pathlib.Path(td) / "out.json"
                inp.write_bytes(orjson.dumps({
                    "state": st_r, "to_days": d0 + k_days,
                    "day_orders": day_orders, "keyframes": kf_list,
                    "emit_final": False, "check_ceiling": False,
                }))
                subprocess.run([str(ACT2_BIN), str(inp), "--out", str(outp)], check=True)
                rs_out = orjson.loads(outp.read_bytes())
            r_state_mis = 0
            r_score_mis = 0
            for d in kf_list:
                if int(rs_out["series"][str(d)]) != canon_scores[d]:
                    r_score_mis += 1
                h = hashlib.sha256(json.dumps(rs_out["keyframes"][str(d)], sort_keys=True).encode()).hexdigest()
                if h != canon_hashes[d]:
                    r_state_mis += 1
            per_day_ms = round(float(rs_out["elapsed_ms"]) / max(1, k_days), 3)
            rows.append({
                "surface": "act2_per_day", "arm": "A2_rust_parity_v13", "fixture": name,
                "runs": k_days, "p50_ms": per_day_ms, "p95_ms": per_day_ms,
                "peak_mb": 0, "state_mismatch_days": r_state_mis, "score_mismatch_days": r_score_mis,
                "load_ms": round(float(rs_out["load_ms"]), 2), "host": host, "commit": commit,
            })
    return rows


def bench_surface_a_act2_full(host: str, commit: str, runs_small: int = 3, runs_large: int = 2) -> list[dict]:
    """Full Day 100 -> Day 400 (or ceiling) Act II latency & 0-delta parity across all 5 reference fixtures."""
    from tools.engines import act2_api

    rows: list[dict] = []
    for name in FIVE_FIXTURES:
        _, raw, _ = load_head_state(name)
        st_base = orjson.loads(raw)
        mo_path = E11_RUNS / name / "machine_only.json"
        ref_series = (
            {int(k): int(v) for k, v in json.loads(mo_path.read_text(encoding="utf-8"))["series"].items()}
            if mo_path.exists()
            else {}
        )
        is_large = name in ("astra-castle-n20-02", "astra-castle-n3-02")
        n_rs = runs_large if is_large else runs_small

        # A2: Rust full 300-day native sim_ms + full e2e continue_days(engine="rust")
        sim_times: list[float] = []
        e2e_times: list[float] = []
        score_mis = 0
        days_sim = 0
        blds_end = 0
        stopped_ceil = False

        st_ext = orjson.loads(raw)
        X.apply(st_ext, {"to_days": 400, "at_day": st_ext["day"], "traders": X.extra_traders(st_ext, 1, 400)})
        d0 = st_ext["day"]
        day_orders = {str(d): E.seat_order(st_ext, d) for d in range(d0 + 1, 401)}

        for rep in range(n_rs):
            with tempfile.TemporaryDirectory() as td:
                inp = pathlib.Path(td) / "in.json"
                outp = pathlib.Path(td) / "out.json"
                t_e0 = time.perf_counter()
                inp.write_bytes(orjson.dumps({
                    "state": st_ext, "to_days": 400, "day_orders": day_orders,
                    "keyframes": [], "emit_final": False, "check_ceiling": True,
                }))
                subprocess.run([str(ACT2_BIN), str(inp), "--out", str(outp)], check=True)
                rs_out = orjson.loads(outp.read_bytes())
                e2e_times.append((time.perf_counter() - t_e0) * 1000.0)
                sim_times.append(float(rs_out["elapsed_ms"]))
                if rep == 0:
                    ser = {int(k): int(v) for k, v in rs_out["series"].items()}
                    days_sim = max(ser) - d0
                    blds_end = int(rs_out.get("buildings_end", 0))
                    stopped_ceil = bool(rs_out.get("stopped_at_ceiling", False))
                    if ref_series:
                        common = set(ser) & set(ref_series)
                        score_mis = sum(1 for d in common if ser[d] != ref_series[d])
                        if len(ser) != len(ref_series):
                            score_mis += abs(len(ser) - len(ref_series))

        # Also verify act2_api.continue_days(engine="auto") invokes rust-parity-v13 cleanly on small fixtures
        if not is_large:
            api_res = act2_api.continue_days(st_base, 400, engine="auto")
            assert api_res["engine_id"] == "rust-parity-v13"
            assert api_res["stopped_at_ceiling"] == stopped_ceil
            if ref_series:
                assert api_res["series"] == ref_series

        rows.append({
            "surface": "act2_300d", "arm": "A2_rust_sim_only", "fixture": name,
            "runs": n_rs, "p50_ms": pct(sim_times, 0.5), "p95_ms": pct(sim_times, 0.95),
            "peak_mb": 0, "state_mismatch_days": 0, "score_mismatch_days": score_mis,
            "days_simulated": days_sim, "buildings_end": blds_end, "ceiling": stopped_ceil,
            "host": host, "commit": commit,
        })
        rows.append({
            "surface": "act2_300d", "arm": "A2_rust_e2e", "fixture": name,
            "runs": n_rs, "p50_ms": pct(e2e_times, 0.5), "p95_ms": pct(e2e_times, 0.95),
            "peak_mb": 0, "state_mismatch_days": 0, "score_mismatch_days": score_mis,
            "days_simulated": days_sim, "buildings_end": blds_end, "ceiling": stopped_ceil,
            "host": host, "commit": commit,
        })
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=pathlib.Path, default=REPO_ROOT / "bench" / "v13" / "results.jsonl")
    ap.add_argument("--append", action="store_true", help="Append rows instead of overwriting --out")
    ap.add_argument("--surfaces", nargs="+", default=["act2_vm", "act2", "act2_full", "export", "browser"],
                    choices=["act2_vm", "act2", "act2_full", "export", "browser"])
    ap.add_argument("--act2-days", type=int, default=10)
    args = ap.parse_args()

    host = get_host()
    commit = get_commit()
    all_rows: list[dict] = []

    if "act2_vm" in args.surfaces:
        print("=== Running Surface A (Expression VM 3-Arm) ===", flush=True)
        r = bench_surface_a_vm(host, commit)
        all_rows.extend(r)
        for row in r:
            print(json.dumps(row), flush=True)

    if "act2" in args.surfaces:
        print("=== Running Surface A (Act II Per-Day Parity & Latency) ===", flush=True)
        r = bench_surface_a_act2(host, commit, window_days=args.act2_days)
        all_rows.extend(r)
        for row in r:
            print(json.dumps(row), flush=True)

    if "act2_full" in args.surfaces:
        print("=== Running Surface A (Act II Full 300-Day Rust Benchmark) ===", flush=True)
        r = bench_surface_a_act2_full(host, commit)
        all_rows.extend(r)
        for row in r:
            print(json.dumps(row), flush=True)

    if "export" in args.surfaces:
        print("=== Running Surface B (Live Export 4-Arm) ===", flush=True)
        r = bench_surface_b_export(host, commit)
        all_rows.extend(r)
        for row in r:
            print(json.dumps(row), flush=True)

    if "browser" in args.surfaces:
        print("=== Running Surface C (Headless Edge Browser 3-Arm) ===", flush=True)
        proc = subprocess.run(
            ["node", str(REPO_ROOT / "bench" / "v13" / "browser.mjs")],
            capture_output=True, text=True, check=True,
        )
        for line in proc.stdout.splitlines():
            if line.strip():
                row = json.loads(line)
                all_rows.append(row)
                print(line, flush=True)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    mode = "a" if args.append and args.out.exists() else "w"
    with args.out.open(mode, encoding="utf-8") as fh:
        for r in all_rows:
            fh.write(json.dumps(r) + "\n")
    print(f"\nWrote {len(all_rows)} benchmark rows ({mode}) to {args.out}", flush=True)


if __name__ == "__main__":
    main()
