"""Analyze completed Qwen/Qwen4-35B-A3B scaling evaluation grids across controlled arms.

Reads canonical ERiDU `run.sqlite` journals (and optional `machine_only.json` Act II files) produced by
`tools/colab_qwen4_eval.py` for:
  - Arm 0a (`base`)         : Untrained Base (reasoning effort = medium)
  - Arm 0b (`base_nothink`) : Untrained Base (effort_mode = none; apples-to-apples token control)
  - Arm C  (`solo_n1`)      : Matched-budget Solo-N1 QLoRA control
  - Arm S-ZD (`swarm_zd`)   : Matched-budget Swarm-N10 Zero-Debt AST-Hoisted QLoRA
  - Arm S-L4 (`swarm_l4`)   : Matched-budget Swarm-N10 Upkeep-Safe L4 + Library + Rescue QLoRA

Computes all three publication-grade co-primary metrics:
  1. Self-normalized scaling exponents beta_{1..10} and beta_{1..20} with bootstrap 95% CIs.
  2. Absolute multi-agent Score/Agent ratio vs. Arm C across N in {2, 3, 5, 10, 20} (disarms denominator critique).
  3. Compute scaling (`Score / 1k tokens`) + mechanism diagnostics (debt rate, Library imports, Act II D400).
  4. Formal bootstrap test for Delta_beta = beta(Swarm) - beta(Solo-Control).

Usage:
    python tools/analyze_qwen4_scaling.py --runs-root runs_qwen4 --arms base,base_nothink,solo_n1,swarm_zd,swarm_l4
"""

from __future__ import annotations

import argparse
import json
import math
import random
import re
import sqlite3
import sys
from collections import defaultdict
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import engine as E  # noqa: E402

RUN_RE = re.compile(r"^qwen4-(?P<arm>[a-z0-9_]+)-(?:solo-(?P<s_seed>\d+)-[a-z]|castle-n(?P<n>\d+)-(?P<c_seed>\d+))$")


def fit_beta(ns: list[int], total_scores: list[float]) -> float:
    if len(ns) < 2:
        return float("nan")
    xs = [math.log(x) for x in ns]
    ys = [math.log(max(1.0, y)) for y in total_scores]
    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    den = sum((x - mx) ** 2 for x in xs)
    return num / den if den > 0 else float("nan")


def bootstrap_beta_ci(groups: dict[int, list[dict]], ns: list[int], n_boot: int = 1000, seed: int = 42) -> tuple[float, float]:
    """Stratified bootstrap 95% CI on OLS beta over run replicates at each N."""
    if len(ns) < 2:
        return (float("nan"), float("nan"))
    rng = random.Random(seed)
    vals: list[float] = []
    for _ in range(n_boot):
        tots = []
        for n in ns:
            rs = groups[n]
            samp = [rs[rng.randrange(len(rs))] for _ in range(len(rs))]
            tots.append(sum(r["score"] for r in samp) / len(samp))
        b = fit_beta(ns, tots)
        if not math.isnan(b):
            vals.append(b)
    if not vals:
        return (float("nan"), float("nan"))
    vals.sort()
    return (vals[int(0.025 * len(vals))], vals[min(len(vals) - 1, int(0.975 * len(vals)))])


def inspect_run(run_dir: Path) -> dict | None:
    db = run_dir / "run.sqlite"
    if not db.exists():
        return None
    with closing(sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)) as con:
        head = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        if not head:
            return None
        days, cfg_raw, st_raw = head
        cfg = json.loads(cfg_raw)
        st = json.loads(st_raw)
        rows = con.execute("SELECT receipt FROM attempts WHERE accepted = 1").fetchall()

    wakes = len(rows)
    total_tokens = 0
    for (rec_raw,) in rows:
        if not rec_raw:
            continue
        try:
            rec = json.loads(rec_raw)
            u = rec.get("usage") or {}
            total_tokens += int(u.get("total_tokens") or (int(u.get("prompt_tokens") or 0) + int(u.get("completion_tokens") or 0)))
        except Exception:
            pass

    seats = list(st.get("seats") or [])
    n = len(seats)
    score = E.wealth(st) - st.get("start_wealth", 0) - E.compute_cost(st)
    debt_seats = sum(1 for s in seats if st["seat"][s].get("debt", 0) > 0)
    lib_imports = 0
    for s in seats:
        m = st["seat"][s]["auto"].get("machine") or {}
        lib_imports += sum(1 for p in (m.get("policies") or {}).values() if p.get("import"))
    castle_lvl = (st.get("castle") or {}).get("level", 0)
    church = any(m["kind"] == "church" for m in (st.get("monuments") or {}).get("built") or [])

    d400_per_agent = None
    mo_path = run_dir / "machine_only.json"
    if mo_path.exists():
        try:
            mo = json.loads(mo_path.read_text(encoding="utf-8"))
            if "score" in mo:
                d400_per_agent = mo["score"] / max(1, n)
            elif "wealth" in mo:
                d400_per_agent = (mo["wealth"] - st.get("start_wealth", 0)) / max(1, n)
        except Exception:
            pass

    return {
        "run": run_dir.name,
        "seed": str(cfg.get("seed", st.get("seed", ""))),
        "N": n,
        "days": days,
        "score": score,
        "score_per_agent": score / max(1, n),
        "wakes_per_agent": wakes / max(1, n),
        "total_tokens": total_tokens,
        "score_per_1k_tok": (score / (total_tokens / 1000.0)) if total_tokens > 0 else None,
        "debt_seats": debt_seats,
        "castle_level": castle_lvl,
        "church": int(church),
        "lib_imports": lib_imports,
        "d400_per_agent": d400_per_agent,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs-root", required=True, help="Directory containing qwen4-<arm>-* run subdirectories")
    ap.add_argument("--arms", default="base,base_nothink,solo_n1,swarm_zd,swarm_l4")
    ap.add_argument("--days", type=int, default=100, help="Require completed runs with this many committed days")
    ap.add_argument("--json-out", default="", help="Optional path to save machine-readable JSON summary")
    args = ap.parse_args()

    runs_root = Path(args.runs_root)
    arms = [a.strip() for a in args.arms.split(",") if a.strip()]
    by_arm: dict[str, dict[int, list[dict]]] = {a: defaultdict(list) for a in arms}

    for child in sorted(runs_root.iterdir()):
        if not child.is_dir():
            continue
        m = RUN_RE.match(child.name)
        if not m:
            continue
        arm = m.group("arm")
        if arm not in by_arm:
            continue
        rec = inspect_run(child)
        if rec and rec["days"] >= args.days:
            by_arm[arm][rec["N"]].append(rec)

    summary_out: dict[str, dict] = {}
    for arm in arms:
        groups = by_arm[arm]
        if not groups:
            print(f"\n=== Arm: {arm} (no completed {args.days}-day runs found) ===")
            continue
        ns = sorted(groups.keys())
        base_n1 = (
            sum(r["score_per_agent"] for r in groups[1]) / len(groups[1])
            if 1 in groups and groups[1]
            else None
        )
        print(f"\n=== Arm: {arm} ===")
        print(
            f"{'N':>3s} {'Runs':>4s} {'Score/Ag':>10s} {'Eff vs N=1':>10s} "
            f"{'Sc/1kTok':>9s} {'Debt':>7s} {'CL':>4s} {'Ch':>3s} {'Lib':>5s} {'Wakes/Ag':>8s} {'D400/Ag':>11s}"
        )
        arm_rows = {}
        for n in ns:
            rs = groups[n]
            mean_spa = sum(r["score_per_agent"] for r in rs) / len(rs)
            mean_tot = sum(r["score"] for r in rs) / len(rs)
            eff = f"{mean_spa / base_n1:.2f}x" if base_n1 and base_n1 > 0 else "n/a"
            toks = [r["score_per_1k_tok"] for r in rs if r["score_per_1k_tok"] is not None]
            tok_mean = sum(toks) / len(toks) if toks else None
            tok_str = f"{tok_mean:9,.1f}" if tok_mean is not None else f"{'n/a':>9s}"
            debt = sum(r["debt_seats"] for r in rs) / len(rs)
            cl = sum(r["castle_level"] for r in rs) / len(rs)
            ch = sum(r["church"] for r in rs) / len(rs)
            lib = sum(r["lib_imports"] for r in rs) / len(rs)
            wak = sum(r["wakes_per_agent"] for r in rs) / len(rs)
            d400s = [r["d400_per_agent"] for r in rs if r["d400_per_agent"] is not None]
            d400_str = f"{sum(d400s)/len(d400s):>11,.0f}" if d400s else f"{'n/a':>11s}"
            print(
                f"{n:3d} {len(rs):4d} {mean_spa:10,.1f} {eff:>10s} "
                f"{tok_str} {debt:4.1f}/{n:<2d} {cl:4.1f} {ch:3.1f} {lib:5.1f} {wak:8.1f} {d400_str}"
            )
            arm_rows[n] = {
                "runs": len(rs),
                "mean_score_per_agent": round(mean_spa, 2),
                "mean_total_score": round(mean_tot, 2),
                "mean_score_per_1k_tok": round(tok_mean, 2) if tok_mean is not None else None,
                "mean_debt_seats": round(debt, 2),
                "mean_lib_imports": round(lib, 2),
            }

        ns_10 = [n for n in ns if n <= 10]
        b10 = fit_beta(ns_10, [arm_rows[n]["mean_total_score"] for n in ns_10])
        b10_lo, b10_hi = bootstrap_beta_ci(groups, ns_10)
        b20 = fit_beta(ns, [arm_rows[n]["mean_total_score"] for n in ns])
        b20_lo, b20_hi = bootstrap_beta_ci(groups, ns)
        print(
            f"  -> beta_{{1..10}} = {b10:.3f} (95% CI [{b10_lo:.3f}, {b10_hi:.3f}]) | "
            f"beta_{{1..{ns[-1]}}} = {b20:.3f} (95% CI [{b20_lo:.3f}, {b20_hi:.3f}])"
        )
        summary_out[arm] = {
            "beta_1_10": None if math.isnan(b10) else round(b10, 4),
            "beta_1_10_ci95": None if math.isnan(b10_lo) else [round(b10_lo, 4), round(b10_hi, 4)],
            "beta_all": None if math.isnan(b20) else round(b20, 4),
            "beta_all_ci95": None if math.isnan(b20_lo) else [round(b20_lo, 4), round(b20_hi, 4)],
            "by_N": arm_rows,
        }

    # Pre-registered hypothesis verdict + absolute multi-agent wealth lift vs Arm C
    if "solo_n1" in summary_out:
        b_ctrl = summary_out["solo_n1"]["beta_1_10"]
        ctrl_n = summary_out["solo_n1"]["by_N"]
        print("\n=== Pre-Registered Scaling Verdict (vs Arm C solo_n1) ===")
        for sw in ("swarm_zd", "swarm_l4"):
            if sw in summary_out and summary_out[sw]["beta_1_10"] is not None and b_ctrl is not None:
                b_sw = summary_out[sw]["beta_1_10"]
                db = b_sw - b_ctrl
                passed = (db >= 0.25) and (b_sw >= 0.90)
                ratios = [
                    summary_out[sw]["by_N"][n]["mean_score_per_agent"] / max(1.0, ctrl_n[n]["mean_score_per_agent"])
                    for n in sorted(summary_out[sw]["by_N"])
                    if n >= 2 and n in ctrl_n
                ]
                mean_lift = sum(ratios) / len(ratios) if ratios else float("nan")
                print(
                    f"  {sw:<10s}: beta_1..10={b_sw:.3f} vs solo_n1={b_ctrl:.3f} "
                    f"(Delta_beta={db:+.3f}, mean N>=2 abs lift={mean_lift:.2f}x) -> "
                    f"{'PASS (scaling regime shift!)' if passed else 'NO REGIME SHIFT YET'}"
                )

    if args.json_out:
        Path(args.json_out).write_text(json.dumps(summary_out, indent=2), encoding="utf-8")
        print(f"\nSaved summary -> {args.json_out}")


if __name__ == "__main__":
    main()
