"""
Switchboard Task 3b: H9 Falsification Gate (Was Non-Adoption Rational?)

Loads unguided published library entries from `published_rules_catalog.json`
(produced by 02_reuse_exposure_audit.py), selects up to 25 runnable policy
entries spanning multiple models/runs, and grafts each published policy into
its non-importing peer seats at Day 100 -> 400 continuation via FastEngine.

Measures:
  Delta V = S_400(grafted) - S_400(intact)
  Delta V_pct = Delta V / max(1, |S_400(intact)|)
  Classifies each graft as: positive (>+1%), neutral ([-1%, +1%]), or negative (<-1%).

Saves:
  switchboard/h9_graft_value.csv
"""
from __future__ import annotations

import copy
import csv
import json
import sqlite3
import sys
import time
from contextlib import closing
from pathlib import Path
from typing import Any

ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(ROOT))

from eridu import engine as E, extend as X
from tools.fast_sim import FastEngine

RUNS_DIR = ROOT / "runs"
OUT_DIR = ROOT / "research-runs" / "eridu-scientific-release" / "switchboard"


def load_d100_state(run_id: str) -> dict:
    sq = RUNS_DIR / run_id / "run.sqlite"
    with closing(sqlite3.connect(f"file:{sq.resolve().as_posix()}?mode=ro", uri=True)) as db:
        _, state_json = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
    return json.loads(state_json)


def run_d400(base_state: dict, to_days: int = 400) -> tuple[int, int]:
    st = copy.deepcopy(base_state)
    X.apply(st, {"to_days": to_days, "at_day": st["day"], "traders": X.extra_traders(st, 1, to_days)})
    eng = FastEngine(st, collect_events=False)
    while eng.state["day"] < to_days:
        opened = eng.open_day()
        awake = opened["today"].get("awake", opened["seats"])
        eng.resolve_day({s: {} for s in awake})
    return E.score(eng.state), len(eng.state["buildings"])


def graft_policy_to_peers(state: dict, author: str, pid: str, rule_obj: dict) -> int:
    """Copy author's published policy AST into every peer seat that doesn't already have it."""
    grafted = 0
    for seat in state["seats"]:
        if seat == author:
            continue
        sd = state["seat"][seat]
        auto = sd.get("auto") or {}
        mach = auto.get("machine")
        if not isinstance(mach, dict):
            continue
        pols = mach.get("policies")
        if not isinstance(pols, dict):
            continue
        nxt = int(mach.get("next_policy", 100))
        while f"p{nxt}" in pols:
            nxt += 1
        new_id = f"p{nxt}"
        mach["next_policy"] = nxt + 1
        r_copy = copy.deepcopy(rule_obj)
        r_copy["id"] = new_id
        r_copy["name"] = f"graft_{author.replace('-', '')}_{pid}"
        r_copy["on"] = True
        r_copy.pop("disabled", None)
        pols[new_id] = r_copy
        order = mach.get("policy_order")
        if isinstance(order, list) and new_id not in order:
            order.append(new_id)
        grafted += 1
    if grafted > 0:
        state.pop("machine_plan", None)
    return grafted


def main() -> None:
    t0 = time.time()
    cat_p = OUT_DIR / "published_rules_catalog.json"
    with open(cat_p, encoding="utf-8") as f:
        cat = json.load(f)

    # Filter to unguided policy entries still present in author D100 machine (exclude guided neon-gen1/gen2)
    candidates = [
        c for c in cat
        if c["kind"] == "policy" and c["still_in_d100_author"] and c["rule_obj"]
        and c["run_id"] not in ("neon-gen1-n10-s101", "neon-gen2-n10-s101")
    ]
    print(f"Found {len(candidates)} runnable published policy entries in unguided catalog.")

    # Diversify across runs/models: take up to 2 per run (ensuring opus56-castle-n10-01 included), max 26 total
    selected = []
    per_run_cnt: dict[str, int] = {}
    # Put opus56-castle-n10-01 first if present, then the rest
    ordered = sorted(candidates, key=lambda c: (0 if c["run_id"] == "opus56-castle-n10-01" else 1, c["run_id"], c["entry"]))
    for c in ordered:
        rid = c["run_id"]
        if per_run_cnt.get(rid, 0) >= 2:
            continue
        selected.append(c)
        per_run_cnt[rid] = per_run_cnt.get(rid, 0) + 1
        if len(selected) >= 26:
            break

    print(f"Testing {len(selected)} published policies across {len(per_run_cnt)} runs via FastEngine D100->D400...")

    base_cache: dict[str, dict] = {}
    intact_cache: dict[str, tuple[int, int]] = {}
    rows: list[dict[str, Any]] = []

    for i, c in enumerate(selected, 1):
        rid = c["run_id"]
        if rid not in base_cache:
            try:
                base_cache[rid] = load_d100_state(rid)
                intact_cache[rid] = run_d400(base_cache[rid])
                print(f"  [base] {rid}: D400_intact={intact_cache[rid][0]:,}, bldgs={intact_cache[rid][1]:,}", flush=True)
            except Exception as exc:
                print(f"  [SKIP run {rid}] {exc}", flush=True)
                base_cache[rid] = {}
                intact_cache[rid] = (0, 0)
        if not base_cache[rid]:
            continue

        st = copy.deepcopy(base_cache[rid])
        # Extract live rule from author's head state (matches exact D100 engine schema)
        author_pols = (((st["seat"].get(c["author"]) or {}).get("auto") or {}).get("machine") or {}).get("policies") or {}
        rule_obj = author_pols.get(c["id"]) or c["rule_obj"]
        n_grafted = graft_policy_to_peers(st, c["author"], c["id"], rule_obj)
        intact_sc, intact_b = intact_cache[rid]
        try:
            g_sc, g_b = run_d400(st)
            err = ""
        except Exception as exc:
            g_sc, g_b = intact_sc, intact_b
            err = str(exc)[:120]

        dv = g_sc - intact_sc
        dv_pct = (dv / max(1, abs(intact_sc))) if intact_sc != 0 else 0.0
        if err:
            outcome = "error"
        elif dv_pct > 0.01:
            outcome = "positive_gt1pct"
        elif dv_pct < -0.01:
            outcome = "negative_ltm1pct"
        else:
            outcome = "neutral_pm1pct"

        rows.append({
            "run_id": rid,
            "model_family": c["model_family"],
            "n_agents": c["n_agents"],
            "entry": c["entry"],
            "author": c["author"],
            "name": c["name"],
            "published_day": c["published_day"],
            "peers_grafted": n_grafted,
            "d400_intact": intact_sc,
            "d400_grafted": g_sc,
            "delta_v": dv,
            "delta_v_pct": round(dv_pct, 6),
            "delta_buildings": g_b - intact_b,
            "outcome": outcome,
            "error": err,
        })
        print(f"  [{i:2d}/{len(selected)}] {c['entry']:24s} ({c['model_family']:14s}): dv={dv:>+12,} ({100*dv_pct:+6.2f}%) -> {outcome}", flush=True)

    out_csv = OUT_DIR / "h9_graft_value.csv"
    with open(out_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    from collections import Counter
    cnt = Counter(r["outcome"] for r in rows)
    print(f"\n=== H9 GRAFT VALUE SUMMARY (n={len(rows)}, {time.time()-t0:.1f}s) ===")
    for k, v in sorted(cnt.items()):
        print(f"  {k:20s}: {v} ({100*v/max(1,len(rows)):.1f}%)")
    print(f"Wrote {out_csv}")


if __name__ == "__main__":
    main()
