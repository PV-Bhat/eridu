"""Record the viewer's test fixtures: bot games exported to viewer/fixtures/<name>/observer (no private files).

    python tools/make_fixture.py            # the committed fixtures
    python tools/make_fixture.py --scale    # viewer/fixtures/scale-run (N = 50), not committed
"""

import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from eridu import bots as B          # noqa: E402
from eridu import observer as O      # noqa: E402
from eridu import runner as RN       # noqa: E402

FULL = {"policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True, "compute": True,
        "transfers": True, "routing": True, "bank_bonus": 0, "traders": "waves"}
ROLES = ["supplier", "sleeper", "helper", "planner", "sleeper", "supplier", "helper", "sleeper"]

GAMES = {
    # a short game with a retried send, an aborted try (two failed seats on day 3) and an unparseable reply
    "bot-run": dict(n=5, days=6, seed=7, flaky={"S00": {(2, 1), (3, 1), (3, 2)}, "S01": {(3, 1), (3, 2)}},
                    garbage={"S04"}),
    # the prototype: every stage 3 and 4 mechanic and trader waves, played by role bots
    "proto-run": dict(n=8, days=20, seed=11, switches=FULL),
}
# the study's largest swarm, for scale checks; too big for git, so it is made only on request (--scale)
SCALE = {"scale-run": dict(n=50, days=12, seed=13, switches=FULL)}


def make(name, n, days, seed, flaky=None, garbage=(), switches=None):
    seats = [f"S{i:02d}" for i in range(n)]
    kinds = (B.Builder, B.Chatty, B.Idle)
    backends = {}
    flaky = flaky or {}
    peers = {"supplier": "S00", "planner": "S03", "sleeper": "S01"}
    for i, s in enumerate(seats):
        if switches:
            backends[s] = B.Auto(s, ROLES[i % len(ROLES)], peers)
            continue
        inner = B.Garbage if s in garbage else kinds[i % len(kinds)]
        backends[s] = B.Flaky(s, flaky[s], inner) if s in flaky else inner(s)
    out = ROOT / "viewer" / "fixtures" / name
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / name / "run.sqlite"
        path.parent.mkdir()
        RN.play(path, seats, seed, backends, days=days, switches=switches)
        O.export(path, Path(tmp) / "export")
        shutil.rmtree(out, ignore_errors=True)
        shutil.copytree(Path(tmp) / "export" / "observer", out / "observer")
    print(f"wrote {out}")


if __name__ == "__main__":
    for name, spec in (SCALE if "--scale" in sys.argv else GAMES).items():
        make(name, **spec)
