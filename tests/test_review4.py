"""Regression tests for Sol's prototype review (docs/reviews/prototype-review-sol-6.2-high.md). Each test is one
confirmed defect, reproduced the way the review found it."""

import copy
import json
import random
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

from eridu import automation as A
from eridu import bots as B
from eridu import engine as E
from eridu import llm
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import traders as T
from eridu import wake as W
from eridu.audit import AuditError, audit
from tests.test_automation import FULL, day, events_of, game


def junk(rng, depth=0):
    """A random JSON value of any shape: what a careless model might put anywhere in a reply."""
    kinds = ["int", "str", "none", "bool", "list", "dict", "neg", "big"] if depth < 3 else ["int", "str", "none"]
    k = rng.choice(kinds)
    if k == "list":
        return [junk(rng, depth + 1) for _ in range(rng.randint(0, 3))]
    if k == "dict":
        return {rng.choice(["id", "kind", "op", "of", "when", "do", "give", "n", "seat", "good", "x"]): junk(rng, depth + 1)
                for _ in range(rng.randint(0, 3))}
    return {"int": rng.randint(0, 9), "str": rng.choice(["Ash", "bread", "<", "wake_policy", "low", "on", ""]), "none": None,
            "bool": True, "neg": -3, "big": 10 ** 12}[k]


class TestRepliesNeverCrashTheDay(unittest.TestCase):
    def test_the_reported_shapes_are_refused(self):
        s = game()
        bad = [{"effort": []}, {"effort": {}},
               {"settings": {"signals": [{"id": "a", "kind": "coin", "op": {}, "n": 1}]}},
               {"settings": {"signals": [{"id": "a", "kind": "coin", "op": "<", "n": 1},
                                         {"id": "b", "kind": "all", "of": [{}, "a"]}]}},
               {"settings": {"signals": [{"id": "a", "kind": "coin", "op": "<", "n": 1}],
                             "policies": [{"id": "p", "when": ["a"], "do": {"give": "Birch", "good": "bread", "qty": 1}}]}},
               {"settings": {"signals": [{"id": "a", "kind": "coin", "op": "<", "n": 1}],
                             "wake_policy": {"signals": [["a"]]}}}]
        for reply in bad:
            E.play_day(copy.deepcopy(s), {"Ash": reply})          # no exception

    def test_random_values_in_every_reply_key(self):
        rng = random.Random(4)
        s = game()
        keys = ["actions", "messages", "post", "note", "sleep", "effort", "compute", "settings"]
        sub = ["signals", "policies", "flags", "wake_policy", "compute_plan", "subscribe", "list", "priority", "note"]
        for _ in range(400):
            reply = {k: junk(rng) for k in rng.sample(keys, rng.randint(1, 4))}
            if rng.random() < 0.5:
                reply["settings"] = {k: junk(rng) for k in rng.sample(sub, rng.randint(1, 4))}
            E.play_day(copy.deepcopy(s), {"Ash": reply, "Birch": {"settings": {k: [junk(rng)] for k in sub[:3]}}})


class TestBankRoom(unittest.TestCase):
    def setUp(self):
        self.s = game()
        self.s["day"] = 1

    def run_compute(self, awake):
        d = E.Day(self.s)
        A.compute(self.s, d, awake)
        return d.events

    def test_room_is_not_double_counted(self):
        self.s["seat"]["Ash"]["auto"]["balance"] = 3               # room 8 - (3 + 2 fresh) = 3
        for x in ("Birch", "Cedar"):
            self.s["seat"][x]["auto"]["give_pending"] = {"Ash": 2}
        ev = self.run_compute(["Ash"])
        self.assertEqual([e["data"]["moved"] for e in events_of(ev, "compute_transfer")], [2, 1])

    def test_a_receiver_that_sent_has_no_extra_room(self):
        a = self.s["seat"]["Ash"]["auto"]
        a["balance"], a["give_pending"] = 6, {"Cedar": 1}         # fresh 2 - 1 sent: room 8 - (6 + 1) = 1
        self.s["seat"]["Birch"]["auto"]["give_pending"] = {"Ash": 2}
        ev = self.run_compute(["Ash"])
        moved = [e["data"]["moved"] for e in events_of(ev, "compute_transfer") if e["data"]["to"] == "Ash"]
        self.assertEqual(moved, [1])
        ash = [e["data"] for e in events_of(ev, "compute_changed") if e["seat"] == "Ash"][0]
        self.assertEqual(ash["closing"], 6)                       # 6 + 1 + 1 - 2 (medium): nothing past the cap


class TestEffortPerWake(unittest.TestCase):
    def test_a_copy_runs_at_the_bought_effort_and_the_original_never_changes(self):
        agy = llm.AgyCLI("gemini-4-neon", effort="xhigh")
        low = RN.at_effort(agy, "low")
        self.assertEqual((low.model, low.effort), ("gemini-4-neon-low", "low"))
        self.assertEqual((agy.model, agy.effort), ("gemini-4-neon-xhigh", "xhigh"))
        claude = llm.ClaudeCLI("claude-opus-5-5", "high")
        self.assertEqual(RN.at_effort(claude, "low").effort, "low")
        self.assertEqual(claude.effort, "high")
        bot = B.Idle("Ash")
        self.assertIs(RN.at_effort(bot, "low"), bot)

    def test_the_agy_effort_suffix_is_not_the_identity(self):
        rec = {"backend": "agy", "model_ids": ["gemini-4-neon-low"], "model_source": "reported"}
        self.assertEqual(RN.identity(rec)[0], ("gemini-4-neon",))
        rec = {"backend": "claude", "model_ids": ["claude-x-high"], "model_source": "reported"}
        self.assertEqual(RN.identity(rec)[0], ("claude-x-high",))


class FakeClaude(llm.ClaudeCLI):
    """A Claude backend that answers locally: the runner treats it as a real provider (effort, pins, payloads)."""
    keep_raw = True
    seen = []

    def __call__(self, system, prompt, keys=None):
        from eridu.transport import expected_payload
        FakeClaude.seen.append(self.effort)
        return {}, {"returncode": 0, "raw_full": '{"effort": "low"}', "sent": expected_payload("claude", system, prompt),
                    "model_ids": ["claude-x"], "model_source": "reported"}


class TestEffortInTheRunner(unittest.TestCase):
    def test_each_call_runs_at_the_bought_effort_and_the_audit_checks_it(self):
        FakeClaude.seen = []
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            backend = FakeClaude("claude-x", "high")
            RN.play(path, ["Ash"], 3, {"Ash": backend}, days=3, switches=FULL,
                    probe=lambda b: (("claude-x",), "reported"))
            self.assertEqual(FakeClaude.seen, ["medium", "low", "low"])
            self.assertEqual(backend.effort, "high")                # the journal's backend never changes
            audit(path)
            with closing(sqlite3.connect(path)) as db, db:
                row = db.execute("SELECT rowid, receipt FROM attempts WHERE day = 2").fetchone()
                rec = json.loads(row[1])
                rec["effort"] = "high"
                db.execute("UPDATE attempts SET receipt = ? WHERE rowid = ?", (json.dumps(rec), row[0]))
            with self.assertRaisesRegex(AuditError, "not the 'low' its compute bought"):
                audit(path)


class TestRefunds(unittest.TestCase):
    def test_the_ledger_closes_at_the_real_balance(self):
        s = game()
        s, _ = day(s, {"Birch": {"sleep": {"until": 5}}, "Cedar": {"sleep": {"until": 5}}})
        opened = E.open_day(s)
        after, ev = E.resolve_day(opened, {}, failed=["Ash"])
        a = after["seat"]["Ash"]["auto"]
        self.assertEqual(a["ledger"][-1]["closing"], a["balance"] + a["bonus"])
        self.assertEqual(a["ledger"][-1]["refund"], A.EFFORT_PRICE["medium"])

    def test_a_refund_at_a_full_bank_reports_what_was_lost(self):
        opened = E.open_day(game())
        opened["seat"]["Ash"]["auto"]["balance"] = A.BALANCE_CAP
        after, ev = E.resolve_day(opened, {}, failed=["Ash"])
        self.assertEqual(events_of(ev, "compute_refund")[0]["data"], {"credits": 0, "lost": A.EFFORT_PRICE["medium"]})
        self.assertEqual(after["seat"]["Ash"]["auto"]["balance"], A.BALANCE_CAP)

    def test_the_export_checks_compute_conservation(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            names = ["S00", "S01", "S02"]
            backends = {s: B.Idle(s) for s in names}
            backends["S00"] = B.Flaky("S00", {(2, "*")}, B.Idle)
            RN.play(path, names, 3, backends, days=3, switches=FULL)
            O.export(path, Path(tmp) / "export")                    # raises if any day does not balance
            snap = json.loads((Path(tmp) / "export/observer/snapshots/day-002.json").read_text(encoding="utf-8"))
            changed = O.compute_conserved                          # a forged closing balance is caught
            bad = copy.deepcopy(snap)
            bad["seats"]["S00"]["auto"]["balance"] += 1
            prev = json.loads((Path(tmp) / "export/observer/snapshots/day-001.json").read_text(encoding="utf-8"))
            events = [json.loads(x) for x in (Path(tmp) / "export/observer/events/day-002.jsonl")
                      .read_text(encoding="utf-8").splitlines()]
            changed(2, prev, snap, events)
            with self.assertRaises(O.ExportError):
                changed(2, prev, bad, events)


class TestSettingsGroup(unittest.TestCase):
    def test_a_refused_replacement_never_leaves_orphans(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {
            "signals": [{"id": "on", "kind": "coin", "op": ">=", "n": 0}],
            "policies": [{"id": "p", "when": "on", "trigger": "rise", "do": {"give": "Birch", "good": "bread", "qty": 1}}],
            "wake_policy": {"signals": ["on"]}}}})
        s, ev = day(s, {"Ash": {"settings": {"signals": [], "policies": [{"id": "p"}], "wake_policy": {"signals": ["on"]}}}})
        s, _ = day(s)
        a = s["seat"]["Ash"]["auto"]
        self.assertEqual([x["id"] for x in a["signals"]], ["on"])
        self.assertEqual(a["policies"][0]["when"], "on")

    def test_a_consistent_partial_change_is_kept(self):
        s = game()
        sig = [{"id": "on", "kind": "coin", "op": ">=", "n": 0}]
        s, _ = day(s, {"Ash": {"settings": {"signals": sig}}})
        s, _ = day(s, {"Ash": {"settings": {"signals": sig + [{"id": "two", "kind": "coin", "op": "<", "n": 0}],
                                            "policies": [{"id": "p"}]}}})
        s, _ = day(s)
        self.assertEqual([x["id"] for x in s["seat"]["Ash"]["auto"]["signals"]], ["on", "two"])


class TestCatalogCarriesNoFreeText(unittest.TestCase):
    def test_ids_stay_private_and_provenance_cannot_be_forged(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {"signals": [{"id": "DONT_SPEND_YET", "kind": "coin", "op": ">=", "n": 0,
                                                         "adopted": "forged"}]}}})
        s, _ = day(s)
        self.assertNotIn("adopted", s["seat"]["Ash"]["auto"]["signals"][0])
        prompt = W.render(E.open_day(s), "Birch").prompt
        self.assertNotIn("DONT_SPEND_YET", prompt)
        self.assertIn("Ash/s1@1: coin >= 0", prompt)
        s, _ = day(s, {"Birch": {"settings": {"signals": [{"adopt": "Ash/s1@1", "id": "mine"}]}}})
        s, _ = day(s)
        got = s["seat"]["Birch"]["auto"]["signals"][0]
        self.assertEqual((got["id"], got["kind"], got["adopted"]), ("mine", "coin", "Ash/s1@1"))

    def test_adoption_by_id_is_refused(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {"signals": [{"id": "on", "kind": "coin", "op": ">=", "n": 0}]}}})
        s, _ = day(s)
        s, _ = day(s, {"Birch": {"settings": {"signals": [{"adopt": "Ash/on@1", "id": "mine"}]}}})
        s, _ = day(s)
        self.assertEqual(s["seat"]["Birch"]["auto"]["signals"], [])


class TestSleepingSeats(unittest.TestCase):
    def test_the_engine_never_applies_a_sleeping_seats_reply(self):
        s = game()
        s, _ = day(s, {"Ash": {"sleep": {"until": 6}}})
        opened = E.open_day(s)
        self.assertNotIn("Ash", opened["today"]["awake"])
        _, ev = E.resolve_day(opened, {"Ash": {"actions": [["give", "Birch", "bread", 1]],
                                              "messages": [{"to": "Birch", "text": "hi"}]}})
        self.assertFalse([e for e in ev if e["seat"] == "Ash" and e["phase"] == "actions"])

    def test_the_audit_refuses_a_sleeper_attempt_in_an_aborted_try(self):
        class Sleeper(B.Bot):
            def decide(self, state):
                return {"sleep": {"until": 4}} if state["day"] == 1 else {}

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            names = ["S00", "S01", "S02", "S03"]
            backends = {"S00": B.Flaky("S00", {(3, 1), (3, 2)}, B.Idle),
                        "S01": B.Flaky("S01", {(3, 1), (3, 2)}, B.Idle), "S02": B.Idle("S02"),
                        "S03": Sleeper("S03")}
            RN.play(path, names, 3, backends, days=4, switches=FULL)
            audit(path)
            with closing(sqlite3.connect(path)) as db, db:
                aborted = db.execute("SELECT day, try FROM aborted").fetchall()
                self.assertTrue(aborted)
                d, t = aborted[0]
                row = list(db.execute("SELECT * FROM attempts WHERE day = ? AND try = ? LIMIT 1", (d, t)).fetchone())
                rec = json.loads(row[4])
                rec["dispatch_ref"], rec["seat"] = "f" * 32, "S03"
                row[2], row[4] = "S03", json.dumps(rec)
                db.execute(f"INSERT INTO attempts VALUES ({', '.join('?' * len(row))})", row)
            with self.assertRaisesRegex(AuditError, "a sleeping seat has attempts"):
                audit(path)


class TestTokenizerInFingerprint(unittest.TestCase):
    def test_another_tokenizer_is_another_fingerprint(self):
        before = RN.fingerprint(FULL)
        with mock.patch.object(W, "tokenizer_id", return_value="tiktoken 0.0 other"):
            self.assertNotEqual(RN.fingerprint(FULL), before)


class TestMessageProofsAndExport(unittest.TestCase):
    def test_the_span_covers_the_tag_header_and_the_export_keeps_it(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {
            "signals": [{"id": "on", "kind": "coin", "op": ">=", "n": -100}],
            "policies": [{"id": "ping", "when": "on", "trigger": "level",
                          "do": {"send": "Birch", "tag": "status", "good": "bread", "number": 7}}]}}})
        s, _ = day(s)
        opened = E.open_day(s)
        w = W.render(opened, "Birch")
        mid = next(m for m in opened["messages"].values() if m.get("source") == "policy")
        a, b = w.spans[f"message:{mid['id']}"]
        shown = w.prompt.encode("utf-8")[a:b].decode("utf-8")
        self.assertIn("[status bread 7] [policy Ash/p1@1]", shown)
        exported = O.snapshot(s)["messages"][mid["id"]]
        self.assertEqual((exported["source"], exported["policy"], exported["tag"]["number"]), ("policy", "Ash/p1@1", 7))


class TestFullInboxUsesTheQuota(unittest.TestCase):
    def test_probing_a_full_inbox_spends_messages(self):
        s = game()
        for i in range(R.PENDING_INBOX):
            s["messages"][f"x{i}"] = {"id": f"x{i}", "from": "Cedar", "day": 0, "text": "x", "broadcast": False,
                                      "to": ["Birch"], "due": 99, "delivery": {"Birch": "queued"}, "waits": {"Birch": 0}}
        s, ev = day(s, {"Ash": {"messages": [{"to": "Birch", "text": "a"}] * 3 + [{"to": "Cedar", "text": "b"}]}})
        self.assertEqual([e for e in events_of(ev, "message_queued") if e["seat"] == "Ash"], [])


class TestTraderSchedule(unittest.TestCase):
    def test_visits_never_overlap_and_five_fit_from_20_days(self):
        for days in range(8, 61):
            w = list(T.schedule("5", days, 4, "waves").values())
            self.assertTrue(all(b["open"] > a["close"] for a, b in zip(w, w[1:])), days)
            if days >= T.NOTICE + T.VISITS * T.WINDOW:
                self.assertEqual(len(w), T.VISITS, days)
            if w:
                self.assertEqual(w[-1]["close"], days)

    def test_flat_pays_exactly_what_the_waves_pay(self):
        for seed in ("5", "9", "11"):
            waves = T.schedule(seed, 30, 5, "waves")
            flat = T.schedule(seed, 30, 5, "flat")["t0"]
            self.assertEqual((flat["open"], flat["close"]),
                             (min(v["open"] for v in waves.values()), max(v["close"] for v in waves.values())))
            for g, q in flat["quota"].items():
                paid = sum(v["quota"][g] * v["price"][g] for v in waves.values() if g in v["price"])
                self.assertEqual(T.revenue(flat, g, q), paid, (seed, g))


class TestReplyRules(unittest.TestCase):
    def test_a_prose_wrapped_sleep_reply_is_read(self):
        self.assertEqual(RN.decode('I will rest. {"sleep": {"until": 5}, "effort": "low"} Done.'),
                         {"sleep": {"until": 5}, "effort": "low"})

    def test_a_level_policy_fires_once_on_each_flag_version(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {"flags": {"raise": ["need-bread"]}}},
                       "Birch": {"sleep": {"until": 8}, "settings": {
                           "signals": [{"id": "want", "kind": "flag", "seat": "Ash", "flag": "need-bread"}],
                           "policies": [{"id": "give", "when": "want", "trigger": "level",
                                         "do": {"give": "Ash", "good": "bread", "qty": 1}}]}}})
        s["seat"]["Birch"]["stock"]["bread"] += 10
        fired = []
        for _ in range(3):
            s, ev = day(s)
            fired += [e for e in events_of(ev, "policy_fired") if e["seat"] == "Birch"]
        self.assertEqual(len(fired), 1)
        s, _ = day(s, {"Ash": {"settings": {"flags": {"clear": ["need-bread"]}}}})
        s, _ = day(s, {"Ash": {"settings": {"flags": {"raise": ["need-bread"]}}}})
        s, ev = day(s)
        self.assertEqual(len([e for e in events_of(ev, "policy_fired") if e["seat"] == "Birch"]), 1)


if __name__ == "__main__":
    unittest.main()
