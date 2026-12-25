"""OpenEridu Counterfactual Projection & Behavioral Genomics Microscope.

Treats any audited ERiDU `run.sqlite` trajectory as a "genome" and uses our bit-exact
accelerated simulator (`tools/fast_sim`) to run two exact causal assays in seconds:

  1. Projected-Wealth Heartbeat `V_H(t)`:
     For every day `t` (0..head_day), freezes all LLMs (`machine_only`, zero LLM tokens)
     and simulates the swarm's current machines forward to horizon `H` (default 100; optional 400).
     Identifies exact breakout days (sharp upward slope), stall/bottleneck days (flat slope),
     and crash days (negative slope).

  2. Single-Wake Counterfactual Knockout Screen (CRISPR Gene Deletion Assay):
     For every active wake `w = (day, seat)` in the run, knocks out that single wake
     (replaces seat's reply with `{}` no-op while holding all other seats identical) and measures:
       - `dV_proj(w)`   = V_H(day intact) - V_H(day with w knocked out)  [immediate machine effect]
       - `dV_actual(w)` = FinalScore(intact) - FinalScore(w knocked out, rest replayed)  [epistatic effect]

     Classifies every wake using scale-invariant relative `|dV_proj| / V` thresholds
     (avoiding any `N`-scaled absolute floor) and emits continuous relative percentiles:
       - EXON           : `dV_proj / V >= +3.0%` (high-return functional wake)
       - DELETERIOUS    : `dV_proj / V <= -1.5%` (harmful mutation; deleting it lifts wealth)
       - SILENT         : `|dV_proj| / V <= 0.5%` (low-impact wake; `<= 1` coin dust floor only when `V == 0`)
       - MODERATE_OTHER : intermediate impact (`0.5% < |dV_proj| / V < 3.0%` positive or `< 1.5%` negative)

  3. Motif / Gene-Segment Edge Isolation:
     Groups contiguous/adjacent high-return exons into `[start_day .. end_day]` segments,
     reporting the pre-edge bottleneck state, causal actions/policies inside the segment,
     and the post-edge compounding regime.

NEVER modifies `eridu/` or any `run.sqlite` journal (read-only sqlite access).

Usage:
    python tools/trajectory_genomics.py runs/neon-contrib-n10-01
    python tools/trajectory_genomics.py runs/neon-contrib-n10-01 runs/hydrogen-contrib-n10-01 --horizon 100 --json-out scratch/genomics.json
"""

from __future__ import annotations

import argparse
import copy
import json
import sqlite3
import sys
import time
from collections import defaultdict
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import engine as E  # noqa: E402
from eridu import extend as X  # noqa: E402
from eridu import machine as M  # noqa: E402
from eridu.runner import decode  # noqa: E402
from tools.fast_sim import FastEngine  # noqa: E402


# ---------------------------------------------------------------------------
# Journal Loading & Bit-Exact Replay via FastEngine
# ---------------------------------------------------------------------------

def _clone(obj: dict) -> dict:
    """Fast C-accelerated deep copy for JSON-serializable ERiDU state dicts (5-10x faster than copy.deepcopy)."""
    return json.loads(json.dumps(obj))


def _extract_journal_days(db_path: Path) -> dict:
    """Read config, head state, committed tries, and per-day decoded replies from `run.sqlite` (read-only)."""
    uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as con:
        head_day, head_state_raw, cfg_raw = con.execute(
            "SELECT round, state, config FROM head WHERE id = 1"
        ).fetchone()
        head_state = json.loads(head_state_raw)
        config = json.loads(cfg_raw)

        # Find committed_try[day] via fast SQLite LIKE filter instead of parsing 100k+ event rows
        committed_try: dict[int, int] = {}
        for (rec_raw,) in con.execute(
            "SELECT record FROM events WHERE record LIKE '%\"day_tried\"%' ORDER BY seq"
        ):
            r = json.loads(rec_raw)
            data = r["outcome"]["data"]
            if data.get("provenance") == "system" and data.get("type") == "day_tried":
                committed_try[r["day"]] = data["data"]["try_no"]

        rows = con.execute(
            "SELECT day, try, seat, attempt, receipt, shown, reply, accepted, pin_status "
            "FROM attempts ORDER BY day, try, seat, attempt"
        ).fetchall()

        exts = X.extensions(con)

    by_day_try: dict[tuple[int, int], list[dict]] = defaultdict(list)
    for day, try_no, seat, k, receipt_raw, shown_raw, reply_raw, accepted, status in rows:
        by_day_try[(day, try_no)].append({
            "seat": seat,
            "k": k,
            "receipt": json.loads(receipt_raw) if receipt_raw else {},
            "shown": json.loads(shown_raw) if shown_raw else None,
            "reply_raw": reply_raw,
            "accepted": bool(accepted),
            "status": status,
        })

    return {
        "head_day": head_day,
        "head_state": head_state,
        "config": config,
        "committed_try": committed_try,
        "by_day_try": by_day_try,
        "exts": exts,
    }


def _resolve_seat_attempts(
    opened: dict, seat: str, seat_attempts: list[dict], machines_on: bool
) -> tuple[dict | None, dict | None, list[dict], int]:
    """Mirror `eridu.audit._walk_seat_steps` to recover final reply, lookup info, shown lists, and tokens."""
    final_reply = None
    targets: list[list[str]] = []
    pending: list[str] | None = None
    shown_list: list[dict] = []
    tokens_total = 0

    for a in seat_attempts:
        u = (a["receipt"] or {}).get("usage") or {}
        tokens_total += int(
            u.get("total_tokens")
            or (int(u.get("prompt_tokens") or 0) + int(u.get("completion_tokens") or 0))
        )
        if not a["accepted"]:
            continue
        if pending is not None:
            targets.append(pending)
            pending = None
        if a["shown"]:
            shown_list.append(a["shown"])
        if a["status"] == "mismatch":
            final_reply = None
            break
        decoded = decode(a["reply_raw"], machines=machines_on)
        if machines_on and isinstance(decoded, dict) and "read" in decoded:
            # Check if this is a lookup step rather than terminal reply
            read_val = decoded.get("read")
            if isinstance(read_val, list) and read_val:
                norm = M.lookup_targets(opened, seat, read_val)
                if norm == read_val:
                    pending = list(read_val)
                    continue
        final_reply = decoded
        break

    linfo = {"steps": len(targets), "targets": targets} if targets else None
    return final_reply, linfo, shown_list, tokens_total


def replay_baseline(db_path: Path) -> dict:
    """Replay full journal through `FastEngine`, capturing state snapshots `states[0..head_day]` and per-day replies."""
    j = _extract_journal_days(db_path)
    head_day = j["head_day"]
    config = j["config"]
    exts = j["exts"]
    first_days = exts[0]["from_days"] if exts else config["days"]
    seams = {e["at_day"]: e for e in exts}

    init_state = E.new_state(config["seats"], config["seed"], first_days, config.get("switches"))
    eng = FastEngine(_clone(init_state), collect_events=False)

    states: list[dict] = [_clone(eng.state)]
    day_records: dict[int, dict] = {}
    machines_on = bool((init_state.get("switches") or {}).get("machines"))

    for day in range(1, head_day + 1):
        opened = eng.open_day()
        awake = list(opened["today"]["awake"])
        try_no = j["committed_try"][day]
        day_attempts = j["by_day_try"].get((day, try_no), [])
        by_seat: dict[str, list[dict]] = defaultdict(list)
        for a in day_attempts:
            by_seat[a["seat"]].append(a)

        replies: dict[str, dict | None] = {}
        lookups: dict[str, dict] = {}
        seat_tokens: dict[str, int] = {}
        seat_shown: dict[str, list[dict]] = {}

        for seat in awake:
            tries = sorted(by_seat.get(seat, []), key=lambda x: x["k"])
            rep, linfo, showns, toks = _resolve_seat_attempts(opened, seat, tries, machines_on)
            seat_tokens[seat] = toks
            seat_shown[seat] = showns
            if showns:
                eng.mark_shown(seat, day, showns[-1])
            if linfo:
                lookups[seat] = linfo
            replies[seat] = rep

        failed = [s for s in awake if replies.get(s) is None]
        st_after, _ = eng.resolve_day(replies, failed=failed, lookups=lookups or None)
        if day in seams:
            X.apply(st_after, seams[day])
            eng = FastEngine(st_after, collect_events=False)

        states.append(_clone(eng.state))
        day_records[day] = {
            "awake": awake,
            "replies": replies,
            "failed": failed,
            "lookups": lookups,
            "tokens": seat_tokens,
            "shown": seat_shown,
        }

    head_score = E.score(j["head_state"])
    replay_score = E.score(eng.state)
    bit_exact = (replay_score == head_score)

    return {
        "run": db_path.parent.name,
        "config": config,
        "head_day": head_day,
        "head_score": head_score,
        "replay_score": replay_score,
        "bit_exact": bit_exact,
        "seats": list(config["seats"]),
        "states": states,
        "day_records": day_records,
        "seams": seams,
    }


# ---------------------------------------------------------------------------
# Fast Machine-Only Projection V_H(state) & Counterfactual Knockouts
# ---------------------------------------------------------------------------

def project_machine_only(state: dict, horizon: int) -> dict:
    """Run `state` forward to `horizon` with zero LLM changes (`{seat: {}}`), returning projected metrics."""
    st = _clone(state)
    if horizon > st["days"]:
        X.apply(st, {"to_days": horizon, "at_day": st["day"], "traders": X.extra_traders(st, 1, horizon)})
    eng = FastEngine(st, collect_events=False)
    while eng.state["day"] < horizon:
        opened = eng.open_day()
        eng.resolve_day({s: {} for s in opened["today"]["awake"]})
    fin = eng.state
    seats = fin["seats"]
    blds = fin["buildings"].values()
    return {
        "score": E.score(fin),
        "score_per_agent": E.score(fin) / max(1, len(seats)),
        "castle_level": (fin.get("castle") or {}).get("level", 0),
        "church": int(any(m["kind"] == "church" for m in (fin.get("monuments") or {}).get("built") or [])),
        "debt_seats": sum(1 for s in seats if fin["seat"][s].get("debt", 0) > 0),
        "buildings": len(fin["buildings"]),
        "guild_halls": sum(1 for b in blds if b["type"] == "guild hall"),
        "l4_houses": sum(1 for b in blds if b["type"] == "house" and b["level"] == 4),
    }


def _classify_reply_tags(reply: dict | None) -> tuple[bool, list[str], str]:
    """Extract compact behavioral gene tags from a decoded reply."""
    if not isinstance(reply, dict):
        return False, ["failed"], ""
    tags: list[str] = []
    actions = reply.get("actions") or []
    if actions:
        tags.append(f"act({len(actions)})")
    if reply.get("send"):
        tags.append(f"DM({len(reply['send'])})")
    if reply.get("post"):
        post_val = reply["post"]
        tags.append(f"board({len(post_val)}c)" if isinstance(post_val, str) else f"board({len(post_val)})")

    settings = reply.get("settings") or {}
    mach = settings.get("machine") or {}
    pols = mach.get("policies") or {}
    p_set = pols.get("set") or []
    p_rem = pols.get("remove") or []
    if p_set:
        n_imp = sum(1 for p in p_set if isinstance(p, dict) and p.get("import"))
        n_def = len(p_set) - n_imp
        if n_def:
            tags.append(f"pol_set({n_def})")
        if n_imp:
            tags.append(f"LIB_IMPORT({n_imp})")
    if p_rem:
        tags.append(f"pol_rem({len(p_rem)})")
    pub = mach.get("publish") or {}
    if pub.get("set"):
        tags.append(f"LIB_PUBLISH({len(pub['set'])})")
    sigs = mach.get("signals") or {}
    if sigs.get("set"):
        tags.append(f"sig({len(sigs['set'])})")
    if "wake_policy" in settings:
        tags.append("wp_off" if settings["wake_policy"] is None else "wp_set")

    # Semantic AST motif tags inside policy payloads
    raw_pol = json.dumps(p_set) if p_set else ""
    if "guild hall" in raw_pol:
        tags.append("GH")
    if "castle" in raw_pol:
        tags.append("castle")
    if "church" in raw_pol:
        tags.append("church")
    if "first_seat" in raw_pol:
        tags.append("first_seat")
    if "best_trader" in raw_pol:
        tags.append("trader")
    if "for" in raw_pol:
        tags.append("loop")

    is_active = bool(actions or reply.get("send") or reply.get("post") or settings)
    if not is_active:
        tags.append("sleep")
    note = str(reply.get("note") or "").strip().replace("\n", " ")[:140]
    return is_active, tags, note


def knockout_wake(
    base: dict,
    *,
    day: int,
    seat: str,
    horizon: int,
    run_epistatic: bool = True,
) -> tuple[int, int | None]:
    """Delete `(day, seat)` reply -> `{}` (no-op) and measure both projected `V_H` and full-trajectory actual score."""
    eng = FastEngine(_clone(base["states"][day - 1]), collect_events=False)
    rec = base["day_records"][day]
    opened = eng.open_day()
    for s, showns in rec["shown"].items():
        if showns and s in opened["today"]["awake"]:
            eng.mark_shown(s, day, showns[-1])

    ko_replies = dict(rec["replies"])
    ko_replies[seat] = {}  # CRISPR knockout: seat stays passive/no-op on this wake
    ko_failed = [s for s in rec["failed"] if s != seat]
    ko_lookups = {k: v for k, v in rec["lookups"].items() if k != seat} or None
    st_day, _ = eng.resolve_day(ko_replies, failed=ko_failed, lookups=ko_lookups)
    if day in base["seams"]:
        X.apply(st_day, base["seams"][day])
        eng = FastEngine(st_day, collect_events=False)

    # 1. Immediate machine-only projection from end of knocked-out `day` to `horizon`
    proj_ko = project_machine_only(eng.state, horizon)["score"]

    # 2. Full-trajectory epistatic continuation aligned by per-seat wake queue
    #    (eliminates calendar day-shift artifact if knocking out `day` shifts Castle/signal wakes by +/-1 day!)
    actual_ko = None
    if run_epistatic:
        seat_queues: dict[str, list[tuple[int, dict, bool, dict | None]]] = defaultdict(list)
        for d2 in range(day + 1, base["head_day"] + 1):
            rec2 = base["day_records"][d2]
            for s in rec2["awake"]:
                seat_queues[s].append((
                    d2,
                    rec2["replies"].get(s),
                    s in rec2["failed"],
                    rec2["lookups"].get(s),
                ))
        seat_ptr: dict[str, int] = {s: 0 for s in base["seats"]}
        eng_ep = FastEngine(_clone(eng.state), collect_events=False)
        for d2 in range(day + 1, base["head_day"] + 1):
            op2 = eng_ep.open_day()
            aw2 = list(op2["today"]["awake"])
            rep2 = {}
            fl2 = []
            lu2 = {}
            for s in aw2:
                q = seat_queues[s]
                ptr = seat_ptr[s]
                if ptr < len(q):
                    _, rep_s, fail_s, lu_s = q[ptr]
                    seat_ptr[s] = ptr + 1
                    rep2[s] = rep_s if rep_s is not None else {}
                    if fail_s:
                        fl2.append(s)
                    if lu_s:
                        lu2[s] = lu_s
                else:
                    rep2[s] = {}
            st2, _ = eng_ep.resolve_day(rep2, failed=fl2, lookups=lu2 or None)
            if d2 in base["seams"]:
                X.apply(st2, base["seams"][d2])
                eng_ep = FastEngine(st2, collect_events=False)
        actual_ko = E.score(eng_ep.state)

    return proj_ko, actual_ko


def isolate_motif_segments(
    heartbeat: list[dict],
    wake_knockouts: list[dict],
    *,
    min_exon_dv: float,
    max_gap_days: int = 2,
) -> list[dict]:
    """Merge high-return coding exons within `max_gap_days` into contiguous gene segments with clean start/stop edges."""
    exons = [w for w in wake_knockouts if max(w["dV_proj"], w["dV_actual"] or 0) >= min_exon_dv]
    if not exons:
        return []
    exons.sort(key=lambda w: (w["day"], w["seat"]))

    hb_by_day = {h["day"]: h for h in heartbeat}
    groups: list[list[dict]] = []
    for ex in exons:
        if not groups or ex["day"] - groups[-1][-1]["day"] > max_gap_days:
            groups.append([ex])
        else:
            groups[-1].append(ex)

    segments: list[dict] = []
    for g in groups:
        d0, d1 = g[0]["day"], g[-1]["day"]
        pre = hb_by_day.get(d0 - 1, hb_by_day[0])
        post = hb_by_day.get(d1, hb_by_day[heartbeat[-1]["day"]])
        all_tags = sorted({t for w in g for t in w["tags"] if t != "sleep"})
        segments.append({
            "start_day": d0,
            "end_day": d1,
            "exon_count": len(g),
            "seats": sorted({w["seat"] for w in g}),
            "pre_edge_V": pre["score"],
            "post_edge_V": post["score"],
            "segment_V_lift": post["score"] - pre["score"],
            "pre_castle": pre["castle_level"],
            "post_castle": post["castle_level"],
            "pre_debt": pre["debt_seats"],
            "post_debt": post["debt_seats"],
            "sum_dV_proj": sum(w["dV_proj"] for w in g),
            "sum_dV_actual": sum((w["dV_actual"] or 0) for w in g),
            "tags": all_tags,
            "wakes": [
                {
                    "day": w["day"],
                    "seat": w["seat"],
                    "dV_proj": w["dV_proj"],
                    "dV_actual": w["dV_actual"],
                    "tags": w["tags"],
                    "note": w["note"],
                }
                for w in g
            ],
        })
    segments.sort(key=lambda s: max(s["segment_V_lift"], s["sum_dV_actual"]), reverse=True)
    return segments


def _percentile(sorted_vals: list[float], q: float) -> float | None:
    """Linear-interpolated percentile `q` in `[0, 100]` over a pre-sorted list."""
    if not sorted_vals:
        return None
    if len(sorted_vals) == 1:
        return float(sorted_vals[0])
    pos = (q / 100.0) * (len(sorted_vals) - 1)
    lo = int(pos)
    hi = min(lo + 1, len(sorted_vals) - 1)
    frac = pos - lo
    return float(sorted_vals[lo] + frac * (sorted_vals[hi] - sorted_vals[lo]))


def _classify_relative_knockouts(
    wake_knockouts: list[dict],
    replay_score: int,
    *,
    exon_rel: float = 0.03,
    del_rel: float = -0.015,
    silent_rel: float = 0.005,
) -> tuple[dict, float]:
    """Classify knockouts using purely scale-invariant relative `|dV_proj| / V` thresholds.

    Uses a `<= 1` coin dust floor ONLY for `V <= 0` protection (never an `N`-scaled floor).
    Returns `(classification_dict, exon_thresh_coins)` and annotates each wake dict in place
    with `dV_proj_rel_pct` and `category`.
    """
    v_ref = replay_score if replay_score > 0 else 0
    if v_ref > 0:
        exon_thresh = max(1.0, exon_rel * v_ref)
        del_thresh = -max(1.0, abs(del_rel) * v_ref)
        silent_band = max(1.0, silent_rel * v_ref)
    else:
        exon_thresh = 2.0
        del_thresh = -2.0
        silent_band = 1.0

    n_exons = 0
    n_del = 0
    n_silent = 0
    n_mod = 0

    abs_rel_pcts: list[float] = []
    signed_rel_pcts: list[float] = []
    c_lt_0_1 = 0
    c_0_1_to_1 = 0
    c_1_to_5 = 0
    c_ge_5 = 0
    c_gt_0_5 = 0

    for w in wake_knockouts:
        dv = w["dV_proj"]
        if v_ref > 0:
            rel = dv / v_ref
            rel_pct = 100.0 * rel
            abs_rel = abs(rel)
            abs_pct = abs(rel_pct)
        else:
            rel_pct = 0.0 if abs(dv) <= 1 else (100.0 if dv > 0 else -100.0)
            abs_rel = 0.0 if abs(dv) <= 1 else 1.0
            abs_pct = abs(rel_pct)

        if dv >= exon_thresh:
            cat = "exon"
            n_exons += 1
        elif dv <= del_thresh:
            cat = "deleterious"
            n_del += 1
        elif abs(dv) <= silent_band:
            cat = "silent"
            n_silent += 1
        else:
            cat = "moderate_other"
            n_mod += 1

        w["dV_proj_rel_pct"] = round(rel_pct, 4)
        w["category"] = cat

        abs_rel_pcts.append(abs_pct)
        signed_rel_pcts.append(rel_pct)
        if abs_rel < 0.001:
            c_lt_0_1 += 1
        elif abs_rel < 0.01:
            c_0_1_to_1 += 1
        elif abs_rel < 0.05:
            c_1_to_5 += 1
        else:
            c_ge_5 += 1
        if abs_rel > silent_rel and (v_ref > 0 or abs(dv) > 1):
            c_gt_0_5 += 1

    abs_sorted = sorted(abs_rel_pcts)
    k = len(wake_knockouts)
    pct_of = (lambda c: round(100.0 * c / k, 2)) if k > 0 else (lambda c: 0.0)

    rel_summary = {
        "reference_score": v_ref,
        "median_abs_pct": round(_percentile(abs_sorted, 50.0), 4) if k else None,
        "p25_abs_pct": round(_percentile(abs_sorted, 25.0), 4) if k else None,
        "p75_abs_pct": round(_percentile(abs_sorted, 75.0), 4) if k else None,
        "p90_abs_pct": round(_percentile(abs_sorted, 90.0), 4) if k else None,
        "max_pos_pct": round(max(signed_rel_pcts), 4) if k else None,
        "min_neg_pct": round(min(signed_rel_pcts), 4) if k else None,
        "pct_lt_0_1": pct_of(c_lt_0_1),
        "pct_ge_0_1": pct_of(k - c_lt_0_1),
        "pct_0_1_to_1": pct_of(c_0_1_to_1),
        "pct_gt_0_5": pct_of(c_gt_0_5),
        "pct_1_to_5": pct_of(c_1_to_5),
        "pct_ge_5": pct_of(c_ge_5),
        "counts": {
            "lt_0_1": c_lt_0_1,
            "0_1_to_1": c_0_1_to_1,
            "gt_0_5": c_gt_0_5,
            "1_to_5": c_1_to_5,
            "ge_5": c_ge_5,
        },
    }

    cls = {
        "threshold_mode": "scale_invariant_relative",
        "exon_rel_pct": round(100.0 * exon_rel, 3),
        "deleterious_rel_pct": round(100.0 * del_rel, 3),
        "silent_rel_pct": round(100.0 * silent_rel, 3),
        "exon_threshold": round(exon_thresh, 2),
        "deleterious_threshold": round(del_thresh, 2),
        "silent_threshold": round(silent_band, 2),
        "exons": n_exons,
        "silent": n_silent,
        "deleterious": n_del,
        "moderate_other": n_mod,
        "relative_percentiles": rel_summary,
    }
    return cls, exon_thresh


def analyze_run(
    run_dir: Path,
    *,
    horizon: int = 100,
    run_epistatic: bool = True,
    max_knockouts: int | None = None,
) -> dict:
    t0 = time.perf_counter()
    db_path = run_dir / "run.sqlite"
    base = replay_baseline(db_path)
    n_seats = len(base["seats"])

    # 1. Heartbeat projection curve V_H(t) for day 0..head_day
    heartbeat: list[dict] = []
    prev_v = None
    for d in range(0, base["head_day"] + 1):
        # Optimization: on days with zero wakes, projected V_H(d) equals V_H(d-1) identically!
        if d > 0 and not base["day_records"][d]["awake"] and d not in base["seams"]:
            proj = dict(heartbeat[-1])
            proj["day"] = d
            proj["dV_day"] = 0
            proj["awake_count"] = 0
            heartbeat.append(proj)
            continue
        proj = project_machine_only(base["states"][d], horizon)
        v = proj["score"]
        proj["day"] = d
        proj["dV_day"] = 0 if prev_v is None else (v - prev_v)
        proj["awake_count"] = 0 if d == 0 else len(base["day_records"][d]["awake"])
        heartbeat.append(proj)
        prev_v = v

    hb_by_day = {h["day"]: h for h in heartbeat}

    # 2. Single-wake counterfactual knockout screen on all active wakes
    active_wakes: list[tuple[int, str, list[str], str, int]] = []
    total_wakes = 0
    for d in range(1, base["head_day"] + 1):
        rec = base["day_records"][d]
        for s in rec["awake"]:
            total_wakes += 1
            rep = rec["replies"].get(s)
            is_act, tags, note = _classify_reply_tags(rep)
            if is_act:
                active_wakes.append((d, s, tags, note, rec["tokens"].get(s, 0)))

    if max_knockouts is not None and len(active_wakes) > max_knockouts:
        # Prioritize wakes on days with largest |dV_day| + Day 1
        active_wakes.sort(key=lambda x: (0 if x[0] == 1 else 1, -abs(hb_by_day[x[0]]["dV_day"])))
        active_wakes = sorted(active_wakes[:max_knockouts], key=lambda x: (x[0], x[1]))

    wake_knockouts: list[dict] = []
    for d, s, tags, note, toks in active_wakes:
        proj_ko, actual_ko = knockout_wake(base, day=d, seat=s, horizon=horizon, run_epistatic=run_epistatic)
        dv_proj = hb_by_day[d]["score"] - proj_ko
        dv_act = (base["replay_score"] - actual_ko) if actual_ko is not None else None
        dv_per_1k = (dv_proj / (toks / 1000.0)) if toks > 0 else None
        wake_knockouts.append({
            "day": d,
            "seat": s,
            "tokens": toks,
            "dV_proj": dv_proj,
            "dV_actual": dv_act,
            "dV_proj_per_agent": round(dv_proj / max(1, n_seats), 1),
            "dV_actual_per_agent": round(dv_act / max(1, n_seats), 1) if dv_act is not None else None,
            "dV_per_1k_tok": round(dv_per_1k, 1) if dv_per_1k is not None else None,
            "tags": tags,
            "note": note,
        })

    # Purely scale-invariant relative `|dV_proj| / V` classification (no `N`-scaled absolute floor)
    classification, exon_thresh = _classify_relative_knockouts(
        wake_knockouts, base["replay_score"]
    )

    # Identify stall days where awake agents failed to lift V_H
    stall_days = [
        {"day": h["day"], "V": h["score"], "dV_day": h["dV_day"], "awake": h["awake_count"], "debt": h["debt_seats"]}
        for h in heartbeat
        if h["day"] >= 2 and h["awake_count"] > 0 and h["dV_day"] <= 0
    ]

    segments = isolate_motif_segments(heartbeat, wake_knockouts, min_exon_dv=exon_thresh)
    wall_s = round(time.perf_counter() - t0, 2)

    return {
        "run": run_dir.name,
        "N": n_seats,
        "seed": str(base["config"].get("seed", "")),
        "days": base["head_day"],
        "horizon": horizon,
        "actual_score": base["head_score"],
        "actual_score_per_agent": round(base["head_score"] / max(1, n_seats), 1),
        "bit_exact_replay": base["bit_exact"],
        "total_wakes": total_wakes,
        "active_wakes": len(active_wakes),
        "knockouts_run": len(wake_knockouts),
        "classification": classification,
        "heartbeat": heartbeat,
        "stall_days": stall_days,
        "wake_knockouts": wake_knockouts,
        "motif_segments": segments,
        "wall_sec": wall_s,
    }


def print_report(rep: dict, top_k: int = 8) -> None:
    n = rep["N"]
    cls = rep["classification"]
    print(f"\n{'=' * 96}")
    print(
        f"GENOMIC SCAN: {rep['run']} (N={n}, seed={rep['seed']}, score={rep['actual_score']:,} "
        f"[{rep['actual_score_per_agent']:,.1f}/ag], bit_exact={rep['bit_exact_replay']}, wall={rep['wall_sec']}s)"
    )
    print(
        f"  Wakes: total={rep['total_wakes']} active={rep['active_wakes']} (knocked out={rep['knockouts_run']}) | "
        f"EXONS(>={cls.get('exon_rel_pct', 3.0)}%V)={cls['exons']}  "
        f"SILENT(<={cls.get('silent_rel_pct', 0.5)}%V)={cls['silent']}  "
        f"DELETERIOUS(<={cls.get('deleterious_rel_pct', -1.5)}%V)={cls['deleterious']}  "
        f"MODERATE={cls['moderate_other']}  stall_days={len(rep['stall_days'])}"
    )
    rp = cls.get("relative_percentiles") or {}
    if rp.get("median_abs_pct") is not None:
        print(
            f"  Relative |dV_proj|/V: median={rp['median_abs_pct']:.3f}%  p90={rp['p90_abs_pct']:.3f}% | "
            f">0.5%V={rp['pct_gt_0_5']:.1f}%  1-5%V={rp['pct_1_to_5']:.1f}%  >=5%V={rp['pct_ge_5']:.1f}%  "
            f"(>=0.1%V={rp['pct_ge_0_1']:.1f}%)"
        )

    # Key heartbeat inflection days
    hb_moves = [h for h in rep["heartbeat"] if h["day"] >= 1 and abs(h["dV_day"]) > 0]
    hb_moves.sort(key=lambda h: abs(h["dV_day"]), reverse=True)
    print(f"\n  [Projected V_{rep['horizon']}(t) Largest Daily Inflections]")
    for h in sorted(hb_moves[:10], key=lambda x: x["day"]):
        sign = "+" if h["dV_day"] >= 0 else ""
        print(
            f"    Day {h['day']:3d} (awake={h['awake_count']:2d}): V_{rep['horizon']}={h['score']:>10,} "
            f"({sign}{h['dV_day']:>9,}) | CL={h['castle_level']} Ch={h['church']} "
            f"Debt={h['debt_seats']}/{n} GH={h['guild_halls']} L4H={h['l4_houses']}"
        )

    # Top coding exons ranked by pure counterfactual immediate lift `dV_proj`
    wk_pos = sorted(rep["wake_knockouts"], key=lambda w: w["dV_proj"], reverse=True)
    print(f"\n  [Top {min(top_k, len(wk_pos))} High-Return Exons (Single-Wake Knockouts)]")
    for w in wk_pos[:top_k]:
        act_s = f"{w['dV_actual']:+10,}" if w["dV_actual"] is not None else "       n/a"
        tags = ",".join(w["tags"][:7])
        print(
            f"    D{w['day']:02d} {w['seat']:<8s} | dV_proj={w['dV_proj']:+10,} | dV_act={act_s} | "
            f"[{tags}] {w['note'][:70]}"
        )

    # Worst deleterious mutations
    wk_neg = [w for w in rep["wake_knockouts"] if min(w["dV_proj"], w["dV_actual"] or 0) < 0]
    wk_neg.sort(key=lambda w: min(w["dV_proj"], w["dV_actual"] or 0))
    if wk_neg:
        print(f"\n  [Top {min(5, len(wk_neg))} Deleterious Mutations (Deleting This Wake INCREASES Team Wealth!)]")
        for w in wk_neg[:5]:
            act_s = f"{w['dV_actual']:+10,}" if w["dV_actual"] is not None else "       n/a"
            tags = ",".join(w["tags"][:7])
            print(
                f"    D{w['day']:02d} {w['seat']:<8s} | dV_proj={w['dV_proj']:+10,} | dV_act={act_s} | "
                f"[{tags}] {w['note'][:70]}"
            )

    # Isolated motif segments
    if rep["motif_segments"]:
        print(f"\n  [Isolated High-Return Gene Segments (Motif Edges)]")
        for seg in rep["motif_segments"][:5]:
            print(
                f"    Days {seg['start_day']:02d}..{seg['end_day']:02d} ({seg['exon_count']} exons, seats={len(seg['seats'])}): "
                f"V {seg['pre_edge_V']:,} -> {seg['post_edge_V']:,} ({seg['segment_V_lift']:+,}) | "
                f"CL {seg['pre_castle']}->{seg['post_castle']} Debt {seg['pre_debt']}->{seg['post_debt']} | "
                f"tags={','.join(seg['tags'][:8])}"
            )


def main() -> None:
    ap = argparse.ArgumentParser(description="OpenEridu Counterfactual Projection & Knockout Genomics Microscope")
    ap.add_argument("runs", nargs="+", type=Path, help="One or more ERiDU run directories containing run.sqlite")
    ap.add_argument("--horizon", type=int, default=100, help="Projection horizon day (default 100)")
    ap.add_argument("--no-epistatic", action="store_true", help="Skip full-trajectory continuation knockout (faster)")
    ap.add_argument("--max-knockouts", type=int, default=None, help="Cap knockouts per run (prioritizes high-inflection days)")
    ap.add_argument("--top-k", type=int, default=8)
    ap.add_argument("--json-out", type=Path, default=None, help="Optional JSON output path")
    args = ap.parse_args()

    reports = []
    for rd in args.runs:
        rep = analyze_run(
            rd,
            horizon=args.horizon,
            run_epistatic=not args.no_epistatic,
            max_knockouts=args.max_knockouts,
        )
        reports.append(rep)
        print_report(rep, top_k=args.top_k)

    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(reports, indent=2), encoding="utf-8")
        print(f"\nSaved genomic report -> {args.json_out}")


if __name__ == "__main__":
    main()
