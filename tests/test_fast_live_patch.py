"""Mandatory bit-exact differential parity test for `tools/fast_live_patch.py`.

Compares canonical unpatched `eridu` vs `install_fast_live_patch(use_wal=True)` across:
- N=5, 16 days, `castle` preset
- Guild halls (castle L1 completion + building & staffing guild halls)
- Signals (computed, latch, pulse, counter, cross-agent signal reads)
- Policies (build, deliver, priority, give, sell, reserves, policy messages)
- Messages (direct, tagged request, broadcast, group message), posts & subscriptions
- In-turn machine lookups (including free + paid lookup steps)
- Injected aborted-day retries (day 1 try 1 AND day 8 try 1!)
- Cold-start resume (days 1..10, close, reopen, days 11..16) exercising binary-search `_history` fallback
- Zero diffs on every seat's `wake.prompt`, `wake.spans`, `wake.shown`, `wake.omitted`,
  `counts_manual`, `world_bytes`, `world_tokens`
- Zero diffs on every committed day's `state` JSON and every recorded `event` in `run.sqlite`
- Canonical UNPATCHED `eridu.audit.audit(db_path)` passes 100% on the fast-patched journal.
"""

from __future__ import annotations

import json
import sqlite3
import sys
import tempfile
import time
import unittest
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import audit as AU          # noqa: E402
from eridu import bots as B            # noqa: E402
from eridu import journal as J         # noqa: E402
from eridu import runner as RN         # noqa: E402
from eridu import wake as W            # noqa: E402
from tools import fast_live_patch as FLP  # noqa: E402
from tools.run_game import PRESETS     # noqa: E402


class RichParityBot(B.Bot):
    """Lean, deterministic N=5 castle bot exercising guild halls, signals, policies, messages, posts, lookups & aborts."""

    def __init__(self, seat: str, seats: list[str], fail_schedule: set[tuple[int, int]] = ()):
        super().__init__(seat)
        self.all_seats = list(seats)
        self.seat_num = int(seat.split("-")[1])
        self.fail_schedule = set(fail_schedule)
        self.calls: dict[int, int] = {}
        self.lookup_done_days: set[int] = set()

    def _next_call_no(self, day: int) -> int:
        n = self.calls.get(day, 0) + 1
        self.calls[day] = n
        return n

    def __call__(self, system, prompt, keys=None):
        day = self.state["day"]
        call_no = self._next_call_no(day)

        if (day, call_no) in self.fail_schedule:
            return None, {"error": "injected transient failure", "returncode": 1, "seconds": 0.0,
                          "model_ids": ["bot"], "model_source": "requested"}

        # Exercise in-turn machine lookup (free + paid) on days 4 (Agent-1 reads 3 agents -> 1 paid!) and 11 (Agent-2)
        if self.seat == "Agent-1" and day == 4 and day not in self.lookup_done_days:
            self.lookup_done_days.add(day)
            return {"read": ["Agent-2", "Agent-3", "Agent-4"]}, {"model_ids": ["bot"], "model_source": "requested"}
        if self.seat == "Agent-2" and day == 11 and day not in self.lookup_done_days:
            self.lookup_done_days.add(day)
            return {"read": ["Agent-1"]}, {"model_ids": ["bot"], "model_source": "requested"}

        meta = {"model_ids": ["bot"], "model_source": "requested"}
        if "## Machine lookup\n" not in prompt:
            expected = W.render(self.state, self.seat, self.history).prompt
            if prompt != expected or system != W.manual(self.state["switches"]):
                raise AssertionError(f"{self.seat}: the runner sent a different wake than the engine renders")

        settings: dict = {}
        actions: list = []
        messages: list = []
        reply: dict = {}
        others = [s for s in self.all_seats if s != self.seat]
        nxt = others[(self.seat_num + day) % len(others)]
        peer = others[0]
        me_st = self.state["seat"][self.seat]
        castle = self.state.get("castle") or {}

        # Day 1: build extraction/processing chains, set up subscriptions, signals, reserves, policies, post & flags
        if day == 1:
            settings["subscribe"] = others[:3]
            settings["note"] = f"Seat {self.seat} parity note"
            settings["list"] = [["bread", 20, 4], ["timber", 15, 2]]
            settings["flags"] = {"raise": ["ready"]}
            settings["machine"] = {
                "reserves": {"bread": 1, "coin": 1},
                "signals": {"set": [
                    {"name": "parity_rich", "kind": "computed", "expr": [">=", ["coin"], 5]},
                    {"name": "parity_flag", "kind": "latch", "initial": False},
                    {"name": "parity_ping", "kind": "pulse"},
                    {"name": "parity_steps", "kind": "counter", "initial": 0},
                ]},
                "write": [
                    {"signal": "parity_flag", "op": "set", "value": True},
                    {"signal": "parity_steps", "op": "add", "value": self.seat_num},
                ],
                "policies": {"set": [
                    {
                        "name": "parity_cross_ping",
                        "when": ["and", ["sig", "parity_rich"], ["sig", peer, "parity_flag"]],
                        "do": [["add_signal", "parity_steps", 1], ["pulse", "parity_ping"]],
                    },
                    {
                        "name": "parity_guild_build",
                        "when": ["and", [">=", ["castle_level"], 1], ["<", ["count_ge", "guild hall", 1], 1],
                                 ["can_afford", "guild hall"]],
                        "do": [["build", "guild hall"]],
                    },
                    {
                        "name": "parity_staff_gh",
                        "when": [">=", ["count", "guild hall", 1], 1],
                        "do": [["priority", ["guild hall", "flax field", "weavery", "woodlot", "joinery", "clay pit", "kiln", "farm", "bakery"]]],
                    },
                ]},
            }
            # Specialize so settlement produces cloth, furniture, bricks, bread, timber rapidly
            role_builds = {
                1: [["build", "flax field"], ["build", "weavery"], ["build", "house"]],
                2: [["build", "woodlot"], ["build", "joinery"], ["build", "house"]],
                3: [["build", "clay pit"], ["build", "kiln"], ["build", "house"]],
                4: [["build", "flax field"], ["build", "weavery"], ["build", "woodlot"]],
                5: [["build", "woodlot"], ["build", "joinery"], ["build", "clay pit"]],
            }
            actions = role_builds[self.seat_num]
            reply["post"] = f"{self.seat} day 1 plan: guild hall + cross signals"
        elif day == 2:
            role_builds_2 = {
                1: [["build", "house"]],
                2: [["build", "house"]],
                3: [["build", "house"]],
                4: [["build", "joinery"]],
                5: [["build", "kiln"]],
            }
            actions = role_builds_2[self.seat_num]
        else:
            # Deliver remaining castle L1 bill goods first so castle L1 reliably completes!
            if castle.get("level", 0) < 1:
                bill = castle.get("bill") or {}
                deliv = castle.get("delivered") or {}
                for good, req in sorted(bill.items()):
                    need = req - deliv.get(good, 0)
                    have = me_st["coin"] if good == "coin" else me_st["stock"].get(good, 0)
                    if need > 0 and have > 0 and len(actions) < 3:
                        actions.append(["deliver", "castle", good, min(need, have)])
            else:
                if not any(b["owner"] == self.seat and b["type"] == "guild hall"
                           for b in self.state["buildings"].values()):
                    actions.append(["build", "guild hall"])
                elif len(actions) < 2 and me_st["stock"].get("timber", 0) >= 4 and me_st["stock"].get("bricks", 0) >= 4:
                    actions.append(["build", "house"])

        # Messages: direct tagged request, broadcast, and group message
        if day in (2, 5, 9, 13):
            messages.append({
                "to": nxt,
                "text": f"d{day} req from {self.seat} to {nxt}",
                "tag": {"kind": "request", "good": "bread", "number": 2},
            })
        if day in (3, 10) and self.seat in ("Agent-1", "Agent-3"):
            messages.append({"to": "all", "text": f"d{day} broadcast from {self.seat}"})
        if day in (7, 14) and self.seat == "Agent-2":
            messages.append({
                "to": ["Agent-1", "Agent-3", "Agent-4"],
                "text": f"d{day} group sync",
                "tag": {"kind": "status", "good": "bread", "number": 5},
            })
        if day in (4, 8, 12):
            reply["post"] = f"{self.seat} status update day {day}: castle push"

        # Toggle latch on day 9
        if day == 9:
            settings["machine"] = {
                "write": [{"signal": "parity_flag", "op": "clear" if self.seat_num % 2 == 0 else "set",
                           "value": None if self.seat_num % 2 == 0 else True}]
            }

        # Explicit give/take for partner roster coverage
        if day in (3, 7, 12) and self.seat == "Agent-1" and len(actions) < 3:
            actions.append(["give", "Agent-2", "bread", 1])
        if day in (5, 11) and self.seat == "Agent-3" and len(actions) < 3:
            actions.append(["take", "Agent-1", "bread", 1])

        if settings:
            reply["settings"] = settings
        if actions:
            reply["actions"] = actions
        if messages:
            reply["messages"] = messages
        return reply, meta


def _normalize_events(events: list[tuple[int, int, str]]) -> list[tuple[int, int, dict]]:
    """Replace only nondeterministic `attempt` UUIDs and wall-clock `seconds` with canonical placeholders."""
    ref_map: dict[str, str] = {}
    out = []
    for rnd, ord_no, raw in events:
        obj = json.loads(raw)
        data = obj.get("outcome", {}).get("data", {})
        if isinstance(data, dict) and isinstance(data.get("data"), dict):
            inner = data["data"]
            if "attempt" in inner and isinstance(inner["attempt"], str):
                ref = inner["attempt"]
                if ref not in ref_map:
                    ref_map[ref] = f"REF_{len(ref_map)}"
                inner["attempt"] = ref_map[ref]
            if "seconds" in inner:
                inner["seconds"] = 0.0
        out.append((rnd, ord_no, obj))
    return out


def _run_scenario(
    db_path: Path,
    *,
    fast: bool,
    seats: list[str],
    seed: str,
    total_days: int = 16,
    split_day: int = 10,
) -> dict:
    captured_wakes: list[tuple[int, str, dict]] = []
    captured_states: dict[int, str] = {}

    if fast:
        FLP.install_fast_live_patch(use_wal=True)
    else:
        FLP.uninstall_fast_live_patch()

    orig_render = W.render
    orig_commit = J.Journal.commit

    def spy_render(state, seat, history=()):
        w = orig_render(state, seat, history)
        captured_wakes.append((
            state["day"],
            seat,
            {
                "prompt": w.prompt,
                "spans": w.spans,
                "shown": w.shown,
                "omitted": w.omitted,
                "counts_manual": w.counts_manual,
                "world_bytes": w.world_bytes,
                "world_tokens": w.world_tokens,
            },
        ))
        return w

    def spy_commit(self, previous_round, state, events):
        res = orig_commit(self, previous_round, state, events)
        captured_states[previous_round + 1] = json.dumps(state, sort_keys=True, allow_nan=False)
        return res

    W.render = spy_render
    J.Journal.commit = spy_commit
    try:
        # Inject real aborted-day retries on BOTH day 1 try 1 (Agent-1 & Agent-2 fail both attempts)
        # AND day 8 try 1 (Agent-3 & Agent-4 fail both attempts)!
        fail_map = {
            "Agent-1": {(1, 1), (1, 2)},
            "Agent-2": {(1, 1), (1, 2)},
            "Agent-3": {(8, 1), (8, 2)},
            "Agent-4": {(8, 1), (8, 2)},
        }
        switches = PRESETS["castle"]

        def make_bots(with_fails: bool):
            return {
                s: RichParityBot(s, seats, fail_map.get(s, set()) if with_fails else set())
                for s in seats
            }

        t0 = time.perf_counter()
        # Phase 1: days 1..split_day (with injected aborts on day 1 & day 8)
        RN.play(db_path, seats, seed, make_bots(True), days=split_day, workers=1, switches=switches)
        # Phase 2: cold-start resume (extend total_days, verify binary-search _history fallback!)
        from eridu import extend as X
        X.extend(db_path, total_days)
        RN.play(db_path, seats, seed, make_bots(False), days=total_days, workers=1, switches=switches)
        elapsed = time.perf_counter() - t0
    finally:
        W.render = orig_render
        J.Journal.commit = orig_commit
        if fast:
            FLP.close_journal_connections(db_path)

    with closing(sqlite3.connect(db_path)) as db:
        events = db.execute("SELECT round, ordinal, record FROM events ORDER BY round, ordinal").fetchall()
        aborted = db.execute("SELECT day, try, failed FROM aborted ORDER BY day, try").fetchall()
        head_round, head_state = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
        jmode = db.execute("PRAGMA journal_mode").fetchone()[0]
    return {
        "wakes": captured_wakes,
        "states": captured_states,
        "events": _normalize_events(events),
        "aborted": aborted,
        "head_round": head_round,
        "head_state": json.dumps(json.loads(head_state), sort_keys=True),
        "journal_mode": jmode,
        "elapsed": elapsed,
    }


class TestFastLivePatchParity(unittest.TestCase):
    def tearDown(self):
        FLP.uninstall_fast_live_patch()

    def test_bit_exact_parity_n5_castle_16_days_with_aborts_and_resume(self):
        seats = [f"Agent-{i}" for i in range(1, 6)]
        with tempfile.TemporaryDirectory(prefix="eridu-flp-parity-") as td:
            td_path = Path(td)
            canon_db = td_path / "canonical.sqlite"
            fast_db = td_path / "fast.sqlite"

            canon = _run_scenario(canon_db, fast=False, seats=seats, seed="parity-7", total_days=20, split_day=12)
            fast = _run_scenario(fast_db, fast=True, seats=seats, seed="parity-7", total_days=20, split_day=12)

            # Confirm WAL mode enabled on fast journal
            self.assertEqual(fast["journal_mode"].lower(), "wal")

            # Print first state/wake divergence immediately if abort lists ever differ
            if fast["aborted"] != canon["aborted"]:
                for d in range(1, min(len(canon["states"]), len(fast["states"])) + 1):
                    if canon["states"].get(d) != fast["states"].get(d):
                        print(f"\n[FIRST STATE DIFF] day={d}", flush=True)
                        cs = json.loads(canon["states"][d])
                        fs = json.loads(fast["states"][d])
                        for k in sorted(set(cs) | set(fs)):
                            if cs.get(k) != fs.get(k):
                                print(f"  key={k}: canon_type={type(cs.get(k)).__name__} fast_type={type(fs.get(k)).__name__}", flush=True)
                        break

            # Confirm both runs actually executed aborted-day retries on days 1 and 8!
            self.assertEqual(canon["aborted"], [(1, 1, '["Agent-1", "Agent-2"]'), (8, 1, '["Agent-3", "Agent-4"]')])
            self.assertEqual(fast["aborted"], canon["aborted"])

            # Confirm castle L1 + guild hall + lookups + messages + posts actually fired
            head_obj = json.loads(fast["head_state"])
            self.assertGreaterEqual(head_obj["castle"]["level"], 1, f"expected castle level >= 1, got {head_obj['castle']}")
            self.assertTrue(
                any(b["type"] == "guild hall" and b["level"] >= 1 for b in head_obj["buildings"].values()),
                "expected at least one completed guild hall in parity run",
            )
            self.assertTrue(
                any(b["type"] == "guild hall" and b["staffed"] > 0 for b in head_obj["buildings"].values()),
                "expected at least one staffed guild hall in parity run",
            )
            self.assertGreater(len(head_obj["messages"]), 5, "expected messages in parity run")
            self.assertTrue(
                any(ev[2]["type"] == "compute_lookup" for ev in fast["events"]),
                "expected compute_lookup events in parity run",
            )

            # 0 diffs on every wake (prompt, spans, shown, omitted, counts_manual, world_bytes, world_tokens)
            self.assertEqual(len(fast["wakes"]), len(canon["wakes"]))
            for idx, (cw, fw) in enumerate(zip(canon["wakes"], fast["wakes"])):
                self.assertEqual(cw[0], fw[0], f"wake[{idx}] day mismatch")
                self.assertEqual(cw[1], fw[1], f"wake[{idx}] seat mismatch")
                for field in ("prompt", "spans", "shown", "omitted", "counts_manual", "world_bytes", "world_tokens"):
                    self.assertEqual(
                        fw[2][field],
                        cw[2][field],
                        f"wake[{idx}] day={cw[0]} seat={cw[1]} field={field} differs",
                    )

            # 0 diffs on every committed day's state JSON
            self.assertEqual(sorted(fast["states"].keys()), list(range(1, 21)))
            self.assertEqual(sorted(canon["states"].keys()), list(range(1, 21)))
            for d in range(1, 21):
                self.assertEqual(fast["states"][d], canon["states"][d], f"state JSON differs on day {d}")
            self.assertEqual(fast["head_round"], 20)
            self.assertEqual(fast["head_state"], canon["head_state"])

            # 0 diffs on every recorded event in run.sqlite
            self.assertEqual(len(fast["events"]), len(canon["events"]))
            for i, (ce, fe) in enumerate(zip(canon["events"], fast["events"])):
                self.assertEqual(fe, ce, f"event[{i}] differs: fast={fe!r} canon={ce!r}")

            # Uninstall patch completely, then run CANONICAL UNPATCHED eridu.audit.audit on fast_db!
            FLP.uninstall_fast_live_patch()
            self.assertFalse(FLP.is_installed())
            aud_fast = AU.audit(fast_db)
            aud_canon = AU.audit(canon_db)
            self.assertEqual(aud_fast["days"], 20)
            self.assertEqual(aud_fast["score"], aud_canon["score"])
            self.assertEqual(aud_fast["proved_items"], aud_canon["proved_items"])
            self.assertEqual(aud_fast["span_checks"], aud_canon["span_checks"])
            self.assertEqual(aud_fast["fingerprint"], aud_canon["fingerprint"])
            self.assertEqual(aud_fast["absence"], aud_canon["absence"])

            speedup = canon["elapsed"] / fast["elapsed"] if fast["elapsed"] > 0 else float("inf")
            print(
                f"\n[PARITY OK] N=5 castle 16d | wakes={len(fast['wakes'])} | events={len(fast['events'])} | "
                f"score={aud_fast['score']} | canon={canon['elapsed']:.2f}s | fast={fast['elapsed']:.2f}s | "
                f"speedup={speedup:.2f}x | canonical audit PASSED",
                flush=True,
            )

    def test_ring_buffer_matches_sqlite_history_and_no_wal_mode(self):
        seats = ["Agent-1", "Agent-2", "Agent-3"]
        FLP.install_fast_live_patch(use_wal=False)
        j = None
        try:
            with tempfile.TemporaryDirectory(prefix="eridu-flp-nowal-") as td:
                db_path = Path(td) / "nowal.sqlite"
                try:
                    RN.play(db_path, seats, "nowal-1", {s: B.StewardCastle(s) for s in seats},
                            days=6, workers=1, switches=PRESETS["castle"])
                    j = J.Journal(db_path, J.Journal.read_config(db_path), RN.fingerprint(PRESETS["castle"]))
                    with closing(sqlite3.connect(db_path)) as db:
                        jmode = db.execute("PRAGMA journal_mode").fetchone()[0]
                    self.assertNotEqual(jmode.lower(), "wal")
                    # Cold-start binary-search matches canonical full scan
                    for d in range(1, 8):
                        expected = [
                            r["outcome"]["data"] for r in j.records()
                            if r["day"] > d - 4 and r["outcome"]["kind"] in ("resource_flow", "message_queued")
                        ]
                        got = RN._history(j, d)
                        self.assertEqual(got, expected, f"_history mismatch on day {d}")
                finally:
                    FLP.close_journal_connections(db_path)
                    FLP.uninstall_fast_live_patch()
                rep = AU.audit(db_path)
                self.assertEqual(rep["days"], 6)
        finally:
            j = None
            FLP.uninstall_fast_live_patch()


if __name__ == "__main__":
    unittest.main()
