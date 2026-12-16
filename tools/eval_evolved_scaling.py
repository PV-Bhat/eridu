"""Zero-Shot Cross-Scale Evaluator for Evolved E-10 Policy+Signal Webs.

Evaluates one or more evolved `champion.json` webs across unseen team sizes
N in {1, 2, 3, 5, 10, 20} on fresh held-out evaluation seeds (default `5,6,7`,
strictly disjoint from Gen-0 extraction seeds `1..4` and evolution seeds `101..103`),
computes OLS power-law scaling exponents beta (Score ~ N^beta), and optionally
projects Day-400 machine_only wealth.

Usage:
    python tools/eval_evolved_scaling.py \
        --champion Evolve-N10=data/evolve_n10/champion.json \
        --seats 1,2,3,5,10,20 --seeds 5,6,7 --out data/evolved_scaling_eval.json
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools.evolve_e10_webs import _eval_one_seed  # noqa: E402


def _fit_beta(points: list[tuple[int, float]]) -> dict:
    """OLS fit of log(TotalScore) = a + beta * log(N) for positive points."""
    pts = [(n, sc) for n, sc in points if n > 0 and sc > 0]
    if len(pts) < 2:
        return {"beta": None, "r2": None, "n_pts": len(pts)}
    xs = [math.log(n) for n, _ in pts]
    ys = [math.log(sc) for _, sc in pts]
    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    syy = sum((y - my) ** 2 for y in ys)
    if sxx == 0:
        return {"beta": None, "r2": None, "n_pts": len(pts)}
    beta = sxy / sxx
    r2 = (sxy * sxy) / (sxx * syy) if syy > 0 else 1.0
    return {"beta": round(beta, 4), "r2": round(r2, 4), "n_pts": len(pts)}


def _worker(job: tuple[str, dict, int, str, int]) -> tuple[str, int, str, dict]:
    label, genome, n_seats, seed, days = job
    res = _eval_one_seed(genome, n_seats, seed, days)
    return label, n_seats, seed, res


def main() -> None:
    ap = argparse.ArgumentParser(description="Evaluate evolved E-10 champions across N=1..20 on unseen seeds")
    ap.add_argument("--champion", action="append", required=True, help="label=path/to/champion.json (repeatable)")
    ap.add_argument("--seats", default="1,2,3,5,10,20")
    ap.add_argument("--seeds", default="5,6,7")
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--out", type=Path, default=None)
    args = ap.parse_args()

    seat_list = [int(x.strip()) for x in args.seats.split(",") if x.strip()]
    seed_list = [x.strip() for x in args.seeds.split(",") if x.strip()]

    champs: dict[str, dict] = {}
    champ_meta: dict[str, dict] = {}
    for spec in args.champion:
        if "=" not in spec:
            raise SystemExit(f"Expected label=path, got {spec!r}")
        label, path_str = spec.split("=", 1)
        p = Path(path_str)
        if not p.is_absolute():
            p = ROOT / p
        bundle = json.loads(p.read_text(encoding="utf-8"))
        champs[label] = bundle["genome"]
        champ_meta[label] = {
            "path": str(p),
            "genome_id": bundle["genome"].get("id"),
            "generation": bundle["genome"].get("generation"),
            "description": bundle["genome"].get("description", ""),
            "train_mean_score": (bundle.get("eval") or {}).get("mean_score"),
            "train_mean_spa": (bundle.get("eval") or {}).get("mean_score_per_agent"),
            "roles": len(bundle["genome"].get("role_variants") or {}),
            "policies": len(bundle["genome"].get("policies") or []),
            "signals": len(bundle["genome"].get("signals") or []),
        }

    jobs = []
    for label, genome in champs.items():
        for n in seat_list:
            for sd in seed_list:
                jobs.append((label, genome, n, sd, args.days))

    t0 = time.perf_counter()
    raw_results: dict[str, dict[int, list[dict]]] = {
        label: {n: [] for n in seat_list} for label in champs
    }
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        futs = [pool.submit(_worker, j) for j in jobs]
        for fut in as_completed(futs):
            label, n, sd, res = fut.result()
            raw_results[label][n].append(res)

    summary: dict[str, dict] = {}
    for label in champs:
        per_n = {}
        pts_all = []
        pts_10 = []
        print(f"\n=== {label} ({champ_meta[label]['genome_id']}, roles={champ_meta[label]['roles']}, seeds={seed_list}, days={args.days}) ===")
        print(f"{'N':>4s} | {'Tot Score':>12s} | {'Score/Ag':>10s} | {'Min..Max /Ag':>19s} | {'Debt':>5s} | {'GH':>6s} | {'L4H':>6s} | {'Nodes/Lim':>13s} | {'CL1/2/3/Ch'}")
        print("-" * 105)
        for n in seat_list:
            rows = sorted(raw_results[label][n], key=lambda r: r["seed"])
            mean_tot = sum(r["score"] for r in rows) / len(rows)
            mean_spa = sum(r["score_per_agent"] for r in rows) / len(rows)
            min_spa = min(r["score_per_agent"] for r in rows)
            max_spa = max(r["score_per_agent"] for r in rows)
            mean_debt = sum(r["debt_seats"] for r in rows) / len(rows)
            mean_gh = sum(r["guild_halls"] for r in rows) / len(rows)
            mean_l4h = sum(r["l4_houses"] for r in rows) / len(rows)
            max_nodes = max(r["max_nodes_seat"] for r in rows)
            node_lim = rows[0]["node_limit"]
            bhits = sum(r["budget_hits"] for r in rows)
            cl1 = [r["castle_days"].get(1) for r in rows if r["castle_days"].get(1)]
            cl2 = [r["castle_days"].get(2) for r in rows if r["castle_days"].get(2)]
            cl3 = [r["castle_days"].get(3) for r in rows if r["castle_days"].get(3)]
            ch = [r["church_day"] for r in rows if r["church_day"]]
            mstr = (
                f"{round(sum(cl1)/len(cl1)) if cl1 else '-'}/"
                f"{round(sum(cl2)/len(cl2)) if cl2 else '-'}/"
                f"{round(sum(cl3)/len(cl3)) if cl3 else '-'}/"
                f"{round(sum(ch)/len(ch)) if ch else '-'}"
            )
            print(
                f"{n:>4d} | {mean_tot:>12,.1f} | {mean_spa:>10,.1f} | "
                f"{min_spa:>8,.0f}..{max_spa:<9,.0f} | {mean_debt:>5.1f} | "
                f"{mean_gh:>6.1f} | {mean_l4h:>6.1f} | {max_nodes:>6d}/{node_lim:<6d} | {mstr}"
                + (f"  [BUDGET_HIT={bhits}]" if bhits else "")
            )
            per_n[str(n)] = {
                "N": n,
                "mean_score": round(mean_tot, 1),
                "mean_score_per_agent": round(mean_spa, 2),
                "min_score_per_agent": min_spa,
                "max_score_per_agent": max_spa,
                "mean_debt_seats": round(mean_debt, 2),
                "mean_gh": round(mean_gh, 1),
                "mean_l4h": round(mean_l4h, 1),
                "max_nodes_seat": max_nodes,
                "node_limit": node_lim,
                "budget_hits": bhits,
                "milestones_avg": mstr,
                "per_seed": [
                    {
                        "seed": r["seed"],
                        "score": r["score"],
                        "score_per_agent": r["score_per_agent"],
                        "debt_seats": r["debt_seats"],
                        "guild_halls": r["guild_halls"],
                        "l4_houses": r["l4_houses"],
                        "castle_days": r["castle_days"],
                        "church_day": r["church_day"],
                        "max_nodes_seat": r["max_nodes_seat"],
                        "budget_hits": r["budget_hits"],
                    }
                    for r in rows
                ],
            }
            pts_all.append((n, mean_tot))
            if n <= 10:
                pts_10.append((n, mean_tot))

        b_all = _fit_beta(pts_all)
        b_10 = _fit_beta(pts_10)
        print(f"  -> Scaling exponent beta(1..10) = {b_10['beta']} (R^2={b_10['r2']}) | beta(1..{max(seat_list)}) = {b_all['beta']} (R^2={b_all['r2']})")
        summary[label] = {
            "meta": champ_meta[label],
            "seeds": seed_list,
            "days": args.days,
            "beta_1_10": b_10,
            "beta_all": b_all,
            "per_n": per_n,
        }

    elapsed = round(time.perf_counter() - t0, 2)
    print(f"\nCompleted {len(jobs)} fast_sim evaluations in {elapsed}s.")

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps({"wall_sec": elapsed, "results": summary}, indent=2), encoding="utf-8")
        print(f"Saved -> {args.out}")


if __name__ == "__main__":
    main()
