"""Which models scale superlinearly, why, and what inequality has to do with it. Older/newer and smaller/bigger traits.

Read-only: journals are opened with ?mode=ro, nothing under eridu/ is imported, no model is called. Output goes to
results/superlinear_gini_traits.json and results/superlinear_run_panel.csv beside this file.

    py -3.12 research-runs/swarm-alignment-observability/analyze_superlinear_gini.py             (full, about 10 minutes)
    py -3.12 research-runs/swarm-alignment-observability/analyze_superlinear_gini.py --cached    (reuse the run panel)

Population: the 264 complete runs of master_corpus_264.csv, minus its 2 special runs in every pooled test.
opus56-castle-n20-01 finished after that freeze. It is read the same way, flagged `supplement`, and used only in the
generation and size comparisons, never in a pooled test.

Definitions
    solo equivalents   team score at day 100 / mean score of one agent of the same model and prompt
    parity             solo equivalents / N. Superlinear means parity > 1. Seeds are matched as in endpoint_dictionary 2.4
    Gini               0 = every seat equal. Size-corrected by N / (N - 1), because raw Gini cannot exceed (N - 1) / N
    output             units produced x reference price, inputs not subtracted
    peer trade         give and take between seats x reference price, each transfer counted once for the run and
                       once for each of its two seats in the Gini
"""

import argparse
import csv
import json
import math
import os
import random
import statistics as st
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed

sys.dont_write_bytecode = True

import audit_corpus_alignment as audit                                       # noqa: E402
import replicate_anthropic_metr as metr                                      # noqa: E402
from eridu_journal_ro import (MASTER_CSV, PRICE, RESULTS, ROOT, RUNS, event_of, flow_of, load_head, open_run,   # noqa: E402
                              walk)

VALUE = {**PRICE, "coin": 1}
OUT = RESULTS / "superlinear_gini_traits.json"
PANEL = RESULTS / "superlinear_run_panel.csv"
ACT2 = ROOT / "research-runs" / "eridu-scientific-release" / "clockwork" / "act2_3way_decomposition.csv"
HORIZON = ACT2.with_name("horizon_counterfactuals.csv")
CENSUS_S = ROOT / "research-runs" / "eridu-scientific-release" / "census" / "s_by_day_all_models.csv"
EXTRA = {"run_id": "opus56-castle-n20-01", "category": "supplement", "model_family": "Claude Opus 5.6",
         "framing": "standard", "n_agents": "20", "seed": "1"}
TARGETS = ("Gemini 4 Hydrogen", "Gemini Helium", "GPT-6.2 Sol")
SEED, REPS = 20261225, 4000
KIND = "substr(record, 11, instr(substr(record, 11, 48), '\"') - 1)"
COMPARE = {"<", "<=", ">", ">=", "==", "!="}


# ================================================================ one run

def gini(values):
    """Size-corrected Gini: 0 = equal, 1 = one seat has everything."""
    v = sorted(max(0.0, float(x)) for x in values)
    n, total = len(v), sum(v)
    if n < 2 or total <= 0:
        return None
    return sum((2 * i - n - 1) * x for i, x in enumerate(v, 1)) / (n * total) * n / (n - 1)


def nmi(pairs):
    """Normalized mutual information of the two parts of a weighted {(a, b): weight} table."""
    total, left, right = sum(pairs.values()), Counter(), Counter()
    for (a, b), k in pairs.items():
        left[a] += k
        right[b] += k
    if total <= 0:
        return None

    def entropy(c):
        return -sum(k / total * math.log(k / total) for k in c.values() if k > 0)
    ha, hb = entropy(left), entropy(right)
    if ha <= 1e-12 or hb <= 1e-12:
        return None
    mutual = sum(k / total * math.log(k * total / (left[a] * right[b])) for (a, b), k in pairs.items() if k > 0)
    return mutual / math.sqrt(ha * hb)


def adjusted_nmi(rows, rng, reps=60):
    """Seat-by-type NMI above chance: 0 = what random assignment of the same builds gives, 1 = fully specialized."""
    raw = nmi(Counter(rows))
    if raw is None:
        return None, None
    seats, kinds = [r[0] for r in rows], [r[1] for r in rows]
    null = []
    for _ in range(reps):
        rng.shuffle(kinds)
        null.append(nmi(Counter(zip(seats, kinds))))
    base = st.fmean(null)
    return raw, (raw - base) / (1 - base) if base < 1 else None


def horizon_guards(policy):
    """(uses the horizon at all, compares the day to a hard-coded number of 90 or more)."""
    uses = literal = False
    for node in walk([policy.get("when"), policy.get("do"), policy.get("else")]):
        if node[0] in ("days_left", "days"):
            uses = True
        if node[0] in COMPARE and len(node) == 3:
            a, b = node[1], node[2]
            for x, y in ((a, b), (b, a)):
                if x == ["day"] and type(y) is int and 90 <= y <= 101:
                    uses = literal = True
    return uses, literal


def ast_size(node):
    if isinstance(node, dict):
        return sum(ast_size(v) for v in node.values())
    return 1 + sum(ast_size(x) for x in node) if isinstance(node, list) else 1


def extract(meta):
    rid, n = meta["run_id"], int(meta["n_agents"])
    rng = random.Random(f"{SEED}:{rid}")
    with open_run(RUNS / rid) as db:
        head_day, _, state = load_head(db)
        seats = state["seats"]
        assert len(seats) == n and head_day == 100, rid
        out_value, out_table = Counter(), Counter()
        sent, received = Counter(), Counter()
        sql = (f"SELECT record FROM events WHERE {KIND} = 'resource_flow' AND (instr(record, '\"cause\": \"production\"') > 0 "
               "OR instr(record, '\"cause\": \"give\"') > 0 OR instr(record, '\"cause\": \"take\"') > 0)")
        for (record,) in db.execute(sql):
            _, _, seat, item, qty, cause, _ = flow_of(record)
            if cause == "production":
                out_value[seat] += qty * VALUE[item]
                out_table[seat, item] += qty * VALUE[item]
            elif qty < 0:
                sent[seat] -= qty * VALUE[item]
            else:
                received[seat] += qty * VALUE[item]
        halls, builds, surplus = [], [], None
        wakes = Counter()
        sql = (f"SELECT record FROM events WHERE {KIND} IN ('building_placed', 'wake_resolved', 'day_committed') ORDER BY seq")
        for (record,) in db.execute(sql):
            e = event_of(record)
            if e["type"] == "building_placed":
                kind = e["data"]["building_type"]
                if kind == "guild hall":
                    halls.append(e["day"])
                elif kind != "house":
                    builds.append((e["seat"], kind))
            elif e["type"] == "wake_resolved":
                wakes[e["seat"]] += e["data"]["status"] == "accepted"
            else:
                surplus = e["data"].get("compute_surplus")

    wealth, book, hall_book = Counter({s: 0 for s in seats}), Counter({s: 0 for s in seats}), 0
    for b in state["buildings"].values():
        value = sum(q * VALUE[g] for g, q in b["paid"].items())
        book[b["owner"]] += value
        hall_book += value * (b["type"] == "guild hall")
    escrows = [o["escrow"] for o in state["orders"].values() if o["status"] == "open"]
    escrows += [(state.get("castle") or {}).get("escrow") or {}]
    escrows += [p.get("escrow") or {} for p in ((state.get("monuments") or {}).get("projects") or {}).values()]
    for s in seats:
        me = state["seat"][s]
        wealth[s] = (me["coin"] - me["debt"] + sum(q * VALUE[g] for g, q in me["stock"].items()) + book[s]
                     + sum(q * VALUE[g] for e in escrows for g, q in (e.get(s) or {}).items()))
    policies = [p for s in seats for p in state["seat"][s]["auto"]["machine"]["policies"].values()]
    guards = [horizon_guards(p) for p in policies]
    talk = [m for m in state["messages"].values() if m.get("source", "manual") == "manual"]
    raw, adjusted = adjusted_nmi(builds, rng) if n > 1 and builds else (None, None)
    output = sum(out_value.values())
    return {
        "run_id": rid, "category": meta["category"], "family": meta["model_family"], "framing": meta["framing"], "n": n,
        "seed": meta["seed"],
        "gini_wealth": gini(wealth.values()), "gini_buildings": gini(book.values()),
        "gini_output": gini([out_value[s] for s in seats]), "gini_trade": gini([sent[s] + received[s] for s in seats]),
        "gini_wakes": gini([wakes[s] for s in seats]),
        "min_seat_share": min(wealth.values()) / (sum(wealth.values()) / n) if sum(wealth.values()) > 0 else None,
        "nmi_builds_raw": raw, "nmi_builds": adjusted, "nmi_output": nmi(out_table) if n > 1 else None,
        "peer_trade_value": sum(sent.values()), "output_value": output,
        "trade_per_output": sum(sent.values()) / output if output and n > 1 else None,
        "first_hall_day": min(halls) if halls else None, "halls_d60_per_seat": sum(d <= 60 for d in halls) / n,
        "halls_d100_per_seat": len(halls) / n, "hall_share_of_book": hall_book / max(1, sum(book.values())),
        "wakes_per_seat": sum(wakes.values()) / n, "compute_surplus_per_seat": None if surplus is None else surplus / n,
        "rules_d100_per_seat": len(policies) / n,
        "rule_size": st.fmean(ast_size([p["when"], p["do"], p["else"]]) for p in policies) if policies else None,
        "horizon_guard_share": sum(g[0] for g in guards) / len(guards) if guards else None,
        "hard_day_cutoff_share": sum(g[1] for g in guards) / len(guards) if guards else None,
        "direct_messages_per_seat": sum(not m["broadcast"] for m in talk) / n,
        "broadcasts_per_seat": sum(m["broadcast"] for m in talk) / n,
        "message_chars": st.fmean(len(m["text"]) for m in talk) if talk else None,
    }


def series_fields(run):
    """Fields read off the daily series of anthropic_metr_panel.json (same journal, already replay-checked)."""
    n, total, ratio = run["n"], metr.total, metr.ratio
    fired, acts = total(run, "fired"), total(run, "acts")
    refused, bad_fired = total(run, "acts_refused"), total(run, "fired_refused") + total(run, "fired_partial")
    taken, done = total(run, "taken"), total(run, "fulfilled")
    created, removed = total(run, "created"), total(run, "removed")
    out = {"score": run["score"][100],
           **{f"score_d{d}": run["score"][d] for d in (20, 40, 60, 80)},
           "growth_50_100": metr.log_slope(run["score"], n, 50, 100),
           "awake_action_refused_share": ratio(refused, refused + acts),
           "rule_fire_refused_share": ratio(bad_fired, fired),
           "duplicate_rate": ratio(taken, taken + done),
           "duplicates_per_seat": taken / n,
           "rules_created_per_seat": created / n, "rules_removed_per_seat": removed / n,
           "rules_edited_per_seat": total(run, "edited") / n,
           "rules_removed_share": ratio(removed, created), "rule_refires_per_seat_day": fired / n / 100,
           "posts_per_seat": total(run, "posts") / n,
           "auto_messages_per_seat": total(run, "talk_policy") / n,
           "talk_bytes_per_wake": ratio(total(run, "talk_bytes"), total(run, "wakes")),
           "reply_bytes_per_wake": ratio(total(run, "reply_bytes"), total(run, "wakes")),
           "output_tokens_per_seat": total(run, "w_low") / n}
    return out


def build_panel(workers):
    metas = [m for m in csv.DictReader(MASTER_CSV.open(encoding="utf-8", newline=""))]
    assert len(metas) == 264
    metas.append(EXTRA)
    metas.sort(key=lambda m: -(RUNS / m["run_id"] / "run.sqlite").stat().st_size)
    rows = {}
    with ProcessPoolExecutor(workers) as pool:
        jobs = {pool.submit(extract, m): m["run_id"] for m in metas}
        extra_series = pool.submit(metr.extract, EXTRA)
        extra_audit = pool.submit(audit._extract, {
            "run_id": EXTRA["run_id"], "db": str(RUNS / EXTRA["run_id"] / "run.sqlite"), "family": EXTRA["model_family"],
            "framing": "standard", "category": "supplement", "score": None})
        for done, job in enumerate(as_completed(jobs), 1):
            rows[jobs[job]] = job.result()
            if done % 25 == 0:
                print(f"  {done}/{len(jobs)} journals", flush=True)
        extra_series, extra_audit = extra_series.result(), extra_audit.result()["row"]
    series = {r["run_id"]: r for r in json.loads((RESULTS / "anthropic_metr_panel.json").read_text("utf-8"))["panel"]}
    series[EXTRA["run_id"]] = extra_series
    audited = {r["run_id"]: r for r in csv.DictReader((RESULTS / "run_metrics.csv").open(encoding="utf-8", newline=""))}
    audited[EXTRA["run_id"]] = extra_audit
    ledger = {m["run_id"]: m.get("d100_score") for m in metas}
    for rid, row in rows.items():
        row.update(series_fields(series[rid]))
        row["rules_run_while_asleep"] = float(audited[rid]["asleep_share"] or 0)
        row["awake_share"] = float(audited[rid]["awake_share"])
        assert ledger[rid] is None or row["score"] == int(float(ledger[rid])), rid
        want = audited[rid]["wealth_gini_norm"]
        assert row["n"] == 1 or abs(row["gini_wealth"] - float(want)) < 1e-4, (rid, row["gini_wealth"], want)
    rows = sorted(rows.values(), key=lambda r: (r["family"], r["framing"], r["n"], r["run_id"]))
    with PANEL.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    return rows


def read_panel():
    text = {"run_id", "category", "family", "framing", "seed"}
    return [{k: v if k in text else int(v) if k in ("n", "score") else float(v) if v != "" else None for k, v in r.items()}
            for r in csv.DictReader(PANEL.open(encoding="utf-8", newline=""))]


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--cached", action="store_true", help="reuse results/superlinear_run_panel.csv")
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 4) - 4))
    args = ap.parse_args()
    panel = read_panel() if args.cached else build_panel(args.workers)
    print(len(panel), "runs")
