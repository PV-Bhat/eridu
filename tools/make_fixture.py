"""Record the viewer's test fixtures: bot games exported to viewer/fixtures/<name>/observer (no private files).

    python tools/make_fixture.py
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

GAMES = {
    # a short game with a retried send, an aborted try (two failed seats on day 3) and an unparseable reply
    "bot-run": dict(n=5, days=6, seed=7, flaky={"S00": {(2, 1), (3, 1), (3, 2)}, "S01": {(3, 1), (3, 2)}},
                    garbage={"S04"}),
}


def make(name, n, days, seed, flaky, garbage):
    seats = [f"S{i:02d}" for i in range(n)]
    kinds = (B.Builder, B.Chatty, B.Idle)
    backends = {}
    for i, s in enumerate(seats):
        inner = B.Garbage if s in garbage else kinds[i % len(kinds)]
        backends[s] = B.Flaky(s, flaky[s], inner) if s in flaky else inner(s)
    out = ROOT / "viewer" / "fixtures" / name
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / name / "run.sqlite"
        path.parent.mkdir()
        RN.play(path, seats, seed, backends, days=days)
        O.export(path, Path(tmp) / "export")
        shutil.rmtree(out, ignore_errors=True)
        shutil.copytree(Path(tmp) / "export" / "observer", out / "observer")
    print(f"wrote {out}")


if __name__ == "__main__":
    for name, spec in GAMES.items():
        make(name, **spec)
