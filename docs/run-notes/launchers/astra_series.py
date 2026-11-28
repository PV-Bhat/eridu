"""Day series for runs: score, guild halls, buildings, coin, goods, building value, castle+monument value."""
import json, sys, collections
from pathlib import Path
for run in sys.argv[1:]:
    obs = Path(run) / "export" / "observer" / "snapshots"
    print("==", Path(run).name)
    print("day   score      growth/d  halls  bldgs  coin      seats_wealth  castle+mon  workers")
    prev = None
    for d in range(5, 101, 5):
        f = obs / f"day-{d:03d}.json"
        if not f.exists(): continue
        s = json.load(open(f, encoding="utf8"))
        types = collections.Counter(b["type"] for b in s["buildings"].values())
        coin = sum(v["coin"] for v in s["seats"].values())
        sw = sum(v["wealth"] for v in s["seats"].values())
        cm = (s.get("castle") or {}).get("book_value", 0) + sum(m.get("book_value", 0) for m in (s.get("monuments") or {}).get("built", []))
        wk = sum(v.get("workers", 0) for v in s["seats"].values())
        g = "" if not prev or prev <= 0 else f"{((s['score']/prev)**(1/5)-1)*100:5.1f}%"
        print(f"{d:3d} {s['score']:>10,} {g:>8} {types.get('guild hall',0):6d} {len(s['buildings']):6d} {coin:>9,} {sw:>12,} {cm:>10,} {wk:7d}")
        prev = s["score"]
