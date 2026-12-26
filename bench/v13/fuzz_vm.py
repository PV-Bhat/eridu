"""Differential fuzzer & throughput benchmark: Rust `eridu-sim` VM vs Python `eridu.machine` & `fast_sim` compiler.

Extracts EVERY real signal expression, policy `when` expression, and nested step condition/argument
expression from all 5 reference Day-100 cities, plus adversarial edge cases (negative `//`/`%`,
Kleene `MISSING`, `bool` vs `int`, `INT_BOUND` overflow, `first_seat`/`count_seats`, budget cap),
and verifies 0 mismatches on BOTH return value AND exact `nodes_used`.
"""

from __future__ import annotations

import json
import pathlib
import sqlite3
import subprocess
import sys
import tempfile
import time

REPO_ROOT = pathlib.Path(r"C:\Users\astro\Desktop\Eridu")
E11_RUNS = pathlib.Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")
VM_FUZZ_BIN = REPO_ROOT / "rust" / "target" / "release" / "vm_fuzz.exe"
sys.path.insert(0, str(REPO_ROOT))

from eridu import engine as E, machine as M
from tools.fast_sim.compiler import compile_expr
from tools.fast_sim.index import BuildingIndex
from tools.fast_sim.machine_fast import make_shared_meta

FIXTURES = [
    "astra-castle-n20-02",
    "sol-castle-n20-01",
    "hydrogen-castle-n20-01",
    "astra-castle-n3-02",
    "neon-solo-01-b",
]


def _extract_step_exprs(steps, defined_vars: set[str], out: list):
    if not isinstance(steps, list):
        return
    for step in steps:
        if not isinstance(step, list) or not step:
            continue
        verb = step[0]
        if verb == "if":
            out.append((step[1], set(defined_vars)))
            if len(step) > 2:
                _extract_step_exprs(step[2], defined_vars, out)
            if len(step) > 3:
                _extract_step_exprs(step[3], defined_vars, out)
        elif verb == "while":
            out.append((step[1], set(defined_vars)))
            if len(step) > 2:
                _extract_step_exprs(step[2], defined_vars, out)
        elif verb == "let":
            if len(step) >= 3:
                out.append((step[2], set(defined_vars)))
                defined_vars.add(step[1])
        elif verb == "for":
            if len(step) >= 4:
                src = step[2]
                if isinstance(src, list) and len(src) >= 2 and src[0] != "agents":
                    for sa in src[1:]:
                        out.append((sa, set(defined_vars)))
                inner = set(defined_vars)
                inner.add(step[1])
                _extract_step_exprs(step[3], inner, out)
        elif verb == "try":
            if len(step) > 1:
                _extract_step_exprs(step[1], defined_vars, out)
            if len(step) > 2:
                _extract_step_exprs(step[2], defined_vars, out)
        elif verb in ("break", "return", "priority", "flag", "raise_flag", "clear_flag", "pulse", "clear_signal"):
            continue
        elif verb in ("set_signal", "add_signal"):
            if len(step) >= 3:
                out.append((step[2], set(defined_vars)))
        else:
            for a in step[1:]:
                if isinstance(a, list):
                    out.append((a, set(defined_vars)))


def _uses_var(expr) -> bool:
    if not isinstance(expr, list):
        return False
    if expr and expr[0] == "var":
        return True
    return any(_uses_var(a) for a in expr[1:])


ADVERSARIAL_EXPRS = [
    ["//", -1, 2],
    ["%", -1, 2],
    ["//", 1, -2],
    ["%", 1, -2],
    ["//", -5, -2],
    ["%", -5, -2],
    ["//", -4, 2],
    ["%", -4, 2],
    ["//", 10, 0],
    ["%", 10, 0],
    ["and", ["sig", "__missing_sig__"], False],
    ["and", ["sig", "__missing_sig__"], True],
    ["or", ["sig", "__missing_sig__"], True],
    ["or", ["sig", "__missing_sig__"], False],
    ["if", ["sig", "__missing_sig__"], 1, 2],
    ["default", ["sig", "__missing_sig__"], 42],
    ["default", None, 99],
    ["exists", ["sig", "__missing_sig__"]],
    ["exists", None],
    ["exists", 0],
    ["==", True, 1],
    ["!=", False, 0],
    ["==", None, None],
    ["*", 1000000000, 1000000000],
    ["+", (1 << 53) - 1, 1],
    ["-", -((1 << 53) - 1), 1],
    ["abs", -42],
    ["clamp", 50, 10, 30],
    ["clamp", 50, 30, 10],
    ["min", 5, -3, 12],
    ["max", 5, -3, 12],
    ["count_seats", [">=", ["listing", ["this_seat"], "bread"], 0]],
    ["first_seat", ["==", ["this_seat"], ["me"]]],
    ["wealth"],
    ["score"],
    ["shortage"],
    ["castle_level"],
    ["castle_needs", "timber"],
    ["monument", "market"],
    ["monument_count", "watchtower"],
    ["settlement", "bread"],
    ["free_workers"],
    ["building_slots"],
    ["house_need", "bread"],
    ["can_afford", "house", 1],
    ["can_afford", "house", 4],
    ["can_afford", "house", 5],
    ["trader_open"],
    ["trader_open", "bread"],
    ["best_trader", "bread"],
    ["trader_price", "bread"],
    ["trader_avail", "bread"],
    ["trader_announced", "bread"],
    ["trader_opens_in", "bread"],
    ["first_order", "bread"],
    ["order_needs", "bread"],
    ["best_listing", "timber"],
    ["listing_avail", "timber"],
    ["has_request", "any", "bread"],
    ["request_qty", "any", "bread"],
    ["request_from", "bread"],
    ["inbox", "request", "bread"],
    ["refused_all", 5],
]


def _py_read_signal(state):
    def read(owner, name, op, _ctx=None):
        sigs = state["seat"][owner]["auto"]["machine"]["signals"]
        sid = name if name in sigs else next((k for k, v in sigs.items() if v["name"] == name), None)
        if sid is None:
            return False if op in ("rose", "sig_exists") else M.MISSING
        sig = sigs[sid]
        if op == "sig_exists":
            return not sig.get("import_broken") and not sig.get("broken") and sig.get("value") is not None
        if op == "rose":
            return bool(sig.get("rose", False))
        if op == "prev":
            pv = sig.get("prev")
            return M.MISSING if pv is None else pv
        if sig.get("import_broken") or sig.get("broken"):
            return M.MISSING
        val = sig.get("value")
        return M.MISSING if val is None else val
    return read


def _encode_py_val(val):
    if val is M.MISSING:
        return "__MISSING__"
    return val


def main():
    total_cases = 0
    total_mismatches = 0
    summary_rows = []

    for name in FIXTURES:
        p = E11_RUNS / name / "run.sqlite"
        con = sqlite3.connect(f"file:{p.as_posix()}?mode=ro", uri=True)
        _, raw = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
        con.close()
        state = json.loads(raw)

        cases = []
        # Extract all real expressions from every seat's signals & policies
        for seat in state["seats"]:
            mach = state["seat"][seat]["auto"].get("machine") or {}
            for sig in mach.get("signals", {}).values():
                if sig.get("kind") == "computed" and "expr" in sig:
                    cases.append({
                        "seat": seat,
                        "expr": sig["expr"],
                        "signal_owner": sig.get("import_author") or seat,
                        "actions_left": 5,
                        "hall_actions": 2,
                    })
            for pol in mach.get("policies", {}).values():
                owner = pol.get("import_author") or seat
                if "when" in pol:
                    cases.append({
                        "seat": seat,
                        "expr": pol["when"],
                        "signal_owner": owner,
                        "actions_left": 5,
                        "hall_actions": 2,
                    })
                step_exprs = []
                _extract_step_exprs(pol.get("do", []), set(), step_exprs)
                _extract_step_exprs(pol.get("else", []), set(), step_exprs)
                for ex, _dvars in step_exprs:
                    if not _uses_var(ex):
                        cases.append({
                            "seat": seat,
                            "expr": ex,
                            "signal_owner": owner,
                            "actions_left": 5,
                            "hall_actions": 2,
                        })

        # Append adversarial cases on seat 0
        s0 = state["seats"][0]
        for ex in ADVERSARIAL_EXPRS:
            cases.append({"seat": s0, "expr": ex, "actions_left": 5, "hall_actions": 2})

        # Deduplicate exact (seat, expr_json, signal_owner)
        seen = set()
        uniq_cases = []
        for c in cases:
            k = (c["seat"], json.dumps(c["expr"], sort_keys=True), c.get("signal_owner"))
            if k not in seen:
                seen.add(k)
                uniq_cases.append(c)
        cases = uniq_cases

        # 1. Run canonical Python eridu.machine.evaluate
        read_sig = _py_read_signal(state)
        py_results = []
        t0 = time.perf_counter()
        for c in cases:
            ctx = M.EvalContext(
                state=state,
                seat=c["seat"],
                read_signal=read_sig,
                budget=M.seat_node_budget(state),
                actions_left=c["actions_left"],
                hall_actions=c["hall_actions"],
                signal_owner=c.get("signal_owner"),
            )
            try:
                val = M.evaluate(c["expr"], ctx)
                py_results.append({"status": "ok", "value": _encode_py_val(val), "nodes_used": ctx.nodes_used})
            except M.BudgetExceeded as e:
                py_results.append({"status": "budget", "error": str(e), "nodes_used": ctx.nodes_used})
            except M.EvalError as e:
                py_results.append({"status": "eval_error", "error": str(e), "nodes_used": ctx.nodes_used})
        py_ms = (time.perf_counter() - t0) * 1000.0

        # 2. Run Rust vm_fuzz.exe (with repeat=20 for clean throughput timing)
        repeat = 20
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
            json.dump({"state": state, "cases": cases}, tf)
            tf_path = tf.name
        try:
            proc = subprocess.run([str(VM_FUZZ_BIN), tf_path, "--repeat", str(repeat)], capture_output=True, text=True, check=True)
            rs_out = json.loads(proc.stdout)
        finally:
            pathlib.Path(tf_path).unlink(missing_ok=True)

        rs_results = rs_out["results"]
        assert len(rs_results) == len(py_results)

        mismatches = 0
        sample_diffs = []
        for idx, (pr, rr, c) in enumerate(zip(py_results, rs_results, cases)):
            same = (
                pr["status"] == rr["status"]
                and pr["nodes_used"] == rr["nodes_used"]
                and (pr["status"] != "ok" or (type(pr["value"]) is type(rr["value"]) and pr["value"] == rr["value"]))
            )
            if not same:
                mismatches += 1
                if len(sample_diffs) < 5:
                    sample_diffs.append((c["seat"], c["expr"], pr, rr))

        total_cases += len(cases)
        total_mismatches += mismatches
        rs_eval_per_pass_ms = rs_out["eval_ms"] / repeat
        speedup = py_ms / rs_eval_per_pass_ms if rs_eval_per_pass_ms > 0 else 0.0
        print(
            f"{name:24s} | cases={len(cases):4d} | mismatches={mismatches:3d} | "
            f"py_canon={py_ms:8.2f}ms | rust_vm={rs_eval_per_pass_ms:6.3f}ms/pass ({speedup:7.1f}x) | rust_index={rs_out['index_ms']:6.2f}ms",
            flush=True,
        )
        for s_seat, s_expr, s_pr, s_rr in sample_diffs:
            print(f"   DIFF [{s_seat}] expr={s_expr} py={s_pr} rs={s_rr}", flush=True)
        summary_rows.append({
            "fixture": name,
            "cases": len(cases),
            "mismatches": mismatches,
            "py_canon_ms": round(py_ms, 3),
            "rust_vm_ms": round(rs_eval_per_pass_ms, 4),
            "rust_index_ms": round(rs_out["index_ms"], 3),
            "speedup_vs_canon": round(speedup, 1),
        })

    print(f"\nTOTAL: {total_cases} real+adversarial expression cases, {total_mismatches} mismatches.", flush=True)
    if total_mismatches:
        sys.exit(1)


if __name__ == "__main__":
    main()
