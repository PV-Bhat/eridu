"""2,508 generated seat machines over 19 audited mock games."""

import pytest
import os
from pathlib import Path
import subprocess
import sys

from eridu import bots, engine as E, machine as M, observer as O, runner
from eridu.audit import audit
from tests.machine_reference import reference, reply
from tools.run_game import PRESETS


class MachineBot(bots.Bot):
    def decide(self, state):
        return reply(state["seats"], state["day"], self.seat)


def projection(state):
    return {s: {v["name"]: v["value"] for v in state["seat"][s]["auto"]["machine"]["signals"].values()}
            for s in state["seats"]}


@pytest.mark.slow
def test_random_machines(tmp_path):
    for n in range(2, 21):
        seats = [f"Agent-{i + 1}" for i in range(n)]
        path = tmp_path / f"{n}.sqlite"
        days = 13
        final = runner.play(path, seats, n, {s: MachineBot(s) for s in seats}, days=days,
                            switches=PRESETS["machines"])
        report = audit(path, keep_states=True)
        assert report["states"][-1] == final
        shuffled = E.new_state(list(reversed(seats)), n, days, PRESETS["machines"])
        for day in range(1, days + 1):
            before, state = report["states"][day-1:day+1]
            events = report["events"][day - 1]
            shuffled, _ = E.play_day(shuffled, {s: reply(seats, day, s, reverse=True) for s in reversed(seats)})
            assert projection(state) == projection(shuffled)
            for s in seats:
                assert state["seat"][s]["stock"] == shuffled["seat"][s]["stock"]
                assert state["seat"][s]["coin"] == shuffled["seat"][s]["coin"]
                for field in ("balance", "bonus"):
                    assert state["seat"][s]["auto"][field] == shuffled["seat"][s]["auto"][field]
                m = state["seat"][s]["auto"]["machine"]
                assert sum(e["data"].get("eval_nodes", 0) for e in events
                           if e["seat"] == s and e["phase"] == "policies") == m["nodes_used"]
                assert any(e["type"] == "machine_work" and e["seat"] == s
                           and e["data"]["stage"] == "save" and e["data"]["eval_nodes"] > 0 for e in events)
                assert m["nodes_used"] <= M.seat_node_budget(state)
            if day > 1:
                expected, branches = reference(E.open_day(before), {s: reply(seats, day, s) for s in seats})
                assert projection(state) == expected
                assert branches == {(e["seat"], e["data"]["name"], e["data"]["branch"]) for e in events
                                    if e["type"] == "policy_fired"}
                fired = [(e["seat"], e["data"]["policy"]) for e in events if e["type"] == "policy_fired"]
                assert len(fired) == len(set(fired))
            old, snap = O.snapshot(before), O.snapshot(state)
            snap["phases"] = O.phase_states(old, events)
            O.reconcile(day, state, snap)
            O.compute_conserved(day, old, snap, events, required=True, value_first=True)

    # Replay the same committed events and states in fresh interpreters with different hash salts.
    script = "import sys; from pathlib import Path; from eridu.audit import audit; " \
             "[audit(p) for p in Path(sys.argv[1]).glob('*.sqlite')]"
    for seed in ("1", "1789"):
        subprocess.run([sys.executable, "-c", script, str(tmp_path)], cwd=Path(__file__).resolve().parents[1],
                       env={**os.environ, "PYTHONHASHSEED": seed}, check=True)
