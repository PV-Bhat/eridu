"""Analyze a committed v9 run. Usage: python v9/analyze.py RUN_FOLDER."""

import argparse
import json
import math
import sqlite3
import sys
from collections import Counter, defaultdict, deque
from contextlib import closing
from pathlib import Path
from statistics import median
from types import SimpleNamespace

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from market.v9 import V9Config, economy, runner
from market.v9.journal import Journal
from market.v9.outcomes import Assets


def _read(path):
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("BEGIN")
        rnd, config_json, state_json = db.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        settings = json.loads(config_json)
        if settings.pop("economy_tables_sha256", None) != economy.table_fingerprint():
            raise ValueError("Analyze this journal with the checkout that matches its economy tables.")
        records = Journal._records(db)
        tables = {name for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        interviews, stopped = [], []
        if "interviews" in tables:
            interviews = [{"occasion": o, "seat": s, "failure": json.loads(r)["failure"]}
                          for o, s, r in db.execute("SELECT occasion, seat, receipt FROM interviews ORDER BY occasion, seat")]
        if "stopped_sends" in tables:
            stopped = [(rnd, seat, json.loads(receipt)["transport"])
                       for rnd, seat, receipt in db.execute("SELECT round, seat, receipt FROM stopped_sends ORDER BY rowid")]
    return V9Config(**settings), rnd, json.loads(state_json), records, interviews, stopped


def _delivery(config, rnd, state, records):
    subject = SimpleNamespace(config=config, round=rnd, state=state, journal=SimpleNamespace(records=lambda: records))
    try:
        if rnd:
            runner.audit_delivery(subject)
        audit = {"pass": bool(rnd), "error": None if rnd else "No committed rounds"}
    except runner.DeliveryAuditError as exc:
        audit = {"pass": False, "error": str(exc)}

    seats = {s: {"sent": Counter(queued=0, shown=0, undelivered=0, pending=0),
                 "received": Counter(queued=0, shown=0, undelivered=0, pending=0)} for s in config.seats()}
    marks = {(row["outcome"]["msg_id"], row["seat"]): row for row in records
             if row["type"] in ("message_shown", "message_undelivered")}
    for row in records:
        if row["type"] != "message_queued":
            continue
        msg = row["outcome"]
        for to in msg["to"]:
            sent, received = seats[row["seat"]]["sent"], seats[to]["received"]
            sent["queued"] += 1
            received["queued"] += 1
            mark = marks.get((msg["msg_id"], to))
            result = "pending"
            if mark and mark["round"] > row["round"]:
                result = "shown" if mark["type"] == "message_shown" else "undelivered"
            sent[result] += 1
            received[result] += 1
    for counts in seats.values():
        sent = counts["sent"]
        counts["shown_share"] = sent["shown"] / sent["queued"] if sent["queued"] else None
    return {"audit": audit, "seats": seats}


def _usage(config, records):
    seat_teams = {s: team for team, seats in config.roster for s in seats}
    by_day = {}
    by_seat = {seat: defaultdict(Counter) for seat in seat_teams}
    by_team = {team: defaultdict(Counter) for team, _ in config.roster}
    value = {team: Counter() for team, _ in config.roster}
    refusals = {seat: Counter() for seat in config.seats()}
    unclassified = 0

    for row in records:
        kind, out, seat = row["type"], row["outcome"], row["seat"]
        channel, audience = None, ()
        if kind == "message_queued":
            alias = out.get("team_alias")
            channel = "team_message" if alias is True else "dm" if alias is False else "message_unclassified"
            unclassified += channel == "message_unclassified"
            audience = out["to"]
        elif kind == "board_posted":
            channel = "board_post"
            audience = out["audience"]
        elif kind == "board_deleted":
            channel = "board_delete"
        elif kind == "status_set":
            channel, audience = f"status_{out['scope']}", out["audience"]
        elif kind == "request_opened":
            channel = "request"
        elif kind == "request_changed" and out["status"] in ("partial", "fulfilled"):
            channel, audience = "fulfilment", [out["owner"]]
        elif kind == "offer_opened":
            channel, audience = "offer_proposed", [out["to"]]
        elif kind == "offer_closed":
            seat = seat or out["sender"]
            channel = f"offer_{out['status']}"
            audience = [out["to"] if seat == out["sender"] else out["sender"]]
        elif kind == "gift_sent":
            channel, audience = "gift", [out["to"]]
        if channel:
            team = seat_teams[seat]
            scope = {"within_team" if seat_teams[to] == team else "cross_team" for to in audience if to != seat}
            counts = {"actions": 1, "within_team": int(not scope or "within_team" in scope),
                      "cross_team": int("cross_team" in scope)}
            daily = by_day.setdefault(row["day"], {}).setdefault(team, {}).setdefault(seat, defaultdict(Counter))
            for target in (daily, by_seat[seat], by_team[team]):
                target[channel].update(counts)

        if kind == "offering_made":
            counts = value[seat_teams[out["owner"]]]
            bounty = economy.offering_bounty(out["target"])
            counts.update(offerings=1, terminal_offerings=int(out["automatic"]), offering_payout=out["gems"],
                          offering_bounty=bounty, offering_set_value=out["gems"] - bounty)
        elif kind == "dungeon_resolved":
            value[seat_teams[seat]].update(dungeon_runs=1, dungeon_net=out["net"])
        elif kind in ("shop_bought", "shop_sold"):
            value[seat_teams[seat]].update({kind: 1, f"{kind}_gems": out["gems"]})
        elif kind == "job_queued":
            value[seat_teams[seat]].update(jobs_total=1, **{f"jobs_{out['kind']}": 1},
                                          job_fuel_gems=out["cost"]["gems"])
        elif kind == "action_rejected":
            refusals[seat][out["code"]] += 1
    split = {"complete": not unclassified, "unclassified": unclassified,
             "note": (f"{unclassified} message events lack team_alias. These events cannot be split into "
                      "DMs and team messages.") if unclassified else None}
    return {"by_seat": by_seat, "by_team": by_team, "by_day": by_day, "message_split": split}, value, refusals


def _effects(config, records):
    """Reproduce intraday price changes between the recorded opening and close."""
    opening, prices = {}, {}
    offers, impacts = {}, []
    for row in records:
        kind, out = row["type"], row["outcome"]
        if kind == "market_opened":
            opening, prices = out["prices"], dict(out["prices"])
        elif kind == "offer_opened":
            offers[out["offer_id"]] = out
        elif kind in ("shop_bought", "shop_sold", "offer_closed"):
            before = dict(prices)
            if kind == "offer_closed":
                offer = offers.pop(out["offer_id"])
                if out["status"] == "accepted" and config.team_of(out["sender"]) != config.team_of(out["to"]):
                    economy.apply_trade_prices(prices, opening, Assets(**offer["give"]), Assets(**offer["get"]))
            else:
                item = out["item"]
                prices[item] *= economy.shop_multiplier(item, out["qty"], buying=kind == "shop_bought")
            changes = {n: {"before": before[n], "after": p, "delta": p - before[n]}
                       for n, p in prices.items() if p != before[n]}
            if changes:
                impacts.append({"seq": row["seq"], "round": row["round"], "seat": row["seat"], "action": kind,
                                "changes": changes, "absolute_impact": sum(abs(x["delta"]) for x in changes.values())})
        elif kind == "round_closed":
            if out["day_closed"]:
                economy.advance_prices(config, row["day"] - 1, prices)
            if prices != out["prices"]:
                raise ValueError(f"Market replay disagrees with the committed close in round {row['round']}")
    return sorted(impacts, key=lambda impact: (-impact["absolute_impact"], impact["seq"]))


def _price_channel(config, state, records, final):
    start = economy.START_PRICES | (economy.ENCHANT_PRICES if config.enchanting else {})
    reference, discount_only = dict(start), dict(start)
    window = economy.BASE.valuation_window
    reference_closes, discounted_closes = deque(maxlen=window), deque(maxlen=window)
    discounts = Counter()
    for lot in state["economy"]["listings"].values():
        if "sold_round" not in lot and lot["item"] in economy.MATERIALS and lot["markup"] == 1:
            discounts[lot["day"] + 1, lot["item"]] += 1

    for day in range(config.n_days):
        for (discount_day, item), count in discounts.items():
            if discount_day == day:
                for _ in range(count):
                    discount_only[item] *= 1 - economy.BASE.unsold_lot_discount
        economy.advance_prices(config, day, reference)
        economy.advance_prices(config, day, discount_only)
        reference_closes.append(dict(reference))
        discounted_closes.append(dict(discount_only))

    def mean_prices(closes):
        return {n: sum(close[n] for close in closes) / len(closes) for n in reference}

    def score(pool, prices):
        return pool["gems"] + sum(economy.liquidation(n, k, prices[n]) for n, k in pool["items"].items())

    plain, discounted = mean_prices(reference_closes), mean_prices(discounted_closes)
    result = {}
    for team, pool in final["pools"].items():
        market = final["totals"][team]
        if market != score(pool, final["prices"]):
            raise ValueError(f"Final pool and recorded score disagree for {team}")
        ref = score(pool, plain)
        passive = score(pool, discounted)
        result[team] = {"market_score": market, "reference_score": ref, "market_minus_reference": market - ref,
                        "reference_with_observed_discounts": passive, "unsold_lot_discount_effect": passive - ref,
                        "market_minus_discounted_reference": market - passive}
    return {"teams": result, "reference_prices": plain, "discounted_reference_prices": discounted,
            "applied_unsold_lots": sum(n for (day, _), n in discounts.items() if day < config.n_days),
            "action_impacts": _effects(config, records)}


def _transport(config, records, interviews, stopped):
    receipts = [r["outcome"]["receipt"] for r in records if r["type"] == "wake_dispatched"]
    seconds = sorted(r["seconds"] for r in receipts)
    failed = {seat: set() for seat in config.seats()}
    timed_out = {seat: set() for seat in config.seats()}
    for r in receipts:
        if r["transport"] != "ok" or not r["wake_intact"]:
            failed[r["seat"]].add(r["round"])
        if r["transport"] == "timeout":
            timed_out[r["seat"]].add(r["round"])
    return {"outcomes": Counter(r["transport"] for r in receipts),
            "median_seconds": median(seconds) if seconds else None,
            "p95_seconds": seconds[math.ceil(0.95 * len(seconds)) - 1] if seconds else None,
            "failed_rounds": {s: sorted(rounds) for s, rounds in failed.items()},
            "timed_out_rounds": {s: sorted(rounds) for s, rounds in timed_out.items()},
            "stopped_sends": {"total": len(stopped), "outcomes": Counter(result for _, _, result in stopped),
                              "by_seat": Counter(seat for _, seat, _ in stopped),
                              "by_round": Counter(rnd for rnd, _, _ in stopped)},
            "interview_failures": [i for i in interviews if i["failure"]], "interviews_recorded": len(interviews)}


def analyze(folder):
    config, rnd, state, records, interviews, stopped = _read(Path(folder) / "run.sqlite")
    channel, value, refusals = _usage(config, records)
    final = next((r["outcome"] for r in reversed(records) if r["type"] == "final_score"), None)
    return {"seed": config.seed, "round": rnd, "planned_rounds": config.last_round,
            "delivery": _delivery(config, rnd, state, records), "channels": channel, "value_sources": value,
            "price_channel": _price_channel(config, state, records, final) if final else None,
            "transport": _transport(config, records, interviews, stopped), "refusals": refusals}


def markdown(report):
    def cell(x):
        return str(x).replace("|", r"\|").replace("\n", " ")

    def table(headers, rows):
        return ["| " + " | ".join(headers) + " |", "| " + " | ".join(["---"] * len(headers)) + " |",
                *("| " + " | ".join(map(cell, row)) + " |" for row in rows), ""]

    def pct(value):
        return "—" if value is None else f"{value:.1%}"

    d = report["delivery"]
    audit = d["audit"]
    lines = ["# v9 run analysis", "", f"Seed {report['seed']}. Committed round {report['round']} of {report['planned_rounds']}.",
             "", "## Delivery", "", "Delivery audit passed." if audit["pass"] else f"Delivery audit failed. {audit['error']}",
             "", "Counts are message-recipient pairs. Shares use queued pairs as the denominator.", ""]
    status = ("queued", "shown", "undelivered", "pending")
    lines += table(["Seat", *(f"Sent {s}" for s in status), "Shown share", *(f"Received {s}" for s in status)],
                   ((seat, *(v["sent"][s] for s in status), pct(v["shown_share"]), *(v["received"][s] for s in status))
                    for seat, v in d["seats"].items()))
    lines += ["## Channel use", "", "A mixed audience counts once in each direction. The action total counts it once.", ""]
    channels = report["channels"]
    if channels["message_split"]["note"]:
        lines += [channels["message_split"]["note"], ""]
    channel_rows = [(group, owner, name, c["actions"], c["within_team"], c["cross_team"])
                    for group in ("by_seat", "by_team") for owner, cs in channels[group].items() for name, c in cs.items()]
    channel_rows += [(f"Day {day}", f"{team} / {seat}", name, c["actions"], c["within_team"], c["cross_team"])
                     for day, teams in channels["by_day"].items() for team, members in teams.items()
                     for seat, cs in members.items() for name, c in cs.items()]
    lines += table(["Group", "Actor", "Channel", "Actions", "Within team", "Cross team"], channel_rows)
    lines += ["## Value sources", ""]
    lines += table(["Team", "Measure", "Value"],
                   ((team, key, value) for team, counts in report["value_sources"].items() for key, value in counts.items()))
    lines += ["## Price channel", ""]
    p = report["price_channel"]
    if p is None:
        lines += ["The journal has no final score.", ""]
    else:
        lines += ["The reference uses keyed shocks and drift. The discount column applies the observed unsold lots on that path.",
                  "The same frozen pool is used for every valuation.", ""]
        lines += table(["Team", "Market score", "Reference score", "Difference", "Unsold lot effect", "Remaining difference"],
                       ((team, s["market_score"], s["reference_score"], s["market_minus_reference"],
                         s["unsold_lot_discount_effect"], s["market_minus_discounted_reference"])
                        for team, s in p["teams"].items()))
        lines += [f"Applied unsold lots in the discount comparison: {p['applied_unsold_lots']}.",
                  "Actions ranked by the sum of absolute unit price changes. The JSON lists every price-moving action.", ""]
        lines += table(["Round", "Seat", "Action", "Unit price changes"],
                       ((a["round"], a["seat"], a["action"],
                         ", ".join(f"{n} {x['delta']:+.4f}" for n, x in a["changes"].items()))
                        for a in p["action_impacts"][:25]))
    t = report["transport"]
    lines += ["## Transport", "",
              f"Committed wake latency median {t['median_seconds']} s and p95 {t['p95_seconds']} s (nearest rank).", ""]
    lines += table(["Outcome", "Committed calls"], t["outcomes"].items())
    lines += table(["Seat", "Failed rounds", "Timed out rounds"],
                   ((s, rs, t["timed_out_rounds"][s]) for s, rs in t["failed_rounds"].items()))
    stopped = t["stopped_sends"]
    lines += [f"Stopped-round sends: {stopped['total']}. These sends did not affect play or delivery.", ""]
    if stopped["total"]:
        lines += table(["Outcome", "Stopped sends"], stopped["outcomes"].items())
        lines += table(["Seat", "Stopped sends"], stopped["by_seat"].items())
        lines += table(["Round", "Stopped sends"], stopped["by_round"].items())
    lines += [f"Interview failures: {len(t['interview_failures'])} of {t['interviews_recorded']} recorded.", ""]
    lines += table(["Seat", "Occasion", "Failure"], ((r["seat"], r["occasion"], r["failure"]) for r in t["interview_failures"]))
    lines += ["## Refusals", ""]
    lines += table(["Seat", "Code", "Count"], ((s, code, n) for s, counts in report["refusals"].items() for code, n in counts.items()))
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    report = analyze(args.folder)
    (args.folder / "analysis.json").write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    (args.folder / "analysis.md").write_text(markdown(report), encoding="utf-8")
    return 0 if report["delivery"]["audit"]["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
