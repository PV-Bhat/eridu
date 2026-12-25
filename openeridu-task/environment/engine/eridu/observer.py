"""The observer export and the minimal analyzer (docs/viewer-design.md, sections D, E and G; stage 1 scope).

`export(path, out)` writes two physically separate trees:
- `out/observer/`: shareable. Only allowlisted fields: the manifest, committed and aborted day events, snapshots
  with phase summaries, and aggregates.
- `out/private/`: prompts, replies and notes. Local only.

The export holds the journal's write lock for its whole run and reads everything through the same connection as the
full delivery audit, which runs first. Every snapshot is built from the audit's replay, so nothing that fails the audit,
and nothing committed after it, can be exported. The output folders are emptied first.

Reconciliation is field by field: each snapshot, read back from disk, must equal the engine state in every coin, debt,
good, escrow and building, its ledger must equal the values recomputed from those fields, the phase states must end
at the snapshot, and the analyzer's totals must equal the engine's wealth and score.

What is public (docs/viewer-design.md, section D): every game event and what the seats saw of each other, including
message and post text and the action arguments that refusals quote. What is private: whole prompts, replies, the
captured payloads, and notes.
"""

import hashlib
import shutil

import json
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from pathlib import Path

from . import automation as A
from . import contract
from . import engine as E
from . import rules as R
from . import traders as T
from .audit import audit
from .runner import CONTRACT, FAILED_SEATS_ABORT, MAX_ATTEMPTS, MAX_TRIES, STREAK_LIMIT

PUBLIC_EVENTS = {
    "day_started", "population_changed", "resource_flow", "building_placed", "building_state_changed", "staffing",
    "listing_changed", "subscription_changed", "action_applied", "action_refused", "reply_invalid",
    "message_queued", "message_expired", "post_published", "commission_opened", "commission_progressed",
    "commission_closed", "day_committed", "wake_opened", "attempt_recorded", "wake_resolved",
    "channel_delivery_checked", "day_tried", "day_aborted", "signal_evaluated", "policy_fired", "flag_changed",
    "sleep_changed", "wake_gate", "compute_transfer", "compute_changed", "compute_refund", "settings_changed",
    "trader_announced", "trader_opened", "trader_closed", "trader_sale", "signal_written", "machine_work", "signal_conflict", "wake_scheduled",
    "policy_evaluated", "compute_lookup", "castle_progressed", "castle_completed", "castle_refunded",
    "monument_opened", "monument_progressed", "monument_completed", "monument_refunded",
    "library_published", "library_unpublished", "library_imported", "library_updated", "library_broken", "library_detached",
}


def _event(day, kind, seat, data, try_no, seq):
    return {"day": day, "phase": "open", "type": kind, "seat": seat, "data": data, "provenance": "system",
            "seq": seq, "try": try_no, "phase_order": 0}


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


def _auto_public(a):
    """A seat's automation as the swarm and the observer may see it: definitions, flags, sleep and the compute
    ledger. Signal values are the engine's own. Nothing here is free text from a reply."""
    return {"signals": a["signals"], "signals_v": a["signals_v"], "policies": a["policies"],
            "policies_v": a["policies_v"], "values": a["values"], "rose": a["rose"],
            "flags": sorted(n for n, f in a["flags"].items() if f["raised"]), "sleep": a["sleep"],
            "wake_policy": a["wake_policy"], "awake": a["awake"], "balance": a["balance"], "bonus": a["bonus"],
            "effort": a["effort"], "plan": a["plan"],
            **({"machine": a["machine"]} if "machine" in a else {})}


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
                       "ledger": ledger(state, seat), "wealth": E.seat_wealth(state, seat),
                       "auto": _auto_public(s["auto"])}
    buildings = {bid: {k: b[k] for k in ("id", "owner", "type", "level", "pending", "active", "staffed")}
                 | {"book_value": E.book_value(b)} for bid, b in state["buildings"].items()}
    orders = {oid: {k: o[k] for k in ("id", "opened", "deadline", "basket", "delivered", "escrow", "status")}
              | ({"payout": o["payout"]} if "payout" in o else {}) for oid, o in state["orders"].items()}
    messages = {mid: {k: m[k] for k in ("id", "from", "day", "text", "broadcast", "to", "due", "delivery")}
                | {"source": m.get("source", "manual")} | {k: m[k] for k in ("policy", "tag", "group") if k in m}
                for mid, m in state["messages"].items()}
    traders = {}
    castle_on = bool((state.get("switches") or {}).get("castle"))
    for vid, v in state.get("traders", {}).items():
        eff = T.effective_announce(v, state)
        if eff <= state["day"]:
            entry = {
                "id": v["id"], "announce": eff, "open": v["open"], "close": v["close"],
                "price": dict(v["price"]), "quota": dict(v["quota"]), "sold": dict(v["sold"]),
            }
            if castle_on or eff != v["announce"]:
                entry["scheduled_announce"] = v["announce"]
            if "premium" in v:
                entry["premium"] = dict(v["premium"])
            if "flat" in v:
                entry["flat"] = v["flat"]
            traders[vid] = entry
    for vid, v in T.standing_visits(state).items():
        traders[vid] = {
            "id": v["id"], "announce": v["announce"], "open": v["open"], "close": v["close"],
            "price": dict(v["price"]), "quota": dict(v["quota"]), "sold": dict(v["sold"]),
            "standing": v["standing"],
        }
    surplus = E.compute_surplus(state)
    return {"day": state["day"], "seats": seats, "buildings": buildings, "orders": orders, "messages": messages,
            "traders": traders, "wealth": E.wealth(state), "score": E.score(state),
            **({"castle": state["castle"]} if "castle" in state else {}),
            **({"monuments": state["monuments"]} if "monuments" in state else {}),
            **({"library": state["library"]} if "library" in state else {}),
            **({"compute_surplus": surplus} if surplus is not None else {})}


def compute_conserved(day, previous, snap, events, required=False, bank_bonus=0, value_first=False):
    """Each seat's compute from the day's public events alone: the ledger identity holds, it opens at yesterday's
    close, and with any refund it closes at the snapshot's balance (Sol, prototype review 4)."""
    rows = [e for e in events if e["type"] == "compute_changed"]
    refunds = [e for e in events if e["type"] == "compute_refund"]
    changed = {e["seat"]: e["data"] for e in rows}
    refund = {e["seat"]: e["data"]["credits"] for e in refunds}
    seats = set(snap["seats"])
    if any(e["seat"] not in seats or e["data"].get("to", e["seat"]) not in seats
           for e in events if e["type"] in ("compute_changed", "compute_refund", "compute_transfer")):
        raise ExportError(f"day {day}: a compute event names an unknown seat")
    if (rows or required) and (len(rows) != len(changed) or set(changed) != seats or len(refunds) != len(refund)):
        raise ExportError(f"day {day}: every seat needs one compute ledger row and at most one refund")
    moved_in, moved_out, lookup_spent = defaultdict(int), defaultdict(int), defaultdict(int)
    for e in events:
        if e["type"] == "compute_transfer":
            moved_in[e["data"]["to"]] += e["data"]["moved"]
            moved_out[e["seat"]] += e["data"]["moved"]
        elif e["type"] == "compute_lookup":
            lookup_spent[e["seat"]] += e["data"]["credits"]
    failed = {e["seat"] for e in events if e["type"] == "wake_resolved" and e["data"]["status"] == "failed"}
    for seat, spent_lookup in lookup_spent.items():        # E10: lookups settle first, from the post-effort balance
        if spent_lookup > changed.get(seat, {}).get("closing", 0):
            raise ExportError(f"day {day}, {seat}: lookups cost more than the balance after the effort charge")
    for e in refunds:
        t = changed.get(e["seat"], {})
        spent = t.get("spent", 0)
        room = A.BALANCE_CAP - (t.get("closing", 0) - lookup_spent[e["seat"]])
        expected = spent if value_first else min(spent, max(0, room))
        if e["seat"] not in failed or e["data"]["credits"] + e["data"]["lost"] != spent \
                or e["data"]["credits"] != expected:
            raise ExportError(f"day {day}, {e['seat']}: a refund for a wake that did not fail, or not what the cap allowed")
    for seat in failed:
        if changed.get(seat, {}).get("spent", 0) and seat not in refund:
            raise ExportError(f"day {day}, {seat}: a failed wake that paid has no refund")
    checkin = {e["seat"] for e in events if e["type"] == "wake_gate" and e["data"]["cause"] == "checkin"}
    for seat, t in changed.items():
        price = 0 if seat in checkin and t["effort"] == "low" else A.EFFORT_PRICE[t["effort"]] if t["effort"] else 0
        if t["grant"] != A.GRANT or t["spent"] != price \
                or t["bonus"] not in ({0, bank_bonus} if not t["effort"] and t["saved"] == A.GRANT else {0}):
            raise ExportError(f"day {day}, {seat}: the compute ledger's grant or price is not the rule's")
        if t["received"] != moved_in[seat] or t["sent"] != moved_out[seat]:
            raise ExportError(f"day {day}, {seat}: the compute ledger's transfers differ from the transfer events")
        held = lambda v: v["seats"][seat]["auto"]["balance"] + v["seats"][seat]["auto"]["bonus"]
        flow = t["opening"] + t["grant"] + t["received"] + t["bonus"] - t["spent"] - t["sent"] - t["lost"]
        if flow != t["closing"] or t["opening"] != held(previous) \
                or t["closing"] + refund.get(seat, 0) - lookup_spent[seat] != held(snap):
            raise ExportError(f"day {day}, {seat}: the compute ledger does not balance against the snapshots")


def phase_states(previous, events):
    """Each seat's holdings after each phase of the day (money is coin minus debt), built from the previous close
    and the day's flows. Playback steps through these; the last one must equal the day's snapshot."""
    holding = {seat: {"money": v["coin"] - v["debt"], "stock": dict(v["stock"])}
               for seat, v in previous["seats"].items()}
    out = {}
    for phase in E.PHASES:
        for e in events:
            if e["type"] == "resource_flow" and e["phase"] == phase and e["data"]["cause"] != "settled_escrow":
                h, d = holding[e["seat"]], e["data"]
                if d["item"] == "coin":
                    h["money"] += d["qty"]
                else:
                    h["stock"][d["item"]] += d["qty"]
        out[phase] = {seat: {"money": h["money"], "stock": dict(h["stock"])} for seat, h in holding.items()}
    return out


def reconcile(day, state, snap):
    """The snapshot read back from disk against the engine, field by field."""
    for seat in state["seats"]:
        s, v = state["seat"][seat], snap["seats"][seat]
        escrow = E.escrow_of(state, seat)
        if (v["coin"], v["debt"], v["stock"], v["escrow"]) != (s["coin"], s["debt"], s["stock"], escrow):
            raise ExportError(f"day {day}, {seat}: the snapshot holdings differ from the engine")
        own = {bid: b for bid, b in state["buildings"].items() if b["owner"] == seat}
        if {bid: (b["level"], E.book_value(b)) for bid, b in own.items()} != \
                {bid: (b["level"], b["book_value"]) for bid, b in snap["buildings"].items() if b["owner"] == seat}:
            raise ExportError(f"day {day}, {seat}: the snapshot buildings differ from the engine")
        recomputed = {"coin": v["coin"], "debt": v["debt"],
                      "stock": sum(q * R.PRICE[g] for g, q in v["stock"].items()),
                      "escrow": sum(q * R.PRICE[g] for g, q in v["escrow"].items()),
                      "buildings": sum(b["book_value"] for b in snap["buildings"].values() if b["owner"] == seat)}
        total = recomputed["coin"] - recomputed["debt"] + recomputed["stock"] + recomputed["escrow"] \
            + recomputed["buildings"]
        if v["ledger"] != recomputed or v["wealth"] != total or total != E.seat_wealth(state, seat):
            raise ExportError(f"day {day}, {seat}: the snapshot ledger differs from its own fields or the engine")
        if day and "phases" in snap:
            last = snap["phases"]["close"][seat]
            if (last["money"], last["stock"]) != (s["coin"] - s["debt"], s["stock"]):
                raise ExportError(f"day {day}, {seat}: the phase states do not end at the snapshot")


def complexity(snap):
    """The settlement's automation on one day: signal and policy counts, signals by composite depth, adoptions, and
    how many seats automate at all (for the viewer's complexity band)."""
    out = {"signals": 0, "policies": 0, "depth": {"1": 0, "2": 0, "3": 0}, "adopted": 0, "seats": 0}
    for seat in snap["seats"].values():
        a = seat.get("auto")
        if not a:
            continue
        by_id = {s["id"]: s for s in a["signals"]}

        def depth(sid, seen=()):
            s = by_id.get(sid)
            if s is None or sid in seen or s["kind"] not in ("all", "any"):
                return 1
            return 1 + max(depth(x, seen + (sid,)) for x in s["of"])

        for s in a["signals"]:
            out["depth"][str(min(3, depth(s["id"])))] += 1
        out["signals"] += len(a["signals"])
        out["policies"] += len(a["policies"])
        out["adopted"] += sum("adopted" in x for x in a["signals"] + a["policies"])
        m = a.get("machine")
        if m:
            out["signals"] += len(m.get("signals", {}))
            out["policies"] += len(m.get("policies", {}))
            out["adopted"] += sum("import" in x for x in list(m.get("signals", {}).values())
                                  + list(m.get("policies", {}).values()))
            out["seats"] += bool(a["signals"] or a["policies"] or m.get("signals") or m.get("policies"))
        else:
            out["seats"] += bool(a["signals"] or a["policies"])
    return out


def analyze(snapshots, day_events):
    """The minimal analyzer: daily components and coordination counts, from the snapshots and every public event of
    each committed day (engine and runner events both)."""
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
        for m in (snap.get("monuments") or {}).get("built", ()):
            if m["kind"] == "great house":
                houses.update(m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT))
        days.append({"day": snap["day"], "score": snap["score"], "wealth": snap["wealth"],
                     **({"compute_surplus": snap["compute_surplus"]} if "compute_surplus" in snap else {}),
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
                                      and e["data"]["status"] == "failed"],
                     "automation": complexity(snap)})
    return days


def export(path, out):
    path, out = Path(path), Path(out)
    with closing(sqlite3.connect(path, timeout=30)) as db:
        db.execute("BEGIN IMMEDIATE")                  # no commit can land between the audit and the files
        report = audit(path, keep_states=True, db=db)
        tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        config = json.loads(db.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])
        attempts = db.execute("SELECT day, try, seat, attempt, receipt, prompt, reply, accepted, pin_status, spans "
                              "FROM attempts ORDER BY day, try, seat, attempt").fetchall() if "attempts" in tables else []
        aborted = db.execute("SELECT day, try, reason, failed FROM aborted ORDER BY day, try").fetchall() \
            if "aborted" in tables else []
        pins = db.execute("SELECT model, ids, source FROM model_pins").fetchall() if "model_pins" in tables else []
        stop = db.execute("SELECT day, reason FROM stopped").fetchone() if "stopped" in tables else None
        result = _write_export(path, out, report, config, attempts, aborted, pins, stop)
        db.rollback()
    return result


def _write_export(path, out, report, config, attempts, aborted, pins, stop):
    obs, priv = out / "observer", out / "private"
    for folder in (obs, priv):
        if folder.exists():
            shutil.rmtree(folder)

    public = defaultdict(list)
    for r in report["records"]:
        data = {**r["outcome"]["data"], "seq": r["seq"], "try": report["committed_try"][r["day"]],
                "phase_order": E.PHASES.index(r["outcome"]["data"]["phase"])}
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
            snap["phases"] = phase_states(snapshots[-1], report["events"][day - 1])
            if snap["phases"] != report["phases"][day - 1]:
                raise ExportError(f"day {day}: the phase states differ from the engine's state after each phase")
        file = obs / "snapshots" / f"day-{day:03d}.json"
        _write(file, snap)
        snap = json.loads(file.read_text(encoding="utf-8"))          # reconcile what was written, not memory
        reconcile(day, state, snap)
        if day:
            compute_conserved(day, snapshots[-1], snap, public.get(day, []),
                              required=bool((config.get("switches") or {}).get("compute")),
                              bank_bonus=int((config.get("switches") or {}).get("bank_bonus") or 0),
                              value_first=bool((config.get("switches") or {}).get("value_first")))
        snapshots.append(snap)
    for day, events in public.items():
        _jsonl(obs / "events" / f"day-{day:03d}.jsonl", events)

    by_try = defaultdict(list)
    for day, try_no, seat, k, receipt, prompt, reply, accepted, status, spans in attempts:
        rec = json.loads(receipt)
        if committed.get(day) != try_no:                       # a try that never committed: the same contract
            ids = sorted(rec["model_ids"] or ())
            by_try[(day, try_no)].append(_event(day, "attempt_recorded", seat, try_no=try_no,
                                                seq=len(by_try[(day, try_no)]) + 1, data={
                "attempt": rec["dispatch_ref"], "try_no": try_no, "number": k, "requested": rec["model_requested"],
                "reported": ids, "identity_source": rec["model_source"], "pin_status": status,
                "effort": rec["effort"], "usage": rec["usage"], "cost_usd": rec["cost_usd"],
                "seconds": rec["seconds"], "transport": rec["transport"], "launched": rec["launched"],
                "backend_retries": rec["backend_retries"], "wake_intact": rec["wake_intact"],
                "accepted": bool(accepted)}))
            if accepted:                                       # every proved call of an aborted try: its item proofs
                data = prompt.encode("utf-8")
                for key, (a, b) in sorted(json.loads(spans or "{}").items()):
                    by_try[(day, try_no)].append(_event(day, "channel_delivery_checked", seat, try_no=try_no,
                                                        seq=len(by_try[(day, try_no)]) + 1, data={
                        "item": key, "attempt": rec["dispatch_ref"],
                        "prompt_sha256": hashlib.sha256(data).hexdigest(), "start": a, "end": b,
                        "snippet_sha256": hashlib.sha256(data[a:b]).hexdigest(), "status": "proved"}))
        _jsonl(priv / "attempts" / f"day-{day:03d}-try-{try_no}-{seat}-{k}.jsonl",
               [{"prompt": prompt, "reply": reply, "receipt": rec}])
    for day, try_no, reason, failed in aborted:
        by_try[(day, try_no)].append(_event(day, "day_aborted", None, try_no=try_no,
                                            seq=len(by_try[(day, try_no)]) + 1, data={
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

    days = analyze(snapshots, [public[d] for d in range(1, report["days"] + 1)])
    for d, state in zip(days, states[1:]):
        engine = {seat: ledger(state, seat) for seat in state["seats"]}
        totals = {k: sum(v[k] for v in engine.values()) for k in ("coin", "debt", "stock", "escrow", "buildings")}
        if d["components"] != totals or d["ledger_checksum"] != engine or d["score"] != E.score(state) \
                or d["wealth"] != E.wealth(state) or d.get("compute_surplus") != E.compute_surplus(state):
            raise ExportError(f"day {d['day']}: the aggregate differs from the engine")
    _write(obs / "aggregates" / "daily_summary.json", {"days": days})

    seat_status = defaultdict(set)
    for day, try_no, seat, k, receipt, prompt, reply, accepted, status, _ in attempts:
        if status:
            seat_status[seat].add(status)
    final = states[-1]
    _write(obs / "aggregates" / "delivery_audit.json", _delivery(final, report))
    _write(obs / "aggregates" / "compute_summary.json", _compute(attempts))
    sw = config.get("switches", {})
    _write(obs / "run_manifest.json", {
        "contract": CONTRACT, "run_id": path.parent.name, "seed": config["seed"], "fingerprint": report["fingerprint"],
        "rules_sha256": report["fingerprint"], "n": len(config["seats"]), "days": config["days"],
        "seats": config["seats"], "phases": list(E.PHASES), "switches": sw,
        "stop_rules": {"failed_seats_abort": FAILED_SEATS_ABORT, "max_tries": MAX_TRIES,
                       "streak_limit": STREAK_LIMIT, "attempts_per_try": MAX_ATTEMPTS},
        "reference_prices": R.prices_for(sw), "rules": R.tables(sw),
        "models": {seat: {"requested": config["models"][seat],
                          "pin_status": "mismatch" if "mismatch" in seat_status[seat] else
                          "unverified" if "unverified" in seat_status[seat] or not seat_status[seat] else "verified"}
                   for seat in config["seats"]},
        "pins": {m: {"ids": json.loads(ids), "source": src} for m, ids, src in pins},
        "status": "complete" if report["days"] == config["days"] else "stopped" if stop else "in progress",
        "stop_reason": stop[1] if stop else None, "committed_days": report["days"],
        "aborted_tries": [{"day": d, "try_no": t, "reason": r} for d, t, r, _ in aborted],
        "score": report["score"],
        **({"compute_surplus": report["compute_surplus"]} if "compute_surplus" in report else {})})
    out_report = {"days": report["days"], "score": report["score"], "observer": str(obs), "private": str(priv)}
    if "compute_surplus" in report:
        out_report["compute_surplus"] = report["compute_surplus"]
    return out_report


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
    for day, try_no, seat, k, receipt, prompt, reply, accepted, status, _ in attempts:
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
        row["reasoning_tokens"] += int(usage.get("reasoning_tokens") or usage.get("reasoning_output_tokens")
                                       or usage.get("thinking_tokens") or 0)
    return {"per_seat": dict(per_seat)}
