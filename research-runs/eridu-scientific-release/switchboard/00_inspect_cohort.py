import json
from pathlib import Path
from collections import Counter

MANIFEST = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\manifest.json")
RUNS_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")

with open(MANIFEST, encoding="utf-8") as f:
    m = json.load(f)

dirs = m["directories"]
complete = [d for d in dirs if d["category"] in ("complete_100d_frontier", "complete_100d_special")]
print(f"Total complete 100d runs in manifest: {len(complete)}")

large = [d for d in complete if d["n_agents"] in (10, 20)]
print(f"Total complete N in {{10, 20}}: {len(large)}")
print("By model_family and N:")
for k, v in sorted(Counter((d["model_family"], d["n_agents"], d["framing"]) for d in large).items()):
    print(f"  {k}: {v}")

# Check observer archives and sqlite presence
has_obs = 0
has_ev = 0
for d in large:
    obs = RUNS_DIR / d["run_id"] / "export" / "observer"
    if obs.is_dir():
        has_obs += 1
        if (obs / "events" / "day-001.jsonl").is_file():
            has_ev += 1
    else:
        print(f"  NO OBSERVER: {d['run_id']}")
print(f"Large runs with observer dir: {has_obs}/{len(large)}, with day-001 events: {has_ev}/{len(large)}")

# Check multi-agent unguided runs (N >= 2)
ma = [d for d in complete if d["n_agents"] and d["n_agents"] >= 2]
print(f"\nTotal complete multi-agent (N>=2): {len(ma)}")
print(f"  in_viewer_199: {sum(1 for d in ma if d['in_viewer_199'])}")
print(f"  in_v11_2: {sum(1 for d in ma if d['in_v11_2'])}")
print(f"  special framing: {[(d['run_id'], d['framing'], d['n_agents']) for d in ma if d['framing'] not in ('standard', 'contrib')]}")

# Check opus56, astra63, helium N>=10
print("\nNew large runs (not in viewer_199):")
for d in sorted(large, key=lambda x: x["run_id"]):
    if not d["in_viewer_199"]:
        obs = RUNS_DIR / d["run_id"] / "export" / "observer"
        sq = RUNS_DIR / d["run_id"] / "run.sqlite"
        print(f"  {d['run_id']:28s} {d['model_family']:16s} N={d['n_agents']:2d} {d['framing']:8s} obs={obs.is_dir()} sqlite={sq.is_file()}")
