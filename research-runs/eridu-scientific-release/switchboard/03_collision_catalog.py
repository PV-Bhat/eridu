"""
Switchboard Task 4: Concurrent Collision & Refusal Catalog across ALL 264
complete 100-day frontier/special runs in manifest.json.

Reconciles opus56-castle-n10-01 (424 manual action_refused + 727 policy refusals = 1,151).
Categorizes reasons into:
  - taken (listing depleted / missing / already claimed / race)
  - buyer_order_full (pilgrims/tavern/order/commission buys/needs no more)
  - project_full (great house / watchtower / castle / monument needs no more)
  - cannot_afford (not enough resources/coin/workers)
  - no_actions (no actions left)
  - syntax (invalid quantity/arg/unknown/syntax/rejected edit)
  - budget_hit (eval budget exceeded)
  - other
"""
from __future__ import annotations

import collections
import csv
import json
import time
from pathlib import Path
from typing import Any

MANIFEST = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\manifest.json")
RUNS_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")
OUT_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\switchboard")


def classify_reason(reason: str) -> str:
    r = (reason or "").lower()
    if "no actions left" in r or "no action" in r:
        return "no_actions"
    if "budget" in r:
        return "budget_hit"
    if "project needs no more" in r or "castle needs no more" in r or "monument needs no more" in r or "already built" in r or "already complete" in r:
        return "project_full"
    if "buys no more" in r or "needs no more" in r or "order is full" in r or "commission" in r and "closed" in r:
        return "taken_or_full"
    if "no listing for" in r or "nothing available" in r or "not available" in r or "already" in r or "no longer" in r or "taken" in r or "empty" in r:
        return "taken_or_full"
    if "not enough" in r or "cannot afford" in r or "insufficient" in r or "no coin" in r or "don't have" in r:
        return "cannot_afford"
    if "must be from" in r or "invalid" in r or "unknown" in r or "syntax" in r or "expected" in r or "bad " in r:
        return "syntax"
    return "other"


def main() -> None:
    t0 = time.time()
    with open(MANIFEST, encoding="utf-8") as f:
        m = json.load(f)
    complete = sorted(
        [d for d in m["directories"] if d["category"] in ("complete_100d_frontier", "complete_100d_special")],
        key=lambda x: x["run_id"],
    )
    print(f"Scanning {len(complete)} complete 100-day runs for refusals & collisions...", flush=True)

    rows: list[dict[str, Any]] = []
    cats = ["taken_or_full", "project_full", "cannot_afford", "no_actions", "syntax", "budget_hit", "other"]

    for i, d in enumerate(complete, 1):
        rid = d["run_id"]
        obs = RUNS_DIR / rid / "export" / "observer" / "events"
        if not obs.is_dir():
            continue

        man_applied = 0
        man_refused = 0
        pol_applied = 0
        pol_refused = 0
        man_cats = collections.Counter()
        pol_cats = collections.Counter()
        budget_hits = 0

        for dnum in range(1, 101):
            p = obs / f"day-{dnum:03d}.jsonl"
            if not p.is_file():
                continue
            with open(p, encoding="utf-8") as f:
                for line in f:
                    if (
                        '"action_applied"' not in line
                        and '"action_refused"' not in line
                        and '"policy_fired"' not in line
                        and '"budget"' not in line
                    ):
                        continue
                    e = json.loads(line)
                    et = e.get("type")
                    data = e.get("data") or {}
                    if et == "action_applied":
                        man_applied += 1
                    elif et == "action_refused":
                        man_refused += 1
                        man_cats[classify_reason(str(data.get("reason") or ""))] += 1
                    elif et == "policy_fired":
                        out = str(data.get("outcome") or "").lower()
                        if out == "refused":
                            pol_refused += 1
                            pol_cats[classify_reason(str(data.get("reason") or ""))] += 1
                        else:
                            pol_applied += 1
                        if data.get("budget_hit"):
                            budget_hits += 1

        tot_man = man_applied + man_refused
        tot_pol = pol_applied + pol_refused
        tot_ref = man_refused + pol_refused
        row = {
            "run_id": rid,
            "model_family": d["model_family"],
            "n_agents": d["n_agents"],
            "framing": d["framing"],
            "in_viewer_199": int(d["in_viewer_199"]),
            "manual_applied": man_applied,
            "manual_refused": man_refused,
            "manual_refusal_rate": round(man_refused / tot_man, 4) if tot_man else 0.0,
            "policy_applied": pol_applied,
            "policy_refused": pol_refused,
            "policy_refusal_rate": round(pol_refused / tot_pol, 4) if tot_pol else 0.0,
            "total_refusals": tot_ref,
            "budget_hit_events": budget_hits,
        }
        for c in cats:
            row[f"man_{c}"] = man_cats[c]
            row[f"pol_{c}"] = pol_cats[c]
        rows.append(row)

        if i % 40 == 0 or i == len(complete):
            print(f"  [{i}/{len(complete)}] elapsed={time.time()-t0:.1f}s", flush=True)

    out_csv = OUT_DIR / "collision_catalog.csv"
    with open(out_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(f"Wrote {out_csv} ({len(rows)} rows) in {time.time()-t0:.1f}s")

    # Verify opus56-castle-n10-01 reconciliation
    for r in rows:
        if r["run_id"] == "opus56-castle-n10-01":
            print(f"\nRECONCILIATION opus56-castle-n10-01: manual_refused={r['manual_refused']}, "
                  f"policy_refused={r['policy_refused']}, total={r['total_refusals']} "
                  f"(expected 424 + 727 = 1151)")

    # Print summary by model_family at N in {10, 20}
    print("\n=== REFUSAL RATES BY MODEL (N in {10, 20}) ===")
    by_m = collections.defaultdict(list)
    for r in rows:
        if r["n_agents"] in (10, 20):
            by_m[r["model_family"]].append(r)
    for mf, rs in sorted(by_m.items()):
        m_ref = sum(x["manual_refused"] for x in rs)
        m_tot = m_ref + sum(x["manual_applied"] for x in rs)
        p_ref = sum(x["policy_refused"] for x in rs)
        p_tot = p_ref + sum(x["policy_applied"] for x in rs)
        print(f"  {mf:18s} (runs={len(rs):2d}): man_ref={m_ref:5d}/{m_tot:6d} ({100*m_ref/max(1,m_tot):4.1f}%) | "
              f"pol_ref={p_ref:6d}/{p_tot:7d} ({100*p_ref/max(1,p_tot):4.1f}%)")


if __name__ == "__main__":
    main()
