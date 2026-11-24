"""A demo game for the viewer: 5 bots play the machines preset with the manual's cross-agent patterns.

Each bot installs StewardMachine's economic program on day 1, plus parts that link the agents (the manual's
EXAMPLES): a same-day supply chain, a claim, a vote, a compute request and a wake policy on a signal. On day 9
Agent-2 wakes, gives Agent-3 5 coin, drops its bread claim and changes its vote, so the viewer has edits, a cleared latch and a changed
count to show. It is data to look at, not a reference score.

    python tools/demo_programs.py --out runs/demo-programs --days 20
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from eridu import bots as B, engine as E, observer as O, runner as RN  # noqa: E402
from eridu.audit import audit  # noqa: E402
from tools.run_game import PRESETS  # noqa: E402

SEATS = [f"Agent-{i}" for i in range(1, 6)]
DELIVER_BREAD = ["deliver", ["first_order", "bread"], "bread",
                 ["min", ["-", ["stock", "bread"], 6], ["order_needs", ["first_order", "bread"], "bread"]]]


def extra(seat):
    """The cross-agent parts of each agent's program: (signals, policies, wake policy)."""
    yes = {"name": "yes", "kind": "latch", "initial": seat in ("Agent-2", "Agent-3", "Agent-4")}
    signals, policies, wake = [yes], [], None
    if seat == "Agent-1":
        signals += [{"name": "need_bread", "kind": "computed", "expr": ["<", ["stock", "bread"], 20]},
                    {"name": "votes", "kind": "computed", "initial": 0,
                     "expr": ["count_seats", ["sig", ["this_seat"], "yes"]]},
                    {"name": "deliveries", "kind": "counter", "initial": 0}]
        policies += [{"name": "bread_unless_claimed",
                      "when": ["and", ["exists", ["first_order", "bread"]], ["not", ["sig", "Agent-2", "bread_duty"]],
                               [">", ["stock", "bread"], 6]],
                      "do": [DELIVER_BREAD, ["add_signal", "deliveries", 1]]},
                     {"name": "majority", "when": [">", ["sig", "votes"], ["//", ["seat_count"], 2]],
                      "do": [["post", "The vote passed: Agent-1 builds the next weavery."]]}]
    if seat == "Agent-2":
        signals += [{"name": "bread_duty", "kind": "latch", "initial": True}]
        policies += [{"name": "my_bread", "when": ["and", ["sig", "bread_duty"], ["exists", ["first_order", "bread"]],
                                                   [">", ["stock", "bread"], 6]],
                      "do": [DELIVER_BREAD]}]
        wake = {"signals": [], "from": [], "source": "manual"}
    if seat == "Agent-3":
        signals += [{"name": "bread_sent", "kind": "pulse"}]
        policies += [{"name": "supply_a1", "when": ["and", ["sig", "Agent-1", "need_bread"], [">=", ["stock", "bread"], 10]],
                      "do": [["give", "Agent-1", "bread", 3], ["pulse", "bread_sent"]]}]
    if seat == "Agent-4":
        signals += [{"name": "need_compute", "kind": "latch", "initial": True},
                    {"name": "low_coin", "kind": "computed", "expr": ["<", ["coin"], 5]}]
        wake = {"signals": ["low_coin"], "from": [], "source": "manual", "effort": "medium"}
    if seat == "Agent-5":
        policies += [{"name": "fund_a4", "when": ["and", ["sig", "Agent-4", "need_compute"], [">", ["compute"], 4]],
                      "do": [["compute", "Agent-4", 1]]}]
    return signals, policies, wake


class DemoProgram(B.StewardMachine):
    def decide(self, state):
        day = state["day"]
        if day == 1:
            reply = super().decide(state)
            machine = reply["settings"]["machine"]
            signals, policies, wake = extra(self.seat)
            machine.setdefault("signals", {"set": []})["set"] += signals
            machine["policies"]["set"] += policies
            if wake is not None:
                reply["settings"]["wake_policy"] = wake
            if self.seat == "Agent-2":
                reply["sleep"] = {"until": 9}
            return reply
        if self.seat == "Agent-2" and day == 9:
            return {"actions": [["give", "Agent-3", "coin", 5]],
                    "settings": {"machine": {"write": [{"signal": "bread_duty", "op": "clear"},
                                                       {"signal": "yes", "op": "clear"}]}},
                    "post": "Agent-2: I stop delivering bread; Agent-1's policy takes over.",
                    "sleep": {"until": "wake_policy"}}
        return {"sleep": {"until": "wake_policy"}}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="runs/demo-programs")
    ap.add_argument("--days", type=int, default=20)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    db = out / "run.sqlite"
    if db.exists():
        db.unlink()
    final = RN.play(db, SEATS, 1, {s: DemoProgram(s) for s in SEATS}, days=a.days, switches=dict(PRESETS["machines"]))
    print("audit", audit(db) is not None, "value", E.score(final), "surplus", E.compute_surplus(final))
    O.export(db, out / "export")
    print("exported to", out / "export")


if __name__ == "__main__":
    main()
