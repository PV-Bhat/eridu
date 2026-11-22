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
- each committed day has at most one accepted attempt per seat, all from the committed try.
"""

import hashlib
import json
import sqlite3
from collections import defaultdict
from contextlib import closing

from . import engine as E
from . import wake as W
from .runner import decode, fingerprint, runner_events

MIN_BODY = 8          # bodies shorter than this are checked by their framed line, longer ones anywhere


class AuditError(AssertionError):
    pass


def _need(ok, detail):
    if not ok:
        raise AuditError(detail)


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read(db):
    """Everything the audit reads, from one connection (the caller may hold the journal's publication lock)."""
    head_day, head_state, config = db.execute("SELECT round, state, config FROM head WHERE id = 1").fetchone()
    tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    rows = db.execute("SELECT day, try, seat, attempt, receipt, prompt, spans, shown, reply, accepted, pin_status "
                      "FROM attempts ORDER BY day, try, seat, attempt").fetchall() if "attempts" in tables else []
    records = [json.loads(r) for (r,) in db.execute("SELECT record FROM events ORDER BY seq")]
    return head_day, json.loads(head_state), json.loads(config), rows, records


def audit(path, keep_states=False, db=None):
    """Raise AuditError on any break. With `keep_states`, the report also holds the replayed state at each close
    (day 0 first) and each day's events, for the observer export."""
    if db is None:
        with closing(sqlite3.connect(path)) as conn:
            return audit(path, keep_states, conn)
    head_day, head_state, config, rows, records = read(db)
    _need(config.get("rules_sha256") == fingerprint(),
          "the journal was written by other code or rules than this audit's (fingerprint mismatch)")
    journal_engine, journal_system, committed_try = defaultdict(list), defaultdict(list), {}
    for r in records:
        data = r["outcome"]["data"]
        if data.get("provenance") == "system":
            journal_system[r["day"]].append(data)
            if data["type"] == "day_tried":
                committed_try[r["day"]] = data["data"]["try_no"]
        else:
            journal_engine[r["day"]].append({k: v for k, v in data.items() if k != "provenance"})
    refs = [json.loads(r[4])["dispatch_ref"] for r in rows]
    _need(len(refs) == len(set(refs)), "two attempts share a dispatch reference")
    attempts = defaultdict(list)
    for day, try_no, seat, k, receipt, prompt, spans, shown, reply, accepted, status in rows:
        attempts[(day, try_no)].append({"seat": seat, "k": k, "receipt": json.loads(receipt), "prompt": prompt,
                                        "spans": {key: tuple(v) for key, v in json.loads(spans).items()},
                                        "shown": json.loads(shown), "reply": reply, "accepted": bool(accepted),
                                        "status": status})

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
        replies, wakes, attempt_rows = {}, {}, {}
        for seat in state["seats"]:
            wake = W.render(opened, seat, hist)
            wakes[seat] = wake
            tries = sorted(by_seat.get(seat, []), key=lambda a: a["k"])
            _need(tries, f"day {day}, {seat}: no attempt recorded")
            _need([a["k"] for a in tries] == list(range(1, len(tries) + 1)), f"day {day}, {seat}: attempts missing")
            for a in tries:
                _check_receipt(a, seat, day, wake, system)
            took = [a for a in tries if a["accepted"]]
            _need(len(took) <= 1 and (not took or took[0] is tries[-1]),
                  f"day {day}, {seat}: more than one accepted attempt, or calls after the accepted one")
            attempt_rows[seat] = [(a["receipt"], a["accepted"], a["status"]) for a in tries]
            if took:
                a = took[0]
                _need(a["spans"] == wake.spans and a["shown"] == wake.shown,
                      f"day {day}, {seat}: spans or shown items differ from the engine's")
                checks += _check_items(opened, seat, wake)
                proved_items += len(wake.spans)
                E.mark_shown(opened, seat, day, wake.shown)
                replies[seat] = decode(a["reply"])
            else:
                replies[seat] = None
        _check_absence(opened, wakes, absence)
        state, events = E.resolve_day(opened, replies)
        _need(events == journal_engine[day], f"day {day}: replayed events differ from the journal")
        rebuilt = runner_events(day, committed_try[day], state["seats"], wakes, attempt_rows, replies, system)
        _need(json.loads(json.dumps(rebuilt)) == journal_system[day],
              f"day {day}: the public proof and attempt events differ from the private record")
        history = [e for e in history + events if e["type"] in ("resource_flow", "message_queued")]
        if keep_states:
            states.append(state)
            day_events.append(events)
    if head_day:
        _need(state == head_state, "the replayed state differs from the committed head")
    for (day, try_no) in attempts:
        _need(day > head_day or day not in committed_try or try_no <= committed_try[day],
              f"day {day}: attempts from a try after the committed one")
    report = {"days": head_day, "proved_items": proved_items, "span_checks": checks, "score": E.score(state),
              "absence": {k: dict(v) for k, v in absence.items()}, "committed_try": committed_try,
              "fingerprint": config["rules_sha256"]}
    if keep_states:
        report.update(states=states, events=day_events, records=records)
    return report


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
            body = msg["text"]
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
        else:
            n += 1
            continue
        _need(data[a:b] == body.encode("utf-8"), f"{seat}: span {key} does not hold the delivered text")
        n += 1
    return n


def _unauthorized_view(data, wake):
    """The prompt's bytes with this seat's authorized item bodies blanked out, so an item that is legitimately here
    cannot hide or fake a leak of a similar one."""
    out = bytearray(data)
    for key, (a, b) in wake.spans.items():
        if key.split(":")[0] in ("message", "post", "note"):
            out[a:b] = b"\x00" * (b - a)
    return bytes(out)


def _check_absence(opened, wakes, counts):
    """No message, full post or note reaches a seat it was not for, in any form."""
    views = {seat: _unauthorized_view(w.prompt.encode("utf-8"), w) for seat, w in wakes.items()}
    for mid, msg in opened["messages"].items():
        channel = "broadcasts" if msg["broadcast"] else "messages"
        body = msg["text"].encode("utf-8")
        framed = (f"to all from {msg['from']}: {msg['text']}" if msg["broadcast"]
                  else f"from {msg['from']} (day {msg['day']}): {msg['text']}").encode("utf-8")
        for seat, view in views.items():
            if seat in msg["to"] or seat == msg["from"]:
                continue
            counts[channel]["expected"] += 1
            counts[channel]["run"] += 1
            if (body in view) if len(body) >= MIN_BODY else (framed in view):
                counts[channel]["leaks"] += 1
                raise AuditError(f"message {mid} leaked to {seat}")
    for author in opened["seats"]:
        post, note = opened["seat"][author]["post"], opened["seat"][author]["note"]
        for seat, view in views.items():
            if seat == author:
                continue
            if note:
                counts["notes"]["expected"] += 1
                counts["notes"]["run"] += 1
                text = note.encode("utf-8")
                if (text in view) if len(text) >= MIN_BODY else (f"note: {note}\n".encode("utf-8") in view):
                    counts["notes"]["leaks"] += 1
                    raise AuditError(f"{author}'s note leaked to {seat}")
            if post["version"] and author not in opened["seat"][seat]["subscribe"]:
                counts["posts"]["expected"] += 1
                counts["posts"]["run"] += 1
                text = post["text"].encode("utf-8")
                if len(text) > 60 and text in view:            # the roster shows only the first 60 bytes to everyone
                    counts["posts"]["leaks"] += 1
                    raise AuditError(f"{author}'s full post leaked to {seat}")
