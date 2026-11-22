"""Do matched kits make dungeons pay? (E2, Sol's C39.) 10 seeds, no noise, same policy on both teams.

    python v9/probe_matched.py
"""
import statistics as st
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from calibrate import play  # noqa: E402

POLICIES = ("delver", "generalist", "matched-delver", "matched-generalist")

if __name__ == "__main__":
    tasks = [(s, p, p, 0.0, {}) for p in POLICIES for s in range(1, 11)]
    with ProcessPoolExecutor(8) as pool:
        games = list(pool.map(play, tasks))
    for p in POLICIES:
        cell = [g for g in games if g["a"] == p]
        stats = [s for g in cell for s in g["stats"]]

        def mean(key):
            return round(st.mean(s.get(key, 0) for s in stats))

        print(f"{p:<19} team total {round(st.mean(t for g in cell for t in g['totals'])):>6}"
              f" | dungeon runs {mean('dungeon_resolved'):>3} won {mean('dungeon_won'):>3} net {mean('dungeon_net'):>5}"
              f" | offering gems {mean('offering_gems'):>5} bounty {mean('offering_bounty'):>5}"
              f" | runes {mean('runes_dropped')} enchants {mean('enchants')}"
              f" | refusals {sum(len(g['refusals']) for g in cell)}")
