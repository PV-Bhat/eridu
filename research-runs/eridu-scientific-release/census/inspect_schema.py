import json
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

MANIFEST = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\manifest.json")
data = json.loads(MANIFEST.read_text(encoding="utf-8"))

print("=== COMPLETE 100d FRONTIER COHORT COUNTS ===")
counts = defaultdict(Counter)
for d in data["directories"]:
    if d["category"] == "complete_100d_frontier":
        key = (d["model_family"], d["model_requested"], d["framing"], d["n_agents"])
        counts[key][str(d["seed"])] += 1

for k in sorted(counts):
    mf, mr, fr, n = k
    seeds = dict(sorted(counts[k].items()))
    print(f"{mf:20s} | {fr:8s} | N={n:2d} | total={sum(seeds.values()):2d} | seeds={seeds}")

print("\n=== SPECIAL 100d ===")
for d in data["directories"]:
    if d["category"] == "complete_100d_special":
        print(d["run_id"], d["model_family"], d["framing"], d["n_agents"], d["seed"], d["d100_score"])

print("\n=== SAMPLE SQLITE SCHEMA ===")
for rid in ["opus56-castle-n10-01", "helium-castle-n10-01", "sol-castle-n10-01"]:
    p = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs") / rid / "run.sqlite"
    if not p.exists():
        print(rid, "MISSING")
        continue
    con = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    cur = con.cursor()
    tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()]
    print(f"\n[{rid}] tables: {tables}")
    for t in tables:
        cols = [r[1] for r in cur.execute(f"PRAGMA table_info({t})").fetchall()]
        cnt = cur.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
        print(f"  {t} ({cnt}): {cols}")
    con.close()
