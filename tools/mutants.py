"""Apply each rule mutant to a scratch copy of the repository and run the tests: every mutant must be killed (C4).

Usage: python tools/mutants.py [name-substring] [--jobs N]
Each mutant is (name, file, old text, new text). The old text must occur exactly once.

Only what the suite reads is copied (COPY_DIRS and COPY_FILES: about 2 MB, not the whole working tree with its
viewer, docs and archives). With --jobs N, N scratch copies each run a share of the mutants at once; every copy
holds one mutant at a time, so the verdicts are the same as a serial run.
"""

import argparse
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ["tests/test_value_first.py", "tests/test_machine.py", "tests/test_machine_signals.py",
         "tests/test_machine_policies.py", "tests/test_machine_tracing.py", "tests/test_lookups_and_castle.py",
         "tests/test_e10_milestone7.py", "tests/test_sol_review_fixes.py", "tests/test_sol_review2_fixes.py",
         "tests/test_sol_review3_fixes.py",
         "tests/test_engine.py", "tests/test_engine_rules.py", "tests/test_wake.py", "tests/test_runner.py",
         "tests/test_review2.py", "tests/test_review3.py", "tests/test_observer.py", "tests/test_transport.py",
         "tests/test_automation.py", "tests/test_review4.py", "tests/test_review5.py", "tests/test_groups.py",
         "tests/test_agent_names.py", "tests/test_thrift.py", "tests/test_manual.py"]

ENGINE, RULES, WAKE, RUNNER, AUDIT = ("eridu/engine.py", "eridu/rules.py", "eridu/wake.py", "eridu/runner.py",
                                      "eridu/audit.py")
TRANSPORT, OBSERVER = "eridu/transport.py", "eridu/observer.py"
AUTO, TRADERS, MACHINE = "eridu/automation.py", "eridu/traders.py", "eridu/machine.py"
AUTOFILE = "eridu/automation.py"
MUTANTS = [
    ("constant fingerprint", RULES, "return hashlib.sha256(json.dumps(tables(), sort_keys=True).encode(\"utf-8\")).hexdigest()",
     "return \"x\""),
    ("max level out of tables", RULES, '"max_level": MAX_LEVEL,', ""),
    ("seed ignored", ENGINE, "random.Random(f\"{state['seed']}:order:{day}\")", "random.Random(f\"x:order:{day}\")"),
    ("settings after actions", ENGINE, "    _apply_settings(d, seat, settings)\n    actions = reply.get(\"actions\", [])",
     "    actions = reply.get(\"actions\", [])"),
    ("priority drops omitted", ENGINE, "            s[\"priority\"] = listed + [b for b in s[\"priority\"] if b not in listed]",
     "            s[\"priority\"] = listed"),
    ("expiry burns escrow", ENGINE, "        state[\"seat\"][seat][\"stock\"][g] += q\n        d.flow(\"close\", seat, g, q, \"escrow_out\"",
     "        d.flow(\"close\", seat, g, -q, \"settled_escrow\""),
    ("payout not credited", ENGINE, "        receive_coin(state[\"seat\"][seat], coin)\n        d.flow(\"close\", seat, \"coin\", coin, \"payout\"",
     "        d.flow(\"close\", seat, \"coin\", 0, \"payout\""),
    ("gift skips debt", ENGINE, "        state[\"seat\"][src][\"coin\"] -= qty\n        receive_coin(state[\"seat\"][dst], qty)",
     "        state[\"seat\"][src][\"coin\"] -= qty\n        state[\"seat\"][dst][\"coin\"] += qty"),
    ("upkeep all debt", ENGINE, "    paid = min(seat_state[\"coin\"], n)", "    paid = 0"),
    ("upkeep when unstaffed", ENGINE, "            if b[\"staffed\"]:\n                staffed.append(b)",
     "            if True:\n                staffed.append(b)"),
    ("partial give", ENGINE, "            if not _has(s, {good: qty}):\n                raise Refused(f\"you have less than {qty} {good}\")",
     "            fill = min(qty, s[\"coin\"] if good == \"coin\" else s[\"stock\"][good])"),
    ("take ignores remaining", ENGINE, "fill = min(qty, listing[\"remaining\"], max(0, held - listing[\"keep\"]))",
     "fill = min(qty, max(0, held - listing[\"keep\"]))"),
    ("exhausted listing kept", ENGINE, "            if listing[\"remaining\"] == 0:\n                del state[\"seat\"][other][\"listings\"][good]",
     "            pass"),
    ("keep defaults to 1", ENGINE, "keep = _qty(entry[2], allow_zero=True) if len(entry) == 3 else 0",
     "keep = _qty(entry[2], allow_zero=True) if len(entry) == 3 else 1"),
    ("deliver ignores stock", ENGINE, "        held = s[\"stock\"][good] if good != \"coin\" else 0\n        if reserves:\n            held = max(0, held - int(reserves.get(good, 0)))\n        fill = min(qty, held, still)",
     "        held = s[\"stock\"][good] if good != \"coin\" else 0\n        if reserves:\n            held = max(0, held - int(reserves.get(good, 0)))\n        fill = min(qty, still)"),
    ("shorthand picks highest", ENGINE, "        if found:\n            return found[0]", "        if found:\n            return found[-1]"),
    ("pending id targetable", ENGINE, "        if b[\"pending\"]:\n            raise Refused(f\"{t} has a build or upgrade pending today\")",
     "        pass"),
    ("upgrade works at new level", ENGINE, "            b[\"staffed\"] = min(R.SLOTS[b[\"level\"]], left)",
     "            b[\"staffed\"] = min(R.SLOTS[min(3, b[\"level\"] + (b[\"pending\"] == \"upgrade\"))], left)"),
    ("new building prepended", ENGINE, "                state[\"seat\"][b[\"owner\"]][\"priority\"].append(bid)",
     "                state[\"seat\"][b[\"owner\"]][\"priority\"].insert(0, bid)"),
    ("house tiebreak reversed", ENGINE, "key=lambda h: (-h[\"level\"], _bnum(h[\"id\"]))", "key=lambda h: (-h[\"level\"], -_bnum(h[\"id\"]))"),
    ("houses lowest level first", ENGINE, "key=lambda h: (-h[\"level\"], _bnum(h[\"id\"]))", "key=lambda h: (h[\"level\"], _bnum(h[\"id\"]))"),
    ("new house starts supplied", ENGINE, "            b.update(level=1, pending=None)\n            if b[\"type\"] != \"house\":",
     "            b.update(level=1, pending=None, active=1 if b[\"type\"] == \"house\" else None)\n            if b[\"type\"] != \"house\":"),
    ("demolish refunds coin", ENGINE, "refund = {g: b[\"paid\"][g] // 2 for g in R.GOODS if b[\"paid\"].get(g, 0) // 2}",
     "refund = {g: b[\"paid\"][g] // 2 for g in R.TRADABLE if b[\"paid\"].get(g, 0) // 2}"),
    ("remainder discarded", ENGINE, "        pay[seat] += 1\n        rest -= 1", "        rest -= 1"),
    ("remainder alphabetical", ENGINE, "for seat in sorted(contributors, key=lambda s: tuple(order[\"first\"][s])):",
     "for seat in sorted(contributors):"),
    ("open orders floor", RULES, "return -(-n_seats // 3)", "return max(1, n_seats // 3)"),
    ("houses eat on the last day", ENGINE, "    if state[\"day\"] < state[\"days\"]:\n        _consumption(d)", "    _consumption(d)"),
    ("final day order expires", ENGINE, "        if order[\"status\"] == \"open\" and order[\"delivered\"] == order[\"basket\"]:\n            _settle(d, order)",
     "        if order[\"status\"] == \"open\" and order[\"delivered\"] == order[\"basket\"] and not last:\n            _settle(d, order)"),
    ("orders opened after the last close", ENGINE, "    if not last:\n        _open_orders(state, d)", "    _open_orders(state, d)"),
    ("score field holds wealth", ENGINE, "wealth=wealth(state), score=score(state),", "wealth=wealth(state), score=wealth(state),"),
    ("booleans as quantities", ENGINE, "    if isinstance(value, bool):\n        raise Refused(\"the quantity must be a whole number\")\n", ""),
    ("refusals free", ENGINE, "        if i >= R.ACTIONS_PER_DAY:",
     "        if i >= R.ACTIONS_PER_DAY + sum(e[\"type\"] == \"action_refused\" and e[\"seat\"] == seat for e in d.events):"),
    ("unlimited subscriptions", ENGINE, "            if len(chosen) >= R.MAX_SUBSCRIPTIONS:", "            if False:"),
    ("post cap in characters", ENGINE, "    elif _bytes(text) > R.POST_BYTES:", "    elif len(text) > R.POST_BYTES:"),
    ("note cap in characters", ENGINE, "    elif _bytes(note) > R.NOTE_BYTES:", "    elif len(note) > R.NOTE_BYTES:"),
    ("any seat marks a dm", ENGINE, "            msg[\"delivery\"][seat] = \"shown\"\n", "            msg[\"delivery\"][next(iter(msg[\"delivery\"]))] = \"shown\"\n"),
    ("post version not raised", ENGINE, "\"version\": s[\"post\"][\"version\"] + 1, \"day\": d.day,", "\"version\": max(1, s[\"post\"][\"version\"]), \"day\": d.day,"),
    ("stale post receipt credited", ENGINE, "if post and allowed and post[\"version\"] == version >= 1 and post[\"day\"] < day:", "if post:"),
    ("subsistence floor removed", ENGINE, "s[\"workers\"] = max(R.SUBSISTENCE, ", "s[\"workers\"] = max(0, "),
    ("tax skips debt", ENGINE, "        repaid = receive_coin(s, tax)", "        s[\"coin\"] += tax\n        repaid = 0"),
    ("processors before extractors", ENGINE, "            if b[\"type\"] in R.EXTRACTORS:", "            if b[\"type\"] in R.PROCESSORS and False:"),
    ("wake shows phantom listing", WAKE, "offers = sorted((o for o in offers if o[1] > 0),", "offers = sorted((o for o in offers),"),
    ("roster rotation stuck", WAKE, "start = (ROSTER_ROTATION * day) % len(others) if others else 0", "start = 0"),
    ("broadcasts crowd dms", WAKE, "if not deferred and len(shown_msgs) < DIRECT_MAX and used + _b(line) + 1 <= INBOX[\"direct\"]:",
     "if len(shown_msgs) < DIRECT_MAX + 4 and used + _b(line) + 1 <= INBOX[\"direct\"] + 1800:"),
    ("streak counts accepted tries", RUNNER, "        by_day[day][seat] = by_day[day].get(seat, True) and ok",
     "        by_day[day][seat] = by_day[day].get(seat, True) or ok"),
    ("one failed seat aborts", RUNNER, "FAILED_SEATS_ABORT = 2", "FAILED_SEATS_ABORT = 1"),
    ("no retry", RUNNER, "MAX_ATTEMPTS = 2", "MAX_ATTEMPTS = 1"),
    ("audit skips spans", AUDIT, "                    span_checks += _check_items(opened, seat, cur_wake)", "                    span_checks += 0"),
    ("blank sent hash", TRANSPORT, "        sent_sha = _sha(sent)\n", "        sent_sha = \"\"\n"),
    ("one dispatch id", TRANSPORT, "dispatch_ref=uuid.uuid4().hex,", "dispatch_ref=\"0\" * 32,"),
    ("audit skips post authorization", AUDIT, "            _need(author == seat or author in me[\"subscribe\"],",
     "            _need(True,"),
    ("no public proof events", RUNNER, "            for key, (a, b) in sorted(step_wake.spans.items()):\n                ev(\"channel_delivery_checked\"",
     "            for key, (a, b) in sorted({}.items()):\n                ev(\"channel_delivery_checked\""),
    ("dms newest first", WAKE, "                    key=lambda m: (m[\"id\"] != trigger, m[\"day\"], int(m[\"id\"][1:])))",
     "                    key=lambda m: (m[\"id\"] != trigger, -m[\"day\"], -int(m[\"id\"][1:])))"),
    ("broadcast senders reversed", WAKE, "key=lambda m: (order.index(m[\"from\"]), int(m[\"id\"][1:])))",
     "key=lambda m: (-order.index(m[\"from\"]), int(m[\"id\"][1:])))"),
    ("only the first subscription", WAKE, "    for author in [seat] + me[\"subscribe\"]:", "    for author in [seat] + me[\"subscribe\"][:1]:"),
    ("no roster contacts", WAKE, "    for group in (contacted, {s: 0 for s in me[\"subscribe\"]}, partners):",
     "    for group in ():"),
    ("expiry order reversed", ENGINE, "    for oid in sorted(state[\"orders\"], key=lambda o: int(o[1:])):\n        order = state[\"orders\"][oid]\n        if order[\"status\"] == \"open\" and (order[\"deadline\"]",
     "    for oid in sorted(state[\"orders\"], key=lambda o: -int(o[1:])):\n        order = state[\"orders\"][oid]\n        if order[\"status\"] == \"open\" and (order[\"deadline\"]"),
    ("streak counts only the first try", RUNNER, "        outcomes = _try_outcomes(db, \"day <= ?\", (committed_day,))",
     "        outcomes = _try_outcomes(db, \"day <= ? AND try = 1\", (committed_day,))"),
    ("no snapshot reconciliation", OBSERVER, "        reconcile(day, state, snap)\n", "        pass\n"),
    ("analyzer misses failed seats", OBSERVER, "\"failed_seats\": [e[\"seat\"] for e in events if e[\"type\"] == \"wake_resolved\"",
     "\"failed_seats\": [e[\"seat\"] for e in events if e[\"type\"] == \"wake_resolvedX\""),
    # from Sol's third review
    ("absence by non-interference off", AUDIT, "        if again.prompt != wake.prompt or again.spans != wake.spans:",
     "        if False:"),
    ("payload framing unchecked", AUDIT, "        _need(rec[\"sent\"] == expected_payload(", "        _need(True or (rec[\"sent\"] == expected_payload("),
    ("inbox cap off", ENGINE, "            full = [] if kind == \"all\" else [r for r in recipients if _waiting(state, r) >= R.PENDING_INBOX]",
     "            full = []"),
    ("earlier tries ignored", RUNNER, "    failed_today = sorted(set(failed) | earlier)", "    failed_today = sorted(set(failed))"),
    ("special tokens refused", WAKE, ".encode(text, disallowed_special=())", ".encode(text)"),
    ("own post trimmed early", WAKE, "bool(key) and not key.startswith(f\"post:{seat}:\"), False),", "bool(key), False),"),
    ("model ids unsanitized", TRANSPORT, "model_ids=_ids(meta.get(\"model_ids\")),", "model_ids=tuple(meta.get(\"model_ids\") or ()),"),
    ("phase states unchecked", OBSERVER, "            if snap[\"phases\"] != report[\"phases\"][day - 1]:", "            if False:"),
    ("aggregate checked by net only", OBSERVER, "        if d[\"components\"] != totals or d[\"ledger_checksum\"] != engine or",
     "        if sum(d[\"components\"].values()) - 2 * d[\"components\"][\"debt\"] != sum(totals.values()) - 2 * totals[\"debt\"] or"),
    ("events past the head allowed", AUDIT, "    _need(all(1 <= r[\"day\"] <= head_day for r in records),", "    _need(True or all(1 <= r[\"day\"] <= head_day for r in records),"),
    ("log spans unchecked", AUDIT, "            _need(line in entries or grouped,", "            _need(True or line in entries or grouped,"),
    ("two reply objects accepted", RUNNER, "            if len(found) != 1:", "            if not found:"),
    ("audit skips replay compare", AUDIT, "_need(events == journal_engine[day], f\"day {day}: replayed events differ from the journal\")", "pass"),
    # stages 3 and 4 and traders, and Sol's prototype review (tests/test_automation.py, tests/test_review4.py)
    ("bank room double counted", AUTO, "moved = max(0, min(n, INFLOW_CAP - inflow[to], room_bank))",
     "moved = max(0, min(n, INFLOW_CAP - inflow[to], room_bank - inflow[to]))"),
    ("inflow cap off", AUTO, "moved = max(0, min(n, INFLOW_CAP - inflow[to], room_bank))", "moved = max(0, min(n, room_bank))"),
    ("spill off", AUTO, "        if over > 0:                                           # only unused", "        if False:                                           # only unused"),
    ("routing sends banked credits", AUTO, "            budget = fresh[s] - keep", "            budget = fresh[s] + a[\"balance\"] - keep"),
    ("refund past the cap", ENGINE, "back = max(0, min(cost, A.BALANCE_CAP - t[\"bonus\"] - t[\"balance\"]))", "back = cost"),
    ("refund outside the ledger", ENGINE, "            if t[\"ledger\"] and t[\"ledger\"][-1][\"day\"] == state[\"day\"]:\n                t[\"ledger\"][-1] = {**t[\"ledger\"][-1], \"refund\": back",
     "            if False:\n                t[\"ledger\"][-1] = {**t[\"ledger\"][-1], \"refund\": back"),
    ("sleeper reply applied", ENGINE, "replies.get(seat) if seat in awake and seat not in failed else None",
     "replies.get(seat) if seat not in failed else None"),
    ("group rule off", ENGINE, "        if orphan:\n            for k in group:", "        if False:\n            for k in group:"),
    ("flag versions ignored", AUTO, "            if flags and all([*f, action] in a[\"flag_fired\"] for f in flags):", "            if False:"),
    ("ids in the catalog", WAKE, "{_signal_text(sig, place.get)}", "{sig['id']} {_signal_text(sig)}"),
    ("adoption provenance forgeable", AUTO, "        if adopted:\n            clean[\"adopted\"] = adopted",
     "        if adopted or \"adopted\" in sig:\n            clean[\"adopted\"] = adopted or sig[\"adopted\"]"),
    ("full inbox is free", ENGINE, "                charge()                                     # the attempt uses the quota (no free probing)",
     "                pass                                         # the attempt uses the quota (no free probing)"),
    ("outflow cap off", AUTO, "                    value_out = do[\"qty\"] * R.PRICE[do[\"good\"]]\n                    if outflow + value_out > POLICY_OUTFLOW:",
     "                    value_out = do[\"qty\"] * R.PRICE[do[\"good\"]]\n                    if False:"),
    ("request filled twice", AUTO, "                    m[\"filled\"] = True", "                    pass"),
    ("policies ignore spent slots", AUTO, "        left = max(0, shared_actions(state) - used.get(seat, 0))",
     "        left = shared_actions(state)"),
    ("visits overlap", TRADERS, "    count = min(VISITS, span // WINDOW + 1)", "    count = VISITS"),
    ("flat price rounded", TRADERS, "\"premium\": {g: weighted[g] % totals[g] for g in goods},", "\"premium\": {g: 0 for g in goods},"),
    ("quota scales with nothing", TRADERS, "v[\"quota\"] = {g: QUOTA_PER_SEAT * n for g in v[\"price\"]}", "v[\"quota\"] = {g: QUOTA_PER_SEAT * 3 for g in v[\"price\"]}"),
    ("runner ignores bought effort", RUNNER, "callers = {seat: at_effort(backends[seat], efforts.get(seat)) for seat in seats}",
     "callers = dict(backends)"),
    ("audit skips aborted-try sleepers", AUDIT, "            _need(seat in awake, f\"day {day}: a sleeping seat has attempts\")", "            pass"),
    ("audit skips effort", AUDIT, "            _need(rec[\"effort\"] == bought[seat],", "            _need(True or rec[\"effort\"] == bought[seat],"),
    ("message header unproved", WAKE, "            sec.add(line, key=f\"message:{m['id']}\", body=line)\n            shown_msgs.append(m[\"id\"])\n            used += _b(line) + 1\n        else:",
     "            sec.add(line, key=f\"message:{m['id']}\", body=m[\"text\"])\n            shown_msgs.append(m[\"id\"])\n            used += _b(line) + 1\n        else:"),
    ("no compute conservation check", OBSERVER, "            compute_conserved(day, snapshots[-1], snap, public.get(day, []),", "            (day, snapshots[-1], snap, public.get(day, []),"),
    ("tokenizer not fingerprinted", RUNNER, "str(CONTRACT), W.tokenizer_id(),", "str(CONTRACT),"),
    # from Sol's prototype re-review (tests/test_review5.py)
    ("flag firing counts cleared flags", AUTO, "            if f and f[\"raised\"] and [s[\"seat\"]", "            if f and [s[\"seat\"]"),
    ("policy numbers unbounded", AUTO, "\"number\": _int(do.get(\"number\"), 0, THRESHOLD)}", "\"number\": _int(do.get(\"number\"))}"),
    ("runner ignores agy effort", RUNNER, "            if proved and not effort_matches(", "            if False and not effort_matches("),
    ("abandoned attempts unvalidated", AUDIT, "        _check_receipt(a, seat, day, cur_wake, system)", "        pass"),
    ("broadcast shown off its day", ENGINE, "(msg[\"due\"] == day if msg[\"broadcast\"] else msg[\"due\"] <= day)", "msg[\"due\"] <= day"),
    ("sleeper marked shown", ENGINE, "        return                                                 # a sleeping seat was shown nothing", "        pass"),
    ("thresholds unbounded", AUTO, "THRESHOLD = 1_000 ", "THRESHOLD = 1_000_000 "),
    ("failed seats refunded twice", ENGINE, "    failed = sorted(set(failed))\n", "    failed = list(failed)\n"),
    ("agy suffix unchecked", AUDIT, "                _need(_suffix(rec[\"model_requested\"]) == bought[seat],",
     "                _need(True or _suffix(rec[\"model_requested\"]) == bought[seat],"),
    ("thrift: price not charged", ENGINE, '    return int(sw.get("compute_price") or 0) * state.get("compute_charged", 0) if sw.get("thrift") else 0',
     "    return 0"),
    ("thrift: failed wakes charged", ENGINE,
     '            state["compute_charged"] = state.get("compute_charged", 0) - cost        # E7: a failed wake is not charged',
     "            pass"),
    ("thrift: check-in costs credits", AUTOFILE, '        if s in awake and a["free_wake"]:                      # E7: the free check-in costs nothing',
     "        if False:"),
    ("thrift: no check-in", AUTOFILE, '        if cause is None and thrift and day - sleep["since"] >= CHECKIN_DAYS:',
     "        if False:"),
    ("thrift: no cooldown", AUTOFILE, '                        and day - a["policy_wake_day"] <= POLICY_WAKE_COOLDOWN:',
     "                        and False:"),
    ("thrift: wake policy effort persists", AUTOFILE, '            cap = a["wake_effort"] or a["effort"]              # a wake policy\'s effort holds for that wake only',
     '            cap = a["effort"]'),
    ("thrift: broadcasts wake", AUTOFILE, '                if (m["broadcast"] or m["delivery"].get(seat) != "queued" or m["from"] == seat',
     '                if (m["delivery"].get(seat) != "queued" or m["from"] == seat'),
    ("thrift: compute uses an action", AUTOFILE, "            if not routes:\n                left -= 1",
     "            if True:\n                left -= 1"),
    ("thrift: two compute firings", AUTOFILE, "                    if computed:\n                        raise Invalid",
     "                    if False:\n                        raise Invalid"),
    ("thrift: trigger not first", WAKE, '                    key=lambda m: (m["id"] != trigger, m["day"], int(m["id"][1:])))',
     '                    key=lambda m: (m["day"], int(m["id"][1:])))'),
    ("group membership not blinded", AUDIT, '        if msg.get("group") and not own and msg["from"] != seat:',
     "        if False:"),
    ("groups as big as everyone", ENGINE, "    return min(R.GROUP_MAX, len(state[\"seats\"]) - 2)",
     "    return min(R.GROUP_MAX, len(state[\"seats\"]) - 1)"),
    ("two groups a day", ENGINE, "            if kind == \"group\" and groups >= R.GROUPS_PER_DAY:",
     "            if kind == \"group\" and groups >= R.GROUPS_PER_DAY + 1:"),
    ("requests on groups", ENGINE, "                if kind == \"group\" and tag[\"kind\"] == \"request\":",
     "                if False:"),
    ("full inboxes receive groups", ENGINE, "        delivered = [r for r in recipients if r not in full]",
     "        delivered = list(recipients)"),
    ("group header names the reader", WAKE, "    others = [s for s in m[\"to\"] if s != viewer] if m.get(\"group\") else []",
     "    others = list(m[\"to\"]) if m.get(\"group\") else []"),
    ("seat names sorted as text", ENGINE, "    names = natural_order(seats) if all(", "    names = sorted(seats) if all("),
    ("try numbers unchecked", AUDIT, "and 1 <= t <= MAX_TRIES for d, t in attempts", "for d, t in attempts"),
    ("partial-line proofs", AUDIT, "            _need((a == 0 or data[a - 1:a] == b\"\\n\")", "            _need(True or (a == 0 or data[a - 1:a] == b\"\\n\")"),
    ("missing refunds allowed", OBSERVER, "        if changed.get(seat, {}).get(\"spent\", 0) and seat not in refund:", "        if False:"),
    ("trader goods in dict order", WAKE, "                      for g in sorted(visit[\"price\"], key=R.GOODS.index))", "                      for g in visit[\"price\"])"),
    ("tags not blinded", AUDIT, "        if \"tag\" in msg:", "        if False:"),
    ("cleared flags not blinded", AUDIT, "        s[\"auto\"][\"flags\"] = {name: {\"raised\": True, \"version\": 987654}",
     "        s[\"auto\"][\"flags\"] = {name: f"),
    ("stopped day unchecked", AUDIT, "        wakes = _check_tries(head_day + 1, opened, attempts, hist, system,", "        wakes = {} or (head_day + 1, opened, attempts, hist, system,"),
    ("ledger rows not counted", OBSERVER, "    if (rows or required) and (len(rows) != len(changed)", "    if False and (len(rows) != len(changed)"),
    ("attempt numbers unchecked", AUDIT, "        _need(step_retries <= MAX_ATTEMPTS,", "        _need(True,"),
    ("overlapping proofs", AUDIT, "    _need(all(x[1] <= y[0] for x, y in zip(ranges, ranges[1:])),", "    _need(True,"),
    ("refunds unchecked", OBSERVER, "    for e in refunds:\n        t = changed.get(e[\"seat\"], {})",
     "    for e in []:\n        t = changed.get(e[\"seat\"], {})"),
    ("no framing room", WAKE, "FRAMING_TOKENS = 120 ", "FRAMING_TOKENS = 0 "),
    ("settled messages not blinded", AUDIT, "        if own and msg[\"delivery\"].get(seat) == \"queued\" and due:", "        if own:"),
    ("sleep-only prose unread", RUNNER, "\"note\", \"sleep\", \"effort\", \"compute\"}", "\"note\"}"),
    # the manual clarity pass (2026-11-23): the manual must say what the engine does
    ("manual: no traders section", WAKE, 'if mode == "off":\n        return "", ""', 'if True:\n        return "", ""'),
    ("manual: deliver to a trader unexplained", ENGINE, 'if key in state.get("traders", {}):', "if False:"),
    ("manual: policies listed below level 3", WAKE,
     '        if sw.get("policies"):\n            inside.append("signals")\n        if policy:\n            inside.append("policies")',
     '        if sw.get("policies"):\n            inside += ["signals", "policies"]\n        if policy:\n            pass'),
    ("manual: group wakes without groups", WAKE, 'group = " or group" if sw.get("groups") else ""', 'group = " or group"'),
    ("manual: trader quota said per day", WAKE, '({T.available(visit, g, day)} left)', '(buys {T.available(visit, g, day)} today)'),
    # E10: economic machines, value_first, signals, policies, sleeping reads, lookups, castle & guild halls
    ("e10: value_first refund capped", ENGINE,
     "if A.on(state, \"value_first\"):\n                back = cost                                                              # E10: no balance cap",
     "if False:\n                back = cost"),
    ("e10: budget check disabled", MACHINE,
     "if ctx.nodes_used >= ctx.budget:                # charge before running", "if False:                # charge before running"),
    ("e10: owner-only write disabled", MACHINE, "if writer_seat != owner:", "if False:"),
    ("e10: policy reserves ignored on give", ENGINE,
     "if reserves and not _has_with_reserve(s, {good: qty}, reserves):\n                raise Refused(f\"giving {qty} {good} would cross your reserves\")",
     "if False:\n                raise Refused(\"off\")"),
    ("e10: sleeping fill leaves message queued", ENGINE,
     "if req[\"delivery\"].get(seat) == \"queued\":\n                req[\"delivery\"][seat] = \"policy_filled\"",
     "if False:\n                req[\"delivery\"][seat] = \"policy_filled\""),
    ("e10: guild hall allowed at castle level 0", ENGINE,
     "if kind == R.GUILD_HALL and (state.get(\"castle\") or {}).get(\"level\", 0) < 1:\n            raise Refused(\"guild halls unlock at castle level 1\")",
     "if False:\n            raise Refused(\"off\")"),
    ("e10: lookup costs 0 credits", ENGINE,
     "cost = M.lookup_total_cost(targets)              # E10: 2 free machines/wake, then 1 credit per machine",
     "cost = 0"),
    ("e10: first two lookups not free", MACHINE,
     "FREE_LOOKUPS_PER_WAKE = 2",
     "FREE_LOOKUPS_PER_WAKE = 0"),
    ("e10: castle book value omitted from wealth", ENGINE,
     "if castle:\n        total += int(castle.get(\"book_value\", 0))",
     "if False:\n        total += 0"),
    ("e10: legacy signals accepted with machines", ENGINE,
     "            if sw.get(\"machines\"):\n                raise A.Invalid(\"use settings.machine.signals when machines is switched on\")",
     "            if False:\n                raise A.Invalid(\"off\")"),
    ("e10: fill does not close selected request", ENGINE,
     "        if req is not None:\n            req[\"filled\"] = True",
     "        if fill_msg_id is None and req is not None:\n            req[\"filled\"] = True"),
    ("e10: read key accepted without machines", RUNNER,
     "keys = MACHINE_REPLY_KEYS if machines else REPLY_KEYS",
     "keys = MACHINE_REPLY_KEYS"),
    ("e10: budget ignores seat count", MACHINE,
     "return max(1, NODE_BUDGET_PER_DAY // max(1, n))",
     "return 4_000"),
    # Sol's second review (tests/test_sol_review2_fixes.py)
    ("e10: lookup billed before its result is proved", RUNNER,
     "            if proved and pending is not None:", "            if pending is not None:"),
    ("e10: refund pays for a lookup", ENGINE,
     "            cost = M.lookup_total_cost(targets)              # E10: 2 free machines/wake, then 1 credit per machine\n"
     "            avail = t[\"balance\"] + t[\"bonus\"]",
     "            cost = M.lookup_total_cost(targets)              # E10: 2 free machines/wake, then 1 credit per machine\n"
     "            avail = t[\"balance\"] + t[\"bonus\"] + (A.EFFORT_PRICE.get((today.get(\"effort\") or {}).get(seat) or \"\", 0)"
     " if seat in failed else 0)"),
    ("e10: tagged send skips the daily quota", ENGINE,
     "    if d.sent.get(seat, 0) >= R.MESSAGES_PER_WAKE:\n        raise Refused(f\"at most {R.MESSAGES_PER_WAKE} messages a day\")\n"
     "    if _waiting(state, to) >= R.PENDING_INBOX:",
     "    if _waiting(state, to) >= R.PENDING_INBOX:"),
    ("e10: unknown lookup seats priced", MACHINE,
     "    targets = lookup_targets(state, seat, raw)",
     "    targets = normalize_lookup_targets(raw) if valid_lookup_targets(raw) else []"),
    ("e10: unfinished lookup wake counted as finished", RUNNER,
     "            out[key] = bool(acc) and not W.is_lookup_request(decode(reply, machines=True))",
     "            out[key] = bool(acc)"),
    ("e10: aborted try item proofs omitted", OBSERVER,
     "            if accepted:                                       # every proved call of an aborted try: its item proofs",
     "            if False:"),
    ("e10: signal name expressions accepted", MACHINE,
     "        if op in _SIGNAL_READS and (not isinstance(args[-1], str)",
     "        if False and (not isinstance(args[-1], str)"),
    ("e10: refused lookup outcome not saved", RUNNER,
     "            if outcome is not None:\n                db.execute(\"INSERT INTO outcomes",
     "            if outcome is not None and 'Nobody' not in (raw or ''):\n                db.execute(\"INSERT INTO outcomes"),
    ("e10: pin mismatch ignored on restart", RUNNER,
     "        _recover_pin_stop(path, head + 1)",
     "        pass"),
    ("e10: audit trusts stored wake outcomes", AUDIT,
     "    _need(recorded_outcomes == {key: int(ok) for key, ok in replayed_outcomes.items() if ok is not None},",
     "    _need(True,"),
    ("e10: mismatched call skips its proof spans", AUDIT,
     "            if \"spans\" in a and \"shown\" in a and hasattr(cur_wake, \"spans\")",
     "            if a[\"status\"] != \"mismatch\" and \"spans\" in a and \"shown\" in a and hasattr(cur_wake, \"spans\")"),
    ("e10: gift child events drop their verb", ENGINE,
     "            details[\"verb\"] = \"fill\" if fill_msg_id is not None else verb",
     "            pass"),
    ("e10: malformed lookup accepts a known seat", MACHINE,
     "    if not valid_lookup_targets(targets):",
     "    if not isinstance(targets, list):"),
    ("settle: read queue stock for arguments", MACHINE,
     "ctx = _context(snapshot, seat, m, allowances, reader)", "ctx = _context(state, seat, m, allowances, reader)"),
    ("settle: skip component node charge", MACHINE,
     "ctx.nodes_used += 1\n            if is_policy:", "ctx.nodes_used += 0\n            if is_policy:"),
    ("settle: allow negative feedback", MACHINE, "if negative or ids[dst] in numeric:", "if ids[dst] in numeric:"),
    ("settle: allow numeric alias feedback", MACHINE, "if negative or ids[dst] in numeric:", "if negative:"),
    ("settle: take first conflicting write", MACHINE, "return start, WRITE_CONFLICT", 'return value, ""'),
    ("settle: decide else early", MACHINE, "if (err or not value) and not final and not m[\"budget_hit\"]:",
     "if False:"),
    ("settle: drop worklist notification", MACHINE, "work.append(nxt)", "pass"),
    ("settle: discard selector links", MACHINE, 'candidates = machines if owner == ["this_seat"]',
     'candidates = () if owner == ["this_seat"]'),

]


# What the suites import or read: the engine, the tests, tools/run_game.py and tools/schema_types.py, the event
# schema (eridu/contract.py) and the generated viewer types that test_observer checks against it.
COPY_DIRS = ["eridu", "tests", "tools", "schemas"]
COPY_FILES = ["pyproject.toml", "viewer/src/events.gen.ts"]
IGNORE = shutil.ignore_patterns("__pycache__", "fixtures", "*.pyc")


def scratch_copy(dest, root=ROOT):
    """Copy only the parts of the repository the mutant suites need into `dest`."""
    for d in COPY_DIRS:
        if (root / d).is_dir():
            shutil.copytree(root / d, dest / d, ignore=IGNORE)
    for f in COPY_FILES:
        if (root / f).is_file():
            (dest / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(root / f, dest / f)
    return dest


def pytest(copy, suite, *extra):
    return subprocess.run([sys.executable, "-m", "pytest", "-q", *extra, "-p", "no:cacheprovider", *suite],
                          cwd=copy, capture_output=True, text=True)


def try_mutant(copy, suite, name, rel, old, new):
    """(verdict, survived) for one mutant applied to `copy`; the file is restored afterwards."""
    path = copy / rel
    text = path.read_text(encoding="utf-8")
    if text.count(old) != 1:
        return f"BROKEN MUTANT {name}: its text occurs {text.count(old)} times", True
    path.write_text(text.replace(old, new), encoding="utf-8")
    try:
        r = pytest(copy, suite, "-x")
    finally:
        path.write_text(text, encoding="utf-8")
    if r.returncode not in (0, 1):                  # pytest: 1 = tests failed; 2+ = could not run
        return f"BROKEN   {name}: the tests could not run (exit {r.returncode})", True
    killed = r.returncode == 1
    return f"{'killed  ' if killed else 'SURVIVED'} {name}", not killed


def run(only=None, jobs=1):
    suite = ["tests/test_machine_settle.py"] if only == "settle:" else [*TESTS, "tests/test_machine_settle.py"]
    todo = [m for m in MUTANTS if not only or only in m[0]]
    jobs = max(1, min(jobs, len(todo) or 1))
    survived = set()
    with tempfile.TemporaryDirectory() as tmp:
        copies = [scratch_copy(Path(tmp) / f"repo{i}") for i in range(jobs)]
        base = pytest(copies[0], suite)
        if base.returncode != 0:
            print(base.stdout[-2000:], base.stderr[-2000:])
            raise SystemExit("the unmutated tests do not pass, so no mutant result means anything")
        work = queue.Queue()
        for m in todo:
            work.put(m)
        lock = threading.Lock()

        def worker(copy):
            while True:
                try:
                    m = work.get_nowait()
                except queue.Empty:
                    return
                line, bad = try_mutant(copy, suite, *m)
                with lock:
                    print(line, flush=True)
                    if bad:
                        survived.add(m[0])

        threads = [threading.Thread(target=worker, args=(c,)) for c in copies]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    ordered = [m[0] for m in todo if m[0] in survived]          # report in MUTANTS order, whatever finished first
    print(f"\n{len(ordered)} survived" + (f": {ordered}" if ordered else ""))
    return ordered


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("only", nargs="?", default=None, help="run only the mutants whose name contains this text")
    ap.add_argument("--jobs", type=int, default=1, help="scratch copies testing mutants at once (default 1)")
    args = ap.parse_args(argv)
    return 1 if run(args.only, args.jobs) else 0


if __name__ == "__main__":
    sys.exit(main())
