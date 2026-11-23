"""E10 M5: causal tracing, sleeping message reads (apart from wake delivery proofs; filled requests leave
PENDING_INBOX), growing 'Your machine' wake section outside world budgets, and full audit + observer export."""

import json
import tempfile
import unittest
from pathlib import Path

from eridu import bots as B
from eridu import engine as E
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 5)]
SW = dict(PRESETS["machines"])


class TestSleepingReadsAndInboxCap(unittest.TestCase):
    def test_sleeping_machine_fills_past_pending_inbox_cap_without_faking_shown_proofs(self):
        """Agent-1 sleeps for 12 days and fills 30 requests (> PENDING_INBOX=24) from Agent-2/3/4 without ever
        blocking their inbox or faking 'shown' delivery status."""
        s = E.new_state(SEATS, 2, days=20, switches=SW)
        s["seat"]["Agent-1"]["stock"]["bread"] = 200
        s, _ = E.play_day(s, {
            "Agent-1": {
                "sleep": {"until": "rule"},
                "settings": {
                    "wake_rule": None,
                    "machine": {"rules": {"set": [
                        {"name": "fill1", "when": ["has_request", "any", "bread"], "do": [["fill", "bread", 5]]},
                        {"name": "fill2", "when": ["has_request", "any", "bread"], "do": [["fill", "bread", 5]]},
                        {"name": "fill3", "when": ["has_request", "any", "bread"], "do": [["fill", "bread", 5]]},
                    ]}},
                },
            }
        })
        sent_count = 0
        for d in range(10):
            # Each of Agent-2, Agent-3, Agent-4 sends 1 request/day = 30 requests total (> PENDING_INBOX=24!)
            replies = {
                other: {"messages": [{"to": "Agent-1", "text": f"bread please {d}",
                                      "tag": {"kind": "request", "good": "bread", "number": 1}}]}
                for other in ("Agent-2", "Agent-3", "Agent-4")
            }
            s, _ = E.play_day(s, replies)
            sent_count += 3
        self.assertGreater(sent_count, R.PENDING_INBOX)
        # All earlier requests were marked 'policy_filled' (never 'shown') and never blocked PENDING_INBOX!
        filled = [m for m in s["messages"].values() if m["delivery"].get("Agent-1") == "policy_filled"]
        shown = [m for m in s["messages"].values() if m["delivery"].get("Agent-1") == "shown"]
        self.assertGreaterEqual(len(filled), 27)
        self.assertEqual(len(shown), 0)
        self.assertEqual(E._waiting(s, "Agent-1"), 3)       # only the last day's 3 requests wait for tomorrow


class TestGrowingMachineWake(unittest.TestCase):
    def test_large_machine_grows_outside_world_budgets_without_trimming_inbox(self):
        s = E.new_state(SEATS, 1, days=10, switches=SW)
        # Build a giant machine of 60 rules (> 10 KB on its own) + send direct messages to Agent-1
        big_rules = [
            {"name": f"rule_{i:02d}",
             "when": ["and", [">=", ["stock", "bread"], i], ["<", ["day"], 99]],
             "do": [["give", "Agent-2", "bread", 1], ["list", "timber", 5, 2]]}
            for i in range(60)
        ]
        s, _ = E.play_day(s, {
            "Agent-1": {"settings": {"machine": {
                "signals": {"set": [{"name": "ok", "kind": "computed", "expr": [">", ["stock", "bread"], 0]}]},
                "rules": {"set": big_rules},
            }}},
            "Agent-2": {"messages": [{"to": "Agent-1", "text": "IMPORTANT_INBOX_MSG"}]},
        })
        opened = E.open_day(s)
        w = W.render(opened, "Agent-1", [])
        # Every single one of the 60 rules is shown in full AND the inbox message is intact!
        self.assertIn("## Your machine\n", w.prompt)
        self.assertIn("rule_59", w.prompt)
        self.assertIn("IMPORTANT_INBOX_MSG", w.prompt)
        self.assertEqual(w.omitted.get("Your machine", 0), 0)
        self.assertIn("mrule:Agent-1:r60", w.spans)
        self.assertIn("msig:Agent-1:s1", w.spans)

    def test_wake_shows_external_signals_downstream_readers_and_broken_refs(self):
        s = E.new_state(SEATS, 1, days=10, switches=SW)
        s, _ = E.play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "ready", "kind": "latch", "initial": True},
            ]}}}},
            "Agent-2": {"settings": {"machine": {
                "signals": {"set": [
                    {"name": "watch", "kind": "computed", "expr": ["sig", "Agent-1/ready"]},
                    {"name": "ghost", "kind": "computed", "expr": ["sig", "Agent-1/nonexistent"]},
                ]},
            }}},
        })
        opened = E.open_day(s)
        w1 = W.render(opened, "Agent-1", [])
        w2 = W.render(opened, "Agent-2", [])
        self.assertIn("read by: Agent-2/s1", w1.prompt)
        self.assertIn("external signal Agent-1/s1 (ready)", w2.prompt)
        self.assertIn("external signal Agent-1/nonexistent [BROKEN: missing]", w2.prompt)
        self.assertIn("msig_missing:Agent-1:nonexistent", w2.spans)


class ChainBot(B.Bot):
    """Plays a cross-agent signal + policy + wake chain through the full runner, audit, and observer export."""

    def decide(self, state):
        d = state["day"]
        if self.seat == "Agent-1" and d == 1:
            return {"settings": {"machine": {"signals": {"set": [
                {"name": "can_build", "kind": "computed", "expr": ["can_afford", "kiln"]},
            ]}}}}
        if self.seat == "Agent-2" and d == 1:
            return {
                "sleep": {"until": "rule"},
                "settings": {
                    "wake_rule": None,
                    "machine": {
                        "signals": {"set": [{"name": "wake_a3", "kind": "pulse"}]},
                        "rules": {"set": [{
                            "name": "send_and_pulse",
                            "when": ["and", ["sig", "Agent-1/can_build"], [">=", ["stock", "bread"], 4]],
                            "do": [["give", "Agent-3", "bread", 2], ["pulse", "wake_a3"]],
                        }]},
                    },
                },
            }
        if self.seat == "Agent-3" and d == 1:
            return {
                "sleep": {"until": "rule"},
                "settings": {
                    "wake_rule": None,
                    "machine": {"rules": {"set": [{
                        "name": "wake_on_a2",
                        "when": ["sig", "Agent-2/wake_a3"],
                        "do": [["wake", "low"]],
                    }]}},
                },
            }
        return {"effort": "low"}


class TestTracingAuditAndExport(unittest.TestCase):
    def test_cross_agent_causal_chain_replays_in_audit_and_exports_cleanly(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path, out = root / "game" / "run.sqlite", root / "export"
            path.parent.mkdir()
            backends = {s: ChainBot(s) for s in SEATS}
            RN.play(path, SEATS, 3, backends, days=5, switches=SW)
            rep = audit(path)
            self.assertEqual(rep["days"], 5)
            exp = O.export(path, out)
            self.assertEqual(exp["days"], 5)

            # Walk causal chain across days 2 -> 3 -> 4 directly from exported public JSONL events!
            by_eid = {}
            all_events = []
            for day in range(1, 6):
                rows = [json.loads(line) for line in
                        (out / "observer" / "events" / f"day-{day:03d}.jsonl").read_text(encoding="utf-8").splitlines()]
                for r in rows:
                    if "eid" in r:
                        by_eid[r["eid"]] = r
                all_events.extend(rows)

            # Day 4: Agent-3 woke via policy:Agent-3/r1 -> trace cause_eid back to day 3 wake_scheduled ->
            # day 3 policy_fired (Agent-3/r1) -> reads Agent-2/s1 -> day 3 signal_evaluated (Agent-2/s1) ->
            # day 2 signal_written (Agent-2/s1) -> day 2 policy_fired (Agent-2/r1)!
            wg = next(e for e in all_events if e["day"] == 4 and e["type"] == "wake_gate"
                      and e["seat"] == "Agent-3" and e["data"]["woke"])
            self.assertEqual(wg["data"]["cause"], "policy:Agent-3/r1")
            pf3 = by_eid[wg["cause_eid"]]
            self.assertEqual((pf3["day"], pf3["type"], pf3["seat"]), (3, "policy_fired", "Agent-3"))
            sig_read = next(r for r in pf3["data"]["reads"] if r.get("ref") == "Agent-2/s1")
            se3 = by_eid[sig_read["cause_eid"]]
            self.assertEqual((se3["day"], se3["type"], se3["data"]["signal"]), (3, "signal_evaluated", "Agent-2/s1"))
            sw2 = by_eid[se3["cause_eid"]]
            self.assertEqual((sw2["day"], sw2["type"], sw2["data"]["signal"]), (2, "signal_written", "Agent-2/s1"))
            pf2 = by_eid[sw2["cause_eid"]]
            self.assertEqual((pf2["day"], pf2["type"], pf2["seat"]), (2, "policy_fired", "Agent-2"))

            # Verify complexity counts E10 machine signals & rules in daily_summary
            summary = json.loads((out / "observer" / "aggregates" / "daily_summary.json").read_text(encoding="utf-8"))
            self.assertGreaterEqual(summary["days"][-1]["automation"]["signals"], 2)
            self.assertGreaterEqual(summary["days"][-1]["automation"]["policies"], 2)


if __name__ == "__main__":
    unittest.main()
