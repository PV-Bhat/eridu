"""The observer export and the minimal analyzer (docs/viewer-design.md, sections D, E and G; stage 1 scope).

`export(path, out)` writes two physically separate trees:
- `out/observer/`: shareable. Only allowlisted fields: the manifest, committed and aborted day events, snapshots
  with phase summaries, and aggregates.
- `out/private/`: prompts, replies and notes. Local only.

The export runs the full delivery audit first and builds every snapshot from the audit's replay, so nothing that
fails the audit can be exported. Reconciliation: the engine state, the snapshot and the analyzer's aggregate must
agree on every ledger component, for every seat and day, or the export fails.
"""

import json
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from pathlib import Path

from . import contract
from . import engine as E
from . import rules as R
from .audit import audit
from .journal import Journal
from .runner import CONTRACT, FAILED_SEATS_ABORT, MAX_ATTEMPTS, MAX_TRIES, STREAK_LIMIT, fingerprint

PUBLIC_EVENTS = {
    "day_started", "population_changed", "resource_flow", "building_placed", "building_state_changed", "staffing",
    "listing_changed", "subscription_changed", "action_applied", "action_refused", "reply_invalid",
    "message_queued", "message_expired", "post_published", "commission_opened", "commission_progressed",
    "commission_closed", "day_committed", "wake_opened", "attempt_recorded", "wake_resolved",
    "channel_delivery_checked", "day_tried", "day_aborted",
}


def _event(day, kind, seat, data):
    return {"day": day, "phase": "open", "type": kind, "seat": seat, "data": data, "provenance": "system"}


class ExportError(AssertionError):
    pass


def _write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")


def _jsonl(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in rows),
                    encoding="utf-8")


def ledger(state, seat):
    """The ledger components of one seat, valued at reference prices."""
    s = state["seat"][seat]
    return {"coin": s["coin"], "debt": s["debt"],
            "stock": sum(q * R.PRICE[g] for g, q in s["stock"].items()),
            "escrow": sum(q * R.PRICE[g] for g, q in E.escrow_of(state, seat).items()),
            "buildings": sum(E.book_value(b) for b in state["buildings"].values() if b["owner"] == seat)}


def snapshot(state):
    """The allowlisted public snapshot of one closed day. Notes and logs stay out."""
    seats = {}
    for seat in state["seats"]:
        s = state["seat"][seat]
        seats[seat] = {"coin": s["coin"], "debt": s["debt"], "stock": dict(s["stock"]),
                       "escrow": E.escrow_of(state, seat), "workers": s["workers"], "priority": list(s["priority"]),
                       "listings": {g: dict(l) for g, l in s["listings"].items()},
                       "subscribe": list(s["subscribe"]),
                       "post": {"text": s["post"]["text"], "version": s["post"]["version"],
                                "readers": {v: sorted(r) for v, r in s["post"]["readers"].items()}},
                       "ledger": ledger(state, seat), "wealth": E.seat_wealth(state, seat)}
    buildings = {bid: {k: b[k] for k in ("id", "owner", "type", "level", "pending", "active", "staffed")}
                 | {"book_value": E.book_value(b)} for bid, b in state["buildings"].items()}
    orders = {oid: {k: o[k] for k in ("id", "opened", "deadline", "basket", "delivered", "escrow", "status")}
              | ({"payout": o["payout"]} if "payout" in o else {}) for oid, o in state["orders"].items()}
    messages = {mid: {k: m[k] for k in ("id", "from", "day", "text", "broadcast", "to", "due", "delivery")}
                for mid, m in state["messages"].items()}
    return {"day": state["day"], "seats": seats, "buildings": buildings, "orders": orders, "messages": messages,
            "wealth": E.wealth(state), "score": E.score(state)}


def phase_summary(events):
    """What each phase changed, per seat: the flows by cause. Playback replays these in the phase order."""
    out = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    for e in events:
        if e["type"] == "resource_flow":
            out[e["phase"]][e["seat"]][f"{e['data']['cause']}:{e['data']['item']}"] += e["data"]["qty"]
    return {p: {s: dict(v) for s, v in seats.items()} for p, seats in out.items()}


def analyze(snapshots, day_events):
    """The minimal analyzer: daily components and coordination counts, from the snapshots and public events."""
    days = []
    for snap, events in zip(snapshots[1:], day_events):
        kinds = Counter(e["type"] for e in events)
        flows = Counter(e["data"]["cause"] for e in events if e["type"] == "resource_flow" and e["data"]["qty"] > 0)
        refused = Counter(e["seat"] for e in events if e["type"] == "action_refused" and e["data"]["charged"])
        components = defaultdict(int)
        for seat in snap["seats"].values():
            for k, v in seat["ledger"].items():
                components[k] += v
        houses = Counter(b["active"] for b in snap["buildings"].values() if b["type"] == "house" and not
                         b["pending"] == "build")
        days.append({"day": snap["day"], "score": snap["score"], "wealth": snap["wealth"],
                     "components": dict(components),
                     "ledger_checksum": {seat: v["ledger"] for seat, v in snap["seats"].items()},
                     "workers": sum(s["workers"] for s in snap["seats"].values()),
                     "houses_by_active_level": {str(k): v for k, v in sorted(houses.items())},
                     "gives": flows["give"], "takes": flows["take"], "messages": kinds["message_queued"],
                     "posts": kinds["post_published"],
                     "orders_settled": sum(1 for e in events if e["type"] == "commission_closed"
                                           and e["data"]["status"] == "settled"),
                     "orders_expired": sum(1 for e in events if e["type"] == "commission_closed"
                                           and e["data"]["status"] == "expired"),
                     "refusals": sum(refused.values()),
                     "failed_seats": [e["seat"] for e in events if e["type"] == "wake_resolved"
                                      and e["data"]["status"] == "failed"]})
    return days


def export(path, out):
    path, out = Path(path), Path(out)
    report = audit(path, keep_states=True)
    config = Journal.read_config(path)
    with closing(sqlite3.connect(path)) as db:
        records = [json.loads(r) for (r,) in db.execute("SELECT record FROM events ORDER BY seq")]
        attempts = db.execute("SELECT day, try, seat, attempt, receipt, prompt, reply, accepted, pin_status "
                              "FROM attempts ORDER BY day, try, seat, attempt").fetchall()
        aborted = db.execute("SELECT day, try, reason, failed FROM aborted ORDER BY day, try").fetchall()
        pins = db.execute("SELECT model, ids, source FROM model_pins").fetchall()
    obs, priv = out / "observer", out / "private"

    public = defaultdict(list)
    for r in records:
        data = r["outcome"]["data"]
        if data["type"] not in PUBLIC_EVENTS:
            raise ExportError(f"event type {data['type']!r} is not on the export allowlist")
        problems = contract.validate(data)
        if problems:
            raise ExportError(f"day {r['day']}: an event breaks the contract: {problems[:3]}")
        public[r["day"]].append(data)
    committed = report["committed_try"]

    states = report["states"]
    snapshots = []
    for day, state in enumerate(states):
        snap = snapshot(state)
        if day:
            snap["phases"] = phase_summary(report["events"][day - 1])
        file = obs / "snapshots" / f"day-{day:03d}.json"
        _write(file, snap)
        snap = json.loads(file.read_text(encoding="utf-8"))          # reconcile what was written, not memory
        for seat in state["seats"]:
            parts = snap["seats"][seat]["ledger"]
            total = parts["coin"] - parts["debt"] + parts["stock"] + parts["escrow"] + parts["buildings"]
            if total != E.seat_wealth(state, seat) or snap["seats"][seat]["wealth"] != total:
                raise ExportError(f"day {day}, {seat}: the snapshot ledger differs from the engine's wealth")
        snapshots.append(snap)
    for day, events in public.items():
        _jsonl(obs / "events" / f"day-{day:03d}.jsonl", events)

    by_try = defaultdict(list)
    for day, try_no, seat, k, receipt, prompt, reply, accepted, status in attempts:
        rec = json.loads(receipt)
        if committed.get(day) != try_no:                       # a try that never committed: the same contract
            ids = sorted(rec["model_ids"] or ())
            by_try[(day, try_no)].append(_event(day, "attempt_recorded", seat, {
                "attempt": rec["dispatch_ref"], "try_no": try_no, "number": k, "requested": rec["model_requested"],
                "reported": ids, "identity_source": rec["model_source"], "pin_status": status,
                "effort": rec["effort"], "usage": rec["usage"], "cost_usd": rec["cost_usd"],
                "seconds": rec["seconds"], "transport": rec["transport"], "launched": rec["launched"],
                "backend_retries": rec["backend_retries"], "wake_intact": rec["wake_intact"],
                "accepted": bool(accepted)}))
        _jsonl(priv / "attempts" / f"day-{day:03d}-try-{try_no}-{seat}-{k}.jsonl",
               [{"prompt": prompt, "reply": reply, "receipt": rec}])
    for day, try_no, reason, failed in aborted:
        by_try[(day, try_no)].append(_event(day, "day_aborted", None, {
            "try_no": try_no, "reason": reason, "failed": json.loads(failed), "rolled_back": True}))
    for (day, try_no), rows in by_try.items():
        for row in rows:
            problems = contract.validate(row)
            if problems:
                raise ExportError(f"day {day} try {try_no}: an aborted-try event breaks the contract: {problems[:3]}")
        _jsonl(obs / "events" / "aborted" / f"day-{day:03d}-try-{try_no}.jsonl", rows)
    for day, state in enumerate(states):
        notes = {seat: state["seat"][seat]["note"] for seat in state["seats"] if state["seat"][seat]["note"]}
        if notes:
            _write(priv / "notes" / f"day-{day:03d}.json", notes)

    days = analyze(snapshots, report["events"])
    for d, state in zip(days, states[1:]):
        c = d["components"]
        if c["coin"] - c["debt"] + c["stock"] + c["escrow"] + c["buildings"] != E.wealth(state) \
                or d["score"] != E.score(state):
            raise ExportError(f"day {d['day']}: the aggregate differs from the engine")
    _write(obs / "aggregates" / "daily_summary.json", {"days": days})

    seat_status = defaultdict(set)
    for day, try_no, seat, k, receipt, prompt, reply, accepted, status in attempts:
        if status:
            seat_status[seat].add(status)
    final = states[-1]
    _write(obs / "aggregates" / "delivery_audit.json", _delivery(final, report))
    _write(obs / "aggregates" / "compute_summary.json", _compute(attempts))
    stopped = bool(aborted) and report["days"] < config["days"] and aborted[-1][0] == report["days"] + 1
    _write(obs / "run_manifest.json", {
        "contract": CONTRACT, "run_id": path.parent.name, "seed": config["seed"], "fingerprint": fingerprint(),
        "rules_sha256": config.get("rules_sha256"), "n": len(config["seats"]), "days": config["days"],
        "seats": config["seats"], "phases": list(E.PHASES), "switches": {"traders": False, "policies": False,
                                                                       "compute": False},
        "stop_rules": {"failed_seats_abort": FAILED_SEATS_ABORT, "max_tries": MAX_TRIES,
                       "streak_limit": STREAK_LIMIT, "attempts_per_try": MAX_ATTEMPTS},
        "reference_prices": dict(R.PRICE), "rules": R.tables(),
        "models": {seat: {"requested": config["models"][seat],
                          "pin_status": "mismatch" if "mismatch" in seat_status[seat] else
                          "unverified" if "unverified" in seat_status[seat] or not seat_status[seat] else "verified"}
                   for seat in config["seats"]},
        "pins": {m: {"ids": json.loads(ids), "source": src} for m, ids, src in pins},
        "status": "complete" if report["days"] == config["days"] else "stopped" if stopped else "in progress",
        "stop_reason": aborted[-1][2] if stopped else None, "committed_days": report["days"],
        "aborted_tries": [{"day": d, "try_no": t, "reason": r} for d, t, r, _ in aborted],
        "score": report["score"]})
    return {"days": report["days"], "score": report["score"], "observer": str(obs), "private": str(priv)}


def _delivery(final, report):
    channels = {name: Counter() for name in ("messages", "broadcasts", "posts", "notes")}
    for msg in final["messages"].values():
        for st in msg["delivery"].values():
            channels["broadcasts" if msg["broadcast"] else "messages"][st] += 1
    for seat in final["seats"]:
        post = final["seat"][seat]["post"]
        if post["version"]:
            channels["posts"]["proved_reader_versions"] += sum(len(r) for r in post["readers"].values())
    out = {}
    for name, counts in channels.items():
        absent = report["absence"].get(name, {"expected": 0, "run": 0, "leaks": 0})
        out[name] = {"states": dict(counts), "absence_checks_expected": absent["expected"],
                     "absence_checks_run": absent["run"], "leaks": absent["leaks"],
                     "complete": absent["run"] == absent["expected"]}
    out["proved_items"] = report["proved_items"]
    out["span_checks"] = report["span_checks"]
    return out


def _compute(attempts):
    per_seat = defaultdict(lambda: {"attempts": 0, "accepted": 0, "failed": 0, "seconds": 0.0, "cost_usd": 0.0,
                                    "input_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0,
                                    "backend_retries": 0})
    for day, try_no, seat, k, receipt, prompt, reply, accepted, status in attempts:
        rec, row = json.loads(receipt), per_seat[seat]
        row["attempts"] += 1
        row["accepted"] += int(accepted)
        row["failed"] += int(rec["transport"] != "ok")
        row["seconds"] += rec["seconds"]
        row["cost_usd"] += rec["cost_usd"] or 0.0
        row["backend_retries"] += rec["backend_retries"]
        usage = rec.get("usage") or {}
        row["input_tokens"] += int(usage.get("input_tokens") or 0)
        row["output_tokens"] += int(usage.get("output_tokens") or 0)
        row["reasoning_tokens"] += int(usage.get("reasoning_tokens") or usage.get("reasoning_output_tokens") or 0)
    return {"per_seat": dict(per_seat)}
