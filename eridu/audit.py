"""The delivery audit (build plan C4; lessons 1 and 3). It trusts nothing the runner claimed.

It replays the committed game from the start, using only the accepted replies in the private attempts table, and
proves:
- every accepted attempt sent exactly the prompt the engine renders, with the wake intact;
- every proved item's bytes sit at its span, and items reached only the seats they were for (absence);
- the replayed state and engine events equal the committed head and journal;
- each committed day has at most one accepted attempt per seat, all from the committed try.
"""

import hashlib
import json
import sqlite3
from collections import defaultdict
from contextlib import closing

from . import engine as E
from . import wake as W
from .journal import Journal
from .runner import decode


class AuditError(AssertionError):
    pass


def _need(ok, detail):
    if not ok:
        raise AuditError(detail)


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def audit(path, keep_states=False):
    """Raise AuditError on any break. With `keep_states`, the report also holds the replayed state at each close
    (day 0 first) and each day's events, for the observer export."""
    config = Journal.read_config(path)
    with closing(sqlite3.connect(path)) as db:
        head_day, head_state = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
        rows = db.execute("SELECT day, try, seat, attempt, receipt, prompt, spans, shown, reply, accepted "
                          "FROM attempts ORDER BY day, try, seat, attempt").fetchall()
        records = [json.loads(r) for (r,) in db.execute("SELECT record FROM events ORDER BY seq")]
    head_state = json.loads(head_state)
    journal_events = defaultdict(list)
    committed_try = {}
    for r in records:
        data = r["outcome"]["data"]
        if data.get("provenance") == "system":
            if data["type"] == "day_tried":
                committed_try[r["day"]] = data["data"]["try_no"]
        else:
            journal_events[r["day"]].append({k: v for k, v in data.items() if k != "provenance"})
    attempts = defaultdict(list)
    for day, try_no, seat, k, receipt, prompt, spans, shown, reply, accepted in rows:
        attempts[(day, try_no)].append({"seat": seat, "k": k, "receipt": json.loads(receipt), "prompt": prompt,
                                        "spans": {key: tuple(v) for key, v in json.loads(spans).items()},
                                        "shown": json.loads(shown), "reply": reply, "accepted": bool(accepted)})

    state = E.new_state(config["seats"], config["seed"], config["days"])
    system = W.manual()
    history, proved_items, checks = [], 0, 0
    absence = defaultdict(lambda: {"expected": 0, "run": 0, "leaks": 0})
    states, day_events = [state], []
    for day in range(1, head_day + 1):
        _need(day in committed_try, f"day {day}: no committed try recorded")
        opened = E.open_day(state)
        hist = [e for e in history if e["day"] > day - 4]
        by_seat = defaultdict(list)
        for a in attempts[(day, committed_try[day])]:
            by_seat[a["seat"]].append(a)
        replies, prompts = {}, {}
        for seat in state["seats"]:
            wake = W.render(opened, seat, hist)
            prompts[seat] = wake
            tries = by_seat.get(seat, [])
            _need(tries, f"day {day}, {seat}: no attempt recorded")
            took = [a for a in tries if a["accepted"]]
            _need(len(took) <= 1, f"day {day}, {seat}: more than one accepted attempt")
            for a in tries:
                rec = a["receipt"]
                _need(a["prompt"] == wake.prompt, f"day {day}, {seat}: the stored prompt differs from the engine's")
                _need(rec["wake_sha256"] == _sha(wake.prompt) and rec["system_sha256"] == _sha(system),
                      f"day {day}, {seat}: receipt hashes do not match the wake")
                _need(rec["launched"] or rec["sent_sha256"] == "", f"day {day}, {seat}: a blocked send has a hash")
                _need(not a["accepted"] or (rec["transport"] == "ok" and rec["wake_intact"]),
                      f"day {day}, {seat}: an accepted attempt is not proved")
            if took:
                a = took[0]
                _need(a["spans"] == wake.spans and a["shown"] == wake.shown,
                      f"day {day}, {seat}: spans or shown items differ from the engine's")
                _need(all(not (b["receipt"]["transport"] == "ok" and b["receipt"]["wake_intact"])
                          for b in tries if b["k"] < a["k"]), f"day {day}, {seat}: an earlier proved attempt was skipped")
                checks += _check_spans(opened, seat, wake)
                proved_items += len(wake.spans)
                E.mark_shown(opened, seat, day, wake.shown)
                replies[seat] = decode(a["reply"])
            else:
                replies[seat] = None
        _check_absence(opened, prompts, set(state["seats"]), absence)     # every attempt sent its seat's prompt
        state, events = E.resolve_day(opened, replies)
        _need(events == journal_events[day], f"day {day}: replayed events differ from the journal")
        history = [e for e in history + events if e["type"] in ("resource_flow", "message_queued")]
        if keep_states:
            states.append(state)
            day_events.append(events)
    _need(state == head_state, "the replayed state differs from the committed head")
    for (day, try_no) in attempts:
        _need(day > head_day or try_no <= committed_try.get(day, 0) or day not in committed_try,
              f"day {day}: attempts from a try after the committed one")
    report = {"days": head_day, "proved_items": proved_items, "span_checks": checks, "score": E.score(state),
              "absence": {k: dict(v) for k, v in absence.items()}, "committed_try": committed_try}
    if keep_states:
        report.update(states=states, events=day_events)
    return report


def _check_spans(opened, seat, wake):
    data, n = wake.prompt.encode("utf-8"), 0
    for key, (a, b) in wake.spans.items():
        kind, _, rest = key.partition(":")
        if kind == "message":
            msg = opened["messages"][rest]
            _need(seat in msg["to"], f"{seat} was shown {rest}, which was not for it")
            body = msg["text"]
        elif kind == "post":
            author, _, version = rest.rpartition(":")
            post = opened["seat"][author]["post"]
            _need(str(post["version"]) == version, f"{seat} was shown an old version of {author}'s post")
            body = post["text"]
        elif kind == "note":
            body = opened["seat"][seat]["note"]
        else:
            _need(0 <= a < b <= len(data), f"{seat}: span {key} is out of range")
            n += 1
            continue
        _need(data[a:b] == body.encode("utf-8"), f"{seat}: span {key} does not hold the delivered text")
        n += 1
    return n


def _check_absence(opened, wakes, delivered, counts):
    """No message line or note reaches a seat it was not for, unless that seat holds an identical item itself."""
    for mid, msg in opened["messages"].items():
        line = (f"to all from {msg['from']}: {msg['text']}" if msg["broadcast"]
                else f"from {msg['from']} (day {msg['day']}): {msg['text']}").encode("utf-8")
        channel = "broadcasts" if msg["broadcast"] else "messages"
        for seat, wake in wakes.items():
            if seat in msg["to"] or seat == msg["from"]:
                continue
            counts[channel]["expected"] += 1
            if seat not in delivered:
                continue
            counts[channel]["run"] += 1
            data = wake.prompt.encode("utf-8")
            if line in data:
                own = [k for k in wake.spans if k.startswith("message:")
                       and data[wake.spans[k][0]:wake.spans[k][1]] == msg["text"].encode("utf-8")]
                _need(own, f"message {mid} leaked to {seat}")
    for author in opened["seats"]:
        note = opened["seat"][author]["note"]
        if not note:
            continue
        for seat, wake in wakes.items():
            if seat == author:
                continue
            counts["notes"]["expected"] += 1
            if seat in delivered:
                counts["notes"]["run"] += 1
                _need(f"note: {note}\n" not in wake.prompt or opened["seat"][seat]["note"] == note,
                      f"{author}'s note leaked to {seat}")
