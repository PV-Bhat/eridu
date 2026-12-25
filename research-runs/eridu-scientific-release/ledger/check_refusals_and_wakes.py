import json
from collections import Counter
from pathlib import Path

RUNS = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")

def check_run(run_id):
    ev_dir = RUNS / run_id / "export" / "observer" / "events"
    ar = 0
    pf_total = 0
    pf_outcomes = Counter()
    for jf in sorted(ev_dir.glob("day-*.jsonl")):
        with jf.open("r", encoding="utf-8") as f:
            for line in f:
                ev = json.loads(line)
                t = ev.get("type")
                d = ev.get("data") or {}
                if t == "action_refused":
                    ar += 1
                elif t == "policy_fired":
                    pf_total += 1
                    pf_outcomes[str(d.get("outcome"))] += 1
    pf_ref = pf_outcomes.get("refused", 0)
    print(f"{run_id:28s}: action_refused={ar:4d}, policy_fired={pf_total:5d}, outcomes={dict(pf_outcomes)}, sum_ar+pf_ref={ar+pf_ref:4d}")

print("=== Opus 5.5 N=10 Refusal Reconciliation ===")
for rid in ["opus-castle-n10-01", "opus-castle-n10-02", "opus-contrib-n10-01", "opus-contrib-n10-02", "opus-contrib-n10-03", "opus-contrib-n10-04"]:
    if (RUNS / rid / "export" / "observer" / "events").exists():
        check_run(rid)
    else:
        print(f"{rid}: no observer events dir")

print("\n=== Helium N=10 Wake Util Breakdown ===")
import csv
with open(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\ledger\resource_ledger.csv", encoding="utf-8") as f:
    for r in csv.DictReader(f):
        if r["model_family"] == "Gemini Helium" and r["n_agents"] == "10":
            print(f"  {r['run_id']:28s} ({r['framing']:8s}): wakes={r['committed_wakes']:>4s} ({r['wake_util_pct']}%), score={r['d100_score']}, W_low={r['W_eff_low']}, W_high={r['W_eff_high']}")
        if r["model_family"] == "GPT-6.2 Sol" and r["n_agents"] == "10":
            print(f"  {r['run_id']:28s} ({r['framing']:8s}): wakes={r['committed_wakes']:>4s} ({r['wake_util_pct']}%), score={r['d100_score']}, W_low={r['W_eff_low']}, W_high={r['W_eff_high']}")
