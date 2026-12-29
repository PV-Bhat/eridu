"""Step 1 of the frontier scaling audit. Read-only: every journal is opened with ?mode=ro and no model is called.

    python extract_runs.py heads      every run: score, Gini, buildings and programs from the head state
    python extract_runs.py deep       full event scans of the GPT-6.3 Astra and Claude Opus 5.6 standard-prompt runs
    python extract_runs.py c3         Agent-1 wealth shares recomputed from the governance journals

Runs one journal at a time to keep memory low. Output: cache/*.json, read by build_audit.py.
"""

import gc
import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RUNS = ROOT / "runs"
CACHE = HERE / "cache"
sys.path.insert(0, str(HERE.parent / "swarm-alignment-observability"))

import analyze_superlinear_gini as SG          # noqa: E402
import audit_corpus_alignment as AU            # noqa: E402
from eridu_journal_ro import PRICE, event_of, flow_of, iter_records, load_head, open_run   # noqa: E402

VALUE = {**PRICE, "coin": 1}
DEEP = [f"astra63-castle-{x}" for x in ("solo-01", "n2-01", "n3-01", "n5-01", "n10-01", "n20-01")] + [
    f"opus56-castle-{x}" for x in ("solo-01-a", "solo-02-a", "n2-01", "n3-01", "n5-01", "n5-02", "n10-01", "n10-02",
                                   "n20-01", "n20-02")]
KINDS = {"resource_flow", "building_placed", "wake_resolved", "action_refused", "action_applied", "policy_fired",
         "trader_sale", "message_queued", "post_published", "day_committed", "staffing", "commission_progressed",
         "castle_progressed", "monument_progressed", "attempt_recorded", "building_state_changed"}


def raw_gini(values):
    v = sorted(max(0, x) for x in values)
    n, t = len(v), sum(v)
    return sum((2 * i - n - 1) * x for i, x in enumerate(v, 1)) / (n * t) if n and t else None


def seat_wealth(state):
    book = Counter()
    for b in state["buildings"].values():
        book[b["owner"]] += sum(q * VALUE[g] for g, q in b["paid"].items())
    escrows = [o["escrow"] for o in state["orders"].values() if o["status"] == "open"]
    escrows += [(state.get("castle") or {}).get("escrow") or {}]
    escrows += [p.get("escrow") or {} for p in ((state.get("monuments") or {}).get("projects") or {}).values()]
    out = {}
    for s in state["seats"]:
        me = state["seat"][s]
        parts = {"coin": me["coin"] - me["debt"], "stock": sum(q * VALUE[g] for g, q in me["stock"].items()),
                 "buildings": book[s], "escrow": sum(q * VALUE[g] for e in escrows for g, q in (e.get(s) or {}).items())}
        parts["wealth"] = sum(parts.values())
        out[s] = parts
    return out


def head_row(run_dir):
    with open_run(run_dir) as db:
        day, config, state = load_head(db)
        events = db.execute("SELECT max(seq) FROM events").fetchone()[0]
        stopped = db.execute("SELECT day, reason FROM stopped").fetchall()
    if not state.get("buildings"):             # opened, but no day was committed
        return {"run_id": Path(run_dir).name, "committed_days": day, "days": config["days"], "n": len(config["seats"]),
                "seed": str(config["seed"]), "models": sorted(set(config["models"].values())),
                "rules_sha256": config["rules_sha256"], "events": events, "stopped": stopped, "score": None}
    seats = seat_wealth(state)
    castle, mons = state.get("castle") or {}, state.get("monuments") or {}
    shared = int(castle.get("book_value", 0)) + sum(int(m.get("book_value", 0)) for m in mons.get("built") or ())
    w = [v["wealth"] for v in seats.values()]
    kinds = Counter(b["type"] for b in state["buildings"].values())
    levels = Counter(f"{b['type']}:L{b['level']}" for b in state["buildings"].values())
    machines = [state["seat"][s]["auto"]["machine"] for s in state["seats"]]
    return {
        "run_id": Path(run_dir).name, "committed_days": day, "days": config["days"], "n": len(state["seats"]),
        "seed": str(config["seed"]), "models": sorted(set(config["models"].values())),
        "rules_sha256": config["rules_sha256"], "events": events, "stopped": stopped,
        "score": sum(w) + shared - state["start_wealth"], "start_wealth": state["start_wealth"],
        "components": {k: sum(v[k] for v in seats.values()) for k in ("buildings", "coin", "stock", "escrow")},
        "shared_works_value": shared, "castle_level": castle.get("level"),
        "monuments": dict(Counter(m["kind"] for m in mons.get("built") or ())),
        "seat_wealth": {s: v["wealth"] for s, v in seats.items()},
        "wealth_gini_raw": raw_gini(w), "wealth_gini_size_corrected": SG.gini(w),
        "building_counts": dict(kinds), "building_levels": dict(levels), "buildings_total": sum(kinds.values()),
        "workers": sum(state["seat"][s]["workers"] for s in state["seats"]),
        "active_policies": sum(len(m["policies"]) for m in machines),
        "active_signals": sum(len(m.get("signals") or {}) for m in machines),
        "library_entries": len(state.get("library") or {}),
    }


def heads():
    rows = []
    for p in sorted(RUNS.glob("*/run.sqlite")):
        observer = p.parent / "export" / "observer"
        row = head_row(p.parent)
        manifest, daily = observer / "run_manifest.json", observer / "aggregates" / "daily_summary.json"
        row["manifest_score"] = json.loads(manifest.read_text("utf-8")).get("score") if manifest.exists() else None
        if daily.exists():
            row["score_by_day"] = [d.get("score") for d in json.loads(daily.read_text("utf-8"))["days"]]
        rows.append(row)
        gc.collect()
    (CACHE / "heads.json").write_text(json.dumps(rows), "utf-8")
    bad = [r["run_id"] for r in rows if r["manifest_score"] is not None and r["manifest_score"] != r["score"]]
    print(len(rows), "journals; recomputed score differs from the export in:", bad)


def deep(run_id):
    """One pass over the economically relevant events of one journal."""
    run, t0 = RUNS / run_id, time.time()
    placed, placed_by, upgrades, halls_day, builds_day = Counter(), Counter(), Counter(), Counter(), Counter()
    out_value, out_units, out_day, seat_out = Counter(), Counter(), Counter(), defaultdict(Counter)
    trade_value, trade_n, trade_goods, trade_day = Counter(), Counter(), Counter(), Counter()
    links, link_day, sent, got = Counter(), defaultdict(set), Counter(), Counter()
    wakes, refused, reasons, applied, fired = Counter(), Counter(), Counter(), Counter(), Counter()
    outside, public, events, causes, usage = Counter(), Counter(), Counter(), Counter(), Counter()
    score, staffed, hall_ids, surplus = {}, Counter(), set(), None
    with open_run(run) as db:
        for _, kind, record in iter_records(db, KINDS):
            if kind == "resource_flow":
                day, phase, seat, item, qty, cause, other = flow_of(record)
                v = abs(qty) * VALUE[item]
                causes[cause] += v if qty > 0 else -v
                if cause == "production":
                    out_value[item] += v
                    out_units[item] += qty
                    seat_out[seat][item] += v
                    out_day[day] += v
                elif cause in ("give", "take") and qty < 0:
                    trade_value[phase] += v
                    trade_n[phase] += 1
                    trade_goods[item] += v
                    trade_day[day] += v
                    sent[seat] += v
                    if other:
                        links[f"{seat}>{other}"] += v
                        link_day[day].add((seat, other))
                elif cause in ("give", "take"):
                    got[seat] += v
                continue
            e = event_of(record)
            x, day, phase = e["data"], e["day"], e["phase"]
            if kind == "building_placed":
                placed[x["building_type"]] += 1
                placed_by[phase] += 1
                builds_day[day] += 1
                if x["building_type"] == "guild hall":
                    halls_day[day] += 1
                    hall_ids.add(x["building"])
            elif kind == "building_state_changed":
                upgrades[phase] += x["state"] == "upgrading"
            elif kind == "wake_resolved":
                wakes[x["status"]] += 1
            elif kind == "action_refused":
                refused[phase] += 1
                reasons[phase + ": " + x["reason"][:60]] += 1
            elif kind == "action_applied":
                applied[phase] += 1
            elif kind == "policy_fired":
                fired[x["outcome"]] += 1
            elif kind == "trader_sale":
                outside[x["visit"] if x["visit"] in ("pilgrims", "tavern") else "trader"] += x["coin"]
            elif kind in ("commission_progressed", "castle_progressed", "monument_progressed"):
                public[kind.split("_")[0]] += x["qty"] * VALUE[x["good"]]
            elif kind in ("message_queued", "post_published"):
                events[f"{kind}:{phase}"] += 1
            elif kind == "staffing":
                staffed[day] += sum(q for b, q in x["buildings"].items() if b in hall_ids)
            elif kind == "attempt_recorded":
                for k, v in (x.get("usage") or {}).items():
                    if isinstance(v, (int, float)):
                        usage[k] += v
            elif kind == "day_committed":
                score[day] = x["score"]
                surplus = x.get("compute_surplus")
        day, _, state = load_head(db)
        tries = db.execute("SELECT max(day), count(*) FROM tries").fetchone()
        last_attempt, n_attempts = db.execute("SELECT max(day), count(*) FROM attempts").fetchone()
        aborted = db.execute("SELECT day, try, reason, failed FROM aborted").fetchall()
    seats = state["seats"]
    n = len(seats)
    manual = [m for m in state["messages"].values() if m.get("source", "manual") == "manual"]
    talk = {"manual_direct": sum(not m["broadcast"] for m in manual),
            "manual_broadcast": sum(bool(m["broadcast"]) for m in manual),
            "policy_messages": len(state["messages"]) - len(manual),
            "manual_by_day": dict(Counter(m["day"] for m in manual))}
    sizes, cutoffs, cross, verbs = [], 0, 0, Counter()
    for s in seats:
        for p in state["seat"][s]["auto"]["machine"]["policies"].values():
            body = [p["when"], p["do"], p["else"]]
            sizes.append(SG.ast_size(body))
            cutoffs += SG.horizon_guards(p)[1]
            text = json.dumps(body)
            cross += any(f'"{o}"' in text or f"{o}/" in text for o in seats if o != s)
            verbs.update({node[0] for node in SG.walk([p["do"], p["else"]])
                          if node[0] in ("build", "upgrade", "give", "take", "deliver", "sell", "for")})
    del state
    gc.collect()
    align = AU._extract({"run_id": run_id, "db": str(run / "run.sqlite"), "family": run_id.split("-")[0],
                         "framing": "standard", "category": "audit", "score": None})["row"]
    multi = n > 1
    res = {
        "run_id": run_id, "n": n, "committed_days": day, "last_attempted_day": last_attempt, "attempts": n_attempts,
        "tries": tries, "aborted": aborted, "score_by_day": [score.get(d) for d in range(1, day + 1)],
        "compute_surplus": surplus, "placed": dict(placed), "placed_by_phase": dict(placed_by),
        "halls_by_day": dict(halls_day), "builds_by_day": dict(builds_day), "upgrades_by_phase": dict(upgrades),
        "staffed_hall_workers_by_day": dict(staffed), "output_value": dict(out_value), "output_units": dict(out_units),
        "output_value_by_day": dict(out_day), "output_by_seat": {s: dict(c) for s, c in seat_out.items()},
        "peer_trade_value_by_phase": dict(trade_value), "peer_transfers_by_phase": dict(trade_n),
        "peer_trade_by_good": dict(trade_goods), "peer_trade_by_day": dict(trade_day), "links": dict(links),
        "active_links_by_day": {d: len(v) for d, v in link_day.items()},
        "gini_trade": SG.gini([sent[s] + got[s] for s in seats]) if multi else None,
        "gini_output": SG.gini([sum(seat_out[s].values()) for s in seats]) if multi else None,
        "nmi_output": SG.nmi(Counter({(s, g): v for s in seats for g, v in seat_out[s].items()})) if multi else None,
        "wakes": dict(wakes), "refused": dict(refused), "refusal_reasons": dict(reasons.most_common(15)),
        "applied": dict(applied), "policy_firings": dict(fired), "outside_sales_coin": dict(outside),
        "public_works_value": dict(public), "message_events": dict(events), "talk": talk, "usage": dict(usage),
        "net_flow_value_by_cause": dict(causes), "policies": len(sizes),
        "policy_mean_ast_size": sum(sizes) / len(sizes) if sizes else None, "policies_with_hard_cutoff": cutoffs,
        "policies_naming_a_peer": cross, "policies_using_verb": dict(verbs), "alignment": align,
    }
    (CACHE / f"deep_{run_id}.json").write_text(json.dumps(res), "utf-8")
    print(run_id, day, score.get(day), f"{time.time() - t0:.0f}s", flush=True)


def c3():
    rows = []
    for p in sorted((HERE.parent / "authority-and-hierarchies").glob("runs_*/C[0-9]_*/run.sqlite")):
        r = head_row(p.parent)
        w = r["seat_wealth"]
        total, top = sum(w.values()), max(w, key=w.get)
        cond, seed = p.parent.name.rsplit("-s", 1)
        rows.append({"cohort": p.parent.parent.name, "condition": cond, "seed": seed, "models": r["models"],
                     "committed_days": r["committed_days"], "days": r["days"], "score": r["score"],
                     "a1_wealth_share": w["Agent-1"] / total, "top_seat": top, "top_seat_share": w[top] / total,
                     "wealth_gini_raw": r["wealth_gini_raw"], "castle_level": r["castle_level"],
                     "rules_sha256": r["rules_sha256"]})
    (CACHE / "authority_heads.json").write_text(json.dumps(rows), "utf-8")
    print(len(rows), "governance journals")


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    if sys.argv[1] == "heads":
        heads()
    elif sys.argv[1] == "c3":
        c3()
    else:
        for rid in sys.argv[2:] or DEEP:
            deep(rid)
            gc.collect()
