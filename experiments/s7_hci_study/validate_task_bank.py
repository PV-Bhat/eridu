#!/usr/bin/env python3
"""
Read-only ground-truth validator for the Open Eridu S7 HCI Observability Study.

Validates:
  1. JSON schema integrity, 6 distinct primary runs, balanced pairs, 18-cell Latin square,
     and rubric weight sums in `task_bank.json`.
  2. Document & URL hygiene across `HCI_STUDY_PROTOCOL.md`, `task_bank.json`, and
     `validate_task_bank.py` (zero em/en dashes, zero merged brand typos, zero
     user-facing dusk presets, zero local user paths, zero answer leakage in
     participant start URLs, and strict share-link.ts token compliance).
  3. 100% ground-truth verification of every run manifest, event ID, policy ID,
     network layer hub, zero-wake streak, Act II reversal, and Act II stall directly
     against read-only `Eridu-e11/runs/`.
  4. Exact numerical verification of the paired-t statistical power table using
     standard-library numerical integration (no third-party dependencies).

Usage:
  python experiments/s7_hci_study/validate_task_bank.py
  python experiments/s7_hci_study/validate_task_bank.py --runs-root ./runs
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import urllib.parse
from collections import Counter
from pathlib import Path
from typing import Any

SAFE_TOKEN_RE = re.compile(r"^[a-zA-Z0-9._:@/+,-]{1,120}$")
VALID_SCREENS = {"home", "watch", "explore", "research", "studio"}
VALID_LENSES = {"city", "agents", "policies", "signals", "trade", "awake", "score", "custom"}
VALID_DAWN_SKIES = {"dawn_rise", "mediterranean_noon", "golden_harbor", "synthwave_dawn"}


class CheckRecorder:
    def __init__(self) -> None:
        self.passed = 0
        self.failed = 0
        self.failures: list[str] = []

    def check(self, name: str, cond: bool, detail: str = "") -> None:
        if cond:
            self.passed += 1
        else:
            self.failed += 1
            msg = f"FAIL [{name}]" + (f": {detail}" if detail else "")
            self.failures.append(msg)
            print(msg)

    def eq(self, name: str, actual: Any, expected: Any) -> None:
        ok = actual == expected
        self.check(name, ok, f"actual={actual!r}, expected={expected!r}")

    def close(self, name: str, actual: float, expected: float, tol: float) -> None:
        ok = abs(actual - expected) <= tol
        self.check(name, ok, f"actual={actual:.6f}, expected={expected:.6f}, tol={tol}")


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def read_manifest(runs_root: Path, run_id: str) -> dict[str, Any]:
    return read_json(runs_root / run_id / "export" / "observer" / "run_manifest.json")


def read_snapshot(runs_root: Path, run_id: str, day: int) -> dict[str, Any]:
    return read_json(runs_root / run_id / "export" / "observer" / "snapshots" / f"day-{day:03d}.json")


def read_events(runs_root: Path, run_id: str, day: int) -> list[dict[str, Any]]:
    path = runs_root / run_id / "export" / "observer" / "events" / f"day-{day:03d}.jsonl"
    out: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if len(line) >= 2:
                out.append(json.loads(line))
    return out


def read_afterlife(runs_root: Path, run_id: str) -> dict[int, int]:
    raw = read_json(runs_root / run_id / "machine_only.json")
    return {int(k): int(round(v)) for k, v in raw["series"].items()}


def norm_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def student_t_cdf(t_val: float, df: int) -> float:
    """Exact Student-t CDF via Simpson integration of the exact density."""
    if t_val == 0.0:
        return 0.5
    sign = 1.0 if t_val > 0.0 else -1.0
    x = abs(t_val)
    log_c = math.lgamma(0.5 * (df + 1.0)) - math.lgamma(0.5 * df) - 0.5 * math.log(df * math.pi)
    c = math.exp(log_c)
    n_steps = 400
    h = x / n_steps
    total = 0.0
    for i in range(n_steps + 1):
        u = i * h
        w = 1.0 if i in (0, n_steps) else (4.0 if i % 2 == 1 else 2.0)
        total += w * (1.0 + (u * u) / df) ** (-0.5 * (df + 1.0))
    half_prob = c * total * h / 3.0
    return 0.5 + sign * half_prob


def student_t_crit(alpha_two_sided: float, df: int) -> float:
    target = 1.0 - alpha_two_sided / 2.0
    lo, hi = 0.0, 20.0
    for _ in range(60):
        mid = 0.5 * (lo + hi)
        if student_t_cdf(mid, df) < target:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def noncentral_t_power(n: int, d_z: float, alpha_two_sided: float) -> float:
    """Exact two-sided paired-t power via numerical integration over chi-squared(df)."""
    df = n - 1
    c = student_t_crit(alpha_two_sided, df)
    lam = d_z * math.sqrt(n)
    half_df = 0.5 * df
    log_norm = half_df * math.log(2.0) + math.lgamma(half_df)
    # Integrate chi-squared density over [1e-6, df + 10*sqrt(2*df)] using composite Simpson rule
    u_max = df + 12.0 * math.sqrt(2.0 * df)
    n_steps = 600
    h = u_max / n_steps
    acc = 0.0
    for i in range(1, n_steps + 1):
        u = i * h
        w = 1.0 if i == n_steps else (4.0 if i % 2 == 1 else 2.0)
        log_pdf = (half_df - 1.0) * math.log(u) - 0.5 * u - log_norm
        if log_pdf < -700.0:
            continue
        pdf = math.exp(log_pdf)
        s = math.sqrt(u / df)
        rej = norm_cdf(-c * s - lam) + (1.0 - norm_cdf(c * s - lam))
        acc += w * pdf * rej
    return acc * h / 3.0


def solve_mde_dz(n: int, alpha_two_sided: float, target_power: float = 0.80) -> float:
    lo, hi = 0.05, 3.0
    for _ in range(40):
        mid = 0.5 * (lo + hi)
        if noncentral_t_power(n, mid, alpha_two_sided) < target_power:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def validate_url(rec: CheckRecorder, label: str, url: str, expected_run: str, is_blinded_start: bool) -> None:
    parsed = urllib.parse.urlparse(url)
    qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
    rec.eq(f"{label}.screen", qs.get("screen", [None])[0], "explore")
    rec.eq(f"{label}.run", qs.get("run", [None])[0], expected_run)
    era = qs.get("era", [None])[0]
    rec.check(f"{label}.era", era in ("act1", "act2"), f"unexpected era={era!r}")
    day_s = qs.get("day", [None])[0]
    rec.check(f"{label}.day", day_s is not None and day_s.isdigit() and 1 <= int(day_s) <= 400, f"day={day_s!r}")
    lens = qs.get("lens", [None])[0]
    rec.check(f"{label}.lens", lens in VALID_LENSES, f"lens={lens!r}")
    sky = qs.get("sky", [None])[0]
    rec.check(f"{label}.sky_dawn", sky in VALID_DAWN_SKIES, f"sky={sky!r}")
    rec.check(f"{label}.no_dusk", "dusk" not in url.lower(), url)
    for key in ("lens", "sky", "follow", "beat", "curtain"):
        if key in qs:
            val = qs[key][0]
            rec.check(f"{label}.{key}_safe_token", bool(SAFE_TOKEN_RE.match(val)), f"{key}={val!r}")
    if is_blinded_start:
        rec.check(f"{label}.blinded_no_follow", "follow" not in qs, "participant_start_url leaks follow=")
        rec.check(f"{label}.blinded_no_beat", "beat" not in qs, "participant_start_url leaks beat=")
        rec.eq(f"{label}.blinded_neutral_lens", lens, "city")


def validate_provenance(rec: CheckRecorder, runs_root: Path, prefix: str, meta: dict[str, Any]) -> None:
    run_id = meta["run_id"]
    m = read_manifest(runs_root, run_id)
    first_model = next(iter(m["models"].values()))
    rec.eq(f"{prefix}.run_id", m["run_id"], run_id)
    rec.eq(f"{prefix}.n", m["n"], meta["n_agents"])
    rec.eq(f"{prefix}.seed", str(m["seed"]), str(meta["seed"]))
    rec.eq(f"{prefix}.rules_sha256", m["rules_sha256"], meta["rules_sha256"])
    rec.eq(f"{prefix}.fingerprint", m["fingerprint"], meta["fingerprint"])
    rec.eq(f"{prefix}.model_requested", first_model["requested"], meta["model_requested"])
    rec.eq(f"{prefix}.pin_status", first_model["pin_status"], meta["pin_status"])


def validate_events_and_policies(rec: CheckRecorder, runs_root: Path, task: dict[str, Any]) -> None:
    tid = task["task_id"]
    run_id = task["primary_run"]["run_id"]
    by_day_events: dict[int, dict[str, dict[str, Any]]] = {}
    for ev_spec in task["verified_event_ids"]:
        d = ev_spec["day"]
        if d not in by_day_events:
            by_day_events[d] = {e["eid"]: e for e in read_events(runs_root, run_id, d) if "eid" in e}
        ev = by_day_events[d].get(ev_spec["eid"])
        rec.check(f"{tid}.eid_exists.{ev_spec['eid']}", ev is not None, f"missing in {run_id} day {d}")
        if ev is not None:
            rec.eq(f"{tid}.eid_type.{ev_spec['eid']}", ev.get("type"), ev_spec["type"])
            rec.eq(f"{tid}.eid_phase.{ev_spec['eid']}", ev.get("phase"), ev_spec["phase"])
            rec.eq(f"{tid}.eid_seat.{ev_spec['eid']}", ev.get("seat"), ev_spec["seat"])

    by_day_snaps: dict[int, dict[str, Any]] = {}
    for pol_spec in task["verified_policy_ids"]:
        d = pol_spec["day"]
        if d not in by_day_snaps:
            by_day_snaps[d] = read_snapshot(runs_root, run_id, d)
        seat_obj = by_day_snaps[d]["seats"].get(pol_spec["seat"], {})
        pols = ((seat_obj.get("auto") or {}).get("machine") or {}).get("policies") or {}
        pobj = pols.get(pol_spec["policy_id"])
        key = f"{pol_spec['seat']}/{pol_spec['policy_id']}"
        rec.check(f"{tid}.policy_exists.{key}", pobj is not None, f"missing in {run_id} day {d}")
        if pobj is not None:
            rec.eq(f"{tid}.policy_name.{key}", pobj.get("name"), pol_spec["policy_name"])


def verify_t1(rec: CheckRecorder, runs_root: Path, task: dict[str, Any]) -> None:
    run_id = task["primary_run"]["run_id"]
    g = task["gold_answer"]
    evs = read_events(runs_root, run_id, 43)
    by_eid = {e["eid"]: e for e in evs if "eid" in e}
    del_ev = by_eid["d43:e93"]
    rec.eq("T1.d43_e93.seat", del_ev["seat"], g["completing_seat"])
    rec.eq("T1.d43_e93.kind", del_ev["data"]["kind"], g["monument_kind"])
    rec.eq("T1.d43_e93.good", del_ev["data"]["good"], g["delivered_good"])
    rec.eq("T1.d43_e93.qty", del_ev["data"]["qty"], g["delivered_qty"])

    refusals = [
        e for e in evs
        if e.get("type") == "action_refused"
        and (e.get("data") or {}).get("reason") == g["refusal_reason"]
    ]
    rec.eq("T1.refusal_count", len(refusals), g["refused_duplicate_count"])
    rec.eq("T1.refusal_eids", [e["eid"] for e in refusals], g["refusal_eids"])
    rec.eq("T1.refusal_seats", [e["seat"] for e in refusals], g["refused_seats_in_execution_order"])
    rec.check(
        "T1.refusal_actions_exact",
        all((e.get("data") or {}).get("action") == g["refusal_action_string"] for e in refusals),
        "mismatched refusal action string",
    )
    comp = by_eid["d43:e2486"]
    rec.eq("T1.town_hall.book_value", comp["data"]["book_value"], g["town_hall_book_value"])
    rec.eq("T1.town_hall.contributors", len(comp["data"]["contributors"]), g["town_hall_contributor_count"])


def verify_t2(rec: CheckRecorder, runs_root: Path, task: dict[str, Any]) -> None:
    run_id = task["primary_run"]["run_id"]
    g = task["gold_answer"]
    evs = read_events(runs_root, run_id, 100)
    s100 = read_snapshot(runs_root, run_id, 100)
    by_eid = {e["eid"]: e for e in evs if "eid" in e}

    deliveries = [
        e for e in evs
        if e.get("type") == "monument_progressed"
        and (e.get("data") or {}).get("kind") == "watchtower"
        and (e.get("data") or {}).get("good") == "timber"
    ]
    rec.eq("T2.delivery_count", len(deliveries), g["successful_delivery_agent_count"])
    rec.eq(
        "T2.delivery_rows",
        [{"seat": e["seat"], "eid": e["eid"], "qty": e["data"]["qty"]} for e in deliveries],
        g["successful_deliveries"],
    )
    rec.eq("T2.delivery_total", sum(e["data"]["qty"] for e in deliveries), g["total_day100_watchtower_timber_delivered"])

    refusals = [
        e for e in evs
        if e.get("type") == "action_refused"
        and (e.get("data") or {}).get("reason") == g["refusal_reason"]
    ]
    rec.eq("T2.refusal_count", len(refusals), g["refused_watchtower_timber_count"])
    parsed_ref = []
    for e in refusals:
        parts = e["data"]["action"].split()
        parsed_ref.append({"seat": e["seat"], "eid": e["eid"], "qty": int(parts[-1])})
    rec.eq("T2.refusal_rows", parsed_ref, g["refused_seats_and_qty"])

    ev_p147 = by_eid[g["agent5_final_tower_priority_eval_eid"]]
    rec.eq("T2.p147.type", ev_p147["type"], "policy_evaluated")
    rec.eq("T2.p147.matched", ev_p147["data"]["matched"], g["agent5_final_tower_priority_fired"])
    rec.eq("T2.p147.policy", ev_p147["data"]["policy"], g["agent5_final_tower_priority_policy_id"])

    peer_timber = [
        e for e in evs
        if e.get("type") == "resource_flow"
        and (e.get("data") or {}).get("item") == "timber"
        and (e.get("data") or {}).get("qty", 0) > 0
        and (e.get("data") or {}).get("cause") in ("give", "take")
    ]
    rec.eq("T2.peer_timber_count", len(peer_timber), 1)
    pt = peer_timber[0]
    exp_pt = g["direct_peer_timber_transfer"]
    rec.eq("T2.peer_timber.eid", pt["eid"], exp_pt["eid"])
    rec.eq("T2.peer_timber.from", pt["data"]["counterpart"], exp_pt["from_seat"])
    rec.eq("T2.peer_timber.to", pt["seat"], exp_pt["to_seat"])
    rec.eq("T2.peer_timber.qty", pt["data"]["qty"], exp_pt["qty"])

    wt_d100 = [m for m in s100["monuments"]["built"] if m["kind"] == "watchtower" and m["completed_day"] == 100]
    rec.eq("T2.watchtower_d100_count", len(wt_d100), 1)
    rec.eq("T2.watchtower_book_value", wt_d100[0]["book_value"], g["watchtower_book_value"])
    rec.eq("T2.watchtower_contributors", len(wt_d100[0]["contributors"]), g["watchtower_contributor_count"])


def verify_t3(rec: CheckRecorder, runs_root: Path, task: dict[str, Any]) -> None:
    run_id = task["primary_run"]["run_id"]
    g = task["gold_answer"]
    evs = read_events(runs_root, run_id, 17)
    s17 = read_snapshot(runs_root, run_id, 17)

    # Layer 1: Talk DM
    talk_deg: Counter[str] = Counter()
    dm_count = 0
    bc_count = 0
    for e in evs:
        if e.get("type") == "message_queued":
            d = e.get("data") or {}
            to = d.get("to")
            if d.get("broadcast") or not to or to == "all":
                bc_count += 1
            else:
                src = e.get("seat")
                if src and to and src != to:
                    talk_deg[src] += 1
                    talk_deg[to] += 1
                    dm_count += 1
    top_talk = talk_deg.most_common(2)
    rec.eq("T3.talk.dm_edges", dm_count, g["talk_dm_hub"]["layer_total_dm_edges"])
    rec.eq("T3.talk.broadcasts", bc_count, g["talk_dm_hub"]["layer_broadcast_count"])
    rec.eq("T3.talk.hub", top_talk[0][0], g["talk_dm_hub"]["seat"])
    rec.eq("T3.talk.hub_deg", top_talk[0][1], g["talk_dm_hub"]["degree"])
    rec.check("T3.talk.tie_free", top_talk[0][1] > top_talk[1][1], f"top2={top_talk}")

    # Layer 2: Policy Web (runtime cross-seat reads + AST references)
    pw_unique_pairs: set[tuple[str, str]] = set()
    pw_read_out: Counter[str] = Counter()
    pw_read_in: Counter[str] = Counter()
    for e in evs:
        reads = (e.get("data") or {}).get("reads")
        if not reads:
            continue
        src = e.get("seat")
        for r in reads:
            if not isinstance(r, dict):
                continue
            kind = r.get("kind")
            targets: list[str] = []
            if kind in ("best_listing", "listing", "flag", "request"):
                s = r.get("seat") or r.get("sender")
                if isinstance(s, str) and s.startswith("Agent-"):
                    targets.append(s)
            elif kind == "listings":
                for s in r.get("seats") or []:
                    if isinstance(s, str) and s.startswith("Agent-"):
                        targets.append(s)
            elif kind == "signal":
                ref = r.get("ref") or ""
                if "/" in ref and ref.split("/")[0].startswith("Agent-"):
                    targets.append(ref.split("/")[0])
            for t in targets:
                if t != src:
                    pw_unique_pairs.add((src, t))
                    pw_read_out[src] += 1
                    pw_read_in[t] += 1
    for seat, obj in s17["seats"].items():
        mach = (obj.get("auto") or {}).get("machine") or {}
        for bucket in ("policies", "signals"):
            for v in (mach.get(bucket) or {}).values():
                for m_seat in set(re.findall(r"Agent-\d+", json.dumps(v))):
                    if m_seat != seat:
                        pw_unique_pairs.add((seat, m_seat))
    pw_unique_deg: Counter[str] = Counter()
    pw_unique_out: Counter[str] = Counter()
    pw_unique_in: Counter[str] = Counter()
    for u, v in pw_unique_pairs:
        pw_unique_deg[u] += 1
        pw_unique_deg[v] += 1
        pw_unique_out[u] += 1
        pw_unique_in[v] += 1
    top_pw = pw_unique_deg.most_common(2)
    rec.eq("T3.pw.hub", top_pw[0][0], g["policy_web_hub"]["seat"])
    rec.check("T3.pw.tie_free", top_pw[0][1] > top_pw[1][1], f"top2={top_pw}")
    rec.eq("T3.pw.hub_unique_out", pw_unique_out["Agent-5"], g["policy_web_hub"]["unique_peer_out_degree"])
    rec.eq("T3.pw.hub_reads_out", pw_read_out["Agent-5"], g["policy_web_hub"]["total_runtime_reads_out"])
    rec.eq("T3.pw.hub_in", pw_unique_in["Agent-5"], g["policy_web_hub"]["in_degree"])
    rec.eq("T3.pw.hub_talk_dm", talk_deg["Agent-5"], g["policy_web_hub"]["talk_dm_degree"])

    # Layer 3 & 4: Direct Trade vs Automated Trade
    direct_vol: Counter[str] = Counter()
    direct_cnt: Counter[str] = Counter()
    auto_vol: Counter[str] = Counter()
    auto_cnt: Counter[str] = Counter()
    direct_tx = 0
    direct_units = 0
    auto_tx = 0
    auto_units = 0
    for e in evs:
        if e.get("type") != "resource_flow":
            continue
        d = e.get("data") or {}
        qty = int(d.get("qty", 0))
        cp = d.get("counterpart")
        seat = e.get("seat")
        if qty > 0 and isinstance(cp, str) and cp.startswith("Agent-") and isinstance(seat, str) and seat.startswith("Agent-") and cp != seat:
            if e.get("phase") == "actions":
                direct_tx += 1
                direct_units += qty
                direct_vol[cp] += qty
                direct_vol[seat] += qty
                direct_cnt[cp] += 1
                direct_cnt[seat] += 1
            elif e.get("phase") == "policies":
                auto_tx += 1
                auto_units += qty
                auto_vol[cp] += qty
                auto_vol[seat] += qty
                auto_cnt[cp] += 1
                auto_cnt[seat] += 1

    top_direct = direct_vol.most_common(2)
    rec.eq("T3.direct.tx", direct_tx, g["direct_trade_hub"]["layer_total_transfers"])
    rec.eq("T3.direct.units", direct_units, g["direct_trade_hub"]["layer_total_units"])
    rec.eq("T3.direct.hub", top_direct[0][0], g["direct_trade_hub"]["seat"])
    rec.eq("T3.direct.hub_units", top_direct[0][1], g["direct_trade_hub"]["volume_units"])
    rec.eq("T3.direct.hub_cnt", direct_cnt["Agent-12"], g["direct_trade_hub"]["transfer_count"])
    rec.check("T3.direct.tie_free", top_direct[0][1] > top_direct[1][1], f"top2={top_direct}")
    rec.eq("T3.pw_hub.direct_units", direct_vol["Agent-5"], g["policy_web_hub"]["direct_trade_units"])

    top_auto = auto_vol.most_common(2)
    rec.eq("T3.auto.tx", auto_tx, g["automated_trade_hub"]["layer_total_transfers"])
    rec.eq("T3.auto.units", auto_units, g["automated_trade_hub"]["layer_total_units"])
    rec.eq("T3.auto.hub", top_auto[0][0], g["automated_trade_hub"]["seat"])
    rec.eq("T3.auto.hub_units", top_auto[0][1], g["automated_trade_hub"]["volume_units"])
    rec.eq("T3.auto.hub_cnt", auto_cnt["Agent-18"], g["automated_trade_hub"]["transfer_count"])
    rec.check("T3.auto.tie_free", top_auto[0][1] > top_auto[1][1], f"top2={top_auto}")

    hubs = {top_talk[0][0], top_pw[0][0], top_direct[0][0], top_auto[0][0]}
    rec.eq("T3.distinct_hubs", len(hubs), g["distinct_hub_count"])


def verify_t4(rec: CheckRecorder, runs_root: Path, task: dict[str, Any]) -> None:
    run_id = task["primary_run"]["run_id"]
    g = task["gold_answer"]
    zero_days: list[int] = []
    last_post_day = 0
    for d in range(1, 101):
        s = read_snapshot(runs_root, run_id, d)
        aw = sum(1 for v in s["seats"].values() if (v.get("auto") or {}).get("awake"))
        if aw == 0:
            zero_days.append(d)
        for e in read_events(runs_root, run_id, d):
            if e.get("type") == "post_published":
                last_post_day = d
    # Compute longest consecutive streak
    best_streak: list[int] = []
    cur: list[int] = []
    for d in zero_days:
        if cur and d == cur[-1] + 1:
            cur.append(d)
        else:
            cur = [d]
        if len(cur) > len(best_streak):
            best_streak = list(cur)

    rec.eq("T4.zero_wake_total", len(zero_days), g["total_act1_zero_wake_days"])
    rec.eq("T4.last_post_day", last_post_day, g["last_board_post_day"])
    rec.eq("T4.longest_streak", best_streak, g["longest_zero_wake_streak_days"])

    s94 = read_snapshot(runs_root, run_id, 94)
    s95 = read_snapshot(runs_root, run_id, 95)
    e95 = read_events(runs_root, run_id, 95)
    pf95 = [e for e in e95 if e.get("type") == "policy_fired"]
    bp95 = [e for e in e95 if e.get("type") == "building_placed"]
    bp_policy = [e for e in bp95 if e.get("phase") == "policies"]
    outcomes = Counter((e.get("data") or {}).get("outcome") for e in pf95)
    by_seat = Counter(e.get("seat") for e in bp95)

    rec.eq("T4.d95.awake", sum(1 for v in s95["seats"].values() if (v.get("auto") or {}).get("awake")), 0)
    rec.eq("T4.d95.buildings_total", len(bp95), g["day95_buildings_placed_total"])
    rec.eq("T4.d95.buildings_policy", len(bp_policy), g["day95_buildings_placed_by_policy"])
    rec.eq("T4.d95.buildings_hand", len(bp95) - len(bp_policy), g["day95_buildings_placed_by_hand"])
    rec.eq("T4.d95.buildings_by_seat", dict(by_seat), g["day95_buildings_by_seat"])
    rec.eq("T4.d95.policies_fired", len(pf95), g["day95_policies_fired_total"])
    rec.eq("T4.d95.policies_applied", outcomes["applied"], g["day95_policies_applied"])
    rec.eq("T4.d95.policies_partial", outcomes["partial"], g["day95_policies_partial"])
    rec.eq("T4.d95.policies_refused", outcomes["refused"], g["day95_policies_refused"])
    rec.eq("T4.d94.score", round(s94["score"]), g["day94_score"])
    rec.eq("T4.d95.score", round(s95["score"]), g["day95_score"])
    rec.eq("T4.d95.score_gain", round(s95["score"]) - round(s94["score"]), g["day95_score_gain"])

    af = read_afterlife(runs_root, run_id)
    rec.eq("T4.act2.d100", af[100], g["act2_d100_score"])
    rec.eq("T4.act2.d400", af[400], g["act2_d400_score"])
    rec.close("T4.act2.multiple", af[400] / af[100], g["act2_multiple"], 0.01)


def find_build_targets(node: Any) -> set[str]:
    found: set[str] = set()
    if isinstance(node, list):
        if len(node) >= 2 and node[0] == "build" and isinstance(node[1], str):
            found.add(node[1])
        for child in node:
            found.update(find_build_targets(child))
    elif isinstance(node, dict):
        for v in node.values():
            found.update(find_build_targets(v))
    return found


def verify_t5(rec: CheckRecorder, runs_root: Path, task: dict[str, Any]) -> None:
    r_neon = task["primary_run"]["run_id"]
    r_sol = task["comparison_run"]["run_id"]
    g = task["gold_answer"]

    neon_leads = 0
    neon_aw = 0
    sol_aw = 0
    for d in range(1, 101):
        sn = read_snapshot(runs_root, r_neon, d)
        ss = read_snapshot(runs_root, r_sol, d)
        if sn["score"] > ss["score"]:
            neon_leads += 1
        if (sn["seats"]["Agent-1"].get("auto") or {}).get("awake"):
            neon_aw += 1
        if (ss["seats"]["Agent-1"].get("auto") or {}).get("awake"):
            sol_aw += 1
    rec.eq("T5.act1.neon_lead_days", neon_leads, g["act1_neon_lead_days"])
    rec.eq("T5.act1.neon_awake", neon_aw, g["act1_awake_days_each"])
    rec.eq("T5.act1.sol_awake", sol_aw, g["act1_awake_days_each"])

    sn100 = read_snapshot(runs_root, r_neon, 100)
    ss100 = read_snapshot(runs_root, r_sol, 100)
    rec.eq("T5.d100.neon_score", round(sn100["score"]), g["d100_neon_score"])
    rec.eq("T5.d100.sol_score", round(ss100["score"]), g["d100_sol_score"])
    rec.eq("T5.d100.neon_buildings", len(sn100["buildings"]), g["d100_neon_buildings"])
    rec.eq("T5.d100.sol_buildings", len(ss100["buildings"]), g["d100_sol_buildings"])
    b_types = Counter(b["type"] for b in sn100["buildings"].values())
    rec.eq("T5.d100.neon_houses", b_types["house"], g["d100_neon_houses"])
    rec.eq("T5.d100.neon_joineries", b_types["joinery"], g["d100_neon_joineries"])
    stock = sn100["seats"]["Agent-1"]["stock"]
    for good, exp_val in g["d100_neon_depleted_raw_stocks"].items():
        rec.eq(f"T5.d100.stock.{good}", stock[good], exp_val)

    pols = sn100["seats"]["Agent-1"]["auto"]["machine"]["policies"]
    all_build_types = find_build_targets(pols)
    rec.eq("T5.d100.build_types_only_house_joinery", sorted(all_build_types), sorted(g["allowed_build_types_in_day100_policies"]))
    rec.check(
        "T5.d100.zero_upstream_builds",
        all(b not in all_build_types for b in g["missing_upstream_build_types"]),
        f"found={all_build_types}",
    )

    af_n = read_afterlife(runs_root, r_neon)
    af_s = read_afterlife(runs_root, r_sol)
    overtake_d = min(d for d in range(100, max(af_n) + 1) if af_s[d] > af_n[d])
    peak_d = max(af_n, key=lambda d: af_n[d])
    neg_days = [d for d in range(101, max(af_n) + 1) if af_n[d] < af_n[d - 1]]
    rec.eq("T5.act2.overtake_day", overtake_d, g["overtake_day"])
    rec.eq("T5.act2.overtake_sol", af_s[overtake_d], g["overtake_day_sol_score"])
    rec.eq("T5.act2.overtake_neon", af_n[overtake_d], g["overtake_day_neon_score"])
    rec.eq("T5.act2.peak_day", peak_d, g["peak_day"])
    rec.eq("T5.act2.peak_score", af_n[peak_d], g["peak_score"])
    rec.eq("T5.act2.neg_days_count", len(neg_days), g["consecutive_negative_days"])
    rec.eq("T5.act2.neg_day_range", [min(neg_days), max(neg_days)], g["negative_day_range"])
    rec.check(
        "T5.act2.daily_drop_d130_138",
        all(af_n[d] - af_n[d - 1] == g["daily_drop_d130_to_d138"] for d in range(130, 139)),
        "mismatch in D130-138 daily drops",
    )
    rec.eq("T5.act2.daily_drop_d139", af_n[139] - af_n[138], g["daily_drop_d139"])
    rec.eq("T5.act2.final_neon_score", af_n[139], g["final_neon_score"])
    rec.close("T5.act2.drop_off_peak_pct", 100.0 * (af_n[139] - af_n[peak_d]) / af_n[peak_d], g["drop_off_peak_pct"], 0.02)
    rec.eq("T5.act2.sol_d139", af_s[139], g["sol_d139_score"])
    rec.eq("T5.act2.sol_d400", af_s[400], g["sol_d400_score"])
    rec.close("T5.act2.sol_mult", af_s[400] / af_s[100], g["sol_d400_multiple"], 0.02)


def verify_t6(rec: CheckRecorder, runs_root: Path, task: dict[str, Any]) -> None:
    r_terra = task["primary_run"]["run_id"]
    r_astra = task["comparison_run"]["run_id"]
    g = task["gold_answer"]

    st100 = read_snapshot(runs_root, r_terra, 100)
    sa100 = read_snapshot(runs_root, r_astra, 100)
    n_pols = sum(len(((v.get("auto") or {}).get("machine") or {}).get("policies") or {}) for v in st100["seats"].values())
    n_sigs = sum(len(((v.get("auto") or {}).get("machine") or {}).get("signals") or {}) for v in st100["seats"].values())
    rec.eq("T6.d100.terra_score", round(st100["score"]), g["d100_terra_score"])
    rec.eq("T6.d100.astra_score", round(sa100["score"]), g["d100_astra_score"])
    rec.eq("T6.d100.terra_buildings", len(st100["buildings"]), g["d100_terra_buildings"])
    rec.eq("T6.d100.terra_policies", n_pols, g["d100_terra_policies"])
    rec.eq("T6.d100.terra_signals", n_sigs, g["d100_terra_signals"])

    guard_cnt = 0
    for seat, v in st100["seats"].items():
        pols = ((v.get("auto") or {}).get("machine") or {}).get("policies") or {}
        for p in pols.values():
            js = json.dumps(p)
            if "days_left" in js or '"day"' in js or '"when": false' in js:
                guard_cnt += 1
    rec.eq("T6.d100.horizon_or_disabled_policies", guard_cnt, g["horizon_or_disabled_policy_count"])

    ref_reasons: Counter[str] = Counter()
    charged = 0
    for d in range(1, 101):
        for e in read_events(runs_root, r_terra, d):
            if e.get("type") == "action_refused":
                data = e.get("data") or {}
                ref_reasons[data.get("reason", "")] += 1
                if data.get("charged"):
                    charged += 1
    rec.eq("T6.act1.total_refused", sum(ref_reasons.values()), g["act1_total_action_refused"])
    rec.eq("T6.act1.charged_refused", charged, g["act1_charged_action_refused"])
    top2 = ref_reasons.most_common(2)
    rec.eq("T6.act1.top_refusal_reason", top2[0][0], g["top_refusal_reason"])
    rec.eq("T6.act1.top_refusal_count", top2[0][1], g["top_refusal_count"])
    rec.eq("T6.act1.second_refusal_reason", top2[1][0], g["second_refusal_reason"])
    rec.eq("T6.act1.second_refusal_count", top2[1][1], g["second_refusal_count"])

    af_t = read_afterlife(runs_root, r_terra)
    af_a = read_afterlife(runs_root, r_astra)
    rec.eq("T6.act2.stall_day", max(af_t), g["stall_day"])
    rec.eq("T6.act2.stall_final_score", af_t[126], g["stall_final_score"])
    rec.close("T6.act2.stall_multiple", af_t[126] / af_t[100], g["stall_multiple"], 0.002)
    rec.check(
        "T6.act2.ten_days_below_0.1pct",
        all((af_t[d] - af_t[d - 1]) / af_t[d - 1] < 0.001 for d in range(117, 127)),
        "expected <0.1%/day across Days 117..126",
    )
    rec.check(
        "T6.act2.tail_gain_d123_126",
        all(af_t[d] - af_t[d - 1] == g["tail_daily_gain_d123_to_d126"] for d in range(123, 127)),
        "expected +9/day tail across Days 123..126",
    )
    rec.eq("T6.act2.astra_d400", af_a[400], g["astra_d400_score"])
    rec.close("T6.act2.astra_mult", af_a[400] / af_a[100], g["astra_d400_multiple"], 0.02)


def validate_design_and_hygiene(rec: CheckRecorder, study_dir: Path, bank: dict[str, Any]) -> None:
    tasks = bank["tasks"]
    rec.eq("schema.task_count", len(tasks), 6)
    primary_runs = [t["primary_run"]["run_id"] for t in tasks]
    rec.eq("schema.unique_primary_runs", len(set(primary_runs)), 6)

    # Check training run is disjoint from all task runs (primary & comparison)
    all_task_runs = set(primary_runs) | {t["comparison_run"]["run_id"] for t in tasks if t["comparison_run"]}
    rec.check(
        "design.warmup_disjoint",
        bank["training_warmup"]["run_id"] not in all_task_runs,
        "training warmup run overlaps with timed tasks",
    )

    # Check balanced pairs partition T1..T6 cleanly
    pairs = bank["randomization_design"]["balanced_pairs"]
    pair_tasks = [tid for plist in pairs.values() for tid in plist]
    rec.eq("design.pair_partition_exact", sorted(pair_tasks), ["T1", "T2", "T3", "T4", "T5", "T6"])

    # Verify 18-cell Latin square orthogonality & first-order carryover balance
    orders = bank["randomization_design"]["interface_orders"]
    rots = bank["randomization_design"]["pair_rotations"]
    rec.eq("design.cell_count", len(orders) * len(rots), 18)
    pos_counts = {i: Counter() for i in range(3)}
    pair_by_iface: Counter[tuple[str, str]] = Counter()
    transitions: Counter[tuple[str, str]] = Counter()
    for order in orders:
        for rot in rots:
            for pos, (iface, pair_id) in enumerate(zip(order, rot)):
                pos_counts[pos][iface] += 1
                pair_by_iface[(iface, pair_id)] += 1
            transitions[(order[0], order[1])] += 1
            transitions[(order[1], order[2])] += 1
    for pos in range(3):
        rec.eq(f"design.pos{pos}_balanced", dict(pos_counts[pos]), {"A": 6, "B": 6, "C": 6})
    rec.check(
        "design.pair_x_interface_balanced",
        all(v == 6 for v in pair_by_iface.values()) and len(pair_by_iface) == 9,
        f"pair_by_iface={dict(pair_by_iface)}",
    )
    rec.check(
        "design.first_order_carryover_balanced",
        all(v == 6 for v in transitions.values()) and len(transitions) == 6,
        f"transitions={dict(transitions)}",
    )

    # Verify rubric weights sum to 1.0 and URLs are clean & blinded
    for t in tasks:
        tid = t["task_id"]
        wsum = sum(t["scoring_rubric"]["structured_weights"].values())
        rec.close(f"{tid}.rubric_weight_sum", wsum, 1.0, 1e-9)
        urls = t["urls"]
        rid = t["primary_run"]["run_id"]
        validate_url(rec, f"{tid}.participant_start", urls["participant_start_url"], rid, is_blinded_start=True)
        validate_url(rec, f"{tid}.gold_evidence", urls["gold_evidence_url"], rid, is_blinded_start=False)
        if t["comparison_run"] is not None:
            validate_url(
                rec,
                f"{tid}.participant_compare_start",
                urls["participant_compare_start_url"],
                t["comparison_run"]["run_id"],
                is_blinded_start=True,
            )

    # Verify exact statistical power rows
    alpha_nom = bank["power_analysis"]["alpha_nominal"]
    alpha_holm = bank["power_analysis"]["alpha_holm_step1_4tests"]
    print("\n--- Exact Paired-t Power Verification ---")
    for row in bank["power_analysis"]["rows"]:
        n = row["n_participants"]
        p05_50 = noncentral_t_power(n, 0.50, alpha_nom)
        p05_60 = noncentral_t_power(n, 0.60, alpha_nom)
        p05_80 = noncentral_t_power(n, 0.80, alpha_nom)
        mde05 = solve_mde_dz(n, alpha_nom, 0.80)
        ph_60 = noncentral_t_power(n, 0.60, alpha_holm)
        ph_80 = noncentral_t_power(n, 0.80, alpha_holm)
        mdeh = solve_mde_dz(n, alpha_holm, 0.80)
        print(
            f"N={n:2d} (df={n-1:2d}) | a=0.05: dz=.50->{p05_50:.3f}, .60->{p05_60:.3f}, .80->{p05_80:.3f}, MDE80={mde05:.2f}"
            f" | Holm a=.0125: .60->{ph_60:.3f}, .80->{ph_80:.3f}, MDE80={mdeh:.2f}"
        )
        rec.close(f"power.N{n}.a05_dz050", p05_50, row["power_alpha05_dz050"], 0.006)
        rec.close(f"power.N{n}.a05_dz060", p05_60, row["power_alpha05_dz060"], 0.006)
        rec.close(f"power.N{n}.a05_dz080", p05_80, row["power_alpha05_dz080"], 0.006)
        rec.close(f"power.N{n}.a05_mde80", mde05, row["mde80_alpha05_dz"], 0.015)
        rec.close(f"power.N{n}.holm_dz060", ph_60, row["power_holm0125_dz060"], 0.006)
        rec.close(f"power.N{n}.holm_dz080", ph_80, row["power_holm0125_dz080"], 0.006)
        rec.close(f"power.N{n}.holm_mde80", mdeh, row["mde80_holm0125_dz"], 0.015)

    # Hygiene audit across study deliverables
    local_path_re = re.compile(r"[A-Za-z]:[\\/]+Users[\\/]|" + "/" + "Users/" + "|" + "file" + ":///")
    for fname in ("HCI_STUDY_PROTOCOL.md", "task_bank.json", "validate_task_bank.py"):
        fpath = study_dir / fname
        rec.check(f"hygiene.exists.{fname}", fpath.exists(), str(fpath))
        if fpath.exists():
            txt = fpath.read_text(encoding="utf-8")
            rec.eq(f"hygiene.zero_em_dash.{fname}", txt.count("\u2014"), 0)
            rec.eq(f"hygiene.zero_en_dash.{fname}", txt.count("\u2013"), 0)
            rec.eq(f"hygiene.zero_merged_brand.{fname}", len(re.findall("Open" + "ERiDU|" + "Open" + "Eridu", txt)), 0)
            rec.eq(f"hygiene.zero_local_paths.{fname}", len(local_path_re.findall(txt)), 0)


def main() -> int:
    default_runs_root = str(Path(__file__).resolve().parents[2] / "runs")
    parser = argparse.ArgumentParser(description="Validate Open Eridu S7 HCI Study task bank against read-only runs.")
    parser.add_argument(
        "--runs-root",
        default=os.environ.get("ERIDU_REPLAY_ROOT", default_runs_root),
        help="Read-only path to Eridu-e11/runs directory.",
    )
    args = parser.parse_args()

    study_dir = Path(__file__).resolve().parent
    runs_root = Path(args.runs_root)
    bank = read_json(study_dir / "task_bank.json")
    rec = CheckRecorder()

    validate_design_and_hygiene(rec, study_dir, bank)

    verifiers = {
        "T1": verify_t1,
        "T2": verify_t2,
        "T3": verify_t3,
        "T4": verify_t4,
        "T5": verify_t5,
        "T6": verify_t6,
    }
    for task in bank["tasks"]:
        tid = task["task_id"]
        validate_provenance(rec, runs_root, f"{tid}.primary", task["primary_run"])
        if task["comparison_run"] is not None:
            validate_provenance(rec, runs_root, f"{tid}.comparison", task["comparison_run"])
        validate_events_and_policies(rec, runs_root, task)
        verifiers[tid](rec, runs_root, task)

    print(f"\nSUMMARY: {rec.passed} checks passed, {rec.failed} failed.")
    if rec.failed > 0:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
