"""
Switchboard Task 2:
1. Predictive Validity of Pre-Day-100 Network Centrality vs Counterfactual
   Causal Influence (leave-one-seat-out D400 wealth delta via FastEngine)
   for opus56-castle-n5-01, opus56-castle-n10-01, astra-castle-n10-01, astra-castle-n10-02.
   Compares Talk, Policy Web, Direct Trade, Automated Trade against D100 wealth & buildings.
2. Conway's Law Mantel Test: permutation-adjusted similarity between early
   communication graph (Days 1-30 Talk) and late executable dependency graphs
   (Days 60-100 Policy Web & AutoTrade) across all 69 N in {10, 20} runs.
"""
from __future__ import annotations

import collections
import copy
import csv
import json
import math
import random
import re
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
CLOCKWORK_CSV = ROOT / "research-runs" / "eridu-scientific-release" / "clockwork" / "seat_causal_influence.csv"

SEAT_RE = re.compile(r"\bAgent-\d+\b")
TARGET_RUNS = [
    "opus56-castle-n5-01",
    "opus56-castle-n10-01",
    "astra-castle-n10-01",
    "astra-castle-n10-02",
]


def average_ranks_desc(vals: list[float]) -> list[float]:
    idx = sorted(range(len(vals)), key=lambda i: -vals[i])
    ranks = [0.0] * len(vals)
    i = 0
    while i < len(idx):
        j = i
        while j + 1 < len(idx) and vals[idx[j + 1]] == vals[idx[i]]:
            j += 1
        avg_r = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[idx[k]] = avg_r
        i = j + 1
    return ranks


def spearman_rho(x: list[float], y: list[float]) -> float | None:
    if len(x) < 3 or len(x) != len(y):
        return None
    if len(set(x)) <= 1 or len(set(y)) <= 1:
        return None
    rx = average_ranks_desc(x)
    ry = average_ranks_desc(y)
    mx = sum(rx) / len(rx)
    my = sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    dx = math.sqrt(sum((a - mx) ** 2 for a in rx))
    dy = math.sqrt(sum((b - my) ** 2 for b in ry))
    return (num / (dx * dy)) if (dx > 0 and dy > 0) else None


def load_d100_state(run_id: str) -> dict:
    sq = RUNS_DIR / run_id / "run.sqlite"
    with closing(sqlite3.connect(f"file:{sq.resolve().as_posix()}?mode=ro", uri=True)) as db:
        day, state_json = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
    state = json.loads(state_json)
    return state


def wipe_seat_programs(state: dict, seat: str) -> None:
    """Clear one seat's executable programs, signals, pending patches, reserves, plans (Zero-Policy)."""
    sd = state["seat"][seat]
    auto = sd.get("auto") or {}
    auto["policies"] = []
    auto["signals"] = []
    auto["pending"] = {}
    auto["values"] = {}
    auto["rose"] = []
    auto["flag_pending"] = {}
    auto["give_pending"] = {}
    auto["give_policy"] = {}
    auto["wake_policy"] = None
    auto["plan"] = None
    mach = auto.get("machine")
    if isinstance(mach, dict):
        mach["policies"] = {}
        mach["policy_order"] = []
        mach["signals"] = {}
        mach["pending_patch"] = None
        mach["reserves"] = {}
        mach["wake_pending"] = None
    sd["auto"] = auto
    # Force engine to rebuild machine_plan cleanly
    state.pop("machine_plan", None)


def run_d400_fast(base_state: dict, wipe_seats: list[str] | None = None, to_days: int = 400) -> tuple[int, int]:
    st = copy.deepcopy(base_state)
    if wipe_seats:
        for s in wipe_seats:
            wipe_seat_programs(st, s)
    X.apply(st, {"to_days": to_days, "at_day": st["day"], "traders": X.extra_traders(st, 1, to_days)})
    eng = FastEngine(st, collect_events=False)
    while eng.state["day"] < to_days:
        opened = eng.open_day()
        awake = opened["today"].get("awake", opened["seats"])
        eng.resolve_day({s: {} for s in awake})
    sc = E.score(eng.state)
    nb = len(eng.state["buildings"])
    return sc, nb


def mine_seat_centrality(run_id: str, seats: list[str]) -> dict[str, dict[str, float]]:
    obs = RUNS_DIR / run_id / "export" / "observer"
    seat_set = set(seats)
    talk = collections.Counter()
    pw = collections.Counter()
    dt = collections.Counter()
    at = collections.Counter()

    # Load d100 snapshot for wealth, buildings, and msg_sender_by_id
    with open(obs / "snapshots" / "day-100.json", encoding="utf-8") as f:
        snap = json.load(f)
    msg_sender = {}
    for mid, m in (snap.get("messages") or {}).items():
        snd = m.get("from") or m.get("sender") or m.get("seat")
        if snd in seat_set:
            msg_sender[mid] = snd

    wealth = {s: float((snap["seats"].get(s) or {}).get("wealth", 0.0)) for s in seats}
    bldgs = collections.Counter()
    for b in (snap.get("buildings") or {}).values():
        if isinstance(b, dict) and b.get("owner") in seat_set:
            bldgs[b["owner"]] += 1

    # Also check static AST refs
    def extract_refs(obj: Any, out: set[str]) -> None:
        if isinstance(obj, str):
            for m in SEAT_RE.findall(obj):
                out.add(m)
        elif isinstance(obj, list):
            for item in obj:
                extract_refs(item, out)
        elif isinstance(obj, dict):
            for v in obj.values():
                extract_refs(v, out)

    for s in seats:
        mach = (((snap["seats"].get(s) or {}).get("auto") or {}).get("machine")) or {}
        for k in ("policies", "signals"):
            cont = mach.get(k) or {}
            items = list(cont.values()) if isinstance(cont, dict) else (cont if isinstance(cont, list) else [])
            for it in items:
                refs: set[str] = set()
                extract_refs(it, refs)
                for t in refs:
                    if t in seat_set and t != s:
                        pw[s] += 1
                        pw[t] += 1

    for dnum in range(1, 101):
        p = obs / "events" / f"day-{dnum:03d}.jsonl"
        if not p.is_file():
            continue
        with open(p, encoding="utf-8") as f:
            for line in f:
                if (
                    '"message_queued"' not in line
                    and '"resource_flow"' not in line
                    and '"reads"' not in line
                ):
                    continue
                e = json.loads(line)
                et = e.get("type")
                d = e.get("data") or {}
                seat = e.get("seat") or d.get("seat")
                if et == "message_queued":
                    snd = seat or d.get("from") or d.get("sender")
                    if snd not in seat_set:
                        continue
                    if not (bool(d.get("broadcast")) or d.get("to") == "all"):
                        to = d.get("to")
                        tos = to if isinstance(to, list) else ([to] if to else [])
                        for rec in tos:
                            if rec in seat_set and rec != snd:
                                talk[snd] += 1
                                talk[rec] += 1
                elif et in ("policy_fired", "policy_evaluated", "signal_evaluated") and seat in seat_set:
                    for r in (d.get("reads") or []):
                        if not isinstance(r, dict):
                            continue
                        kind = r.get("kind")
                        if kind == "listings" and isinstance(r.get("seats"), list):
                            for peer in r["seats"]:
                                if peer in seat_set and peer != seat:
                                    pw[seat] += 1
                                    pw[peer] += 1
                        elif kind in ("best_listing", "listing", "flag"):
                            peer = r.get("seat")
                            if peer in seat_set and peer != seat:
                                pw[seat] += 1
                                pw[peer] += 1
                        elif kind == "signal" and isinstance(r.get("ref"), str):
                            m = SEAT_RE.search(r["ref"])
                            if m and m.group(0) in seat_set and m.group(0) != seat:
                                pw[seat] += 1
                                pw[m.group(0)] += 1
                        elif kind == "request":
                            peer = r.get("sender")
                            if peer not in seat_set and isinstance(r.get("message"), str):
                                peer = msg_sender.get(r["message"])
                            if peer in seat_set and peer != seat:
                                pw[seat] += 1
                                pw[peer] += 1
                elif et == "resource_flow":
                    cause = d.get("cause")
                    qty = d.get("qty", 0)
                    cp = d.get("counterpart")
                    if cause in ("give", "take") and qty < 0 and seat in seat_set and cp in seat_set and cp != seat:
                        amt = abs(int(qty))
                        by_pol = (e.get("phase") == "policies") or bool(e.get("cause_eid")) or bool(d.get("policy"))
                        if by_pol:
                            at[seat] += amt
                            at[cp] += amt
                        else:
                            dt[seat] += amt
                            dt[cp] += amt

    return {
        s: {
            "talk_deg": float(talk[s]),
            "pw_deg": float(pw[s]),
            "dt_vol": float(dt[s]),
            "at_vol": float(at[s]),
            "d100_wealth": wealth[s],
            "d100_buildings": float(bldgs[s]),
        }
        for s in seats
    }


def run_conway_test(cache_path: Path) -> dict[str, Any]:
    if not cache_path.is_file():
        return {"error": "network_cache_69runs.json not found yet"}
    with open(cache_path, encoding="utf-8") as f:
        data = json.load(f)

    rng = random.Random(20261223)
    res: dict[str, Any] = {}
    for target_key in ("late_pw_edges", "late_at_edges"):
        obs_cos_list = []
        null_cos_means = []
        p_vals = []
        for rd in data:
            et = rd.get("early_talk_edges") or {}
            lt = rd.get(target_key) or {}
            if len(et) < 2 or len(lt) < 2:
                continue
            N = rd["n_seats"]
            seats = [f"Agent-{i+1}" for i in range(N)]
            idx = {s: i for i, s in enumerate(seats)}
            # Build symmetric matrices
            A = [[0.0] * N for _ in range(N)]
            B = [[0.0] * N for _ in range(N)]
            for k, v in et.items():
                u, w = k.split("|")
                A[idx[u]][idx[w]] = A[idx[w]][idx[u]] = float(v)
            for k, v in lt.items():
                u, w = k.split("|")
                B[idx[u]][idx[w]] = B[idx[w]][idx[u]] = float(v)
            normA = math.sqrt(sum(A[i][j] ** 2 for i in range(N) for j in range(i + 1, N)))
            normB = math.sqrt(sum(B[i][j] ** 2 for i in range(N) for j in range(i + 1, N)))
            if normA == 0 or normB == 0:
                continue
            obs_c = sum(A[i][j] * B[i][j] for i in range(N) for j in range(i + 1, N)) / (normA * normB)
            # Mantel permutation test (1,000 permutations of node labels on B)
            perms = 500
            perm_vals = []
            order = list(range(N))
            # Store non-zero upper-triangle entries of A for speed
            nzA = [(i, j, A[i][j]) for i in range(N) for j in range(i + 1, N) if A[i][j] > 0]
            for _ in range(perms):
                rng.shuffle(order)
                dot = sum(val * B[order[i]][order[j]] for i, j, val in nzA)
                perm_vals.append(dot / (normA * normB))
            nm = sum(perm_vals) / perms
            pv = sum(1 for x in perm_vals if x >= obs_c) / perms
            obs_cos_list.append(obs_c)
            null_cos_means.append(nm)
            p_vals.append(pv)
        res[target_key] = {
            "n_runs": len(obs_cos_list),
            "obs_cosine_mean": round(sum(obs_cos_list) / max(1, len(obs_cos_list)), 4),
            "null_cosine_mean": round(sum(null_cos_means) / max(1, len(null_cos_means)), 4),
            "diff_vs_null": round((sum(obs_cos_list) - sum(null_cos_means)) / max(1, len(obs_cos_list)), 4),
            "frac_runs_p_lt_005": round(sum(1 for p in p_vals if p < 0.05) / max(1, len(p_vals)), 4),
        }
    return res


def main() -> None:
    t0 = time.time()
    rows: list[dict[str, Any]] = []
    summary_corr: dict[str, Any] = {}

    for rid in TARGET_RUNS:
        print(f"\n=== Processing {rid} ===", flush=True)
        base_state = load_d100_state(rid)
        seats = sorted(base_state["seats"], key=lambda s: int(s.split("-")[1]))
        intact_sc, intact_b = run_d400_fast(base_state)
        print(f"  Intact D400: score={intact_sc:,}, buildings={intact_b:,} ({time.time()-t0:.1f}s)", flush=True)

        # Mine pre-Day-100 centrality
        cent = mine_seat_centrality(rid, seats)

        # Leave-one-seat-out D400 counterfactual influence
        deltas = []
        run_rows = []
        for s in seats:
            lo_sc, lo_b = run_d400_fast(base_state, wipe_seats=[s])
            delta_sc = intact_sc - lo_sc
            delta_b = intact_b - lo_b
            deltas.append(delta_sc)
            c = cent[s]
            r = {
                "run_id": rid,
                "n_seats": len(seats),
                "seat": s,
                "d400_intact": intact_sc,
                "d400_minus_seat": lo_sc,
                "delta_d400_score": delta_sc,
                "delta_d400_share": round(delta_sc / max(1, abs(intact_sc)), 6),
                "delta_d400_buildings": delta_b,
                "talk_deg": c["talk_deg"],
                "pw_deg": c["pw_deg"],
                "dt_vol": c["dt_vol"],
                "at_vol": c["at_vol"],
                "d100_wealth": round(c["d100_wealth"], 1),
                "d100_buildings": c["d100_buildings"],
            }
            rows.append(r)
            run_rows.append(r)
            print(f"    -{s:8s}: delta={delta_sc:>13,} ({100*delta_sc/max(1,intact_sc):5.2f}%) | Talk={c['talk_deg']:4.0f} PW={c['pw_deg']:6.0f} AT={c['at_vol']:6.0f} W100={c['d100_wealth']:>10,.0f}", flush=True)

        # Compute Spearman correlations with delta_d400_score
        corrs = {}
        for pred in ("talk_deg", "pw_deg", "dt_vol", "at_vol", "d100_wealth", "d100_buildings"):
            xs = [r[pred] for r in run_rows]
            rho = spearman_rho(xs, deltas)
            corrs[pred] = round(rho, 4) if rho is not None else None
        summary_corr[rid] = corrs
        print(f"  Spearman rho vs Delta_D400: {corrs}", flush=True)

    out_csv = OUT_DIR / "centrality_vs_shapley.csv"
    with open(out_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(f"\nWrote {out_csv} ({len(rows)} rows)")

    conway = run_conway_test(OUT_DIR / "network_cache_69runs.json")
    out_json = OUT_DIR / "centrality_and_conway_summary.json"
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump({"spearman_vs_loso_d400": summary_corr, "conways_law_mantel": conway}, f, indent=2)
    print(f"Wrote {out_json}")
    print("Conway's Law Mantel test:", json.dumps(conway, indent=2))
    print(f"Total elapsed: {time.time()-t0:.1f}s")


if __name__ == "__main__":
    main()
