"""OpenEridu Mode-A E-10 Policy+Signal Web Evolution Engine (AlphaEvolve-Style, Strictly Monotonic on Score).

Directly searches the executable E-10 program space (`signals` + `policies` + optional `role_variants`)
using an LLM mutator/crossover generator and our 91x faster bit-exact `tools/fast_sim` evaluator:

  1. ZERO HUMAN-CODED POLICIES: Seeds Generation 0 strictly by extracting real LLM-written
     E-10 policy+signal webs from completed ERiDU `run.sqlite` journals on disk.
  2. STRICT SCORE FITNESS: Evaluates every candidate web across held-out training seeds
     (default `101, 102, 103`; hard-blocks locked eval seeds `{"1", "2", "3", "4"}`) at target `N`
     for 100 canonical days (`castle` preset, zero edits under `eridu/`).
  3. STRICT MONOTONIC SELECTION: A mutated/crossed-over E-10 web ONLY replaces the Champion
     and enters the Evolved Web Library if its exact multi-seed Day-100 Score STRICTLY INCREASES.
  4. SYMMETRIC CONTROL READY: Run identically with `--seats 1` (`Evolve-N1` solo control)
     vs. `--seats 10` (`Evolve-N10` swarm treatment), then test cross-scale generalization N=1..20!

Usage:
    # Seed-only benchmark of real LLM webs from disk (zero API calls):
    python tools/evolve_e10_webs.py --out data/evolve_n10 --seats 10 --seed-only

    # 10-generation strictly monotonic evolution at N=10:
    py -3.12 -u tools/evolve_e10_webs.py --out data/evolve_n10 --seats 10 --generations 10 --candidates 3 --model gemini-4-neon@medium
"""

from __future__ import annotations

import argparse
import copy
import json
import os
import re
import sqlite3
import sys
import threading
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import engine as E  # noqa: E402
from eridu import machine as M  # noqa: E402
from eridu import runner as RN  # noqa: E402
from eridu import wake as W  # noqa: E402
from tools.fast_sim import FastEngine  # noqa: E402
from tools.run_game import PRESETS  # noqa: E402

LOCKED_EVAL_SEEDS = frozenset({"1", "2", "3", "4"})
CASTLE_SWITCHES = dict(PRESETS["castle"])

DEFAULT_SEED_RUNS = [
    "runs/neon-contrib-n10-01",
    "runs/hydrogen-contrib-n10-01",
    "runs/neon-gen1-n10-s101",
    "runs/neon-gen2-n10-s101",
    "runs/neon-contrib-solo-01-b",
    "runs/astra-contrib-solo-01-a",
]


# ---------------------------------------------------------------------------
# Extract Real LLM-Written E-10 Webs From Disk (Gen-0 Pool, Zero Human Code)
# ---------------------------------------------------------------------------

def _sanitize_policy(p: dict) -> dict | None:
    if not isinstance(p, dict) or p.get("import"):
        return None
    if "when" not in p or "do" not in p:
        return None
    out = {"name": str(p.get("name") or "pol")[:48], "when": p["when"], "do": p["do"]}
    if p.get("mode"):
        out["mode"] = p["mode"]
    return out


def _sanitize_signal(s: dict) -> dict | None:
    if not isinstance(s, dict) or "name" not in s:
        return None
    out = {"name": str(s["name"])[:48], "kind": s.get("kind", "computed")}
    if "expr" in s:
        out["expr"] = s["expr"]
    if "init" in s:
        out["init"] = s["init"]
    return out


def extract_llm_seed_webs(run_dirs: list[Path]) -> list[dict]:
    """Harvest real LLM-written E-10 policy+signal webs from completed runs on disk."""
    webs: list[dict] = []
    for rd in run_dirs:
        db = rd / "run.sqlite"
        if not db.exists():
            continue
        uri = f"file:{db.resolve().as_posix()}?mode=ro"
        with closing(sqlite3.connect(uri, uri=True)) as con:
            row = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
        if not row or row[0] < 100:
            continue
        st = json.loads(row[1])
        seats = st["seats"]
        # Pick the top 2 seats by building count in this run (real LLM winners!)
        ranked_seats = sorted(
            seats,
            key=lambda s: sum(1 for b in st["buildings"].values() if b["owner"] == s),
            reverse=True,
        )
        for s in ranked_seats[:2]:
            mach = (st["seat"][s]["auto"].get("machine") or {})
            raw_pols = list((mach.get("policies") or {}).values())
            pols = [x for x in (_sanitize_policy(p) for p in raw_pols) if x is not None]
            raw_sigs = list((mach.get("signals") or {}).values())
            sigs = [x for x in (_sanitize_signal(sg) for sg in raw_sigs) if x is not None]
            if not pols:
                continue
            webs.append({
                "id": f"seed_{rd.name}_{s}",
                "parent_id": None,
                "generation": 0,
                "description": f"Real LLM web extracted from {rd.name} {s} ({len(pols)} policies, {len(sigs)} signals)",
                "day1_actions": [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]],
                "signals": sigs,
                "policies": pols,
                "role_variants": {},
            })
    return webs


# ---------------------------------------------------------------------------
# Fast Exact Multi-Seed Evaluator (tools/fast_sim) + Rich Bottleneck Telemetry
# ---------------------------------------------------------------------------

def _atomic_write_json(path: Path, payload: object) -> None:
    """Atomic temp+replace JSON write with Windows PermissionError retry."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    for attempt in range(5):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            time.sleep(0.05 * (attempt + 1))
    os.replace(tmp, path)


def _eval_one_seed(genome: dict, n_seats: int, seed: str, days: int) -> dict:
    seats = [f"Agent-{i}" for i in range(1, n_seats + 1)]
    eng = FastEngine.new(seats, str(seed), days=days, switches=CASTLE_SWITCHES, collect_events=False)

    base_actions = genome.get("day1_actions") or [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]]
    base_sigs = genome.get("signals") or []
    base_pols = genome.get("policies") or []
    role_variants = genome.get("role_variants") or {}
    role_keys = sorted(role_variants.keys()) if isinstance(role_variants, dict) else []

    castle_days: dict[int, int] = {}
    church_day: int | None = None
    max_nodes_seat = 0
    budget_hits = 0
    milestones: dict[int, dict] = {}
    policy_errors: list[str] = []

    for day in range(1, days + 1):
        opened = eng.open_day()
        awake = opened["today"].get("awake", seats)
        replies = {}
        if day == 1:
            for idx, s in enumerate(awake):
                sigs = list(base_sigs)
                pols = list(base_pols)
                acts = list(base_actions)
                if role_keys:
                    rv = role_variants[role_keys[idx % len(role_keys)]] or {}
                    if rv.get("day1_actions"):
                        acts = list(rv["day1_actions"])
                    if rv.get("extra_signals"):
                        sigs = sigs + list(rv["extra_signals"])
                    if rv.get("extra_policies"):
                        # Replace by name if duplicate, else append
                        by_nm = {p["name"]: p for p in pols if isinstance(p, dict) and "name" in p}
                        for ep in rv["extra_policies"]:
                            if isinstance(ep, dict) and "name" in ep:
                                by_nm[ep["name"]] = ep
                        pols = list(by_nm.values())
                mach: dict = {"policies": {"set": pols}}
                if sigs:
                    mach["signals"] = {"set": sigs}
                replies[s] = {
                    "actions": acts[:3],
                    "settings": {"wake_policy": None, "machine": mach},
                    "sleep": {"until": "wake_policy"},
                }
        else:
            for s in awake:
                replies[s] = {"sleep": {"until": "wake_policy"}}

        state, _ = eng.resolve_day(replies)

        cl = (state.get("castle") or {}).get("level", 0)
        for lv in (1, 2, 3):
            if cl >= lv and lv not in castle_days:
                castle_days[lv] = day
        if church_day is None:
            for mon in (state.get("monuments") or {}).get("built") or []:
                if mon["kind"] == "church":
                    church_day = mon.get("completed_day", day)

        for s in seats:
            m = state["seat"][s]["auto"].get("machine") or {}
            nu = int(m.get("nodes_used") or 0)
            if nu > max_nodes_seat:
                max_nodes_seat = nu
            if m.get("budget_hit"):
                budget_hits += 1
            if day in (1, 5, 25) and len(policy_errors) < 10:
                for pr in (m.get("problems") or [])[:2]:
                    msg = f"d{day} {s}: {pr}"
                    if msg not in policy_errors:
                        policy_errors.append(msg)
                # Also capture Day-1 machine save / compile refusals logged in `state["log"][s]`!
                if day == 1:
                    for entry in (state.get("log") or {}).get(s) or []:
                        txt = str(entry.get("text") or "")
                        if any(k in txt.lower() for k in ("refus", "invalid", "error", "unknown", "reject", "limit", "fail", "cannot")):
                            msg = f"d1_log {s}: {txt[:160]}"
                            if msg not in policy_errors and len(policy_errors) < 10:
                                policy_errors.append(msg)

        if day in (15, 30, 50, 75, days):
            blds = list(state["buildings"].values())
            bld_counts: dict[str, int] = {}
            for b in blds:
                bt = b["type"]
                bld_counts[bt] = bld_counts.get(bt, 0) + 1
            castle_obj = state.get("castle") or {}
            bill = castle_obj.get("bill") or {}
            deliv = castle_obj.get("delivered") or {}
            castle_rem = {g: bill[g] - deliv.get(g, 0) for g in bill if bill[g] > deliv.get(g, 0)}
            # Mean stock per seat across key goods
            mean_stock = {}
            for g in ("grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture", "wine"):
                mean_stock[g] = round(
                    sum((state["seat"][s].get("stock") or {}).get(g, 0) for s in seats) / max(1, n_seats), 1
                )
            saved_pols_mean = round(
                sum(len(((state["seat"][s]["auto"].get("machine") or {}).get("policies") or {})) for s in seats)
                / max(1, n_seats),
                1,
            )
            milestones[day] = {
                "score_per_ag": round(E.score(state) / max(1, n_seats), 1),
                "CL": cl,
                "castle_remaining": castle_rem,
                "debt_seats": sum(1 for s in seats if state["seat"][s].get("debt", 0) > 0),
                "mean_coin": round(sum(state["seat"][s].get("coin", 0) for s in seats) / max(1, n_seats), 1),
                "saved_pols_per_seat": saved_pols_mean,
                "bld_counts": bld_counts,
                "mean_stock": mean_stock,
                "GH": bld_counts.get("guild hall", 0),
                "L4H": sum(1 for b in blds if b["type"] == "house" and b["level"] == 4),
            }

    fin = eng.state
    score = E.score(fin)
    blds = fin["buildings"].values()
    return {
        "seed": str(seed),
        "score": score,
        "score_per_agent": round(score / max(1, n_seats), 2),
        "castle_days": castle_days,
        "church_day": church_day,
        "debt_seats": sum(1 for s in seats if fin["seat"][s].get("debt", 0) > 0),
        "idle_coin_total": sum(fin["seat"][s].get("coin", 0) for s in seats),
        "guild_halls": sum(1 for b in blds if b["type"] == "guild hall"),
        "l4_houses": sum(1 for b in blds if b["type"] == "house" and b["level"] == 4),
        "buildings": len(fin["buildings"]),
        "max_nodes_seat": max_nodes_seat,
        "node_limit": 130_000 // max(1, n_seats),
        "budget_hits": budget_hits,
        "policy_errors": policy_errors[:6],
        "milestones": milestones,
    }


def evaluate_genome(genome: dict, n_seats: int, seeds: list[str], days: int = 100) -> dict:
    """Evaluate an E-10 web across all training seeds; returns exact mean Score + bottleneck diagnostics."""
    t0 = time.perf_counter()
    per_seed = []
    for sd in seeds:
        if str(sd) in LOCKED_EVAL_SEEDS:
            raise ValueError(f"CONTAMINATION BLOCKED: seed {sd!r} is in locked eval set")
        try:
            per_seed.append(_eval_one_seed(genome, n_seats, str(sd), days))
        except Exception as exc:
            return {
                "valid": False,
                "error": f"{type(exc).__name__}: {exc}",
                "mean_score": -1e9,
                "mean_score_per_agent": -1e9,
                "wall_sec": round(time.perf_counter() - t0, 2),
            }

    mean_score = sum(r["score"] for r in per_seed) / len(per_seed)
    mean_spa = sum(r["score_per_agent"] for r in per_seed) / len(per_seed)
    return {
        "valid": True,
        "mean_score": round(mean_score, 1),
        "mean_score_per_agent": round(mean_spa, 2),
        "min_score_per_agent": min(r["score_per_agent"] for r in per_seed),
        "max_score_per_agent": max(r["score_per_agent"] for r in per_seed),
        "mean_debt_seats": round(sum(r["debt_seats"] for r in per_seed) / len(per_seed), 2),
        "mean_idle_coin": round(sum(r["idle_coin_total"] for r in per_seed) / len(per_seed), 1),
        "mean_gh": round(sum(r["guild_halls"] for r in per_seed) / len(per_seed), 1),
        "mean_l4h": round(sum(r["l4_houses"] for r in per_seed) / len(per_seed), 1),
        "max_nodes_seat": max(r["max_nodes_seat"] for r in per_seed),
        "node_limit": 130_000 // max(1, n_seats),
        "total_budget_hits": sum(r["budget_hits"] for r in per_seed),
        "per_seed": per_seed,
        "wall_sec": round(time.perf_counter() - t0, 2),
    }


def _eval_worker(args_tuple: tuple[dict, int, list[str], int]) -> tuple[dict, dict]:
    g, n_seats, seeds, days = args_tuple
    ev = evaluate_genome(g, n_seats, seeds, days)
    return g, ev


# ---------------------------------------------------------------------------
# LLM Mutator & Crossover Prompt Builder (Pure E-10 Program Space)
# ---------------------------------------------------------------------------

def _compact_manual_e10_spec() -> str:
    """Extract the canonical E-10 language + rules summary directly from `eridu.wake.manual` (zero human hacks)."""
    full = W.manual(CASTLE_SWITCHES)
    # Keep the concise rules + E-10 machine language section verbatim so LLM syntax is 100% accurate
    return full


def _extract_json_obj(raw: str) -> dict | None:
    if not raw:
        return None
    s = raw.strip()
    if s.startswith("```"):
        m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", s, re.S)
        if m:
            s = m.group(1)
    try:
        obj = json.loads(s)
        return obj if isinstance(obj, dict) else None
    except Exception:
        # Fallback: find outermost {...}
        i = s.find("{")
        j = s.rfind("}")
        if i >= 0 and j > i:
            try:
                obj = json.loads(s[i : j + 1])
                return obj if isinstance(obj, dict) else None
            except Exception:
                return None
    return None


def apply_genome_patch(
    champion: dict,
    patch: dict,
    *,
    gen_idx: int,
    cand_idx: int,
) -> dict | None:
    """Apply a surgical policy/signal/role patch onto a deep copy of `champion`."""
    g = copy.deepcopy(champion)
    g["id"] = f"gen{gen_idx:02d}_c{cand_idx + 1}"
    g["parent_id"] = champion["id"]
    g["generation"] = gen_idx
    if patch.get("description"):
        g["description"] = str(patch["description"])[:300]

    changed = False
    if isinstance(patch.get("day1_actions"), list) and patch["day1_actions"]:
        g["day1_actions"] = patch["day1_actions"]
        changed = True

    # Signals patch
    sigs = list(g.get("signals") or [])
    del_sigs = set(str(x) for x in (patch.get("delete_signals") or []))
    if del_sigs:
        sigs = [s for s in sigs if s.get("name") not in del_sigs]
        changed = True
    for raw_s in (patch.get("upsert_signals") or []):
        s = _sanitize_signal(raw_s)
        if s is None:
            continue
        changed = True
        idx = next((i for i, cur in enumerate(sigs) if cur.get("name") == s["name"]), None)
        if idx is not None:
            sigs[idx] = s
        else:
            sigs.append(s)
    g["signals"] = sigs

    # Policies patch (preserves exact execution order of untouched policies)
    pols = list(g.get("policies") or [])
    del_pols = set(str(x) for x in (patch.get("delete_policies") or []))
    if del_pols:
        pols = [p for p in pols if p.get("name") not in del_pols]
        changed = True
    for raw_p in (patch.get("upsert_policies") or []):
        p = _sanitize_policy(raw_p)
        if p is None:
            continue
        changed = True
        idx = next((i for i, cur in enumerate(pols) if cur.get("name") == p["name"]), None)
        if idx is not None:
            pols[idx] = p
        else:
            pols.append(p)
    if isinstance(patch.get("policy_order"), list) and patch["policy_order"]:
        by_nm = {p["name"]: p for p in pols if isinstance(p, dict) and "name" in p}
        ordered = [by_nm[nm] for nm in patch["policy_order"] if nm in by_nm]
        seen = {p["name"] for p in ordered}
        ordered.extend(p for p in pols if p["name"] not in seen)
        pols = ordered
        changed = True
    if not pols:
        return None
    g["policies"] = pols

    # Role variants patch
    rvs = dict(g.get("role_variants") or {})
    if isinstance(patch.get("delete_roles"), list):
        for rk in patch["delete_roles"]:
            if rk in rvs:
                del rvs[rk]
                changed = True
    if isinstance(patch.get("patch_role_variants"), dict):
        for rk, rpatch in patch["patch_role_variants"].items():
            if not isinstance(rpatch, dict):
                continue
            rk_clean = str(rk)[:32]
            cur = copy.deepcopy(rvs.get(rk_clean) or {"day1_actions": [], "extra_signals": [], "extra_policies": []})
            if isinstance(rpatch.get("day1_actions"), list) and rpatch["day1_actions"]:
                cur["day1_actions"] = rpatch["day1_actions"]
                changed = True
            # Role extra_signals
            rsigs = list(cur.get("extra_signals") or [])
            rdel_s = set(str(x) for x in (rpatch.get("delete_signals") or []))
            if rdel_s:
                rsigs = [s for s in rsigs if s.get("name") not in rdel_s]
                changed = True
            for raw_s in (rpatch.get("upsert_signals") or rpatch.get("extra_signals") or []):
                s = _sanitize_signal(raw_s)
                if s is None:
                    continue
                changed = True
                idx = next((i for i, c in enumerate(rsigs) if c.get("name") == s["name"]), None)
                if idx is not None:
                    rsigs[idx] = s
                else:
                    rsigs.append(s)
            cur["extra_signals"] = rsigs
            # Role extra_policies
            rpols = list(cur.get("extra_policies") or [])
            rdel_p = set(str(x) for x in (rpatch.get("delete_policies") or []))
            if rdel_p:
                rpols = [p for p in rpols if p.get("name") not in rdel_p]
                changed = True
            for raw_p in (rpatch.get("upsert_policies") or rpatch.get("extra_policies") or []):
                p = _sanitize_policy(raw_p)
                if p is None:
                    continue
                changed = True
                idx = next((i for i, c in enumerate(rpols) if c.get("name") == p["name"]), None)
                if idx is not None:
                    rpols[idx] = p
                else:
                    rpols.append(p)
            cur["extra_policies"] = rpols
            rvs[rk_clean] = cur
    g["role_variants"] = rvs
    return g if changed else None


def build_mutation_prompt(
    *,
    champion: dict,
    champ_eval: dict,
    library_elites: list[tuple[dict, dict]],
    n_seats: int,
    gen_idx: int,
    cand_idx: int,
    history_summary: list[str],
    surgical_patch: bool = False,
) -> str:
    strategies = [
        "TARGET THE BIGGEST BOTTLENECK: Look at the Day 15/30/50/75/100 milestones, idle_coin, GH/L4H counts, castle_days, church_day, and policy_errors below. Fix the single highest-leverage constraint (e.g., hard caps leaving huge idle coin, slow Castle L1/L2/L3/Church unlock, debt spirals, or starved inputs) to strictly increase Day-100 Score.",
        "STRUCTURAL SCALING & LOOP EFFICIENCY: Uncap exponential late-game compounding (Guild Halls, L4 houses, balanced resource chains, hoisted `let` counters inside `for` loops) while keeping early/mid-game timing intact and staying strictly under the per-seat AST node limit.",
        "MULTI-AGENT SPECIALIZATION & CROSSOVER: Refine `role_variants` (complementary specialist roles assigned by `seat_idx % K`) + 0-action Market `list`/`take` + zero-DM `flag`/`first_seat` peer aid, or recombine winning policies from the Library below.",
    ]
    focus = strategies[(gen_idx + cand_idx) % len(strategies)]

    champ_brief = {
        "description": champion.get("description", ""),
        "day1_actions": champion.get("day1_actions", []),
        "signals": champion.get("signals", []),
        "policies": champion.get("policies", []),
        "role_variants": champion.get("role_variants", {}),
    }
    pol_index = [p.get("name") for p in (champion.get("policies") or []) if isinstance(p, dict)]
    role_index = {
        rk: [p.get("name") for p in (rv.get("extra_policies") or []) if isinstance(p, dict)]
        for rk, rv in (champion.get("role_variants") or {}).items()
        if isinstance(rv, dict)
    }

    lib_snippets = []
    for g, ev in library_elites[:2]:
        if g["id"] == champion["id"]:
            continue
        lib_snippets.append({
            "id": g["id"],
            "mean_score_per_agent": ev["mean_score_per_agent"],
            "policy_names": [p.get("name") for p in (g.get("policies") or []) if isinstance(p, dict)],
            "sample_policies": (g.get("policies") or [])[:4],
        })

    diag = {
        "N_seats": n_seats,
        "mean_total_score": champ_eval["mean_score"],
        "mean_score_per_agent": champ_eval["mean_score_per_agent"],
        "min_max_per_agent": [champ_eval["min_score_per_agent"], champ_eval["max_score_per_agent"]],
        "mean_debt_seats": champ_eval["mean_debt_seats"],
        "mean_idle_coin": champ_eval["mean_idle_coin"],
        "mean_guild_halls": champ_eval["mean_gh"],
        "mean_l4_houses": champ_eval["mean_l4h"],
        "max_nodes_seat": champ_eval["max_nodes_seat"],
        "per_seat_node_limit": champ_eval["node_limit"],
        "total_budget_hits": champ_eval["total_budget_hits"],
        "per_seed_summary": [
            {
                "seed": r["seed"],
                "score_per_ag": r["score_per_agent"],
                "castle_days": r["castle_days"],
                "church_day": r["church_day"],
                "debt_seats": r["debt_seats"],
                "policy_errors": r["policy_errors"],
                "milestones": r["milestones"],
            }
            for r in champ_eval["per_seed"]
        ],
    }

    if surgical_patch:
        output_spec = (
            "## REQUIRED OUTPUT FORMAT — SURGICAL PATCH MODE\n"
            "Do NOT rewrite untouched policies! Reply with ONLY a single valid JSON patch object (no markdown outside JSON) "
            "modifying ONLY the 1–3 policies/signals/roles needed for your hypothesis. Everything you omit is preserved BYTE-FOR-BYTE from the Champion:\n"
            "{\n"
            '  "description": "1-sentence hypothesis of the surgical fix",\n'
            '  "upsert_signals": [],       // optional: full signal dicts to add or replace by name\n'
            '  "upsert_policies": [...],   // optional: full policy dicts to add or replace by exact name (preserves execution order)\n'
            '  "delete_policies": [],      // optional: policy names to remove\n'
            '  "policy_order": [],         // optional: new ordered list of policy names if reordering\n'
            '  "patch_role_variants": {    // optional: only include roles you are modifying or adding\n'
            '    "role_name": {"upsert_policies": [...], "upsert_signals": [], "delete_policies": []}\n'
            "  }\n"
            "}\n"
        )
    else:
        output_spec = (
            "## REQUIRED OUTPUT FORMAT — FULL WEB MODE\n"
            "Reply with ONLY a single valid JSON object (no markdown commentary outside the JSON) with these exact keys:\n"
            "{\n"
            '  "description": "1-sentence hypothesis explaining what this mutation fixes or improves",\n'
            '  "day1_actions": [["build", "woodlot"], ...],  // at most 3 valid Day-1 actions\n'
            '  "signals": [...],                              // list of valid E-10 signal dicts\n'
            '  "policies": [...],                             // list of valid E-10 policy dicts (executed in order!)\n'
            '  "role_variants": {}                            // optional: {"role_a": {"day1_actions": [...], "extra_signals": [...], "extra_policies": [...]}, ...}\n'
            "}\n"
        )

    return (
        f"# E-10 PROGRAM EVOLUTION — GENERATION {gen_idx} ({'SURGICAL PATCH' if surgical_patch else 'FULL STRUCTURAL'})\n"
        f"OBJECTIVE: Maximize exact 3-seed mean Day-100 Total Civilization Score at **N = {n_seats} agents**.\n"
        f"Every agent installs this E-10 web on Day 1 and sleeps for all 100 days (pure autonomous machine performance).\n\n"
        f"## Current Champion Index\n"
        f"- Shared policies (in order): {json.dumps(pol_index)}\n"
        f"- Role variants & extra policies: {json.dumps(role_index)}\n\n"
        f"## Current Champion Performance & Bottleneck Telemetry\n"
        f"```json\n{json.dumps(diag, indent=2)}\n```\n\n"
        f"## Current Champion E-10 Web (JSON)\n"
        f"```json\n{json.dumps(champ_brief, ensure_ascii=False)}\n```\n\n"
        + (
            f"## Secondary Elite Library Snippets (for Crossover)\n"
            f"```json\n{json.dumps(lib_snippets, ensure_ascii=False)}\n```\n\n"
            if lib_snippets and not surgical_patch else ""
        )
        + f"## Recent Evolution History (including compile/refusal diagnostics from prior rejected attempts)\n"
        + ("\n".join(history_summary[-10:]) or "(Gen 0 seed)")
        + f"\n\n## CANDIDATE {cand_idx + 1} MUTATION FOCUS\n{focus}\n\n"
        + output_spec
        + "CRITICAL CONSTRAINTS:\n"
        f"- Keep total AST nodes evaluated per seat per day under {130_000 // max(1, n_seats)} (hoist repeated counts into `let` vars!).\n"
        "- Use ONLY valid ERiDU E-10 operators and action verbs from the Game Rules above.\n"
        "- Do NOT use `import` entries inside `policies` (every policy here is installed directly on Day 1).\n"
    )


def propose_candidate(
    backend,
    system_manual: str,
    prompt: str,
    *,
    gen_idx: int,
    cand_idx: int,
    champion: dict,
    surgical_patch: bool = False,
) -> tuple[dict | None, str]:
    obj = None
    last_err = ""
    patch_keys = (
        "description", "upsert_policies", "upsert_signals", "delete_policies",
        "delete_signals", "policy_order", "patch_role_variants", "day1_actions",
        "policies", "signals", "role_variants",
    )
    for attempt in range(2):
        reply, meta = backend(
            system_manual,
            prompt,
            keys=patch_keys,
        )
        raw = ""
        if isinstance(reply, dict):
            obj = reply
        else:
            raw = str(meta.get("raw") or reply or "")
            obj = _extract_json_obj(raw)
        if isinstance(obj, dict) and (
            (isinstance(obj.get("policies"), list) and obj["policies"])
            or any(obj.get(k) for k in ("upsert_policies", "upsert_signals", "delete_policies", "policy_order", "patch_role_variants", "day1_actions"))
        ):
            break
        last_err = str(meta.get("error") or f"invalid/empty JSON candidate (raw_len={len(raw)})")
        if attempt == 0:
            time.sleep(3.0)

    if not isinstance(obj, dict):
        return None, last_err

    # Surgical patch application when patch keys are present (and full `policies` is not replacing everything)
    has_patch_keys = any(
        obj.get(k) for k in ("upsert_policies", "upsert_signals", "delete_policies", "delete_signals", "policy_order", "patch_role_variants")
    )
    if surgical_patch and has_patch_keys and not obj.get("policies"):
        patched = apply_genome_patch(champion, obj, gen_idx=gen_idx, cand_idx=cand_idx)
        if patched is None:
            return None, "surgical patch produced no valid changes"
        return patched, ""

    if not isinstance(obj.get("policies"), list) or not obj["policies"]:
        if has_patch_keys:
            patched = apply_genome_patch(champion, obj, gen_idx=gen_idx, cand_idx=cand_idx)
            if patched is not None:
                return patched, ""
        return None, last_err or "missing policies or surgical patch keys"

    pols = [x for x in (_sanitize_policy(p) for p in obj["policies"]) if x is not None]
    sigs = [x for x in (_sanitize_signal(s) for s in (obj.get("signals") or [])) if x is not None]
    if not pols:
        return None, "no valid policy objects after sanitization"

    rv_clean = {}
    if isinstance(obj.get("role_variants"), dict):
        for rk, rv in obj["role_variants"].items():
            if not isinstance(rv, dict):
                continue
            rv_clean[str(rk)[:32]] = {
                "day1_actions": rv.get("day1_actions") if isinstance(rv.get("day1_actions"), list) else [],
                "extra_signals": [x for x in (_sanitize_signal(s) for s in (rv.get("extra_signals") or [])) if x is not None],
                "extra_policies": [x for x in (_sanitize_policy(p) for p in (rv.get("extra_policies") or [])) if x is not None],
            }

    genome = {
        "id": f"gen{gen_idx:02d}_c{cand_idx + 1}",
        "parent_id": champion["id"],
        "generation": gen_idx,
        "description": str(obj.get("description") or "")[:300],
        "day1_actions": obj.get("day1_actions") if isinstance(obj.get("day1_actions"), list) else [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]],
        "signals": sigs,
        "policies": pols,
        "role_variants": rv_clean,
    }
    return genome, ""


def _milestone_delta_tag(cand_ev: dict, champ_ev: dict) -> str:
    """Compact 1-line milestone comparison (best rejected candidate vs champion) for credit assignment."""
    try:
        c_seeds = cand_ev.get("per_seed") or []
        b_seeds = champ_ev.get("per_seed") or []
        if not c_seeds or not b_seeds:
            return ""
        parts = []
        for d in ("30", "50", "75", "100"):
            cs = [float(((r.get("milestones") or {}).get(int(d)) or (r.get("milestones") or {}).get(d) or {}).get("score_per_ag", 0)) for r in c_seeds]
            bs = [float(((r.get("milestones") or {}).get(int(d)) or (r.get("milestones") or {}).get(d) or {}).get("score_per_ag", 0)) for r in b_seeds]
            if cs and bs:
                parts.append(f"d{d}={sum(cs)/len(cs):,.0f}v{sum(bs)/len(bs):,.0f}")
        c_cl1 = [r["castle_days"].get(1) for r in c_seeds if (r.get("castle_days") or {}).get(1)]
        b_cl1 = [r["castle_days"].get(1) for r in b_seeds if (r.get("castle_days") or {}).get(1)]
        c_ch = [r["church_day"] for r in c_seeds if r.get("church_day")]
        b_ch = [r["church_day"] for r in b_seeds if r.get("church_day")]
        cl_str = f"CL1={round(sum(c_cl1)/len(c_cl1)) if c_cl1 else '-'}v{round(sum(b_cl1)/len(b_cl1)) if b_cl1 else '-'}"
        ch_str = f"Ch={round(sum(c_ch)/len(c_ch)) if c_ch else '-'}v{round(sum(b_ch)/len(b_ch)) if b_ch else '-'}"
        return f" | DELTA({', '.join(parts)}; {cl_str}, {ch_str}, GH={cand_ev.get('mean_gh',0):.0f}v{champ_ev.get('mean_gh',0):.0f}, coin={cand_ev.get('mean_idle_coin',0):,.0f}v{champ_ev.get('mean_idle_coin',0):,.0f})"
    except Exception:
        return ""


# ---------------------------------------------------------------------------
# Main Strictly-Monotonic Evolution Loop
# ---------------------------------------------------------------------------

def main() -> None:
    ap = argparse.ArgumentParser(description="OpenEridu AlphaEvolve-Style E-10 Web Evolution Engine")
    ap.add_argument("--out", type=Path, required=True, help="Output directory for champion, library, and logs")
    ap.add_argument("--seats", type=int, default=10, help="Target swarm size N (1 for control, 10 for swarm)")
    ap.add_argument("--seeds", default="101,102,103", help="Comma-separated training seeds (strictly >= 101)")
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--generations", type=int, default=10)
    ap.add_argument("--candidates", type=int, default=3, help="Parallel LLM mutations proposed per generation")
    ap.add_argument("--model", default="gemini-4-neon@medium")
    ap.add_argument("--seed-runs", nargs="*", type=Path, default=None, help="Real LLM runs to harvest Gen-0 pool")
    ap.add_argument("--seed-only", action="store_true", help="Only evaluate Gen-0 LLM seed webs (zero API calls)")
    ap.add_argument("--eval-workers", type=int, default=3)
    ap.add_argument("--agy-timeout", type=int, default=360)
    ap.add_argument(
        "--patch-mode",
        choices=("full", "patch", "hybrid"),
        default="full",
        help="Mutation mode: full (whole JSON), patch (surgical policy/signal/role patches), hybrid (surgical + 1 full)",
    )
    args = ap.parse_args()

    os.environ.setdefault("ERIDU_AGY_TIMEOUT", str(args.agy_timeout))
    seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
    for sd in seeds:
        if sd in LOCKED_EVAL_SEEDS:
            raise SystemExit(f"CONTAMINATION ABORT: locked eval seed {sd!r} not allowed in evolution")

    out_dir = args.out
    out_dir.mkdir(parents=True, exist_ok=True)
    log_path = out_dir / "evolution_log.jsonl"
    champ_path = out_dir / "champion.json"
    lib_path = out_dir / "evolved_library.json"

    # Load or build Gen-0 real LLM seed pool
    prior_history: list[str] = []
    if champ_path.exists() and lib_path.exists() and not args.seed_only:
        champ_bundle = json.loads(champ_path.read_text(encoding="utf-8"))
        champion = champ_bundle["genome"]
        # Re-evaluate champion on resume so newly added telemetry fields (castle_remaining, bld_counts, mean_stock) are always fresh!
        champ_eval = evaluate_genome(champion, args.seats, seeds, args.days)
        _atomic_write_json(champ_path, {"genome": champion, "eval": champ_eval})
        library = json.loads(lib_path.read_text(encoding="utf-8"))
        last_logged_gen = int(champion.get("generation", 0))
        if log_path.exists():
            for ln in log_path.read_text(encoding="utf-8").splitlines()[-10:]:
                try:
                    rec = json.loads(ln)
                    last_logged_gen = max(last_logged_gen, int(rec.get("gen", 0)))
                    st_tag = "ACCEPTED" if rec.get("accepted") else "REJECTED"
                    best_sc = rec.get("best_candidate_score", rec.get("mean_score", 0))
                    prior_history.append(
                        f"Gen {rec.get('gen')} {st_tag} (champ={rec.get('mean_score', 0):,.0f}, best_cand={best_sc:,.0f}): "
                        f"{str(rec.get('description') or '')[:95]}"
                    )
                except Exception:
                    pass
        start_gen = max(int(champion.get("generation", 0)), last_logged_gen) + 1
        print(
            f"[resume] Loaded champion {champion['id']} (N={args.seats}, mean_score={champ_eval['mean_score']:,.1f}, "
            f"sc/ag={champ_eval['mean_score_per_agent']:,.1f}, patch_mode={args.patch_mode}) | starting at Gen {start_gen}",
            flush=True,
        )
    else:
        seed_dirs = args.seed_runs if args.seed_runs else [ROOT / p for p in DEFAULT_SEED_RUNS]
        seed_webs = extract_llm_seed_webs(seed_dirs)
        if not seed_webs:
            raise SystemExit("No valid real LLM seed webs found on disk!")
        print(f"[gen0] Evaluating {len(seed_webs)} real LLM E-10 webs at N={args.seats} on seeds {seeds}...", flush=True)

        scored: list[tuple[dict, dict]] = []
        with ProcessPoolExecutor(max_workers=args.eval_workers) as pool:
            futs = [pool.submit(_eval_worker, (g, args.seats, seeds, args.days)) for g in seed_webs]
            for fut in as_completed(futs):
                g, ev = fut.result()
                scored.append((g, ev))
                print(
                    f"  [gen0] {g['id']:<38s} valid={ev['valid']} sc/ag={ev['mean_score_per_agent']:>9,.1f} "
                    f"tot={ev['mean_score']:>10,.0f} debt={ev.get('mean_debt_seats', '?')} GH={ev.get('mean_gh', '?')} "
                    f"L4H={ev.get('mean_l4h', '?')} ({ev['wall_sec']}s)",
                    flush=True,
                )

        valid_scored = [(g, ev) for g, ev in scored if ev["valid"]]
        valid_scored.sort(key=lambda x: x[1]["mean_score"], reverse=True)
        if not valid_scored:
            raise SystemExit("Zero valid Gen-0 webs!")

        champion, champ_eval = valid_scored[0]
        library = [{"genome": g, "eval": ev} for g, ev in valid_scored[:8]]
        _atomic_write_json(champ_path, {"genome": champion, "eval": champ_eval})
        _atomic_write_json(lib_path, library)
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(json.dumps({
                "gen": 0,
                "accepted": True,
                "champion_id": champion["id"],
                "mean_score": champ_eval["mean_score"],
                "mean_score_per_agent": champ_eval["mean_score_per_agent"],
                "debt": champ_eval["mean_debt_seats"],
                "gh": champ_eval["mean_gh"],
                "l4h": champ_eval["mean_l4h"],
                "description": champion["description"],
            }) + "\n")
        print(
            f"\n[gen0 WINNER] {champion['id']} | mean_score={champ_eval['mean_score']:,.1f} "
            f"({champ_eval['mean_score_per_agent']:,.1f}/ag) | debt={champ_eval['mean_debt_seats']}/{args.seats}",
            flush=True,
        )
        start_gen = 1

    if args.seed_only:
        return

    # Initialize real LLM mutator backend(s)
    backends = [RN.real_backends({f"Mutator-{i}": args.model})[f"Mutator-{i}"] for i in range(args.candidates)]
    system_manual = _compact_manual_e10_spec()
    history_summary = prior_history if prior_history else [
        f"Gen 0 ({champion['id']}): score={champ_eval['mean_score']:,.0f} ({champ_eval['mean_score_per_agent']:,.1f}/ag) — {champion['description'][:100]}"
    ]

    for gen in range(start_gen, start_gen + args.generations):
        t_gen = time.perf_counter()
        print(f"\n=== GENERATION {gen} (Champion: {champion['id']} @ {champ_eval['mean_score']:,.0f} [{champ_eval['mean_score_per_agent']:,.1f}/ag] | mode={args.patch_mode}) ===", flush=True)

        lib_pairs = [(item["genome"], item["eval"]) for item in library]
        cand_is_patch = [
            (args.patch_mode == "patch") or (args.patch_mode == "hybrid" and (ci < max(1, args.candidates - 1)))
            for ci in range(args.candidates)
        ]
        prompts = [
            build_mutation_prompt(
                champion=champion,
                champ_eval=champ_eval,
                library_elites=lib_pairs,
                n_seats=args.seats,
                gen_idx=gen,
                cand_idx=ci,
                history_summary=history_summary,
                surgical_patch=cand_is_patch[ci],
            )
            for ci in range(args.candidates)
        ]

        # 1. Propose K candidate mutations in parallel via LLM
        proposed: list[dict] = []
        with ThreadPoolExecutor(max_workers=args.candidates) as tpool:
            futs = [
                tpool.submit(
                    propose_candidate,
                    backends[ci],
                    system_manual,
                    prompts[ci],
                    gen_idx=gen,
                    cand_idx=ci,
                    champion=champion,
                    surgical_patch=cand_is_patch[ci],
                )
                for ci in range(args.candidates)
            ]
            for ci, fut in enumerate(as_completed(futs)):
                g, err = fut.result()
                if g is not None:
                    proposed.append(g)
                    print(f"  [propose] {g['id']}: {len(g['policies'])} pols, {len(g['signals'])} sigs, roles={len(g.get('role_variants') or {})} — {g['description'][:90]}", flush=True)
                else:
                    print(f"  [propose] FAILED: {err}", flush=True)

        if not proposed:
            print(f"  [gen {gen}] No valid JSON proposals; retaining champion.", flush=True)
            continue

        # 2. Evaluate all K proposals in parallel via bit-exact `fast_sim`
        eval_results: list[tuple[dict, dict]] = []
        with ProcessPoolExecutor(max_workers=min(args.eval_workers, len(proposed))) as ppool:
            efuts = [ppool.submit(_eval_worker, (g, args.seats, seeds, args.days)) for g in proposed]
            for fut in as_completed(efuts):
                g, ev = fut.result()
                eval_results.append((g, ev))
                print(
                    f"  [eval] {g['id']}: valid={ev['valid']} sc/ag={ev['mean_score_per_agent']:>9,.1f} "
                    f"tot={ev['mean_score']:>10,.0f} debt={ev.get('mean_debt_seats', '?')} GH={ev.get('mean_gh', '?')} "
                    f"L4H={ev.get('mean_l4h', '?')} nodes={ev.get('max_nodes_seat', '?')}/{ev.get('node_limit', '?')} ({ev['wall_sec']}s)",
                    flush=True,
                )

        # 3. STRICT MONOTONIC SELECTION ON EXACT SCORE
        valid_cands = [(g, ev) for g, ev in eval_results if ev["valid"]]
        valid_cands.sort(key=lambda x: x[1]["mean_score"], reverse=True)
        accepted = False
        best_c_score = valid_cands[0][1]["mean_score"] if valid_cands else -1e9
        best_c_desc = valid_cands[0][0]["description"] if valid_cands else "all invalid"

        if valid_cands and valid_cands[0][1]["mean_score"] > champ_eval["mean_score"]:
            old_sc = champ_eval["mean_score"]
            champion, champ_eval = valid_cands[0]
            accepted = True
            library.append({"genome": champion, "eval": champ_eval})
            library.sort(key=lambda x: x["eval"]["mean_score"], reverse=True)
            library = library[:12]
            _atomic_write_json(champ_path, {"genome": champion, "eval": champ_eval})
            _atomic_write_json(lib_path, library)
            gain = champ_eval["mean_score"] - old_sc
            msg = (
                f"Gen {gen} ACCEPTED ({champion['id']}): score={champ_eval['mean_score']:,.0f} (+{gain:,.0f}, "
                f"{champ_eval['mean_score_per_agent']:,.1f}/ag) — {champion['description'][:100]}"
            )
            print(f"  >>> NEW CHAMPION! {msg}", flush=True)
            history_summary.append(msg)
        else:
            err_snips = []
            for g_r, ev_r in valid_cands[:2]:
                errs = (ev_r.get("per_seed") or [{}])[0].get("policy_errors") or []
                if errs:
                    err_snips.append(f"{g_r['id']} errs={errs[:2]}")
            err_tag = f" | COMPILE/LOG ERRORS: {'; '.join(err_snips)}" if err_snips else ""
            delta_tag = _milestone_delta_tag(valid_cands[0][1], champ_eval) if valid_cands else ""
            msg = f"Gen {gen} REJECTED (best={best_c_score:,.0f} <= champ={champ_eval['mean_score']:,.0f}): {best_c_desc[:80]}{delta_tag}{err_tag}"
            print(f"  [keep] {msg}", flush=True)
            history_summary.append(msg)

        with open(log_path, "a", encoding="utf-8") as f:
            f.write(json.dumps({
                "gen": gen,
                "accepted": accepted,
                "champion_id": champion["id"],
                "mean_score": champ_eval["mean_score"],
                "mean_score_per_agent": champ_eval["mean_score_per_agent"],
                "best_candidate_score": best_c_score,
                "debt": champ_eval["mean_debt_seats"],
                "gh": champ_eval["mean_gh"],
                "l4h": champ_eval["mean_l4h"],
                "wall_sec": round(time.perf_counter() - t_gen, 1),
                "description": champion["description"] if accepted else best_c_desc,
            }) + "\n")

    print(
        f"\nDONE Evolution ({args.generations} gens) -> Champion {champion['id']} @ "
        f"{champ_eval['mean_score']:,.0f} ({champ_eval['mean_score_per_agent']:,.1f}/ag)",
        flush=True,
    )


if __name__ == "__main__":
    main()
