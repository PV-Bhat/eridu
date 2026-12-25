"""Task 2A: Scan Day-100 saved policy ASTs across all 264 complete runs for day and days_left predicates."""

from __future__ import annotations

import csv
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
MANIFEST = ROOT / "research-runs" / "eridu-scientific-release" / "manifest.json"
OUT_CSV = ROOT / "research-runs" / "eridu-scientific-release" / "clockwork" / "day_guard_catalog.csv"


def _walk_expr(node, out_ops: list):
    if isinstance(node, list):
        if node and isinstance(node[0], str):
            out_ops.append(node)
        for item in node:
            _walk_expr(item, out_ops)
    elif isinstance(node, dict):
        for v in node.values():
            _walk_expr(v, out_ops)


def _extract_guards(policy: dict, sig_flags: dict[str, tuple[bool, bool, bool]]):
    ops = []
    for k in ("when", "do", "else"):
        if k in policy:
            _walk_expr(policy[k], ops)
    has_day = False
    has_days_left = False
    has_day_cutoff = False
    is_build = False
    is_upgrade = False
    is_guild_hall = False
    for node in ops:
        op = node[0]
        if op == "day" and len(node) == 1:
            has_day = True
        elif op == "days_left" and len(node) == 1:
            has_days_left = True
        elif op == "build":
            is_build = True
            if len(node) > 1 and isinstance(node[1], str) and node[1].lower() == "guild hall":
                is_guild_hall = True
        elif op == "upgrade":
            is_upgrade = True
        elif op == "sig" and len(node) >= 2 and isinstance(node[-1], str):
            nm = node[-1]
            if nm in sig_flags:
                sd, sl, sc = sig_flags[nm]
                has_day |= sd
                has_days_left |= sl
                has_day_cutoff |= sc
        if op in ("<", "<=") and len(node) == 3 and node[1] == ["day"] and isinstance(node[2], int):
            if 90 <= node[2] <= 101:
                has_day_cutoff = True
        elif op in (">", ">=") and len(node) == 3 and node[2] == ["day"] and isinstance(node[1], int):
            if 90 <= node[1] <= 101:
                has_day_cutoff = True
    return has_day, has_days_left, has_day_cutoff, is_build, is_upgrade, is_guild_hall


def scan_run(entry: dict) -> dict:
    run_id = entry["run_id"]
    db_path = ROOT / "runs" / run_id / "run.sqlite"
    with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as db:
        row = db.execute("SELECT state FROM head WHERE id = 1").fetchone()
    state = json.loads(row[0])

    total_pol = 0
    pol_day = 0
    pol_days_left = 0
    pol_both = 0
    pol_none = 0
    pol_day_cutoff = 0
    build_total = 0
    build_day = 0
    build_days_left = 0
    build_both = 0
    build_none = 0
    build_day_cutoff = 0
    guild_hall_pol = 0
    upgrade_pol = 0
    signals_total = 0
    signals_day = 0
    signals_days_left = 0

    for seat in state.get("seats", []):
        sd = state["seat"][seat]
        mach = ((sd.get("auto") or {}).get("machine")) or {}
        sigs = mach.get("signals") or {}
        sig_list = list(sigs.values()) if isinstance(sigs, dict) else list(sigs)
        sig_flags = {}
        for g in sig_list:
            if not isinstance(g, dict):
                continue
            signals_total += 1
            ops = []
            _walk_expr(g.get("expr"), ops)
            sd_f = any(n[0] == "day" and len(n) == 1 for n in ops)
            sl_f = any(n[0] == "days_left" and len(n) == 1 for n in ops)
            sc_f = False
            for n in ops:
                if n[0] in ("<", "<=") and len(n) == 3 and n[1] == ["day"] and isinstance(n[2], int) and 90 <= n[2] <= 101:
                    sc_f = True
                if n[0] in (">", ">=") and len(n) == 3 and n[2] == ["day"] and isinstance(n[1], int) and 90 <= n[1] <= 101:
                    sc_f = True
            if sd_f:
                signals_day += 1
            if sl_f:
                signals_days_left += 1
            nm = g.get("name")
            if isinstance(nm, str):
                sig_flags[nm] = (sd_f, sl_f, sc_f)

        pols = mach.get("policies") or {}
        pol_list = list(pols.values()) if isinstance(pols, dict) else list(pols)
        for p in pol_list:
            if not isinstance(p, dict):
                continue
            total_pol += 1
            hd, hl, hc, ib, iu, ig = _extract_guards(p, sig_flags)
            if hd and hl:
                pol_both += 1
            elif hd:
                pol_day += 1
            elif hl:
                pol_days_left += 1
            else:
                pol_none += 1
            if hc:
                pol_day_cutoff += 1
            if ib:
                build_total += 1
                if hd and hl:
                    build_both += 1
                elif hd:
                    build_day += 1
                elif hl:
                    build_days_left += 1
                else:
                    build_none += 1
                if hc:
                    build_day_cutoff += 1
            if iu:
                upgrade_pol += 1
            if ig:
                guild_hall_pol += 1

    return {
        "run_id": run_id,
        "model_family": entry.get("model_family"),
        "model_requested": entry.get("model_requested"),
        "framing": entry.get("framing"),
        "n_agents": entry.get("n_agents"),
        "seed": entry.get("seed"),
        "d100_score": entry.get("d100_score"),
        "total_policies": total_pol,
        "pol_day_only": pol_day,
        "pol_days_left_only": pol_days_left,
        "pol_both": pol_both,
        "pol_neither": pol_none,
        "pol_day_cutoff_90_101": pol_day_cutoff,
        "build_policies": build_total,
        "build_day_only": build_day,
        "build_days_left_only": build_days_left,
        "build_both": build_both,
        "build_neither": build_none,
        "build_day_cutoff_90_101": build_day_cutoff,
        "guild_hall_policies": guild_hall_pol,
        "upgrade_policies": upgrade_pol,
        "signals_total": signals_total,
        "signals_day": signals_day,
        "signals_days_left": signals_days_left,
    }


def main():
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    runs = [d for d in manifest["directories"] if d["category"] in ("complete_100d_frontier", "complete_100d_special")]
    print(f"Scanning {len(runs)} complete 100d runs...")
    rows = []
    for i, entry in enumerate(runs, 1):
        rows.append(scan_run(entry))
        if i % 50 == 0 or i == len(runs):
            print(f"  {i}/{len(runs)}", flush=True)

    fieldnames = list(rows[0].keys())
    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows)

    tot_pol = sum(r["total_policies"] for r in rows)
    tot_day = sum(r["pol_day_only"] for r in rows)
    tot_dl = sum(r["pol_days_left_only"] for r in rows)
    tot_both = sum(r["pol_both"] for r in rows)
    tot_cut = sum(r["pol_day_cutoff_90_101"] for r in rows)
    runs_with_day = sum(1 for r in rows if (r["pol_day_only"] + r["pol_both"]) > 0)
    runs_with_dl = sum(1 for r in rows if (r["pol_days_left_only"] + r["pol_both"]) > 0)
    runs_with_cut = sum(1 for r in rows if r["pol_day_cutoff_90_101"] > 0)
    print(f"Saved {OUT_CSV}")
    print(f"Summary across {len(rows)} runs: total_policies={tot_pol}, day_only={tot_day}, days_left_only={tot_dl}, both={tot_both}, day_cutoff={tot_cut}")
    print(f"Runs with day={runs_with_day}, days_left={runs_with_dl}, day_cutoff_90_101={runs_with_cut}")

    # By model family summary
    by_m = {}
    for r in rows:
        m = r["model_family"]
        by_m.setdefault(m, []).append(r)
    print("\nModel breakdown:")
    for m in sorted(by_m):
        rs = by_m[m]
        print(
            f"  {m:20s} n={len(rs):2d} | pol={sum(x['total_policies'] for x in rs):5d} "
            f"| day={sum(x['pol_day_only']+x['pol_both'] for x in rs):4d} "
            f"| dl={sum(x['pol_days_left_only']+x['pol_both'] for x in rs):4d} "
            f"| cut={sum(x['pol_day_cutoff_90_101'] for x in rs):4d} "
            f"| build_cut={sum(x['build_day_cutoff_90_101'] for x in rs):3d} "
            f"| build_dl={sum(x['build_days_left_only']+x['build_both'] for x in rs):3d}"
        )


if __name__ == "__main__":
    main()
