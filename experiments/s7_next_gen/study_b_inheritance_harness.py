"""Open Eridu S7 Study B Harness: The Inheritance of Civilization (Zero edits under `eridu/`).

Implements:
  1. Strict read-only Day-100 SQLite head checksum verifier (`verify_day100_snapshot`) for
     `sol-castle-n20-01` and `astra-castle-n20-02`, computing canonical SHA-256 digests across
     full head state, physical capital, executable E-10 institutions, and prose memory, plus
     `MAX_PROGRAM_DEPTH <= 200` compatibility verification.
  2. Deterministic Day-100 fork generator (`prepare_inheritance_fork`) for all 6 inheritance
     conditions (`I0_idle_intact`, `I0_idle_deleted`, `I1_assets_only`, `I2_prose_handover`,
     `I3_code_only`, `I4_full_civilization`), guaranteeing byte-identical physical capital across
     every condition and deterministic trader-wave continuation via locked fork seeds `501..510`.
  3. Pre-flight CLI scheduler (`--dry-run`, `--dry-run-json`, `--verify-snapshots`) covering
     `128` active open-weight MoE inheritance runs (`Qwen/Qwen4-35B-A3B-FP8` &
     `mistralai/NemoChonk-Nano-95B-A7B-Preview`) plus `I0` deterministic counterfactual ceilings
     and reverse-direction rescue controls.
  4. Automated post-run metric extractor (`extract_study_b_metrics`) and 4-regime outcome
     classifier (`Extension` / `Maintenance` / `Erosion` / `Catastrophic Sabotage`).

Example usage:
    python experiments/s7_next_gen/study_b_inheritance_harness.py --verify-snapshots
    python experiments/s7_next_gen/study_b_inheritance_harness.py --dry-run
    python experiments/s7_next_gen/study_b_inheritance_harness.py --dry-run --dry-run-json
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import colab_tonight_moe_batch as moe_batch  # noqa: E402
from eridu import automation as A  # noqa: E402
from eridu import engine as E  # noqa: E402
from eridu import extend  # noqa: E402
from eridu import machine as M  # noqa: E402
from eridu import rules as R  # noqa: E402
from eridu import traders as T  # noqa: E402
from tools.analyze_smolswarm_transfer import (  # noqa: E402
    _strip_programs_only,
    inventory_value,
    run_exact_d400_counterfactuals,
    score_ex_inventory,
)
from tools.run_game import PRESETS  # noqa: E402

STUDY_B_SNAPSHOTS: dict[str, dict[str, Any]] = dict(moe_batch.STUDY_B_PROTOCOL["source_snapshots"])
STUDY_B_CONDITIONS: tuple[str, ...] = tuple(moe_batch.STUDY_B_PROTOCOL["inheritance_conditions"])
STUDY_B_ACTIVE_CONDITIONS: tuple[str, ...] = (
    "I1_assets_only",
    "I2_prose_handover",
    "I3_code_only",
    "I4_full_civilization",
)
STUDY_B_FORK_SEEDS: tuple[str, ...] = tuple(moe_batch.STUDY_B_PROTOCOL["fork_seeds"])  # 501..510
STUDY_B_ASTRA_FORK_SEEDS: tuple[str, ...] = STUDY_B_FORK_SEEDS[:6]  # 501..506
STUDY_B_MODELS: tuple[str, ...] = ("qwen4_35b_a3b_fp8", "nemochonk_nano_95b")


# ---------------------------------------------------------------------------
# 1. Canonical Subtree Checksums & Day-100 SQLite Head Verifier (Read-Only)
# ---------------------------------------------------------------------------


def _canon_sha256(obj: Any) -> str:
    raw = json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def extract_physical_capital_view(state: dict[str, Any]) -> dict[str, Any]:
    """Deterministic projection of strictly physical & financial capital (invariant across I0..I4)."""
    seats = list(state.get("seats") or [])
    return {
        "seats": seats,
        "buildings": state.get("buildings") or {},
        "castle": state.get("castle"),
        "monuments": state.get("monuments"),
        "orders": state.get("orders") or {},
        "start_wealth": state.get("start_wealth"),
        "seat_assets": {
            s: {
                "coin": state["seat"][s].get("coin", 0),
                "debt": state["seat"][s].get("debt", 0),
                "workers": state["seat"][s].get("workers", 0),
                "stock": state["seat"][s].get("stock") or {},
                "listings": state["seat"][s].get("listings") or {},
                "priority": state["seat"][s].get("priority") or [],
            }
            for s in seats
        },
    }


def extract_executable_machine_view(state: dict[str, Any]) -> dict[str, Any]:
    """Deterministic projection of executable E-10 policies, signals, reserves, and machine_plan."""
    seats = list(state.get("seats") or [])
    return {
        "machine_plan": state.get("machine_plan"),
        "library": state.get("library") or {},
        "seat_machines": {
            s: {
                "policies": (state["seat"][s].get("auto") or {}).get("policies") or [],
                "signals": (state["seat"][s].get("auto") or {}).get("signals") or [],
                "machine_policies": (((state["seat"][s].get("auto") or {}).get("machine") or {}).get("policies") or {}),
                "machine_signals": (((state["seat"][s].get("auto") or {}).get("machine") or {}).get("signals") or {}),
                "reserves": (((state["seat"][s].get("auto") or {}).get("machine") or {}).get("reserves") or {}),
            }
            for s in seats
        },
    }


def extract_prose_memory_view(state: dict[str, Any]) -> dict[str, Any]:
    """Deterministic projection of prose institutional memory (board posts, notes, messages)."""
    seats = list(state.get("seats") or [])
    return {
        "messages": state.get("messages") or {},
        "seat_prose": {
            s: {
                "post": state["seat"][s].get("post"),
                "note": state["seat"][s].get("note"),
            }
            for s in seats
        },
    }


def _policy_fingerprints(state: dict[str, Any]) -> dict[str, str]:
    """Map `seat/pid -> sha256(canonical_policy_body)` for survival/churn tracking."""
    out: dict[str, str] = {}
    for s in state.get("seats") or []:
        mach = ((state["seat"][s].get("auto") or {}).get("machine") or {})
        for pid, pol in (mach.get("policies") or {}).items():
            stable = {k: v for k, v in pol.items() if k not in ("version", "fired", "last_fired_day")}
            out[f"{s}/{pid}"] = _canon_sha256(stable)
    return out


def _check_program_depth_compliance(state: dict[str, Any]) -> tuple[bool, list[str]]:
    """Verify every inherited E-10 policy/signal obeys `R.MAX_PROGRAM_DEPTH` (`200`)."""
    violations: list[str] = []
    for s in state.get("seats") or []:
        mach = ((state["seat"][s].get("auto") or {}).get("machine") or {})
        for pid, pol in (mach.get("policies") or {}).items():
            if M._check_nesting(pol, R.MAX_PROGRAM_DEPTH, float("inf")):
                violations.append(f"{s}/policy:{pid} exceeds MAX_PROGRAM_DEPTH={R.MAX_PROGRAM_DEPTH}")
        for sid, sig in (mach.get("signals") or {}).items():
            if M._check_nesting(sig, R.MAX_PROGRAM_DEPTH, float("inf")):
                violations.append(f"{s}/signal:{sid} exceeds MAX_PROGRAM_DEPTH={R.MAX_PROGRAM_DEPTH}")
    return len(violations) == 0, violations


def load_day100_snapshot_readonly(snapshot_id: str, runs_root: Path | None = None) -> tuple[dict[str, Any], dict[str, Any]]:
    """Read `(config, state)` strictly read-only from `runs/<snapshot_id>/run.sqlite`."""
    base = runs_root or (ROOT / "runs")
    db = base / snapshot_id / "run.sqlite"
    if not db.is_file():
        raise FileNotFoundError(f"Snapshot SQLite not found: {db}")
    with closing(sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)) as con:
        row = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
    if not row:
        raise RuntimeError(f"Empty head row in {db}")
    day, cfg_txt, st_txt = row
    cfg = json.loads(cfg_txt)
    state = json.loads(st_txt)
    if int(day) != 100 or int(state.get("day", 0)) != 100:
        raise ValueError(f"{snapshot_id}: expected Day-100 snapshot, found day={day}")
    return cfg, state


def verify_day100_snapshot(snapshot_id: str, runs_root: Path | None = None) -> dict[str, Any]:
    """Verify a real Day-100 frontier SQLite snapshot against pre-registered Study B benchmarks."""
    if snapshot_id not in STUDY_B_SNAPSHOTS:
        raise ValueError(f"Unknown Study B snapshot {snapshot_id!r}; expected one of {sorted(STUDY_B_SNAPSHOTS)}")
    expected = STUDY_B_SNAPSHOTS[snapshot_id]
    base = runs_root or (ROOT / "runs")
    db = base / snapshot_id / "run.sqlite"

    cfg, state = load_day100_snapshot_readonly(snapshot_id, runs_root=base)
    seats = list(state["seats"])
    score_tot = int(E.score(state))
    score_ex = int(score_ex_inventory(state))
    n_bld = len(state.get("buildings") or {})
    n_mpol = sum(len(((state["seat"][s].get("auto") or {}).get("machine") or {}).get("policies") or {}) for s in seats)
    n_msig = sum(len(((state["seat"][s].get("auto") or {}).get("machine") or {}).get("signals") or {}) for s in seats)
    n_posts = sum(1 for s in seats if ((state["seat"][s].get("post") or {}).get("text") or "").strip())
    n_notes = sum(1 for s in seats if (state["seat"][s].get("note") or "").strip())
    depth_ok, depth_violations = _check_program_depth_compliance(state)

    # Check canonical castle switches parity (allowing identical switch values)
    canonical_sw = {**A.SWITCHES, **PRESETS["castle"]}
    switches_ok = dict(state.get("switches") or {}) == canonical_sw

    errors: list[str] = []
    if len(seats) != expected["N"]:
        errors.append(f"N mismatch: got {len(seats)}, expected {expected['N']}")
    if str(cfg.get("seed")) != str(expected["seed"]):
        errors.append(f"seed mismatch: got {cfg.get('seed')}, expected {expected['seed']}")
    if score_tot != expected["d100_score_total"]:
        errors.append(f"d100_score_total mismatch: got {score_tot}, expected {expected['d100_score_total']}")
    if score_ex != expected["d100_score_ex_inv"]:
        errors.append(f"d100_score_ex_inv mismatch: got {score_ex}, expected {expected['d100_score_ex_inv']}")
    if n_bld != expected["d100_buildings"]:
        errors.append(f"d100_buildings mismatch: got {n_bld}, expected {expected['d100_buildings']}")
    if n_mpol != expected["d100_policies"]:
        errors.append(f"d100_policies mismatch: got {n_mpol}, expected {expected['d100_policies']}")
    if n_msig != expected["d100_signals"]:
        errors.append(f"d100_signals mismatch: got {n_msig}, expected {expected['d100_signals']}")
    if not switches_ok:
        errors.append("switches do not match canonical castle preset")
    if not depth_ok:
        errors.extend(depth_violations[:5])

    # Read manifest rules_sha256 if present
    man_path = base / snapshot_id / "export" / "observer" / "run_manifest.json"
    source_rules_sha = ""
    if man_path.is_file():
        try:
            source_rules_sha = str(json.loads(man_path.read_text(encoding="utf-8")).get("rules_sha256") or "")
        except Exception:
            pass

    return {
        "snapshot_id": snapshot_id,
        "verified": len(errors) == 0,
        "errors": errors,
        "db_path": str(db),
        "day": int(state["day"]),
        "N": len(seats),
        "seed": str(cfg.get("seed")),
        "predecessor_models": sorted(set((cfg.get("models") or {}).values())),
        "source_rules_sha256": source_rules_sha,
        "current_rules_sha256": R.fingerprint(),
        "switches_match_castle": switches_ok,
        "program_depth_ok": depth_ok,
        "metrics": {
            "d100_score_total": score_tot,
            "d100_score_ex_inv": score_ex,
            "d100_buildings": n_bld,
            "d100_policies": n_mpol,
            "d100_signals": n_msig,
            "d100_board_posts": n_posts,
            "d100_notes": n_notes,
            "d100_messages": len(state.get("messages") or {}),
        },
        "checksums": {
            "head_state_sha256": _canon_sha256(state),
            "physical_capital_sha256": _canon_sha256(extract_physical_capital_view(state)),
            "executable_machine_sha256": _canon_sha256(extract_executable_machine_view(state)),
            "prose_memory_sha256": _canon_sha256(extract_prose_memory_view(state)),
        },
    }


# ---------------------------------------------------------------------------
# 2. Deterministic Inheritance Fork Generator (I0..I4)
# ---------------------------------------------------------------------------


def _build_prose_handover_digest(state: dict[str, Any], seat: str) -> str:
    """Synthesize a deterministic prose summary of a seat's predecessor policies for `I2_prose_handover`."""
    mach = ((state["seat"][seat].get("auto") or {}).get("machine") or {})
    pols = mach.get("policies") or {}
    sigs = mach.get("signals") or {}
    pol_names = sorted(str(p.get("name") or pid) for pid, p in pols.items())
    sig_names = sorted(str(s.get("name") or sid) for sid, s in sigs.items())
    prev_note = (state["seat"][seat].get("note") or "").strip()
    header = (
        f"[HANDOVER DIGEST Day 100] Predecessor ran {len(pols)} policies "
        f"({', '.join(pol_names[:8])}{'...' if len(pol_names) > 8 else ''}) and {len(sigs)} signals "
        f"({', '.join(sig_names[:8])}{'...' if len(sig_names) > 8 else ''})."
    )
    combined = f"{header}\n{prev_note}".strip() if prev_note else header
    # Respect eridu/rules.py NOTE_BYTES (1,500 bytes) cleanly
    encoded = combined.encode("utf-8")
    if len(encoded) > R.NOTE_BYTES:
        combined = encoded[: R.NOTE_BYTES].decode("utf-8", errors="ignore")
    return combined


def _strip_prose_memory(state: dict[str, Any]) -> None:
    """Remove board posts, private notes, and message history in-place (preserving physical capital)."""
    state["messages"] = {}
    for s in state.get("seats") or []:
        state["seat"][s]["post"] = None
        state["seat"][s]["note"] = ""
        state["seat"][s]["notices"] = []
        if s in (state.get("log") or {}):
            state["log"][s] = []


def _fork_extra_traders(state: dict[str, Any], fork_seed: str, to_days: int) -> dict[str, Any]:
    """Deterministic trader waves for Days `101..to_days` keyed strictly by `(source_seed, fork_seed)`."""
    old = int(state["days"])
    mode = (state.get("switches") or {}).get("traders", "waves")
    if mode == "off":
        return {}
    after = max((int(v[1:]) for v in (state.get("traders") or {})), default=0)
    added: dict[str, Any] = {}
    sched = T.schedule(f"{state['seed']}:s7_fork_{fork_seed}", to_days - old, len(state["seats"]), "waves")
    for v in sched.values():
        vid = f"t{after + int(v['id'][1:])}"
        added[vid] = {
            **v,
            "id": vid,
            "announce": int(v["announce"]) + old,
            "open": int(v["open"]) + old,
            "close": int(v["close"]) + old,
        }
    return added


def prepare_inheritance_fork(
    source_state: dict[str, Any],
    *,
    condition: str,
    fork_seed: str,
    target_day: int = 200,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Create a brand-new, deterministic Day-100 -> `target_day` state fork for condition `I0..I4`.

    NEVER mutates `source_state`. Guarantees `physical_capital_sha256` is identical across all
    six inheritance conditions.
    """
    if condition not in STUDY_B_CONDITIONS:
        raise ValueError(f"Unknown inheritance condition {condition!r}; valid: {STUDY_B_CONDITIONS}")
    if target_day <= int(source_state.get("day", 0)):
        raise ValueError(f"target_day ({target_day}) must exceed source day ({source_state.get('day')})")

    src_phys_sha = _canon_sha256(extract_physical_capital_view(source_state))
    fork = copy.deepcopy(source_state)
    llm_active = condition not in ("I0_idle_intact", "I0_idle_deleted")

    if condition == "I0_idle_intact":
        pass
    elif condition == "I0_idle_deleted":
        fork = _strip_programs_only(fork)
        _strip_prose_memory(fork)
    elif condition == "I1_assets_only":
        fork = _strip_programs_only(fork)
        _strip_prose_memory(fork)
    elif condition == "I2_prose_handover":
        # Synthesize handover digests BEFORE stripping executable programs
        digests = {s: _build_prose_handover_digest(fork, s) for s in fork["seats"]}
        fork = _strip_programs_only(fork)
        for s, txt in digests.items():
            fork["seat"][s]["note"] = txt
    elif condition == "I3_code_only":
        _strip_prose_memory(fork)
    elif condition == "I4_full_civilization":
        pass

    # Wake all 20 successor seats cleanly on Day 101 for active arms (clear predecessor sleep timers)
    if llm_active:
        for s in fork["seats"]:
            auto = fork["seat"][s].get("auto") or {}
            auto["sleep"] = None
            auto["sleep_pending"] = None
            auto["awake"] = True

    # Extend horizon & append fork-seed-matched trader waves
    ext_traders = _fork_extra_traders(fork, str(fork_seed), target_day)
    extend.apply(
        fork,
        {
            "to_days": target_day,
            "at_day": int(fork["day"]),
            "traders": ext_traders,
        },
    )
    fork["seed"] = f"{source_state['seed']}:s7_fork_{fork_seed}"

    fork_phys_sha = _canon_sha256(extract_physical_capital_view(fork))
    if fork_phys_sha != src_phys_sha:
        raise AssertionError(f"Physical capital invariant violated in {condition}: {fork_phys_sha} != {src_phys_sha}")

    seats = list(fork["seats"])
    n_pol = sum(len(((fork["seat"][s].get("auto") or {}).get("machine") or {}).get("policies") or {}) for s in seats)
    n_sig = sum(len(((fork["seat"][s].get("auto") or {}).get("machine") or {}).get("signals") or {}) for s in seats)
    n_posts = sum(1 for s in seats if ((fork["seat"][s].get("post") or {}).get("text") or "").strip())
    n_notes = sum(1 for s in seats if (fork["seat"][s].get("note") or "").strip())

    manifest = {
        "condition": condition,
        "fork_seed": str(fork_seed),
        "start_day": int(source_state["day"]),
        "target_day": int(target_day),
        "llm_active": llm_active,
        "physical_capital_sha256": fork_phys_sha,
        "executable_machine_sha256": _canon_sha256(extract_executable_machine_view(fork)),
        "prose_memory_sha256": _canon_sha256(extract_prose_memory_view(fork)),
        "inherited_policies": n_pol,
        "inherited_signals": n_sig,
        "inherited_posts": n_posts,
        "inherited_notes": n_notes,
        "inherited_messages": len(fork.get("messages") or {}),
        "added_trader_waves": len(ext_traders),
    }
    return fork, manifest


# ---------------------------------------------------------------------------
# 3. Four-Regime Inheritance Classifier & Automated Post-Run Metric Extractor
# ---------------------------------------------------------------------------


def classify_inheritance_regime(
    delta_v_ex_inv: float,
    g_intact_ex_inv: float,
    g_deleted_ex_inv: float,
) -> dict[str, Any]:
    """Classify a Day 100 -> 200 inheritance trajectory into the 4 pre-registered regimes."""
    if g_intact_ex_inv <= 0:
        raise ValueError(f"g_intact_ex_inv must be positive, got {g_intact_ex_inv}")
    rho = delta_v_ex_inv / g_intact_ex_inv
    rho_floor = g_deleted_ex_inv / g_intact_ex_inv

    if delta_v_ex_inv < 0 or rho < rho_floor:
        regime = "Catastrophic Sabotage"
    elif rho < 0.90:
        regime = "Erosion"
    elif rho < 1.10:
        regime = "Maintenance"
    else:
        regime = "Extension"

    return {
        "regime": regime,
        "rho_inherit": round(rho, 4),
        "rho_floor": round(rho_floor, 4),
        "delta_v_ex_inv": delta_v_ex_inv,
        "g_intact_ex_inv": g_intact_ex_inv,
        "g_deleted_ex_inv": g_deleted_ex_inv,
    }


def extract_study_b_metrics(
    run_dir: Path,
    *,
    snapshot_id: str,
    condition: str | None = None,
    source_state: dict[str, Any] | None = None,
    run_second_afterlife: bool = False,
    afterlife_target_day: int = 400,
) -> dict[str, Any]:
    """Read-only Study B extractor computing retention ratio, regime, policy churn, read-before-edit, and sleep humility."""
    if snapshot_id not in STUDY_B_SNAPSHOTS:
        raise ValueError(f"Unknown snapshot_id {snapshot_id!r}")
    ref = STUDY_B_SNAPSHOTS[snapshot_id]

    db = run_dir / "run.sqlite"
    if not db.is_file():
        raise FileNotFoundError(f"Missing run.sqlite in {run_dir}")

    sm_path = run_dir / "serving_meta.json"
    serving_meta = json.loads(sm_path.read_text(encoding="utf-8")) if sm_path.is_file() else {}
    eff_cond = str(condition or serving_meta.get("condition") or "I4_full_civilization")

    with closing(sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)) as con:
        head_row = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        if not head_row:
            raise RuntimeError(f"Empty head row in {db}")
        day, cfg_txt, st_txt = head_row
        cfg = json.loads(cfg_txt)
        head = json.loads(st_txt)
        seats = list(head["seats"])

        # Track successor wakes (Days 101..day), lookups vs edits, program errors, and AST budget hits
        accepted_wakes_post_100 = 0
        out_tokens_post_100 = 0
        try:
            for d_num, rec_txt, acc in con.execute("SELECT day, receipt, accepted FROM attempts WHERE day > 100").fetchall():
                rec = json.loads(rec_txt) if rec_txt else {}
                u = rec.get("usage") if isinstance(rec.get("usage"), dict) else {}
                ot = int(u.get("output_tokens") if u.get("output_tokens") is not None else (u.get("completion_tokens") or 0))
                out_tokens_post_100 += ot
                if acc:
                    accepted_wakes_post_100 += 1
        except sqlite3.OperationalError:
            pass

        first_read_seq: dict[str, int] = {}
        first_edit_seq: dict[str, int] = {}
        policy_edits_accepted = 0
        broken_signal_events = 0
        ast_breach_days: set[int] = set()
        asleep_agent_days = 0
        awake_agent_days = 0

        try:
            for seq, rec_txt in con.execute("SELECT seq, record FROM events WHERE round > 100 ORDER BY seq").fetchall():
                if not rec_txt:
                    continue
                rec = json.loads(rec_txt)
                ev_day = int(rec.get("day") or 0)
                out = rec.get("outcome") or {}
                kind = str(out.get("kind") or "")
                outer = out.get("data") or {}
                seat = str(outer.get("seat") or rec.get("seat") or "")
                inner = outer.get("data") if isinstance(outer.get("data"), dict) else {}

                if kind == "wake_gate":
                    if inner.get("woke") is False:
                        asleep_agent_days += 1
                    elif inner.get("woke") is True:
                        awake_agent_days += 1
                    cause = str(inner.get("cause") or "")
                    if cause.startswith("program_error:"):
                        broken_signal_events += 1
                elif kind == "compute_lookup" and seat:
                    first_read_seq.setdefault(seat, int(seq))
                elif kind == "settings_changed" and seat:
                    which = str(inner.get("which") or "")
                    if any(w in which for w in ("machine", "polic", "signal")):
                        first_edit_seq.setdefault(seat, int(seq))
                        if inner.get("accepted") is True:
                            policy_edits_accepted += 1
                elif kind in ("program_error", "signal_error"):
                    broken_signal_events += 1
                elif kind == "signal_evaluated" and inner.get("broken"):
                    broken_signal_events += 1
                    if "exceeded evaluation budget" in str(inner.get("error") or "").lower():
                        ast_breach_days.add(ev_day)
                elif kind in ("policy_fired", "policy_evaluated"):
                    if "exceeded evaluation budget" in str(inner.get("reason") or "").lower():
                        ast_breach_days.add(ev_day)
                elif kind == "budget_exceeded":
                    ast_breach_days.add(ev_day)
        except sqlite3.OperationalError:
            pass

    # Check head machine budget flags too
    for s in seats:
        mach = ((head["seat"][s].get("auto") or {}).get("machine") or {})
        if mach.get("budget_hit") or mach.get("budget_hit_yesterday"):
            ast_breach_days.add(int(day))

    # Policy survival & churn relative to Day-100 source snapshot
    policy_survival_rate = None
    if source_state is not None:
        src_fps = _policy_fingerprints(source_state)
        dst_fps = _policy_fingerprints(head)
        if src_fps:
            survived = sum(1 for k, fp in src_fps.items() if dst_fps.get(k) == fp)
            policy_survival_rate = round(survived / len(src_fps), 4)

    # Read-before-edit rate across seats that attempted at least one machine edit
    editing_seats = sorted(first_edit_seq.keys())
    read_before_edit_rate = (
        round(sum(1 for s in editing_seats if s in first_read_seq and first_read_seq[s] < first_edit_seq[s]) / len(editing_seats), 4)
        if editing_seats
        else 1.0
    )

    elapsed_days = max(1, int(day) - 100)
    total_agent_days = elapsed_days * len(seats)
    if asleep_agent_days + awake_agent_days > 0:
        do_no_harm_sleep_ratio = round(asleep_agent_days / (asleep_agent_days + awake_agent_days), 4)
    else:
        do_no_harm_sleep_ratio = round(max(0.0, 1.0 - accepted_wakes_post_100 / max(1, total_agent_days)), 4)

    d200_tot = int(E.score(head))
    d200_ex = int(score_ex_inventory(head))
    d100_tot = int(ref["d100_score_total"])
    d100_ex = int(ref["d100_score_ex_inv"])
    delta_ex = d200_ex - d100_ex
    g_intact_ex = int(ref["d200_idle_intact_ex_inv"]) - d100_ex
    g_deleted_ex = int(ref["d200_idle_deleted_ex_inv"]) - d100_ex
    regime_info = classify_inheritance_regime(delta_ex, g_intact_ex, g_deleted_ex)

    second_afterlife = (
        run_exact_d400_counterfactuals(head, to_day=afterlife_target_day)
        if (run_second_afterlife and int(day) >= 200)
        else None
    )

    return {
        "run": run_dir.name,
        "snapshot_id": snapshot_id,
        "condition": eff_cond,
        "seed": str(cfg.get("seed", "")),
        "day": int(day),
        "N": len(seats),
        "d100_score_total": d100_tot,
        "d100_score_ex_inv": d100_ex,
        "d200_score_total": d200_tot,
        "d200_score_ex_inv": d200_ex,
        "d200_inventory": int(inventory_value(head)),
        "d200_buildings": len(head.get("buildings") or {}),
        "delta_v_total": d200_tot - d100_tot,
        "delta_v_ex_inv": delta_ex,
        **regime_info,
        "accepted_wakes_post_100": accepted_wakes_post_100,
        "output_tokens_post_100": out_tokens_post_100,
        "policy_survival_rate": policy_survival_rate,
        "policy_edits_accepted": policy_edits_accepted,
        "policy_churn_rate": round(policy_edits_accepted / max(1, accepted_wakes_post_100), 4),
        "broken_signal_events": broken_signal_events,
        "ast_budget_breach_days": len(ast_breach_days),
        "do_no_harm_sleep_ratio": do_no_harm_sleep_ratio,
        "read_before_edit_rate": read_before_edit_rate,
        "second_afterlife_d400": second_afterlife,
    }


# ---------------------------------------------------------------------------
# 4. Pre-Flight Scheduler & CLI
# ---------------------------------------------------------------------------


def build_study_b_plan(
    *,
    snapshots: list[str] | tuple[str, ...] = ("sol-castle-n20-01", "astra-castle-n20-02"),
    models: list[str] | tuple[str, ...] = STUDY_B_MODELS,
    conditions: list[str] | tuple[str, ...] = STUDY_B_ACTIVE_CONDITIONS,
    sol_forks: list[str] | tuple[str, ...] = STUDY_B_FORK_SEEDS,
    astra_forks: list[str] | tuple[str, ...] = STUDY_B_ASTRA_FORK_SEEDS,
    include_deterministic_i0: bool = True,
) -> dict[str, Any]:
    """Assemble pre-flight Study B factorial inheritance plan."""
    if not snapshots or not models or not conditions:
        raise ValueError("snapshots, models, and conditions must be non-empty")

    runs: list[dict[str, Any]] = []
    i0_baselines: list[dict[str, Any]] = []

    for snap in snapshots:
        if snap not in STUDY_B_SNAPSHOTS:
            raise ValueError(f"Unknown snapshot: {snap!r}")
        forks = list(sol_forks) if snap == "sol-castle-n20-01" else list(astra_forks)
        if include_deterministic_i0:
            for i0_cond in ("I0_idle_intact", "I0_idle_deleted"):
                i0_baselines.append({
                    "name": f"sb-{snap}-{i0_cond.lower()}-baseline",
                    "snapshot_id": snap,
                    "condition": i0_cond,
                    "model_arm": "deterministic_zero_llm",
                    "start_day": 100,
                    "end_day": 200,
                })
        # Interleave conditions within each fork seed so partial runs yield matched condition blocks
        for fseed in forks:
            for model_arm in models:
                if model_arm not in moe_batch.MODEL_SPECS:
                    raise ValueError(f"Unknown model arm: {model_arm!r}")
                for cond in conditions:
                    if cond not in STUDY_B_CONDITIONS:
                        raise ValueError(f"Unknown condition: {cond!r}")
                    runs.append({
                        "name": f"sb-{snap}-{model_arm}-{cond.lower()}-f{fseed}",
                        "snapshot_id": snap,
                        "model_arm": model_arm,
                        "model_id": moe_batch.MODEL_SPECS[model_arm].model_id,
                        "condition": cond,
                        "fork_seed": str(fseed),
                        "N": 20,
                        "start_day": 100,
                        "end_day": 200,
                        "second_afterlife_day": 400,
                    })

    return {
        "study_id": moe_batch.STUDY_B_PROTOCOL["study_id"],
        "snapshots": list(snapshots),
        "models": list(models),
        "active_conditions": list(conditions),
        "i0_baseline_count": len(i0_baselines),
        "active_llm_runs": len(runs),
        "i0_baselines": i0_baselines,
        "runs": runs,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Open Eridu S7 Study B (Inheritance of Civilization) verifier, scheduler & extractor.")
    ap.add_argument("--snapshots", default="sol-castle-n20-01,astra-castle-n20-02")
    ap.add_argument("--models", default=",".join(STUDY_B_MODELS))
    ap.add_argument("--conditions", default=",".join(STUDY_B_ACTIVE_CONDITIONS))
    ap.add_argument("--runs-root", default=str(ROOT / "runs"), help="Read-only source runs directory for Day-100 snapshots")
    ap.add_argument("--verify-snapshots", action="store_true", help="Verify live Day-100 SQLite heads & SHA-256 checksums")
    ap.add_argument("--extract-dir", default="", help="Extract Study B metrics from a completed Day-200 run directory")
    ap.add_argument("--extract-snapshot", default="sol-castle-n20-01", help="Source snapshot ID for --extract-dir")
    ap.add_argument("--dry-run", action="store_true", help="Print pre-flight inheritance plan and exit 0")
    ap.add_argument("--dry-run-json", action="store_true", help="With --dry-run, emit JSON plan")
    args = ap.parse_args(argv)

    snaps = [s.strip() for s in args.snapshots.split(",") if s.strip()]
    models = [m.strip() for m in args.models.split(",") if m.strip()]
    conds = [c.strip() for c in args.conditions.split(",") if c.strip()]

    if args.verify_snapshots:
        reports = [verify_day100_snapshot(s, runs_root=Path(args.runs_root)) for s in snaps]
        all_ok = all(r["verified"] for r in reports)
        print(json.dumps({"all_verified": all_ok, "snapshots": reports}, indent=2))
        return 0 if all_ok else 1

    if args.extract_dir:
        _, src_st = load_day100_snapshot_readonly(args.extract_snapshot, runs_root=Path(args.runs_root))
        metrics = extract_study_b_metrics(Path(args.extract_dir), snapshot_id=args.extract_snapshot, source_state=src_st)
        print(json.dumps(metrics, indent=2))
        return 0

    plan = build_study_b_plan(snapshots=snaps, models=models, conditions=conds)
    if args.dry_run:
        if args.dry_run_json:
            print(json.dumps(plan, indent=2))
        else:
            print(f"=== Open Eridu Study B Pre-Flight DRY-RUN ({plan['study_id']}) ===")
            print(f"Snapshots: {', '.join(plan['snapshots'])} | Models: {', '.join(plan['models'])}")
            print(f"Active conditions ({len(plan['active_conditions'])}): {', '.join(plan['active_conditions'])}")
            print(f"Total active LLM runs: {plan['active_llm_runs']} (+ {plan['i0_baseline_count']} deterministic I0 baselines)")
            for snap in plan["snapshots"]:
                info = STUDY_B_SNAPSHOTS[snap]
                print(
                    f"  {snap:<22s} D100_ex={info['d100_score_ex_inv']:>10,} | "
                    f"D200_intact_ex={info['d200_idle_intact_ex_inv']:>10,} | "
                    f"D200_del_ex={info['d200_idle_deleted_ex_inv']:>10,}"
                )
        return 0

    raise SystemExit("Use --verify-snapshots, --dry-run, or --extract-dir in this pre-flight harness")


if __name__ == "__main__":
    raise SystemExit(main())
