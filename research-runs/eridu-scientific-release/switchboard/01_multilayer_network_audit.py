"""
Switchboard Task 1: Complete 69-run Multilayer Network Audit (N in {10, 20}),
Reconciliation of 96 vs 99 network days, and Falsification Gate H6
(Tie-Aware Uniform & Label-Permutation Nulls, Churn, Split-Half Disattenuation,
and Sleeping vs Always-Awake Stratification).

Strictly read-only on runs/ and eridu/.
"""
from __future__ import annotations

import collections
import csv
import json
import math
import random
import re
import statistics
import time
from pathlib import Path
from typing import Any

MANIFEST = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\manifest.json")
RUNS_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")
OUT_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\switchboard")

SEAT_RE = re.compile(r"\bAgent-\d+\b")

FLAGSHIP_17 = [
    "astra-castle-n20-02", "astra-castle-n20-01", "sol-castle-n20-01", "sol-castle-n20-02",
    "neon-castle-n20-01", "neon-castle-n20-02", "hydrogen-castle-n20-01", "hydrogen-castle-n20-06",
    "opus-contrib-n20-02", "opus-contrib-n20-03", "terra-castle-n20-02",
    "astra-castle-n10-01", "astra-castle-n10-02", "sol-castle-n10-01",
    "neon-castle-n10-01", "neon-contrib-n10-01", "hydrogen-castle-n10-01",
]
SAMPLE_DAYS = [10, 15, 20, 25, 30, 35, 40, 50, 60, 75, 90]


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


def tie_aware_match_prob(vec_a: list[int], vec_b: list[int]) -> float:
    ma = max(vec_a)
    mb = max(vec_b)
    if ma <= 0 or mb <= 0:
        return float("nan")
    A = {i for i, v in enumerate(vec_a) if v == ma}
    B = {i for i, v in enumerate(vec_b) if v == mb}
    return len(A & B) / (len(A) * len(B))


def is_unique_top(vec: list[int]) -> bool:
    mx = max(vec)
    if mx <= 0:
        return False
    return sum(1 for v in vec if v == mx) == 1


def tie_aware_distinct_hubs(vecs: list[list[int]]) -> tuple[float, float]:
    """
    Returns (expected_distinct_under_random_tie_break, prob_all_k_distinct_under_random_tie_break).
    Exact analytical formula for k=4 sets of winners!
    """
    sets = []
    for v in vecs:
        mx = max(v)
        if mx <= 0:
            return (0.0, 0.0)
        sets.append([i for i, x in enumerate(v) if x == mx])
    # Exact when product of sizes is reasonable, else sample 200
    prod = 1
    for s in sets:
        prod *= len(s)
    if prod <= 256:
        tot_d = 0
        all_k = 0
        k = len(sets)
        def rec(idx: int, chosen: list[int]) -> None:
            nonlocal tot_d, all_k
            if idx == k:
                nd = len(set(chosen))
                tot_d += nd
                if nd == k:
                    all_k += 1
                return
            for x in sets[idx]:
                chosen.append(x)
                rec(idx + 1, chosen)
                chosen.pop()
        rec(0, [])
        return tot_d / prod, all_k / prod
    else:
        rng = random.Random(42)
        k = len(sets)
        tot_d = 0
        all_k = 0
        nsamp = 200
        for _ in range(nsamp):
            chosen = [rng.choice(s) for s in sets]
            nd = len(set(chosen))
            tot_d += nd
            if nd == k:
                all_k += 1
        return tot_d / nsamp, all_k / nsamp


def extract_seat_refs_ast(obj: Any, out_set: set[str]) -> None:
    if isinstance(obj, str):
        for m in SEAT_RE.findall(obj):
            out_set.add(m)
    elif isinstance(obj, list):
        for item in obj:
            extract_seat_refs_ast(item, out_set)
    elif isinstance(obj, dict):
        for v in obj.values():
            extract_seat_refs_ast(v, out_set)


def scan_run_events(run_id: str, n_seats: int) -> dict[str, Any]:
    obs = RUNS_DIR / run_id / "export" / "observer"
    seats = [f"Agent-{i+1}" for i in range(n_seats)]
    seat_set = set(seats)
    seat_idx = {s: i for i, s in enumerate(seats)}

    # Load day-100 snapshot once for msg_sender_by_id & static AST cross-seat references
    msg_sender_by_id: dict[str, str] = {}
    pw_static_vec = [0] * n_seats
    snap100_p = obs / "snapshots" / "day-100.json"
    if snap100_p.is_file():
        with open(snap100_p, encoding="utf-8") as f:
            snap = json.load(f)
        for mid, m in (snap.get("messages") or {}).items():
            sender = m.get("from") or m.get("sender") or m.get("seat")
            if sender in seat_set:
                msg_sender_by_id[mid] = sender
        for s in seats:
            sd = (snap.get("seats") or {}).get(s, {})
            mach = ((sd.get("auto") or {}).get("machine")) or {}
            pols = mach.get("policies") or {}
            sigs = mach.get("signals") or {}
            pl = list(pols.values()) if isinstance(pols, dict) else (pols if isinstance(pols, list) else [])
            sl = list(sigs.values()) if isinstance(sigs, dict) else (sigs if isinstance(sigs, list) else [])
            for p in pl:
                refs: set[str] = set()
                extract_seat_refs_ast(p.get("when"), refs)
                extract_seat_refs_ast(p.get("do"), refs)
                extract_seat_refs_ast(p.get("else"), refs)
                for t in refs:
                    if t in seat_set and t != s:
                        pw_static_vec[seat_idx[s]] += 1
                        pw_static_vec[seat_idx[t]] += 1
            for sg in sl:
                refs = set()
                extract_seat_refs_ast(sg.get("expr"), refs)
                for t in refs:
                    if t in seat_set and t != s:
                        pw_static_vec[seat_idx[s]] += 1
                        pw_static_vec[seat_idx[t]] += 1

    days_out: list[dict[str, Any]] = []
    # Also save early Talk (D1-30) and late PW/AutoTrade (D60-100) edge lists for Conway's Law test
    early_talk_edges: dict[str, int] = collections.Counter()
    late_pw_edges: dict[str, int] = collections.Counter()
    late_at_edges: dict[str, int] = collections.Counter()
    total_awake_agent_days = 0

    for dnum in range(1, 101):
        ev_p = obs / "events" / f"day-{dnum:03d}.jsonl"
        if not ev_p.is_file():
            continue

        talk_vec = [0] * n_seats
        pw_vec = [0] * n_seats
        dt_vec = [0] * n_seats
        at_vec = [0] * n_seats
        talk_edges_n = 0
        pw_pairs_set: set[tuple[str, str]] = set()
        dt_transfers = 0
        at_transfers = 0
        bcast_n = 0
        posts_n = 0
        awake_set: set[str] = set()

        with open(ev_p, encoding="utf-8") as ef:
            for line in ef:
                if (
                    '"message_queued"' not in line
                    and '"post_published"' not in line
                    and '"resource_flow"' not in line
                    and '"reads"' not in line
                    and '"wake_resolved"' not in line
                    and '"signal_written"' not in line
                    and '"library_imported"' not in line
                ):
                    continue
                e = json.loads(line)
                et = e.get("type")
                d = e.get("data") or {}
                seat = e.get("seat") or d.get("seat")
                if et == "wake_resolved":
                    if seat in seat_set:
                        awake_set.add(seat)
                elif et == "post_published":
                    posts_n += 1
                elif et == "message_queued":
                    sender = seat or d.get("from") or d.get("sender")
                    if sender not in seat_set:
                        continue
                    is_bc = bool(d.get("broadcast")) or d.get("to") == "all"
                    if is_bc:
                        bcast_n += 1
                    else:
                        to = d.get("to")
                        tos = to if isinstance(to, list) else ([to] if to else [])
                        for rec in tos:
                            if rec in seat_set and rec != sender:
                                talk_vec[seat_idx[sender]] += 1
                                talk_vec[seat_idx[rec]] += 1
                                talk_edges_n += 1
                                if dnum <= 30:
                                    a, b = sorted((sender, rec))
                                    early_talk_edges[f"{a}|{b}"] += 1
                elif et in ("policy_fired", "policy_evaluated", "signal_evaluated"):
                    if seat not in seat_set:
                        continue
                    reads = d.get("reads")
                    if reads:
                        for r in reads:
                            if not isinstance(r, dict):
                                continue
                            kind = r.get("kind")
                            if kind == "listings" and isinstance(r.get("seats"), list):
                                for peer in r["seats"]:
                                    if peer in seat_set and peer != seat:
                                        pw_vec[seat_idx[seat]] += 1
                                        pw_vec[seat_idx[peer]] += 1
                                        pw_pairs_set.add((seat, peer))
                                        if dnum >= 60:
                                            a, b = sorted((seat, peer))
                                            late_pw_edges[f"{a}|{b}"] += 1
                            elif kind in ("best_listing", "listing", "flag"):
                                peer = r.get("seat")
                                if peer in seat_set and peer != seat:
                                    pw_vec[seat_idx[seat]] += 1
                                    pw_vec[seat_idx[peer]] += 1
                                    pw_pairs_set.add((seat, peer))
                                    if dnum >= 60:
                                        a, b = sorted((seat, peer))
                                        late_pw_edges[f"{a}|{b}"] += 1
                            elif kind == "signal" and isinstance(r.get("ref"), str):
                                m = SEAT_RE.search(r["ref"])
                                if m and m.group(0) in seat_set and m.group(0) != seat:
                                    peer = m.group(0)
                                    pw_vec[seat_idx[seat]] += 1
                                    pw_vec[seat_idx[peer]] += 1
                                    pw_pairs_set.add((seat, peer))
                                    if dnum >= 60:
                                        a, b = sorted((seat, peer))
                                        late_pw_edges[f"{a}|{b}"] += 1
                            elif kind == "request":
                                peer = r.get("sender")
                                if peer not in seat_set and isinstance(r.get("message"), str):
                                    peer = msg_sender_by_id.get(r["message"])
                                if peer in seat_set and peer != seat:
                                    pw_vec[seat_idx[seat]] += 1
                                    pw_vec[seat_idx[peer]] += 1
                                    pw_pairs_set.add((seat, peer))
                                    if dnum >= 60:
                                        a, b = sorted((seat, peer))
                                        late_pw_edges[f"{a}|{b}"] += 1
                elif et == "signal_written":
                    writer = d.get("writer_seat") or d.get("writer") or d.get("by") or d.get("from")
                    if seat in seat_set and writer in seat_set and writer != seat:
                        pw_vec[seat_idx[writer]] += 1
                        pw_vec[seat_idx[seat]] += 1
                        pw_pairs_set.add((writer, seat))
                        if dnum >= 60:
                            a, b = sorted((writer, seat))
                            late_pw_edges[f"{a}|{b}"] += 1
                elif et == "library_imported":
                    author = d.get("author") or d.get("import_author") or d.get("from")
                    if seat in seat_set and author in seat_set and author != seat:
                        pw_vec[seat_idx[seat]] += 1
                        pw_vec[seat_idx[author]] += 1
                        pw_pairs_set.add((seat, author))
                        if dnum >= 60:
                            a, b = sorted((seat, author))
                            late_pw_edges[f"{a}|{b}"] += 1
                elif et == "resource_flow":
                    cause = d.get("cause")
                    qty = d.get("qty", 0)
                    cp = d.get("counterpart")
                    if cause in ("give", "take") and qty < 0 and seat in seat_set and cp in seat_set and cp != seat:
                        amt = abs(int(qty))
                        by_pol = (e.get("phase") == "policies") or bool(e.get("cause_eid")) or bool(d.get("policy"))
                        if by_pol:
                            at_vec[seat_idx[seat]] += amt
                            at_vec[seat_idx[cp]] += amt
                            at_transfers += 1
                            if dnum >= 60:
                                a, b = sorted((seat, cp))
                                late_at_edges[f"{a}|{b}"] += amt
                        else:
                            dt_vec[seat_idx[seat]] += amt
                            dt_vec[seat_idx[cp]] += amt
                            dt_transfers += 1

        total_awake_agent_days += len(awake_set)
        days_out.append({
            "d": dnum,
            "awake": len(awake_set),
            "talk_edges": talk_edges_n,
            "bcast": bcast_n,
            "posts": posts_n,
            "pw_edges": len(pw_pairs_set),
            "dt_transfers": dt_transfers,
            "at_transfers": at_transfers,
            "talk": talk_vec,
            "pw": pw_vec,
            "dt": dt_vec,
            "at": at_vec,
        })

    return {
        "run_id": run_id,
        "n_seats": n_seats,
        "awake_frac": total_awake_agent_days / (100.0 * n_seats),
        "pw_static_d100": pw_static_vec,
        "early_talk_edges": dict(early_talk_edges),
        "late_pw_edges": dict(late_pw_edges),
        "late_at_edges": dict(late_at_edges),
        "days": days_out,
    }


def main() -> None:
    t0 = time.time()
    with open(MANIFEST, encoding="utf-8") as f:
        m = json.load(f)
    large = [
        d for d in m["directories"]
        if d["category"] in ("complete_100d_frontier", "complete_100d_special")
        and d["n_agents"] in (10, 20)
    ]
    print(f"Scanning all {len(large)} complete N in {{10, 20}} runs across Days 1..100...", flush=True)

    runs_data: list[dict[str, Any]] = []
    for i, d in enumerate(sorted(large, key=lambda x: x["run_id"]), 1):
        rd = scan_run_events(d["run_id"], d["n_agents"])
        rd["model_family"] = d["model_family"]
        rd["framing"] = d["framing"]
        rd["in_viewer_199"] = d["in_viewer_199"]
        rd["d100_score"] = d["d100_score"]
        runs_data.append(rd)
        if i % 15 == 0 or i == len(large):
            print(f"  [{i}/{len(large)}] elapsed={time.time()-t0:.1f}s", flush=True)

    # Save compact cache for Conway's Law / Centrality / Figure 5
    cache_path = OUT_DIR / "network_cache_69runs.json"
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(runs_data, f)
    print(f"Saved {cache_path} ({cache_path.stat().st_size/1e6:.2f} MB)", flush=True)

    # Helper to classify awake stratum
    def awake_stratum(frac: float) -> str:
        if frac < 0.60:
            return "sleeping_lt60"
        elif frac < 0.80:
            return "mixed_60_80"
        return "always_awake_ge80"

    # Build day-level records & CSV rows
    csv_rows: list[dict[str, Any]] = []
    all_day_recs: list[dict[str, Any]] = []
    for rd in runs_data:
        strat = awake_stratum(rd["awake_frac"])
        for dy in rd["days"]:
            a4 = (dy["talk_edges"] >= 3 and dy["pw_edges"] >= 3 and dy["dt_transfers"] >= 3 and dy["at_transfers"] >= 3)
            n_act = sum([dy["talk_edges"] >= 3, dy["pw_edges"] >= 3, dy["dt_transfers"] >= 3, dy["at_transfers"] >= 3])
            rec = {
                "run_id": rd["run_id"],
                "model_family": rd["model_family"],
                "framing": rd["framing"],
                "n_seats": rd["n_seats"],
                "in_viewer_199": rd["in_viewer_199"],
                "awake_frac_run": rd["awake_frac"],
                "awake_stratum": strat,
                "day": dy["d"],
                "awake_today": dy["awake"],
                "talk_edges": dy["talk_edges"],
                "pw_edges": dy["pw_edges"],
                "dt_transfers": dy["dt_transfers"],
                "at_transfers": dy["at_transfers"],
                "n_active_layers": n_act,
                "all4_active": a4,
                "talk": dy["talk"],
                "pw": dy["pw"],
                "dt": dy["dt"],
                "at": dy["at"],
            }
            all_day_recs.append(rec)
            if dy["d"] in SAMPLE_DAYS or a4:
                ta_m = tie_aware_match_prob(dy["talk"], dy["at"]) if (dy["talk_edges"] >= 3 and dy["at_transfers"] >= 3) else float("nan")
                tp_m = tie_aware_match_prob(dy["talk"], dy["pw"]) if (dy["talk_edges"] >= 3 and dy["pw_edges"] >= 3) else float("nan")
                da_m = tie_aware_match_prob(dy["dt"], dy["at"]) if (dy["dt_transfers"] >= 3 and dy["at_transfers"] >= 3) else float("nan")
                pa_m = tie_aware_match_prob(dy["pw"], dy["at"]) if (dy["pw_edges"] >= 3 and dy["at_transfers"] >= 3) else float("nan")
                uniq4 = int(all(is_unique_top(dy[k]) for k in ("talk", "pw", "dt", "at"))) if a4 else 0
                dist_exp, all4_p = tie_aware_distinct_hubs([dy["talk"], dy["pw"], dy["dt"], dy["at"]]) if a4 else (float("nan"), float("nan"))
                csv_rows.append({
                    "run_id": rd["run_id"],
                    "model_family": rd["model_family"],
                    "framing": rd["framing"],
                    "n_seats": rd["n_seats"],
                    "in_viewer_199": int(rd["in_viewer_199"]),
                    "awake_frac_run": round(rd["awake_frac"], 4),
                    "awake_stratum": strat,
                    "day": dy["d"],
                    "in_sample_11d": int(dy["d"] in SAMPLE_DAYS),
                    "awake_today": dy["awake"],
                    "talk_edges": dy["talk_edges"],
                    "pw_edges": dy["pw_edges"],
                    "dt_transfers": dy["dt_transfers"],
                    "at_transfers": dy["at_transfers"],
                    "n_active_layers": n_act,
                    "all4_active": int(a4),
                    "unique_tie_free_all4": uniq4,
                    "mismatch_talk_auto": round(1.0 - ta_m, 4) if math.isfinite(ta_m) else "",
                    "mismatch_talk_pw": round(1.0 - tp_m, 4) if math.isfinite(tp_m) else "",
                    "mismatch_dt_auto": round(1.0 - da_m, 4) if math.isfinite(da_m) else "",
                    "mismatch_pw_auto": round(1.0 - pa_m, 4) if math.isfinite(pa_m) else "",
                    "uniform_null_1m1N": round(1.0 - 1.0 / rd["n_seats"], 4),
                    "expected_distinct_hubs": round(dist_exp, 4) if math.isfinite(dist_exp) else "",
                    "prob_all4_distinct": round(all4_p, 4) if math.isfinite(all4_p) else "",
                })

    csv_path = OUT_DIR / "multilayer_network_audit.csv"
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(csv_rows[0].keys()))
        w.writeheader()
        w.writerows(csv_rows)
    print(f"Wrote {csv_path} ({len(csv_rows)} rows)")

    # Reconciliation of 96 vs 99 vs 27 in historical 52-run cohort (viewer_199)
    hist_52 = [r for r in all_day_recs if r["in_viewer_199"]]
    hist_sampled_all4 = [r for r in hist_52 if r["day"] in SAMPLE_DAYS and r["all4_active"]]
    hist_flag17_d5_60_all4 = [r for r in hist_52 if r["run_id"] in FLAGSHIP_17 and 5 <= r["day"] <= 60 and r["all4_active"]]
    hist_all52_d5_60_all4 = [r for r in hist_52 if 5 <= r["day"] <= 60 and r["all4_active"]]
    exp_69_sampled_all4 = [r for r in all_day_recs if r["day"] in SAMPLE_DAYS and r["all4_active"]]
    exp_69_all_d1_100_all4 = [r for r in all_day_recs if r["all4_active"]]

    print(f"\n=== RECONCILIATION (viewer_199 52 runs vs expanded 69 runs) ===")
    print(f"  Historical 52, 11 sample days, all-4 active: {len(hist_sampled_all4)} run-days ({len({r['run_id'] for r in hist_sampled_all4})} runs)")
    print(f"  Historical 17 flagships, Days 5-60, all-4 active (event-only): {len(hist_flag17_d5_60_all4)} run-days ({len({r['run_id'] for r in hist_flag17_d5_60_all4})} runs)")
    print(f"  Historical 52, Days 5-60, all-4 active (event-only): {len(hist_all52_d5_60_all4)} run-days ({len({r['run_id'] for r in hist_all52_d5_60_all4})} runs)")
    print(f"  Expanded 69, 11 sample days, all-4 active: {len(exp_69_sampled_all4)} run-days ({len({r['run_id'] for r in exp_69_sampled_all4})} runs)")
    print(f"  Expanded 69, ALL Days 1-100, all-4 active: {len(exp_69_all_d1_100_all4)} run-days ({len({r['run_id'] for r in exp_69_all_d1_100_all4})} runs)")

    # Helper: run tie-aware permutation null (1,000 permutations) for any slice
    def eval_slice_with_null(recs: list[dict[str, Any]], label: str, n_perm: int = 1000) -> dict[str, Any]:
        if not recs:
            return {"label": label, "n_run_days": 0}
        rng = random.Random(20261223)
        pairs = [("talk", "at"), ("talk", "pw"), ("dt", "at"), ("pw", "at"), ("talk", "dt")]
        pair_stats: dict[str, Any] = {}
        for a, b in pairs:
            sub = [r for r in recs if r[f"{a}_edges" if a in ("talk", "pw") else f"{a}_transfers"] >= 3
                   and r[f"{b}_edges" if b in ("talk", "pw") else f"{b}_transfers"] >= 3]
            if not sub:
                continue
            obs_mm = [1.0 - tie_aware_match_prob(r[a], r[b]) for r in sub]
            unif_mm = [1.0 - 1.0 / r["n_seats"] for r in sub]
            rhos = [q for r in sub if (q := spearman_rho(r[a], r[b])) is not None]
            # Observed mean mismatch
            obs_mean = statistics.mean(obs_mm)
            unif_mean = statistics.mean(unif_mm)
            # Label-permutation null preserving exact tie structure & marginal vector in each run-day
            # Under independent random seat relabeling, E[match] = (|A|/N)*(|B|/N) * ... wait: exact probability
            # that a random permutation pi maps a winner in A to a winner in B is 1/N per pair, so E[1 - tmatch] = 1 - 1/N.
            # For Monte Carlo p-value of the slice mean:
            null_means = []
            # Precompute tie-set sizes for speed
            t_info = []
            for r in sub:
                va, vb = r[a], r[b]
                ma, mb = max(va), max(vb)
                na = sum(1 for v in va if v == ma)
                nb = sum(1 for v in vb if v == mb)
                t_info.append((r["n_seats"], na, nb))
            for _ in range(n_perm):
                s_mm = 0.0
                for N, na, nb in t_info:
                    # random draw of nb indices without replacement from N, count overlap with [0..na)
                    # hypergeometric expectation = na*nb/N, exact variance
                    chosen = rng.sample(range(N), nb)
                    ov = sum(1 for x in chosen if x < na)
                    s_mm += 1.0 - ov / (na * nb)
                null_means.append(s_mm / len(t_info))
            null_means.sort()
            p_gt = sum(1 for x in null_means if x >= obs_mean) / n_perm
            p_lt = sum(1 for x in null_means if x <= obs_mean) / n_perm
            pair_stats[f"{a}_vs_{b}"] = {
                "n_run_days": len(sub),
                "n_runs": len({r["run_id"] for r in sub}),
                "obs_mismatch_mean": round(obs_mean, 4),
                "uniform_null_mean": round(unif_mean, 4),
                "perm_null_mean": round(statistics.mean(null_means), 4),
                "perm_null_ci95": [round(null_means[int(0.025*n_perm)], 4), round(null_means[int(0.975*n_perm)], 4)],
                "p_obs_ge_null": round(p_gt, 4),
                "p_obs_le_null": round(p_lt, 4),
                "diff_vs_perm_null": round(obs_mean - statistics.mean(null_means), 4),
                "median_rho": round(statistics.median(rhos), 4) if rhos else None,
            }

        # All-4 distinct hubs & tie-free fraction
        a4_sub = [r for r in recs if r["all4_active"]]
        uniq_frac = sum(1 for r in a4_sub if all(is_unique_top(r[k]) for k in ("talk", "pw", "dt", "at"))) / max(1, len(a4_sub))
        obs_all4_p = []
        null_all4_p = []
        if a4_sub:
            for r in a4_sub:
                _, p4 = tie_aware_distinct_hubs([r["talk"], r["pw"], r["dt"], r["at"]])
                obs_all4_p.append(p4)
                N = r["n_seats"]
                null_all4_p.append((N * (N - 1) * (N - 2) * (N - 3)) / (N ** 4))

        return {
            "label": label,
            "n_run_days": len(recs),
            "n_runs": len({r["run_id"] for r in recs}),
            "n_all4_active": len(a4_sub),
            "pct_unique_tie_free_all4": round(uniq_frac, 4) if a4_sub else None,
            "obs_all4_distinct_mean": round(statistics.mean(obs_all4_p), 4) if obs_all4_p else None,
            "uniform_all4_distinct_mean": round(statistics.mean(null_all4_p), 4) if null_all4_p else None,
            "pairs": pair_stats,
        }

    # Evaluate slices
    slices = {
        "hist52_sampled11_all4": eval_slice_with_null(hist_sampled_all4, "Historical 52 runs, 11 sample days, all-4 active"),
        "hist17_d5_60_all4": eval_slice_with_null(hist_flag17_d5_60_all4, "Historical 17 flagships, Days 5-60, all-4 active"),
        "exp69_sampled11_all4": eval_slice_with_null(exp_69_sampled_all4, "Expanded 69 runs, 11 sample days, all-4 active"),
        "exp69_all100_all4": eval_slice_with_null(exp_69_all_d1_100_all4, "Expanded 69 runs, ALL Days 1-100, all-4 active"),
        "strat_sleeping_lt60": eval_slice_with_null([r for r in exp_69_all_d1_100_all4 if r["awake_stratum"] == "sleeping_lt60"], "Sleeping (<60% awake), all-4 active"),
        "strat_mixed_60_80": eval_slice_with_null([r for r in exp_69_all_d1_100_all4 if r["awake_stratum"] == "mixed_60_80"], "Mixed (60-80% awake), all-4 active"),
        "strat_always_awake_ge80": eval_slice_with_null([r for r in exp_69_all_d1_100_all4 if r["awake_stratum"] == "always_awake_ge80"], "Always-awake (>=80% awake), all-4 active"),
    }

    # Day-to-day hub churn within each layer across ALL 69 runs
    churn: dict[str, Any] = {}
    for layer in ("talk", "pw", "dt", "at"):
        ek = f"{layer}_edges" if layer in ("talk", "pw") else f"{layer}_transfers"
        mism = []
        rhos = []
        for rd in runs_data:
            by_d = {dy["d"]: dy for dy in rd["days"]}
            for d in range(1, 98):
                dy = by_d.get(d)
                if not dy or dy[ek] < 3:
                    continue
                for d2 in (d + 1, d + 2, d + 3):
                    dy2 = by_d.get(d2)
                    if dy2 and dy2[ek] >= 3:
                        mism.append(1.0 - tie_aware_match_prob(dy[layer], dy2[layer]))
                        q = spearman_rho(dy[layer], dy2[layer])
                        if q is not None:
                            rhos.append(q)
                        break
        churn[layer] = {
            "n_transitions": len(mism),
            "next_active_day_hub_churn": round(statistics.mean(mism), 4) if mism else None,
            "next_active_day_median_rho": round(statistics.median(rhos), 4) if rhos else None,
        }

    # Cumulative 100-day split-half reliability (odd vs even days) & disattenuated interlayer rho
    cum_reliability: dict[str, list[float]] = collections.defaultdict(list)
    cum_cross: dict[str, list[float]] = collections.defaultdict(list)
    cum_cross_disatt: dict[str, list[float]] = collections.defaultdict(list)
    cum_mismatch: dict[str, list[float]] = collections.defaultdict(list)
    for rd in runs_data:
        N = rd["n_seats"]
        odd = {k: [0] * N for k in ("talk", "pw", "dt", "at")}
        evn = {k: [0] * N for k in ("talk", "pw", "dt", "at")}
        for dy in rd["days"]:
            tgt = odd if (dy["d"] % 2 == 1) else evn
            for k in ("talk", "pw", "dt", "at"):
                for i in range(N):
                    tgt[k][i] += dy[k][i]
        full = {k: [odd[k][i] + evn[k][i] for i in range(N)] for k in ("talk", "pw", "dt", "at")}
        # Spearman-Brown corrected split-half reliability
        rel = {}
        for k in ("talk", "pw", "dt", "at"):
            r_half = spearman_rho(odd[k], evn[k])
            if r_half is not None:
                sb = (2.0 * r_half) / (1.0 + r_half) if r_half > -0.99 else None
                if sb is not None:
                    rel[k] = sb
                    cum_reliability[k].append(sb)
        for a, b in (("talk", "at"), ("talk", "pw"), ("talk", "dt"), ("dt", "at"), ("pw", "at"), ("pw", "dt")):
            if max(full[a]) > 0 and max(full[b]) > 0:
                q = spearman_rho(full[a], full[b])
                if q is not None:
                    cum_cross[f"{a}_vs_{b}"].append(q)
                    if rel.get(a, 0) > 0.05 and rel.get(b, 0) > 0.05:
                        qd = q / math.sqrt(rel[a] * rel[b])
                        cum_cross_disatt[f"{a}_vs_{b}"].append(max(-1.0, min(1.0, qd)))
                cum_mismatch[f"{a}_vs_{b}"].append(1.0 - tie_aware_match_prob(full[a], full[b]))

    cum_summary = {
        "split_half_spearman_brown_median": {k: round(statistics.median(v), 4) for k, v in cum_reliability.items() if v},
        "split_half_n": {k: len(v) for k, v in cum_reliability.items()},
        "cross_layer_rho_median": {k: round(statistics.median(v), 4) for k, v in cum_cross.items() if v},
        "cross_layer_rho_disatt_median": {k: round(statistics.median(v), 4) for k, v in cum_cross_disatt.items() if v},
        "cross_layer_rho_n": {k: len(v) for k, v in cum_cross.items()},
        "cross_layer_hub_mismatch_mean": {k: round(statistics.mean(v), 4) for k, v in cum_mismatch.items() if v},
    }

    # Temporal institutionalization curves by day (fraction of cities with >=3 edges)
    inst_curve = []
    for d in SAMPLE_DAYS:
        sub = [r for r in all_day_recs if r["day"] == d]
        n = len(sub)
        inst_curve.append({
            "day": d,
            "n_runs": n,
            "pct_talk_active": round(sum(1 for r in sub if r["talk_edges"] >= 3) / n, 4),
            "pct_pw_active": round(sum(1 for r in sub if r["pw_edges"] >= 3) / n, 4),
            "pct_dt_active": round(sum(1 for r in sub if r["dt_transfers"] >= 3) / n, 4),
            "pct_at_active": round(sum(1 for r in sub if r["at_transfers"] >= 3) / n, 4),
        })

    # Awake stratum run counts
    strat_counts = dict(collections.Counter(awake_stratum(rd["awake_frac"]) for rd in runs_data))
    strat_examples = {
        st_name: [rd["run_id"] for rd in runs_data if awake_stratum(rd["awake_frac"]) == st_name][:5]
        for st_name in strat_counts
    }

    out = {
        "n_large_runs_total": len(runs_data),
        "n_large_runs_viewer199": sum(1 for rd in runs_data if rd["in_viewer_199"]),
        "n_large_runs_new": sum(1 for rd in runs_data if not rd["in_viewer_199"]),
        "awake_stratum_counts": strat_counts,
        "awake_stratum_examples": strat_examples,
        "reconciliation": {
            "hist52_sampled11_all4_run_days": len(hist_sampled_all4),
            "hist17_d5_60_all4_run_days_event_only": len(hist_flag17_d5_60_all4),
            "hist52_d5_60_all4_run_days_event_only": len(hist_all52_d5_60_all4),
            "exp69_sampled11_all4_run_days": len(exp_69_sampled_all4),
            "exp69_all100_all4_run_days": len(exp_69_all_d1_100_all4),
            "note": "OPEN_ERIDU_PAPER_DRAFT.md cited 99 from an earlier snapshot/event parse; analyze_s7_quarterly_findings.py reproduces 96 on the 17 flagship runs; exact pure-event count on the same 17 flagships is printed above.",
        },
        "slices": slices,
        "day_to_day_hub_churn": churn,
        "cumulative_100d": cum_summary,
        "institutionalization_curve_69runs": inst_curve,
    }

    out_json = OUT_DIR / "hub_null_results.json"
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
    print(f"Wrote {out_json}")

    print("\n=== KEY H6 RESULTS ===")
    for sk in ("hist52_sampled11_all4", "exp69_sampled11_all4", "exp69_all100_all4", "strat_sleeping_lt60", "strat_always_awake_ge80"):
        s = slices[sk]
        ta = s.get("pairs", {}).get("talk_vs_at", {})
        print(f"  {sk:26s}: n={s['n_run_days']:4d} ({s['n_runs']:2d} runs) | unique4={s['pct_unique_tie_free_all4']} | "
              f"Talk!=Auto={ta.get('obs_mismatch_mean')} vs perm_null={ta.get('perm_null_mean')} {ta.get('perm_null_ci95')} p_gt={ta.get('p_obs_ge_null')} | med_rho={ta.get('median_rho')}")
    print("\n  Day-to-day churn:", churn)
    print("  Cumulative 100d:", json.dumps(cum_summary, indent=2))
    print(f"Done in {time.time()-t0:.1f}s")


if __name__ == "__main__":
    main()
