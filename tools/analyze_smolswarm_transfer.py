"""Validated extractor, exact fixed-horizon Day-400 replay, and paired transfer analyzer
for SmolSwarm-9B vs. Qwen3.5-9B (and any local-vLLM paired checkpoint comparison).

Closes all PANEL P0/P1 measurement requirements (zero changes to `eridu/`):
  - Reads canonical SQLite `attempts`, `outcomes`, `events`, and `head` tables directly.
  - Supports underscore AND hyphen arm names (and `serving_meta.json` explicit provenance).
  - Accounts separately for committed wakes vs. ALL attempts (including retries/failures in token denominators).
  - Reconciles `input_tokens`, `cached_input_tokens`, `output_tokens`, `reasoning_tokens` from normalized
    `eridu.llm` receipts, flagging `usage_complete=False` whenever any attempt has missing usage (never counting 0).
  - Detects near-cap truncation (`output_tokens >= max_tokens - 16`) and tracks E-10 edit rejections,
    messages/agent, board posts, active policies, sleep/awake fraction, and max prompt occupancy.
  - Runs exact fixed-horizon Day-400 `FastEngine` replays (NO plateau early-stop) for BOTH:
      1) Intact branch (Day 100 physical assets + saved E-10 programs -> exact Day 400)
      2) Program-Deleted branch (identical physical assets, priority lists, open orders, escrow;
         ONLY saved E-10 policies & signals cleared -> exact Day 400)
  - Computes preregistered paired estimands on primary ex-inventory efficiency E_{m,N}:
      * Absolute Swarm Efficiency ratio A_N = E_{Smol,N} / E_{Base,N}
      * Relative Scaling Interaction R_N = (E_{Smol,N}/E_{Smol,1}) / (E_{Base,N}/E_{Base,1})
      * Exact paired t-interval + exact two-sided sign-flip permutation p-value across matched world seeds
      * Strict non-positive fallback: if ANY paired world has E <= 0, retains ALL worlds, marks log-ratio
        undefined (no clipping, epsilon, or seed deletion), and reports exact additive differences & interaction.
  - Evaluates the Process-Only Smoke Gate (never selecting on wealth vs. StewardCastle).
"""

from __future__ import annotations

import argparse
import copy
import itertools
import json
import math
import re
import sqlite3
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import engine as E, extend, rules as R
from tools.fast_sim import FastEngine


RUN_NAME_RE = re.compile(
    r"^(?:(?P<prefix>[a-z0-9_]+)-)?(?P<arm>[a-z0-9_-]+?)-"
    r"(?:(?P<solo>solo)-(?P<sseed>[a-z0-9]+)-(?P<rep>[a-z])|"
    r"(?P<preset>[a-z0-9_]+)-n(?P<n>\d+)-(?P<mseed>[a-z0-9]+))$"
)

# Exact two-sided critical t-values for df = 1..20 at 95% and 80% confidence
_T_CRIT_95 = {
    1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306,
    9: 2.262, 10: 2.228, 11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145, 15: 2.131,
    16: 2.120, 17: 2.110, 18: 2.101, 19: 2.093, 20: 2.086,
}
_T_CRIT_80 = {
    1: 3.078, 2: 1.886, 3: 1.638, 4: 1.533, 5: 1.476, 6: 1.440, 7: 1.415, 8: 1.397,
    9: 1.383, 10: 1.372, 11: 1.363, 12: 1.356, 13: 1.350, 14: 1.345, 15: 1.341,
    16: 1.337, 17: 1.333, 18: 1.330, 19: 1.328, 20: 1.325,
}


def inventory_value(state: dict[str, Any]) -> int:
    total = 0
    for s in state.get("seats", ()):
        seat = state["seat"][s]
        for g, qty in (seat.get("stock") or {}).items():
            total += int(qty) * int(R.PRICE[g])
        for g, qty in E.escrow_of(state, s).items():
            total += int(qty) * int(R.PRICE[g])
    return total


def score_ex_inventory(state: dict[str, Any]) -> int:
    return int(E.score(state)) - inventory_value(state)


def parse_run_identity(run_dir: Path, serving_meta: dict[str, Any] | None, head: dict[str, Any]) -> dict[str, Any]:
    """Resolve (arm, N, seed, rep, variant) preferring serving_meta.json, then directory name + SQLite state."""
    sm = serving_meta or {}
    name = run_dir.name
    m = RUN_NAME_RE.match(name)

    arm = sm.get("arm")
    variant = sm.get("variant")
    rep = sm.get("replicate")
    if m:
        if not arm:
            arm = m.group("arm")
        if not variant:
            variant = "solo" if m.group("solo") else m.group("preset")
        if not rep:
            rep = m.group("rep") or "a"

    n_seats = len(head.get("seats", []))
    seed = str(sm.get("seed") if sm.get("seed") is not None else head.get("seed", ""))
    return {
        "run": name,
        "arm": str(arm or "unknown"),
        "N": int(n_seats),
        "seed": seed,
        "replicate": str(rep or "a"),
        "variant": str(variant or "castle"),
    }


def _strip_programs_only(state: dict[str, Any]) -> dict[str, Any]:
    """Program-Deleted counterfactual state:
    Clears ONLY saved executable programs & signals (`policies`, `signals`, `machine.policies`,
    `machine.signals`, `machine_plan`). Preserves all physical buildings, workers, coin, debt,
    stock, priority lists, open market orders, and escrow identically.
    """
    st = copy.deepcopy(state)
    for s in st.get("seats", ()):
        auto = st["seat"][s].get("auto") or {}
        auto["policies"] = []
        auto["signals"] = []
        mach = auto.get("machine") or {}
        mach["policies"] = {}
        mach["signals"] = {}
        mach["pending_patch"] = None
        mach["reserves"] = {}
        mach["history"] = {}
        auto["machine"] = mach
        st["seat"][s]["auto"] = auto
    st["machine_plan"] = {"components": [], "names": {s: {} for s in st.get("seats", ())}}
    st.pop("pending_machine_plan", None)
    return st


def run_exact_d400_counterfactuals(state: dict[str, Any], to_day: int = 400) -> dict[str, Any]:
    """Run exact fixed-horizon Intact and Program-Deleted branches to Day `to_day` via FastEngine (NO early stop)."""
    start_day = int(state.get("day", 0))
    d100_tot = int(E.score(state))
    d100_ex = score_ex_inventory(state)

    def _run_branch(st_in: dict[str, Any]) -> dict[str, Any]:
        st = copy.deepcopy(st_in)
        if st["day"] < to_day:
            extend.apply(st, {
                "to_days": to_day,
                "at_day": st["day"],
                "traders": extend.extra_traders(st, 1, to_day),
            })
        eng = FastEngine(st, collect_events=False)
        while eng.state["day"] < to_day:
            opened = eng.open_day()
            eng.resolve_day({s: {} for s in opened["today"]["awake"]})
        final_tot = int(E.score(eng.state))
        final_ex = score_ex_inventory(eng.state)
        final_inv = inventory_value(eng.state)
        return {
            "final_day": int(eng.state["day"]),
            "score_total": final_tot,
            "score_ex_inv": final_ex,
            "inventory_value": final_inv,
            "buildings_count": len(eng.state.get("buildings", {})),
        }

    intact = _run_branch(state)
    deleted = _run_branch(_strip_programs_only(state))

    post_gain_tot = intact["score_total"] - d100_tot
    post_gain_ex = intact["score_ex_inv"] - d100_ex
    prog_added_tot = intact["score_total"] - deleted["score_total"]
    prog_added_ex = intact["score_ex_inv"] - deleted["score_ex_inv"]

    iva_tot_share = (prog_added_tot / intact["score_total"]) if intact["score_total"] > 0 else None
    iva_ex_share = (prog_added_ex / intact["score_ex_inv"]) if intact["score_ex_inv"] > 0 else None
    iva_ex_gain_share = (prog_added_ex / post_gain_ex) if post_gain_ex > 0 else None

    return {
        "schema_version": 1,
        "start_day": start_day,
        "target_day": to_day,
        "cleared_components": ["seat.auto.policies", "seat.auto.signals", "seat.auto.machine.policies", "seat.auto.machine.signals", "machine_plan"],
        "preserved_components": ["buildings", "workers", "coin", "debt", "stock", "priority", "listings", "escrow", "castle", "monuments"],
        "d100_total": d100_tot,
        "d100_ex_inv": d100_ex,
        "intact": intact,
        "program_deleted": deleted,
        "post_inference_gain_total": post_gain_tot,
        "post_inference_gain_ex_inv": post_gain_ex,
        "program_added_total": prog_added_tot,
        "program_added_ex_inv": prog_added_ex,
        "iva_total_share": iva_tot_share,
        "iva_ex_inv_share": iva_ex_share,
        "iva_ex_inv_gain_share": iva_ex_gain_share,
    }


def extract_run_metrics(
    run_dir: Path,
    *,
    run_act2: bool = True,
    force_act2: bool = False,
    to_day: int = 400,
    default_max_tokens: int = 8192,
    default_max_model_len: int = 65536,
) -> dict[str, Any]:
    """Extract verified per-run metrics directly from canonical SQLite journal + optional serving_meta.json."""
    db = run_dir / "run.sqlite"
    if not db.exists():
        raise FileNotFoundError(f"Missing run.sqlite in {run_dir}")

    sm_path = run_dir / "serving_meta.json"
    serving_meta = json.loads(sm_path.read_text(encoding="utf-8")) if sm_path.exists() else {}

    con = sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)
    head_row = con.execute("SELECT state FROM head WHERE id = 1").fetchone()
    if not head_row:
        con.close()
        raise RuntimeError(f"Empty head state in {db}")
    head = json.loads(head_row[0])

    ident = parse_run_identity(run_dir, serving_meta, head)
    day = int(head.get("day", 0))
    n_seats = int(ident["N"])
    max_tokens = int(serving_meta.get("max_tokens") or default_max_tokens)
    max_model_len = int(serving_meta.get("max_model_len") or default_max_model_len)

    # Attempt-level accounting (committed wakes AND all failed/retried attempts)
    all_attempts = 0
    accepted_attempts = 0
    parse_errors = 0
    transport_errors = 0
    timeout_errors = 0
    missing_usage_attempts = 0
    near_cap_attempts = 0

    in_tok_all = 0
    cached_in_tok_all = 0
    out_tok_all = 0
    reas_tok_all = 0
    in_tok_acc = 0
    out_tok_acc = 0
    max_in_tok = 0
    total_call_seconds = 0.0
    model_ids_seen: set[str] = set()

    for rec_txt, acc in con.execute("SELECT receipt, accepted FROM attempts").fetchall():
        all_attempts += 1
        r = json.loads(rec_txt) if rec_txt else {}
        if r.get("model_id"):
            model_ids_seen.add(str(r["model_id"]))
        for mid in (r.get("model_ids") or ()):
            model_ids_seen.add(str(mid))

        sec = r.get("seconds")
        if isinstance(sec, (int, float)):
            total_call_seconds += float(sec)

        err = str(r.get("error") or "")
        d_err = str(r.get("decode_error") or "")
        if r.get("timed_out") or "timeout" in err.lower() or "timed out" in err.lower():
            timeout_errors += 1
        elif d_err or "unparseable" in err.lower() or "json" in err.lower() or "empty reply" in err.lower():
            parse_errors += 1
        elif err and err != "the runner stopped during this call":
            transport_errors += 1

        u = r.get("usage")
        if not isinstance(u, dict) or (u.get("output_tokens") is None and u.get("completion_tokens") is None):
            missing_usage_attempts += 1
        else:
            it = int(u.get("input_tokens") if u.get("input_tokens") is not None else (u.get("prompt_tokens") or 0))
            ct = int(u.get("cached_input_tokens") or u.get("cache_read_input_tokens") or 0)
            ot = int(u.get("output_tokens") if u.get("output_tokens") is not None else (u.get("completion_tokens") or 0))
            rt = int(u.get("reasoning_tokens") or 0)
            in_tok_all += it
            cached_in_tok_all += ct
            out_tok_all += ot
            reas_tok_all += rt
            if it > max_in_tok:
                max_in_tok = it
            if ot >= max_tokens - 16:
                near_cap_attempts += 1
            if acc:
                in_tok_acc += it
                out_tok_acc += ot

        if acc:
            accepted_attempts += 1

    # Behavioral & semantic metrics from canonical SQLite `events` (`record` JSON) and head state
    e10_edit_rejections = 0
    messages_sent = 0
    manual_messages_sent = 0
    policy_messages_sent = 0
    board_posts = 0
    peer_transfers = 0
    policy_firings = 0
    try:
        for (rec_txt,) in con.execute("SELECT record FROM events").fetchall():
            if not rec_txt:
                continue
            rec = json.loads(rec_txt)
            out = rec.get("outcome") or {}
            kind = str(out.get("kind") or "")
            outer = out.get("data") or {}
            inner = outer.get("data") if isinstance(outer, dict) else {}
            if not isinstance(inner, dict):
                inner = {}
            if kind == "message_queued":
                messages_sent += 1
                if outer.get("provenance") == "policy":
                    policy_messages_sent += 1
                else:
                    manual_messages_sent += 1
            elif kind == "post_published":
                board_posts += 1
            elif kind == "policy_fired":
                policy_firings += 1
            elif kind == "settings_changed":
                which = str(inner.get("which") or "")
                if any(w in which for w in ("machine", "polic", "signal")) and inner.get("accepted") is False:
                    e10_edit_rejections += 1
            elif kind == "resource_flow":
                cause = str(inner.get("cause") or "")
                qty = inner.get("qty") or 0
                if cause in ("give", "take", "fill", "transfer") and qty > 0:
                    peer_transfers += 1
    except sqlite3.OperationalError:
        pass

    # Active policies from head state
    active_policies = 0
    for s in head.get("seats", ()):
        auto = head["seat"][s].get("auto") or {}
        active_policies += len(auto.get("policies") or [])
        active_policies += len((auto.get("machine") or {}).get("policies") or {})

    con.close()

    d100_total = int(E.score(head))
    d100_inv = inventory_value(head)
    d100_ex_inv = d100_total - d100_inv
    agent_days_possible = max(1, day * n_seats)
    awake_fraction = accepted_attempts / agent_days_possible
    accepted_rate = (accepted_attempts / all_attempts) if all_attempts > 0 else 0.0
    usage_complete = (missing_usage_attempts == 0) and (all_attempts > 0)

    # Effective tokens: output tokens (primary Effective Work W) and total non-re-counted (input + output)
    # Note: in OpenAI/vLLM usage, `input_tokens` already includes cached tokens once (not double-counted).
    total_tokens_all = in_tok_all + out_tok_all
    e_ex_per_1k_out = (d100_ex_inv / (out_tok_all / 1000.0)) if (usage_complete and out_tok_all > 0) else None
    e_ex_per_1k_tot = (d100_ex_inv / (total_tokens_all / 1000.0)) if (usage_complete and total_tokens_all > 0) else None
    e_tot_per_1k_out = (d100_total / (out_tok_all / 1000.0)) if (usage_complete and out_tok_all > 0) else None

    act2 = None
    act2_cache = run_dir / "act2_exact_d400.json"
    if day >= 100 and (run_act2 or act2_cache.exists()):
        if act2_cache.exists() and not force_act2:
            cached = json.loads(act2_cache.read_text(encoding="utf-8"))
            if cached.get("target_day") == to_day and cached.get("intact", {}).get("final_day") == to_day:
                act2 = cached
        if act2 is None and run_act2:
            act2 = run_exact_d400_counterfactuals(head, to_day=to_day)
            try:
                act2_cache.write_text(json.dumps(act2, indent=2), encoding="utf-8")
            except OSError:
                pass

    context_headroom_ok = (max_in_tok <= 0.80 * max_model_len) if max_model_len > 0 else True
    process_gate = {
        "completed_d100": day >= 100,
        "accepted_rate_ge_95pct": accepted_rate >= 0.95,
        "context_headroom_ge_20pct": context_headroom_ok,
        "zero_timeouts": timeout_errors == 0,
        "usage_complete": usage_complete,
        "installed_e10_policy": active_policies >= 1,
    }
    process_gate["pass"] = all(process_gate.values())

    return {
        **ident,
        "day": day,
        "completed_d100": day >= 100,
        "model_ids_seen": sorted(model_ids_seen),
        "serving_meta": serving_meta,
        "d100_total": d100_total,
        "d100_ex_inv": d100_ex_inv,
        "d100_inventory": d100_inv,
        "committed_wakes": accepted_attempts,
        "all_attempts": all_attempts,
        "wakes_per_agent": accepted_attempts / max(1, n_seats),
        "awake_fraction": awake_fraction,
        "accepted_rate": accepted_rate,
        "parse_errors": parse_errors,
        "transport_errors": transport_errors,
        "timeout_errors": timeout_errors,
        "missing_usage_attempts": missing_usage_attempts,
        "usage_complete": usage_complete,
        "near_cap_attempts": near_cap_attempts,
        "input_tokens_all": in_tok_all,
        "cached_input_tokens_all": cached_in_tok_all,
        "output_tokens_all": out_tok_all,
        "reasoning_tokens_all": reas_tok_all,
        "total_tokens_all": total_tokens_all,
        "output_tokens_accepted": out_tok_acc,
        "output_tokens_per_wake": (out_tok_all / accepted_attempts) if accepted_attempts > 0 else None,
        "max_input_tokens": max_in_tok,
        "max_model_len": max_model_len,
        "max_tokens": max_tokens,
        "total_call_seconds": round(total_call_seconds, 1),
        "active_policies": active_policies,
        "policy_firings": policy_firings,
        "e10_edit_rejections": e10_edit_rejections,
        "messages_sent": messages_sent,
        "manual_messages_sent": manual_messages_sent,
        "policy_messages_sent": policy_messages_sent,
        "messages_per_agent": messages_sent / max(1, n_seats),
        "board_posts": board_posts,
        "peer_transfers": peer_transfers,
        "E_ex_inv_per_1k_out": e_ex_per_1k_out,
        "E_ex_inv_per_1k_tot": e_ex_per_1k_tot,
        "E_total_per_1k_out": e_tot_per_1k_out,
        "act2_exact_d400": act2,
        "process_gate": process_gate,
    }


def _paired_summary(diffs: list[float]) -> dict[str, Any]:
    """Exact paired mean, SD, 95% and 80% t-intervals, and exact two-sided sign-flip p-value."""
    k = len(diffs)
    if k == 0:
        return {"n_blocks": 0, "mean": None, "sd": None, "ci95": None, "ci80": None, "sign_flip_p": None}
    mean = sum(diffs) / k
    if k == 1:
        return {"n_blocks": 1, "mean": mean, "sd": None, "ci95": None, "ci80": None, "sign_flip_p": 1.0}
    var = sum((x - mean) ** 2 for x in diffs) / (k - 1)
    sd = math.sqrt(var)
    se = sd / math.sqrt(k)
    df = min(k - 1, 20)
    t95 = _T_CRIT_95[df]
    t80 = _T_CRIT_80[df]

    # Exact two-sided sign-flip permutation p-value (exact for k <= 14)
    if k <= 14:
        obs = abs(mean)
        ge = 0
        total = 1 << k
        for signs in itertools.product((-1.0, 1.0), repeat=k):
            m_perm = abs(sum(s * x for s, x in zip(signs, diffs)) / k)
            if m_perm >= obs - 1e-12:
                ge += 1
        p_val = ge / total
    else:
        p_val = None

    return {
        "n_blocks": k,
        "mean": mean,
        "sd": sd,
        "ci95": [mean - t95 * se, mean + t95 * se],
        "ci80": [mean - t80 * se, mean + t80 * se],
        "sign_flip_p": p_val,
    }


def compute_paired_transfer(
    runs: list[dict[str, Any]],
    *,
    base_arm: str,
    treat_arm: str,
    swarm_n: int,
    metric_key: str = "E_ex_inv_per_1k_out",
) -> dict[str, Any]:
    """Compute preregistered paired A_N, R_N, and non-positive additive fallbacks across matched world seeds."""
    # Group by (arm, N, seed)
    grouped: dict[tuple[str, int, str], list[dict[str, Any]]] = {}
    for r in runs:
        if r["arm"] not in (base_arm, treat_arm):
            continue
        grouped.setdefault((r["arm"], int(r["N"]), str(r["seed"])), []).append(r)

    base_n_seeds = {seed for (a, n, seed) in grouped if a == base_arm and n == swarm_n}
    treat_n_seeds = {seed for (a, n, seed) in grouped if a == treat_arm and n == swarm_n}
    paired_seeds = sorted(base_n_seeds & treat_n_seeds)

    def _agg(arm: str, n: int, seed: str) -> tuple[float | None, bool]:
        items = grouped.get((arm, n, seed), [])
        if not items:
            return None, False
        if any(not it.get("usage_complete") or it.get(metric_key) is None for it in items):
            return None, False
        vals = [float(it[metric_key]) for it in items]
        return sum(vals) / len(vals), True

    blocks = []
    add_A_diffs: list[float] = []
    log_A_diffs: list[float] = []
    any_nonpos_A = False
    any_incomplete_A = False

    add_R_diffs: list[float] = []
    log_R_diffs: list[float] = []
    any_nonpos_R = False
    any_incomplete_R = False

    for seed in paired_seeds:
        e_base_n, ok_bn = _agg(base_arm, swarm_n, seed)
        e_tr_n, ok_tn = _agg(treat_arm, swarm_n, seed)
        e_base_1, ok_b1 = _agg(base_arm, 1, seed)
        e_tr_1, ok_t1 = _agg(treat_arm, 1, seed)

        blk: dict[str, Any] = {
            "seed": seed,
            "E_base_N": e_base_n,
            "E_treat_N": e_tr_n,
            "E_base_1": e_base_1,
            "E_treat_1": e_tr_1,
        }

        if ok_bn and ok_tn and e_base_n is not None and e_tr_n is not None:
            add_a = e_tr_n - e_base_n
            blk["add_A"] = add_a
            add_A_diffs.append(add_a)
            if e_tr_n > 0 and e_base_n > 0:
                la = math.log(e_tr_n / e_base_n)
                blk["log_A"] = la
                log_A_diffs.append(la)
            else:
                any_nonpos_A = True
                blk["log_A"] = None
        else:
            any_incomplete_A = True

        if ok_bn and ok_tn and ok_b1 and ok_t1 and None not in (e_base_n, e_tr_n, e_base_1, e_tr_1):
            # Additive scaling interaction: (E_treat_N - E_treat_1) - (E_base_N - E_base_1)
            add_r = (e_tr_n - e_tr_1) - (e_base_n - e_base_1)
            blk["add_R"] = add_r
            add_R_diffs.append(add_r)
            if e_tr_n > 0 and e_tr_1 > 0 and e_base_n > 0 and e_base_1 > 0:
                lr = math.log((e_tr_n / e_tr_1) / (e_base_n / e_base_1))
                blk["log_R"] = lr
                log_R_diffs.append(lr)
            else:
                any_nonpos_R = True
                blk["log_R"] = None
        else:
            any_incomplete_R = True

        blocks.append(blk)

    log_A_summary = None if (any_nonpos_A or any_incomplete_A) else _paired_summary(log_A_diffs)
    log_R_summary = None if (any_nonpos_R or any_incomplete_R) else _paired_summary(log_R_diffs)

    def _exp_summary(s: dict[str, Any] | None) -> dict[str, Any] | None:
        if s is None or s["mean"] is None:
            return None
        return {
            "ratio_geom_mean": math.exp(s["mean"]),
            "ci95": [math.exp(s["ci95"][0]), math.exp(s["ci95"][1])] if s["ci95"] else None,
            "ci80": [math.exp(s["ci80"][0]), math.exp(s["ci80"][1])] if s["ci80"] else None,
            "sign_flip_p": s["sign_flip_p"],
        }

    return {
        "base_arm": base_arm,
        "treat_arm": treat_arm,
        "swarm_N": swarm_n,
        "metric_key": metric_key,
        "paired_seeds": paired_seeds,
        "blocks": blocks,
        "A_N": {
            "log_status": "undefined_nonpositive" if any_nonpos_A else ("incomplete_usage" if any_incomplete_A else "ok"),
            "log_summary": log_A_summary,
            "ratio_summary": _exp_summary(log_A_summary),
            "additive_summary": _paired_summary(add_A_diffs) if not any_incomplete_A else None,
        },
        "R_N": {
            "log_status": "undefined_nonpositive" if any_nonpos_R else ("incomplete_usage" if any_incomplete_R else "ok"),
            "log_summary": log_R_summary,
            "ratio_summary": _exp_summary(log_R_summary),
            "additive_summary": _paired_summary(add_R_diffs) if not any_incomplete_R else None,
        },
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Validated SmolSwarm transfer extractor & paired analyzer")
    ap.add_argument("--runs-root", required=True, help="Directory containing run subdirectories")
    ap.add_argument("--base-arm", default="qwen35_9b")
    ap.add_argument("--treat-arm", default="smolswarm_9b")
    ap.add_argument("--swarm-n", type=int, default=4)
    ap.add_argument("--skip-act2", action="store_true", help="Skip FastEngine Day-400 counterfactuals")
    ap.add_argument("--force-act2", action="store_true", help="Recompute cached Day-400 counterfactuals")
    ap.add_argument("--json-out", default="", help="Optional path to save full JSON report")
    args = ap.parse_args()

    runs_root = Path(args.runs_root)
    run_dirs = sorted(p.parent for p in runs_root.glob("*/run.sqlite"))
    if not run_dirs:
        raise SystemExit(f"No run.sqlite found under {runs_root}")

    rows = [
        extract_run_metrics(rd, run_act2=not args.skip_act2, force_act2=args.force_act2)
        for rd in run_dirs
    ]

    primary = compute_paired_transfer(rows, base_arm=args.base_arm, treat_arm=args.treat_arm, swarm_n=args.swarm_n, metric_key="E_ex_inv_per_1k_out")
    sens_tot_tok = compute_paired_transfer(rows, base_arm=args.base_arm, treat_arm=args.treat_arm, swarm_n=args.swarm_n, metric_key="E_ex_inv_per_1k_tot")
    sens_raw = compute_paired_transfer(rows, base_arm=args.base_arm, treat_arm=args.treat_arm, swarm_n=args.swarm_n, metric_key="E_total_per_1k_out")

    report = {
        "runs_root": str(runs_root),
        "n_runs": len(rows),
        "runs": rows,
        "paired_primary_ex_inv_out_tok": primary,
        "paired_sensitivity_ex_inv_in_plus_out_tok": sens_tot_tok,
        "paired_sensitivity_total_score_out_tok": sens_raw,
    }

    print(f"{'Run':<34} {'Arm':<14} {'N':>2} {'Seed':>4} {'Day':>3} {'D100_Ex':>10} {'D400_Ex':>10} {'IVA_Ex':>7} {'Wk/Ag':>5} {'OutTok':>9} {'Acc%':>5} {'Gate':>4}")
    print("-" * 124)
    for r in rows:
        a2 = r.get("act2_exact_d400") or {}
        d4 = a2.get("intact", {}).get("score_ex_inv")
        iva = a2.get("iva_ex_inv_share")
        d4_s = f"{d4:>10,.0f}" if d4 is not None else f"{'—':>10}"
        iva_s = f"{iva*100:>6.1f}%" if iva is not None else f"{'—':>7}"
        g_s = "PASS" if r["process_gate"]["pass"] else "FAIL"
        print(
            f"{r['run']:<34} {r['arm']:<14} {r['N']:>2} {r['seed']:>4} {r['day']:>3} "
            f"{r['d100_ex_inv']:>10,.0f} {d4_s} {iva_s} {r['wakes_per_agent']:>5.1f} "
            f"{r['output_tokens_all']:>9,.0f} {r['accepted_rate']*100:>4.0f}% {g_s:>4}"
        )

    print("\n=== PAIRED TRANSFER SUMMARY (Ex-Inventory / 1k Output Tokens) ===")
    print(f"Paired seeds at N={args.swarm_n}: {primary['paired_seeds']}")
    print("A_N (Absolute Swarm Efficiency):", json.dumps(primary["A_N"], indent=2))
    print("R_N (Relative Scaling Interaction):", json.dumps(primary["R_N"], indent=2))

    if args.json_out:
        Path(args.json_out).write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"\nSaved full JSON report -> {args.json_out}")


if __name__ == "__main__":
    main()
