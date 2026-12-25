import csv
import json
from pathlib import Path
from scipy.stats import spearmanr

BASE = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release")

# 1. Patch manifest.json for neon-gen1-n10-s101 (confirmed guided special run by Ledger & Switchboard)
mpath = BASE / "manifest.json"
m = json.loads(mpath.read_text(encoding="utf-8"))
patched = False
for d in m["directories"]:
    if d["run_id"] == "neon-gen1-n10-s101":
        d["framing"] = "special_gen1"
        d["category"] = "complete_100d_special"
        if "guided_library_reuse_45_imports" not in d["notes"]:
            d["notes"].append("guided_library_reuse_45_imports")
        patched = True
if patched:
    from collections import Counter
    entries = m["directories"]
    cats = Counter(e["category"] for e in entries)
    framings = Counter(e["framing"] for e in entries if e["category"] in ("complete_100d_frontier", "complete_100d_special"))
    m["schema_version"] = "eridu-scientific-release-manifest-v1.2-reconciled"
    m["summary"]["category_counts"] = dict(cats)
    m["summary"]["framings_in_complete_100d"] = dict(framings)
    mpath.write_text(json.dumps(m, indent=2), encoding="utf-8")
    print("Manifest patched:", m["summary"]["category_counts"], m["summary"]["framings_in_complete_100d"])

# 2. Reconcile centrality vs Clockwork's verified seat_causal_influence.csv
cw = {}
with open(BASE / "clockwork" / "seat_causal_influence.csv", encoding="utf-8") as f:
    for r in csv.DictReader(f):
        cw[(r["run_id"], r["seat"])] = {
            "delta_total": float(r["delta_total"]),
            "shapley_total": float(r["shapley_total"]) if r["shapley_total"] else None,
        }

sw_by_run = {}
with open(BASE / "switchboard" / "centrality_vs_shapley.csv", encoding="utf-8") as f:
    for r in csv.DictReader(f):
        key = (r["run_id"], r["seat"])
        if key in cw:
            r["cw_delta_total"] = cw[key]["delta_total"]
            r["cw_shapley_total"] = cw[key]["shapley_total"]
            sw_by_run.setdefault(r["run_id"], []).append(r)

print("\nReconciled Centrality vs Clockwork Verified Causal Influence (Spearman rho):")
features = ["talk_deg", "pw_deg", "dt_vol", "at_vol", "d100_wealth", "d100_buildings"]
out = {}
for rid, rows in sw_by_run.items():
    target_key = "cw_shapley_total" if all(r["cw_shapley_total"] is not None for r in rows) else "cw_delta_total"
    y = [r[target_key] for r in rows]
    res = {}
    for feat in features:
        x = [float(r[feat]) for r in rows]
        rho, p = spearmanr(x, y)
        res[feat] = {"rho": round(float(rho), 4), "p": round(float(p), 4)}
    out[rid] = {"n": len(rows), "target": target_key, "correlations": res}
    line = " | ".join(f"{k}:{v['rho']:+.2f}" for k, v in res.items())
    print(f"  {rid} ({target_key}, n={len(rows)}): {line}")

(BASE / "phase2_centrality_reconciliation.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
