"""Per-game health and cost from a journal's receipts (read-only): python run_stats.py runs/<game> [...]
Prints one row per game: score, agents, wakes, transport counts, accepted, payload intact, actions, odd replies,
input / cached / output / reasoning tokens, cost USD, days with no wake, failed-wake errors."""
import json, sqlite3, sys
from collections import Counter
from contextlib import closing
from pathlib import Path


def stats(run):
    run = Path(run)
    with closing(sqlite3.connect(f"file:{(run / 'run.sqlite').resolve().as_posix()}?mode=ro", uri=True)) as c:
        cfg = json.loads(c.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])
        rows = [(d, a, json.loads(r), rep) for d, a, r, rep in c.execute("SELECT day, accepted, receipt, reply FROM attempts")]
    day = max(int(f.stem[4:]) for f in (run / "export" / "observer" / "snapshots").glob("day-*.json"))
    score = json.load(open(run / "export" / "observer" / "snapshots" / f"day-{day:03d}.json", encoding="utf8"))["score"]
    u = lambda k: sum((r.get("usage") or {}).get(k, 0) for _, _, r, _ in rows)
    actions = odd = 0
    for _, _, _, rep in rows:
        try:
            actions += len(json.loads(rep).get("actions", [])) if rep else 0
        except Exception:
            odd += 1
    woke = {d for d, *_ in rows}
    return {"game": run.name, "days": day, "score": score, "agents": len(cfg["seats"]), "wakes": len(rows),
            "transport": dict(Counter(r["transport"] for _, _, r, _ in rows)), "accepted": sum(a for _, a, _, _ in rows),
            "intact": all(r.get("wake_intact") for _, _, r, _ in rows if r["transport"] == "ok"), "actions": actions,
            "odd_replies": odd, "input": u("input_tokens"), "cached": u("cached_input_tokens"), "output": u("output_tokens"),
            "reasoning": u("reasoning_tokens"), "cost_usd": round(sum(r.get("cost_usd") or 0 for _, _, r, _ in rows), 4),
            "days_without_wake": day - len(woke),
            "errors": dict(Counter(r["error"][:80] for _, _, r, _ in rows if r["error"]).most_common(3))}


if __name__ == "__main__":
    for r in sys.argv[1:]:
        print(json.dumps(stats(r)))
