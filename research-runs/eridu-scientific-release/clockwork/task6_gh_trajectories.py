"""Extract daily Guild Halls per agent trajectories (Days 1-100) for Figure 3 Panel A."""

from __future__ import annotations

import csv
import json
import sqlite3
from contextlib import closing
from pathlib import Path

ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
OUT_CSV = ROOT / "research-runs" / "eridu-scientific-release" / "clockwork" / "guild_hall_trajectories_d1_100.csv"

RUNS = [
    ("opus56-castle-solo-01-a", "Claude Opus 5.6", 1, "solo"),
    ("opus56-castle-n2-01", "Claude Opus 5.6", 2, "team"),
    ("opus56-castle-n3-01", "Claude Opus 5.6", 3, "team"),
    ("opus56-castle-n5-01", "Claude Opus 5.6", 5, "team"),
    ("opus56-castle-n10-01", "Claude Opus 5.6", 10, "team"),
    ("astra-solo-01-c", "GPT-6.2 Astra", 1, "solo"),
    ("astra-castle-02", "GPT-6.2 Astra", 5, "team"),
    ("astra-castle-n3-02", "GPT-6.2 Astra", 3, "team"),
    ("astra-castle-n10-01", "GPT-6.2 Astra", 10, "team"),
    ("astra-castle-n10-02", "GPT-6.2 Astra", 10, "team"),
    ("sol-solo-01-b", "GPT-6.2 Sol", 1, "solo"),
    ("sol-castle-04", "GPT-6.2 Sol", 5, "team"),
    ("sol-castle-n10-01", "GPT-6.2 Sol", 10, "team"),
    ("helium-castle-solo-01-a", "Gemini Helium", 1, "solo"),
    ("helium-castle-n5-01", "Gemini Helium", 5, "team"),
    ("helium-castle-n10-01", "Gemini Helium", 10, "team"),
]


def extract_gh_series(run_id: str, n_agents: int) -> list[tuple[int, int]]:
    db_path = ROOT / "runs" / run_id / "run.sqlite"
    daily_built = {}
    with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as db:
        rows = db.execute(
            "SELECT round, record FROM events WHERE round <= 100 AND record LIKE '%building_placed%' AND record LIKE '%guild hall%'"
        ).fetchall()
    for day, raw in rows:
        try:
            ev = json.loads(raw)
        except Exception:
            continue
        if ev.get("type") == "building_placed":
            bt = (((ev.get("outcome") or {}).get("data") or {}).get("data") or {}).get("building_type") or ""
            if bt.lower() == "guild hall":
                daily_built[int(day)] = daily_built.get(int(day), 0) + 1
    cum = 0
    out = []
    for d in range(1, 101):
        cum += daily_built.get(d, 0)
        out.append((d, cum))
    return out


def main():
    rows_out = []
    for rid, model, n_ag, grp in RUNS:
        series = extract_gh_series(rid, n_ag)
        print(f"  {rid:26s} ({model:16s} N={n_ag:2d}): D100 GH={series[-1][1]:>6d} ({series[-1][1]/n_ag:>8.2f}/agent)")
        for d, cum in series:
            rows_out.append({
                "run_id": rid,
                "model_family": model,
                "n_agents": n_ag,
                "group": grp,
                "day": d,
                "guild_halls_total": cum,
                "guild_halls_per_agent": round(cum / n_ag, 4),
            })
    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows_out[0].keys()))
        w.writeheader()
        w.writerows(rows_out)
    print(f"Saved {OUT_CSV}")


if __name__ == "__main__":
    main()
