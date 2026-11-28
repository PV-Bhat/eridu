"""Castle bot game (StewardCastle) at N seats, seed 1, 100 days: score, score per seat, wake size, milestones."""
import json, sys, tempfile, time
from pathlib import Path
REPO = Path(sys.argv[1]); N = int(sys.argv[2]); SEED = sys.argv[3] if len(sys.argv) > 3 else "1"
sys.path.insert(0, str(REPO)); sys.path.insert(0, str(REPO / "tools"))
from eridu import bots as B, runner as RN, engine as E  # noqa
from eridu.audit import audit  # noqa
from tools.run_game import PRESETS  # noqa
import machine_only as MO  # noqa
seats = [f"Agent-{i}" for i in range(1, N + 1)]
SIZES = []
class Rec(B.StewardCastle):
    def __call__(self, system, prompt, keys=None):
        SIZES.append(len(prompt)); return super().__call__(system, prompt, keys)
t = time.time()
with tempfile.TemporaryDirectory() as tmp:
    p = Path(tmp) / "run.sqlite"
    final = RN.play(p, seats, SEED, {s: Rec(s) for s in seats}, days=100, workers=1, switches=dict(PRESETS["castle"]))
    rep = audit(p)
print(json.dumps({"N": N, "seed": SEED, "score": E.score(final), "per_seat": E.score(final) // N, "audit_days": rep["days"],
                  "castle": final["castle"]["level"], "monuments": len(final["monuments"]["built"]),
                  "buildings": len(final["buildings"]), "max_prompt_chars": max(SIZES), "secs": round(time.time() - t)}), flush=True)
