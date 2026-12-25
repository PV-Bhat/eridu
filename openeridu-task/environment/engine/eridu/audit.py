"""The delivery audit (build plan C4; lessons 1 and 3). It trusts nothing the runner claimed.

It replays the committed game from the start, using only the accepted replies in the private attempts table, and
proves:
- the journal was written by this exact code and rules (the fingerprint);
- every attempt's prompt is exactly the engine's render, and every accepted attempt's captured payload holds that
  prompt intact at its offset, with a matching hash;
- every proved item's bytes sit at its span, every item shown was allowed for that seat (a message to it, a post it
  subscribes to, a listing line that matches the state), every message marked shown has its span, and nothing that
  was not for a seat appears anywhere else in its prompt (absence);
- the replayed state, the engine events and the runner's public proof events equal the journal;
- each committed wake reached a terminal outcome, and every stored outcome agrees with the attempts.
"""

import hashlib
import json
import sqlite3
from collections import defaultdict
from contextlib import closing

from . import engine as E
from . import extend as X
from . import machine as M
from . import traders as T
from . import wake as W
from .runner import (
    _EFFORT_SUFFIX, FAILED_SEATS_ABORT, MAX_ATTEMPTS, MAX_TRIES, STREAK_LIMIT,
    decode, effort_matches, fingerprint, runner_events,
)
from .transport import expected_payload

SENTINEL = "\u2063absence-check\u2063"     # replaces what a seat may not see; it never occurs in real text


class AuditError(AssertionError):
    pass


def _need(ok, detail):
    if not ok:
        raise AuditError(detail)


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read(db, with_records=True):
    """Everything the audit reads, from one connection (the caller may hold the journal's publication lock)."""
    head_day, head_state, config = db.execute("SELECT round, state, config FROM head WHERE id = 1").fetchone()
    tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    rows = db.execute("SELECT day, try, seat, attempt, receipt, prompt, spans, shown, reply, accepted, pin_status "
                      "FROM attempts ORDER BY day, try, seat, attempt").fetchall() if "attempts" in tables else []
    records = [{**json.loads(r), "seq": seq} for seq, r in db.execute("SELECT seq, record FROM events ORDER BY seq")
               ] if with_records else None
    return head_day, json.loads(head_state), json.loads(config), rows, records


def _split(day_records):
    """One day's journal records as (engine events, system events), in journal order."""
    engine, system = [], []
    for r in day_records:
        data = r["outcome"]["data"]
        if data.get("provenance") == "system":
            system.append(data)
        else:
            engine.append({k: v for k, v in data.items() if k != "provenance"})
    return engine, system


def _journal_day(db, day):
    """Read one day's journal from the database: a game of millions of events never sits in memory at once."""
    out = []
    for rnd, rec in db.execute("SELECT round, record FROM events WHERE round = ? ORDER BY seq", (day,)):
        r = json.loads(rec)
        _need(r["day"] == rnd, f"day {day}: a journal record's day differs from its round")
        out.append(r)
    return _split(out)


def audit(path, keep_states=False, db=None):
    """Raise AuditError on any break. With `keep_states`, the report also holds the replayed state at each close
    (day 0 first) and each day's events, for the observer export."""
    if db is None:
        with closing(sqlite3.connect(path)) as conn:
            return audit(path, keep_states, conn)
    head_day, head_state, config, rows, records = read(db, with_records=keep_states)
    tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    stopped = db.execute("SELECT day FROM stopped").fetchone() if "stopped" in tables else None
    _need(config.get("rules_sha256") == fingerprint(config.get("switches")),
          "the journal was written by other code or rules than this audit's (fingerprint mismatch)")
    committed_try = {}
    stream = records if records is not None else (
        json.loads(rec) for (rec,) in db.execute("SELECT record FROM events ORDER BY seq"))
    for r in stream:                         # one record at a time unless the export asked for all of them
        _need(1 <= r["day"] <= head_day, "the journal has events outside its committed days")
        data = r["outcome"]["data"]
        if data.get("provenance") == "system" and data["type"] == "day_tried":
            committed_try[r["day"]] = data["data"]["try_no"]
    if records is not None:
        by_day = defaultdict(list)
        for r in records:
            by_day[r["day"]].append(r)
        day_journal = lambda day: _split(by_day.get(day, []))
    else:
        day_journal = lambda day: _journal_day(db, day)
    refs = [json.loads(r[4])["dispatch_ref"] for r in rows]
    _need(len(refs) == len(set(refs)), "two attempts share a dispatch reference")
    attempts = defaultdict(list)
    for day, try_no, seat, k, receipt, prompt, spans, shown, reply, accepted, status in rows:
        attempts[(day, try_no)].append({"seat": seat, "k": k, "receipt": json.loads(receipt), "prompt": prompt,
                                        "spans": {key: tuple(v) for key, v in json.loads(spans).items()},
                                        "shown": json.loads(shown), "reply": reply, "accepted": bool(accepted),
                                        "status": status})
    recorded_outcomes = {(day, try_no, seat): ok for day, try_no, seat, ok in
                         db.execute("SELECT day, try, seat, ok FROM outcomes")} if "outcomes" in tables else {}
    replayed_outcomes = {}

    exts = X.extensions(db)
    first_days = exts[0]["from_days"] if exts else config["days"]
    _need(all(a["to_days"] == b["from_days"] for a, b in zip(exts, exts[1:]))
          and all(e["at_day"] <= e["from_days"] < e["to_days"] for e in exts)
          and (not exts or exts[-1]["to_days"] == config["days"]),
          "the extensions do not chain from the first game length to the journal's")
    seams = {e["at_day"]: e for e in exts}
    seams_before = {}
    state = E.new_state(config["seats"], config["seed"], first_days, config.get("switches"))
    system = W.manual(state["switches"])
    history, proved_items, checks = [], 0, 0
    absence = defaultdict(lambda: {"expected": 0, "run": 0, "leaks": 0})
    states, day_events, day_phases = [state], [], []
    for day in range(1, head_day + 1):
        _need(day in committed_try, f"day {day}: no committed try recorded")
        opened = E.open_day(state)
        pristine = json.loads(json.dumps(opened))     # before any receipt is marked: what every wake was built from
        hist = [e for e in history if e["day"] > day - 4]
        by_seat = defaultdict(list)
        for a in attempts[(day, committed_try[day])]:
            by_seat[a["seat"]].append(a)
        replies, wakes, attempt_rows, lookups = {}, {}, {}, {}
        awake = list(opened["today"]["awake"])
        early = seams_before.get(day)        # tries made before an extension: their wakes showed the old length
        if early:
            _check_tries(day, json.loads(json.dumps(E.open_day(early["state"]))), {k: v for k, v in attempts.items() if k[0] == day and k[1] <= early["tries"]},
                         hist, system, committed_try[day], outcomes=replayed_outcomes)
        _check_tries(day, pristine, {k: v for k, v in attempts.items() if not (early and k[0] == day and k[1] <= early["tries"])},
                     hist, system, committed_try[day], outcomes=replayed_outcomes)
        machines_on = bool((opened.get("switches") or {}).get("machines"))
        for seat in awake:
            wake = W.render(opened, seat, hist)
            wakes[seat] = wake
            tries = sorted(by_seat.get(seat, []), key=lambda a: a["k"])
            _need(tries, f"day {day}, {seat}: no attempt recorded")
            final_a, accepted_wakes, rows_with_wakes, linfo, step_checks, terminal = _walk_seat_steps(
                day, pristine, seat, wake, tries, system)
            _need(terminal is not None, f"day {day}, {seat}: committed with an unfinished wake")
            attempt_rows[seat] = rows_with_wakes
            checks += step_checks
            for swake in accepted_wakes:
                proved_items += len(swake.spans)
            if accepted_wakes:
                E.mark_shown(opened, seat, day, wake.shown)
            if linfo:
                lookups[seat] = linfo
            if final_a is not None:
                replies[seat] = decode(final_a["reply"], machines=machines_on)
            else:
                replies[seat] = None
        checked = {s for s in awake if all(_payload_known(a) for a in by_seat.get(s, []))}
        failed = [s for s in awake if replies.get(s) is None]
        _check_absence(pristine, hist, wakes, checked, absence)
        phases = {}

        def capture(name, st):
            phases[name] = {s: {"money": st["seat"][s]["coin"] - st["seat"][s]["debt"],
                                "stock": dict(st["seat"][s]["stock"])} for s in st["seats"]}

        state, events = E.resolve_day(opened, replies, on_phase=capture if keep_states else None, failed=failed,
                                      lookups=lookups or None)
        journal_engine, journal_system = day_journal(day)
        _need(events == journal_engine, f"day {day}: replayed events differ from the journal")
        rebuilt = runner_events(day, committed_try[day], awake, wakes, attempt_rows, replies, system,
                                asleep=[s for s in state["seats"] if s not in awake])
        _need(json.loads(json.dumps(rebuilt)) == journal_system,
              f"day {day}: the public proof and attempt events differ from the private record")
        history = [e for e in history + events if e["type"] in ("resource_flow", "message_queued")
                   and e["day"] > day - 3]   # only the last 4 days are read (next day's hist): bounded memory
        if day in seams:                     # a finished game continued (eridu/extend.py): the seam's recorded waves
            ext = seams[day]
            _need(ext["traders"] == X.extra_traders(state, ext["k"], ext["to_days"]),
                  f"day {day}: the extension's trader waves differ from the schedule rule")
            if ext["tries_before"]:
                seams_before[day + 1] = {"state": json.loads(json.dumps(state)), "tries": ext["tries_before"]}
            state = X.apply(state, ext)
        if keep_states:
            states.append(state)
            day_events.append(events)
            day_phases.append(phases)
    if head_day:
        _need(state == head_state, "the replayed state differs from the committed head")
    _need(all(1 <= d <= min(head_day + 1, config["days"]) and 1 <= t <= MAX_TRIES for d, t in attempts),
          "attempts from a day or try the runner never plays")
    if any(d > head_day for d, _ in attempts):
        hist = [e for e in history if e["day"] > head_day + 1 - 4]
        opened = E.open_day(state)
        wakes = _check_tries(head_day + 1, opened, attempts, hist, system,
                             stop_day=stopped[0] if stopped else None, outcomes=replayed_outcomes)
        known = {s for s in wakes if all(_payload_known(a) for (d, _), rows in attempts.items() if d == head_day + 1
                                         for a in rows if a["seat"] == s)}
        _check_absence(opened, hist, wakes, known, absence)
    for (day, try_no) in attempts:
        _need(day > head_day or day not in committed_try or try_no <= committed_try[day],
              f"day {day}: attempts from a try after the committed one")
    _need(recorded_outcomes == {key: int(ok) for key, ok in replayed_outcomes.items() if ok is not None},
          "stored wake outcomes differ from the replayed attempts")
    failed_by_try, failed_by_day = defaultdict(set), defaultdict(set)
    for (day, try_no, seat), ok in replayed_outcomes.items():
        if not ok:
            failed_by_try[(day, try_no)].add(seat)
            failed_by_day[day].add(seat)
    if "aborted" in tables:
        for day, try_no, failed in db.execute("SELECT day, try, failed FROM aborted"):
            _need(sorted(json.loads(failed)) == sorted(failed_by_try[(day, try_no)]),
                  f"day {day}, try {try_no}: aborted seats differ from the replayed outcomes")
    streaks = {}
    for day in range(1, head_day + 1):
        _need(len(failed_by_try[(day, committed_try[day])]) < FAILED_SEATS_ABORT,
              f"day {day}: the committed try had too many failures")
        streaks = {seat: streaks.get(seat, 0) + 1 for seat in failed_by_day[day]}
        _need(all(n < STREAK_LIMIT for n in streaks.values()), f"day {day}: committed after a failure streak")
    surplus = E.compute_surplus(state)
    report = {"days": head_day, "proved_items": proved_items, "span_checks": checks, "score": E.score(state),
              **({"compute_surplus": surplus} if surplus is not None else {}),
              "absence": {k: dict(v) for k, v in absence.items()}, "committed_try": committed_try,
              "fingerprint": config["rules_sha256"]}
    if keep_states:
        report.update(states=states, events=day_events, records=records, phases=day_phases)
    return report


def _suffix(name):
    m = _EFFORT_SUFFIX.search(name or "")
    return m.group(1) if m else None


def _walk_seat_steps(day, opened, seat, base_wake, tries, system):
    """Verify one seat's attempts for a try (supporting E10 multi-step machine lookups), checking spans, shown items,
    and item proofs on EVERY proved call (including earlier lookup steps and aborted/failed tries).

    The terminal outcome is None if the runner stopped mid-wake.
    """
    _need([a["k"] for a in tries] == list(range(1, len(tries) + 1)),
          f"day {day}, {seat}: attempts are not numbered 1 to at most {MAX_ATTEMPTS}")
    sw = opened.get("switches") or {}
    machines_on = bool(sw.get("machines"))
    a_state = (opened.get("seat") or {}).get(seat, {}).get("auto") or {}
    credits_left = (a_state.get("balance", 0) + a_state.get("bonus", 0)) if sw.get("compute") else 0
    cur_wake = base_wake
    step_retries = 0
    done = False
    terminal = None
    final_a = None
    accepted_wakes = []
    rows_out = []
    targets = []                                             # billed lookups: their result prompt was proved
    pending = None                                           # a requested lookup whose result call is not proved yet
    reads_so_far = 0
    span_checks = 0
    for a in tries:
        step_retries += 1
        _need(step_retries <= MAX_ATTEMPTS,
              f"day {day}, {seat}: attempts are not numbered 1 to at most {MAX_ATTEMPTS}")
        _need(not done, f"day {day}, {seat}: calls after the final accepted reply or failed attempt")
        _check_receipt(a, seat, day, cur_wake, system)
        rows_out.append((a["receipt"], a["accepted"], a["status"], cur_wake))
        if a["accepted"]:
            if pending is not None:                          # the lookup result reached the agent: billed
                targets.append(pending)
                reads_so_far += len(pending)
                pending = None
            if "spans" in a and "shown" in a and hasattr(cur_wake, "spans") and isinstance(cur_wake.spans, dict):
                _need(a["spans"] == cur_wake.spans and a["shown"] == cur_wake.shown,
                      f"day {day}, {seat}: spans or shown items differ from the engine's")
                if "seat" in opened:
                    span_checks += _check_items(opened, seat, cur_wake)
            accepted_wakes.append(cur_wake)
            if a["status"] == "mismatch":
                done, terminal = True, False
                continue
            decoded = decode(a.get("reply"), machines=machines_on)
            if machines_on and isinstance(decoded, dict) and "read" in decoded:
                step_targets, step_cost, refusal = M.check_lookup(opened, seat, decoded["read"],
                                                                 reads_so_far, credits_left)
                if not refusal:
                    credits_left -= step_cost
                    pending = step_targets
                    cur_wake = W.render_lookup(opened, seat, decoded["read"], cur_wake)
                    step_retries = 0
                    continue
            final_a = a
            done, terminal = True, True
        elif a["receipt"].get("transport") == "interrupted":
            done = True
        elif step_retries == MAX_ATTEMPTS:
            done, terminal = True, False
    linfo = {"steps": len(targets), "targets": targets} if targets else None
    return final_a, accepted_wakes, rows_out, linfo, span_checks, terminal


def _check_tries(day, opened, attempts, hist, system, committed=None, stop_day=None, outcomes=None):
    """Every attempt of every try of `day`, aborted ones too, under the runner's own rules: only awake seats; attempts
    numbered 1, 2, ... up to MAX_ATTEMPTS per step, with at most one final accepted reply and nothing after it; a
    valid receipt for the wake the engine renders; and the effort its compute bought."""
    awake, bought = set(opened["today"]["awake"]), opened["today"].get("effort") or {}
    wakes = {}
    for (dd, try_no), rows in attempts.items():
        if dd != day:
            continue
        per_seat = defaultdict(list)
        for a in rows:
            per_seat[a["seat"]].append(a)
        for seat, tries in per_seat.items():
            _need(seat in awake, f"day {day}: a sleeping seat has attempts")
            tries.sort(key=lambda a: a["k"])
            if seat not in wakes:
                wakes[seat] = W.render(opened, seat, hist)
            *_, terminal = _walk_seat_steps(day, opened, seat, wakes[seat], tries, system)
            if outcomes is not None:
                outcomes[(day, try_no, seat)] = terminal
            for a in tries:
                rec = a["receipt"]
                _need(not (a["accepted"] and a["status"] == "mismatch") or (committed is None and stop_day == day),
                      f"day {day}, {seat}: an accepted attempt that did not match its pin, without the stop it causes")
                if rec["backend"] == "mock" or not bought.get(seat):
                    continue
                _need(rec["effort"] == bought[seat], f"day {day}, {seat}: the call ran at effort {rec['effort']!r}, not the "
                      f"{bought[seat]!r} its compute bought")
                if rec["backend"] == "agy":
                    _need(_suffix(rec["model_requested"]) == bought[seat],
                          f"day {day}, {seat}: the agy request {rec['model_requested']!r} does not ask for {bought[seat]!r}")
                    _need(effort_matches(rec, bought[seat]) or not a["accepted"] or a["status"] == "mismatch",
                          f"day {day}, {seat}: an accepted agy reply at {rec['model_ids']} was not flagged as a mismatch")
    return wakes


def _check_receipt(a, seat, day, wake, system):
    rec = a["receipt"]
    _need(a["prompt"] == wake.prompt, f"day {day}, {seat}: the stored prompt differs from the engine's")
    _need(rec["seat"] == seat and rec["round"] == day, f"day {day}, {seat}: the receipt names another seat or day")
    _need(rec["wake_sha256"] == _sha(wake.prompt) and rec["system_sha256"] == _sha(system),
          f"day {day}, {seat}: receipt hashes do not match the wake")
    proved = rec["transport"] == "ok" and rec["wake_intact"]
    _need(a["accepted"] == proved, f"day {day}, {seat}: an attempt's accepted flag does not match its proof")
    if not rec["launched"]:
        _need(rec["sent_sha256"] == "" and not rec["wake_intact"], f"day {day}, {seat}: a blocked send claims a proof")
    if proved:
        sent = rec.get("sent", "")
        data, wake_bytes, offset = sent.encode("utf-8"), wake.prompt.encode("utf-8"), rec["wake_offset"]
        _need(rec["launched"] and sent and rec["sent_sha256"] == _sha(sent),
              f"day {day}, {seat}: the accepted payload is missing or does not match its hash")
        _need(isinstance(offset, int) and data[offset:offset + len(wake_bytes)] == wake_bytes,
              f"day {day}, {seat}: the accepted payload does not hold the wake intact at its offset")
    if rec.get("sent"):
        _need(rec["sent"] == expected_payload(rec["backend"], system, wake.prompt),
              f"day {day}, {seat}: a captured payload holds more or less than its wake and framing")


def _payload_known(a):
    """Whether we know exactly what this attempt sent: nothing (blocked), or a captured payload checked above."""
    rec = a["receipt"]
    return not rec["launched"] or bool(rec.get("sent"))


def _listing_line(state, key):
    _, seller, good = key.split(":")
    listing = state["seat"][seller]["listings"].get(good)
    if listing is None:
        return None
    held = state["seat"][seller]["coin"] if good == "coin" else state["seat"][seller]["stock"][good]
    available = min(listing["remaining"], max(0, held - listing["keep"]))
    return f"listing: {seller} offers {available} {good}" if available > 0 else None


def _check_items(opened, seat, wake):
    """Every span holds what it claims, and every item shown was allowed for this seat."""
    data, n = wake.prompt.encode("utf-8"), 0
    me = opened["seat"][seat]
    ridx = None                                              # machine reader index, built once on first use
    for mid in wake.shown["messages"]:
        _need(f"message:{mid}" in wake.spans, f"{seat}: message {mid} is marked shown but has no span")
    for author, version in wake.shown["posts"]:
        _need(f"post:{author}:{version}" in wake.spans,
              f"{seat}: post {author} v{version} is marked shown but has no span")
    for key, (a, b) in wake.spans.items():
        _need(0 <= a <= b <= len(data), f"{seat}: span {key} is out of range")
        kind, _, rest = key.partition(":")
        if kind == "message":
            msg = opened["messages"].get(rest)
            _need(msg is not None and seat in msg["to"] and rest in wake.shown["messages"],
                  f"{seat} was shown {rest}, which was not for it")
            _need((msg["due"] == opened["day"] if msg["broadcast"] else msg["due"] <= opened["day"])
                  and msg["delivery"].get(seat) == "queued",
                  f"{seat} was shown {rest} before it was due, or after it was settled")
            body = W.message_line(msg, seat)               # the header too: sender, day, group, tag and provenance
        elif kind == "post":
            author, _, version = rest.rpartition(":")
            _need(author == seat or author in me["subscribe"],
                  f"{seat} was shown {author}'s post without a subscription")
            post = opened["seat"][author]["post"]
            _need(str(post["version"]) == version, f"{seat} was shown an old version of {author}'s post")
            body = post["text"]
        elif kind == "note":
            body = me["note"]
        elif kind == "listing":
            body = _listing_line(opened, key)
            _need(body is not None, f"{seat}: span {key} shows a listing with nothing available")
        elif kind == "log":
            line = data[a:b].decode("utf-8", "replace")
            entries = {f"day {e['day']}: {e['text']}" for e in opened["log"][seat]}
            grouped = line.startswith(f"day {opened['day'] - 1}: refused ") and " times: " in line
            _need(line in entries or grouped, f"{seat}: span {key} does not hold one of its log lines")
            n += 1
            continue
        elif kind == "roster":
            _need(rest in opened["seat"] and rest != seat, f"{seat}: roster span {key} names no other seat")
            body = W.roster_line(opened, rest, seat)
        elif kind == "trader":
            visit = T.all_visits(opened).get(rest)
            _need(visit is not None and T.visible(visit, opened["day"], opened), f"{seat}: trader {rest} is not announced")
            body = W.trader_line(visit, opened["day"])
        elif kind == "msig":
            owner, _, sid = rest.partition(":")
            m_own = opened["seat"].get(owner, {}).get("auto", {}).get("machine")
            _need(m_own is not None and sid in m_own["signals"], f"{seat}: machine signal {rest} does not exist")
            ridx = ridx if ridx is not None else M.reader_index(opened)
            body = W.machine_signal_line(opened, owner, sid, external=(owner != seat), readers=ridx)
        elif kind == "msig_missing":
            owner, _, ref_name = rest.partition(":")
            body = W.machine_missing_line(owner, ref_name)
        elif kind == "mpolicy":
            owner, _, pid = rest.partition(":")
            _need(owner == seat, f"{seat}: shown another seat's policy span {rest}")
            m_own = opened["seat"][owner]["auto"].get("machine")
            _need(m_own is not None and pid in m_own["policies"], f"{seat}: machine policy {rest} does not exist")
            body = W.machine_policy_line(opened, owner, pid)
        elif kind == "mbroke":                         # E10: a signal of the seat's that broke the day before
            owner, _, sid = rest.partition(":")
            _need(owner == seat, f"{seat}: shown another seat's broken signal {rest}")
            m_own = opened["seat"][owner]["auto"].get("machine") or {}
            brk = next((x for x in m_own.get("broke", ()) if x["signal"] == sid and x["day"] == opened["day"] - 1), None)
            _need(brk is not None, f"{seat}: signal {rest} did not break the day before")
            body = W.machine_broke_line(brk)
        elif kind == "msig_cat":
            owner, _, sid = rest.partition(":")
            _need(owner != seat, f"{seat}: catalog span {rest} names self")
            m_own = opened["seat"].get(owner, {}).get("auto", {}).get("machine")
            _need(m_own is not None and sid in m_own["signals"], f"{seat}: catalog signal {rest} does not exist")
            body = W.machine_catalog_line(opened, owner, sid)
        elif kind == "lookup_sig":
            owner, _, sid = rest.partition(":")
            m_own = opened["seat"].get(owner, {}).get("auto", {}).get("machine")
            _need(m_own is not None and sid in m_own["signals"], f"{seat}: lookup signal {rest} does not exist")
            ridx = ridx if ridx is not None else M.reader_index(opened)
            body = W.machine_signal_line(opened, owner, sid, external=False, readers=ridx)
        elif kind == "lookup_policy":
            owner, _, pid = rest.partition(":")
            m_own = opened["seat"].get(owner, {}).get("auto", {}).get("machine")
            _need(m_own is not None and pid in m_own["policies"], f"{seat}: lookup policy {rest} does not exist")
            body = W.machine_policy_line(opened, owner, pid)
        else:
            raise AuditError(f"{seat}: span {key} is of an unknown kind")
        _need(data[a:b] == body.encode("utf-8"), f"{seat}: span {key} does not hold the delivered text")
        if kind == "message":                              # one message is one whole line, nothing around it
            _need((a == 0 or data[a - 1:a] == b"\n") and data[b:b + 1] in (b"\n", b""),
                  f"{seat}: the proof of {rest} is not a whole line")
        n += 1
    ranges = sorted(wake.spans.values())
    _need(all(x[1] <= y[0] for x, y in zip(ranges, ranges[1:])), f"{seat}: two proofs share bytes of the wake")
    return n


def _blinded(opened, seat):
    """The opening state with everything `seat` may not see replaced by a sentinel: other seats' notes, messages not
    addressed to it, and the full text of posts it does not subscribe to (beyond the 60-byte roster preview that every
    seat sees). Rendering this state for `seat` must give the same wake, byte for byte."""
    blind = json.loads(json.dumps(opened))
    counts = defaultdict(int)
    for other, s in blind["seat"].items():
        if other == seat:
            continue
        if s["note"]:
            s["note"] = SENTINEL
            counts["notes"] += 1
        post = s["post"]
        if post["version"] and other not in blind["seat"][seat]["subscribe"] and _b(post["text"]) > 60:
            k = next(i for i in range(1, len(post["text"]) + 1) if _b(post["text"][:i]) >= 60)
            post["text"] = post["text"][:k] + SENTINEL      # the first 60 bytes, which every seat sees, stay
            counts["posts"] += 1
    day = blind["day"]
    for msg in blind["messages"].values():
        due = msg["due"] == day if msg["broadcast"] else msg["due"] <= day
        own = seat in msg["to"]
        if own and msg["delivery"].get(seat) == "queued" and due:
            continue                                         # the seat may be shown this one today
        msg["text"] = SENTINEL                               # body, tag and policy ref are all part of the message
        if msg.get("group") and not own and msg["from"] != seat:   # E6: who else is in a group is the group's
            hidden = {r: f"{SENTINEL}{i}" for i, r in enumerate(msg["to"])}
            msg["to"] = list(hidden.values())
            msg["delivery"] = {hidden[r]: v for r, v in msg["delivery"].items()}
            msg["waits"] = {hidden[r]: v for r, v in msg["waits"].items()}
            if "shown_day" in msg:
                msg["shown_day"] = {hidden.get(r, r): v for r, v in msg["shown_day"].items()}
        if "tag" in msg:
            msg["tag"] = {"kind": SENTINEL, "good": SENTINEL, "number": -987654}
        if "policy" in msg:
            msg["policy"] = SENTINEL
        counts["settled" if own else "broadcasts" if msg["broadcast"] else "messages"] += 1
    for other, s in blind["seat"].items():                   # flags: a cleared flag and every version are private
        if other == seat:
            continue
        flags = s["auto"]["flags"]
        if any(not f["raised"] for f in flags.values()):
            counts["flags"] += 1
        s["auto"]["flags"] = {name: {"raised": True, "version": 987654} for name, f in flags.items() if f["raised"]}
    return blind, counts


def _check_absence(opened, hist, wakes, checked, counts):
    """Non-interference: a seat's wake must not change when everything it may not see is replaced. This catches a
    leak of any length, in any wording, and cannot raise a false alarm on an item the seat may see. A seat counts as
    checked only when every payload it was sent is known exactly (blocked, or captured and verified)."""
    for seat, wake in wakes.items():
        blind, hidden = _blinded(opened, seat)
        for channel, n in hidden.items():
            counts[channel]["expected"] += n
        if seat not in checked:
            continue
        for channel, n in hidden.items():
            counts[channel]["run"] += n
        again = W.render(blind, seat, hist)
        if again.prompt != wake.prompt or again.spans != wake.spans:
            for channel in hidden:
                counts[channel]["leaks"] += 1
            raise AuditError(f"{seat}'s wake depends on what it may not see (a leak)")


def _b(text):
    return len(text.encode("utf-8"))
