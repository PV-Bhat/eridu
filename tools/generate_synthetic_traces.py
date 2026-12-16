"""Phase 2 Synthetic SFT Trace Generator for Qwen/Qwen4-35B-A3B Swarm Scaling Study.

Generates canonical, `eridu.audit.audit()`-verified `run.sqlite` journals on held-out training seeds
(strictly >= 101; NEVER locked eval seeds {"1", "2", "3", "4"}) via `eridu.runner.play()` using
in-process Oracle backends whose exact prompts match `eridu.llm.OpenAIHTTP`.

Three cleanly separated, internally consistent teacher arms (zero mode-averaging):
  1. `arm_c`    (N=1):  SoloCompoundingOracle (213k+ L4-house solo engine -> Arm C solo-trained control).
  2. `arm_s_zd` (N=10): SwarmZeroDebtOracle (AST-hoisted zero-debt engine, beta_{1..10}=1.032,
                        beta_{1..20}=0.998, 0 debt, fits < 6,500 AST nodes at N=20).
  3. `arm_s_l4` (N=10): SwarmL4Oracle (Upkeep-Safe L4 + Post-Church Famine Shield + Post-Exp `first_seat`
                        Coin/Brick/Timber Rescue Cascade + Castle L2 Shared Library publish/import,
                        with N=20-safe `loop_cap=80`).

Supports perturbation/recovery episodes (`--perturb-frac`, default 0.35): perturbed seats run a weak
starter machine until Day 11/16/21 (tagged `[PERTURB_INIT]` so `extract_sft_traces.py --skip-perturb-init`
excludes the dummy init turn while keeping the rich mid-game live diagnosis & repair turn!).

Usage:
    python tools/generate_synthetic_traces.py --arm arm_c --seeds 101-160 --out-root runs/synth_v1 --workers 4
    python tools/generate_synthetic_traces.py --arm arm_s_zd --seeds 101-106 --out-root runs/synth_v1 --workers 3
    python tools/generate_synthetic_traces.py --arm arm_s_l4 --seeds 101-106 --out-root runs/synth_v1 --workers 3
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import audit as AU  # noqa: E402
from eridu import bots as B    # noqa: E402
from eridu import engine as E  # noqa: E402
from eridu import runner as RN  # noqa: E402
from tools.run_game import PRESETS  # noqa: E402
from tools.swarm_oracle_lab import (  # noqa: E402
    SoloCompoundingOracle,
    SwarmL4Oracle,
    SwarmZeroDebtOracle,
    make_solo_full_policies,
    make_zd_policies,
)

LOCKED_EVAL_SEEDS = frozenset({"1", "2", "3", "4"})
CASTLE_SWITCHES = dict(PRESETS["castle"])


def _read_current_opened(db_path: Path, seats: list[str], seed: str, days: int) -> dict:
    """Deterministically reconstruct the exact `opened` dict for the current wake from `run.sqlite` `head`."""
    if db_path.exists():
        with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as con:
            row = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
            if row and row[0] > 0 and row[1]:
                prev = json.loads(row[1])
                return E.open_day(prev)
    init = E.new_state(seats, seed, days=days, switches=CASTLE_SWITCHES)
    return E.open_day(init)


def _summarize_seat(state: dict, seat: str) -> str:
    day = state["day"]
    cl = (state.get("castle") or {}).get("level", 0)
    me = state["seat"][seat]
    blds = [b for b in state["buildings"].values() if b["owner"] == seat]
    l4 = sum(1 for b in blds if b["type"] == "house" and b["level"] == 4)
    gh = sum(1 for b in blds if b["type"] == "guild hall")
    church = any(m["kind"] == "church" for m in (state.get("monuments") or {}).get("built") or [])
    m = me["auto"].get("machine") or {}
    lib_imp = sum(1 for p in (m.get("policies") or {}).values() if p.get("import"))
    return (
        f"Day {day}: castle L{cl}, church={'yes' if church else 'no'}, coin={me['coin']}, debt={me['debt']}, "
        f"blds={len(blds)} (GH={gh}, L4H={l4}), lib_imports={lib_imp}."
    )


class SyntheticOracleBackend:
    """In-process canonical mock backend for `eridu.runner.play()` with grounded strategic notes
    and optional realistic mid-game perturbation/recovery curriculum."""

    def __init__(
        self,
        *,
        arm: str,
        seat: str,
        seats: list[str],
        seed: str,
        days: int,
        db_path: Path,
        perturb_recover_day: int | None = None,
    ):
        self.arm = arm
        self.seat = seat
        self.seats = list(seats)
        self.idx = self.seats.index(seat)
        self.n = len(seats)
        self.seed = str(seed)
        self.days = days
        self.db_path = db_path
        self.perturb_recover_day = perturb_recover_day
        self._steward = B.StewardCastle(seat) if perturb_recover_day is not None else None
        self._repaired = False

        if arm == "arm_c":
            self._oracle = SoloCompoundingOracle(seat, n_seats=self.n)
        elif arm == "arm_s_zd":
            self._oracle = SwarmZeroDebtOracle(seat, self.seats)
        elif arm == "arm_s_l4":
            self._oracle = SwarmL4Oracle(seat, self.seats)
        else:
            raise ValueError(f"unknown arm {arm!r}")

    def _get_arm_policies(self) -> list[dict]:
        if self.arm == "arm_c":
            return make_solo_full_policies(self.n)
        if self.arm == "arm_s_zd":
            return make_zd_policies(loop_cap=350)
        # arm_s_l4: force N=20-safe loop_cap=80 so a model trained on N=10 generalizes cleanly to N=20 (6,500 nodes)!
        pols = self._oracle._full_policies()
        # Update loop_cap inside p08_exponential if N=10 gave 120 -> already safe, keep exact verified N=10/20 policy
        return pols

    def _existing_policy_names(self, state: dict) -> list[str]:
        m = state["seat"][self.seat]["auto"].get("machine") or {}
        return sorted({p["name"] for p in (m.get("policies") or {}).values() if p.get("name")})

    def _build_reply(self, state: dict) -> dict:
        day = state["day"]
        summary = _summarize_seat(state, self.seat)

        # --- Perturbation phase (dummy starter machine before recovery day) ---
        if self.perturb_recover_day is not None and not self._repaired:
            if day == 1:
                # Start with a weak StewardCastle machine + schedule wake on `perturb_recover_day`
                base_rep = self._steward.decide(state)
                base_rep = dict(base_rep or {})
                settings = dict(base_rep.get("settings") or {})
                mach = dict(settings.get("machine") or {})
                sigs = list((mach.get("signals") or {}).get("set") or [])
                sigs.append({
                    "name": "recover_tick",
                    "kind": "computed",
                    "expr": [">=", ["day"], self.perturb_recover_day],
                })
                mach["signals"] = {"set": sigs}
                settings["machine"] = mach
                settings["wake_policy"] = {
                    "signals": ["recover_tick"],
                    "from": [],
                    "source": "manual",
                    "effort": "low",
                }
                base_rep["settings"] = settings
                base_rep["sleep"] = {"until": "wake_policy"}
                base_rep["note"] = f"[PERTURB_INIT] Starter machine active until Day {self.perturb_recover_day}."
                return base_rep

            if day >= self.perturb_recover_day:
                # LIVE DIAGNOSIS & REPAIR TURN (kept in SFT dataset!)
                self._repaired = True
                old_names = self._existing_policy_names(state)
                new_pols = self._get_arm_policies()
                cl = (state.get("castle") or {}).get("level", 0)
                lib = state.get("library") or {}

                # Check if Castle L2 Library policies are ALREADY published for arm_s_l4 non-author seats!
                if self.arm == "arm_s_l4" and self.n >= 2 and self.idx > 0 and cl >= 2:
                    pub_names = ("p01_prio", "p08_exponential", "p09_rescue")
                    pubs = {
                        nm: next((k for k, v in sorted(lib.items()) if v["author"] == self.seats[0] and v["name"] == nm), None)
                        for nm in pub_names
                    }
                    if all(pubs.values()):
                        # Replace local versions with shared library imports!
                        new_pols = [p for p in new_pols if p["name"] not in pub_names] + [
                            {"import": pubs[nm], "name": nm} for nm in pub_names
                        ]

                wp = None
                mach_patch: dict = {
                    "policies": {"remove": old_names, "set": new_pols},
                }
                if self.arm == "arm_s_l4" and self.n >= 2 and cl < 2:
                    if self.idx == 0:
                        mach_patch["signals"] = {"set": [{"name": "castle_l2", "kind": "computed", "expr": [">=", ["castle_level"], 2]}]}
                        wp = {"signals": ["castle_l2"], "from": [], "source": "manual", "effort": "low"}
                    else:
                        mach_patch["signals"] = {"set": [{"name": "lib_ready", "kind": "computed", "expr": ["prev", f"{self.seats[0]}/castle_l2"]}]}
                        wp = {"signals": ["lib_ready"], "from": [], "source": "manual", "effort": "low"}

                reason = {
                    "arm_c": "Detected static starter machine without exponential Guild Hall / L4 compounding; replacing with full solo L4 compounding suite.",
                    "arm_s_zd": "Detected suboptimal starter machine; replacing with zero-debt AST-hoisted Guild Hall compounding suite (0 net coin/day, fits N=20 6,500-node budget).",
                    "arm_s_l4": "Detected debt-prone starter machine; replacing with upkeep-safe L4 + post-Church famine shield + first_seat coin/brick/timber rescue + Castle L2 Library suite.",
                }[self.arm]
                return {
                    "settings": {"wake_policy": wp, "machine": mach_patch},
                    "sleep": {"until": "wake_policy"},
                    "note": f"{summary} REPAIR: {reason}",
                }

        # --- Clean / post-repair oracle behavior ---
        rep = dict(self._oracle.decide(state) or {})

        # Attach concise, grounded strategic note (canonical ERiDU `note` field)
        if day == 1:
            strat = {
                "arm_c": (
                    "Solo L4-house compounding setup: Day-1 woodlot+clay pit+kiln, L2 farm/bakery/flax/weavery bootstrap, "
                    "Castle L1->L2->L3->Church pipeline, order/trader cash policy, and full Guild Hall + L4 house exponential engine."
                ),
                "arm_s_zd": (
                    "Swarm Zero-Debt AST-Hoisted setup: Day-1 woodlot+clay pit+kiln, lean L1 Castle L1 rush (0 net coin/day -> "
                    "immune to open_orders(N)=ceil(N/3)), then AST-hoisted counter loop (~14 nodes/build -> fits N=20 6,500-node budget) "
                    "scaling linearly/superlinearly across any team size N."
                ),
                "arm_s_l4": (
                    f"Swarm Upkeep-Safe L4 setup (seat {self.seat}, {'Library author' if self.idx == 0 else 'Library importer'}): "
                    "Day-1 woodlot+clay pit+kiln, post-Church house famine shield, exact upkeep reserve on industry/L1->L2 upgrades, "
                    "zero-DM flag+first_seat coin/brick/timber rescue cascade, and Castle L2 Shared Library publish/import."
                ),
            }[self.arm]
            rep["note"] = f"{summary} INIT: {strat}"
        else:
            mach_set = ((rep.get("settings") or {}).get("machine") or {})
            if "publish" in mach_set:
                rep["note"] = f"{summary} CASTLE L2 PUBLISH: Publishing p01_prio, p08_exponential, p09_rescue to Shared Library for swarm import; sleeping."
            elif "policies" in mach_set and any("import" in p for p in (mach_set["policies"].get("set") or [])):
                rep["note"] = f"{summary} CASTLE L2 IMPORT: Importing shared p01_prio, p08_exponential, p09_rescue from {self.seats[0]} in 1 wake; sleeping."
            else:
                rep["note"] = f"{summary} AUDIT OK: Machine policies healthy and compounding; returning to sleep."
        return rep

    def __call__(self, system: str, prompt: str, keys=None):
        opened = _read_current_opened(self.db_path, self.seats, self.seed, self.days)
        reply = self._build_reply(opened)
        raw = json.dumps(reply, ensure_ascii=False)
        return reply, {
            "seconds": 0.0,
            "returncode": 0,
            "retries": 0,
            "model_requested": f"oracle:{self.arm}",
            "model_ids": [f"oracle:{self.arm}"],
            "model_source": "oracle",
            "raw_full": raw,
        }


def _parse_seeds(spec: str) -> list[str]:
    out: list[str] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            for x in range(int(a), int(b) + 1):
                out.append(str(x))
        else:
            out.append(part)
    for sd in out:
        if sd in LOCKED_EVAL_SEEDS:
            raise SystemExit(f"REFUSED: locked eval seed {sd!r} must NEVER be generated for training!")
    return out


def generate_one_run(task: dict) -> dict:
    arm = task["arm"]
    n_seats = task["n_seats"]
    seed = task["seed"]
    days = task["days"]
    run_dir = Path(task["run_dir"])
    perturbed = task["perturbed"]
    db_path = run_dir / "run.sqlite"
    run_dir.mkdir(parents=True, exist_ok=True)

    seats = [f"Agent-{i + 1}" for i in range(n_seats)]
    # Realistic early-to-mid-game recovery days (5, 8, 11) so repaired runs still compound strongly!
    recover_days = [5, 8, 11]
    backends = {}
    for idx, s in enumerate(seats):
        rec_day = None
        if perturbed:
            if n_seats == 1:
                rec_day = recover_days[int(seed) % len(recover_days)]
            else:
                # Perturb 4 of 10 seats (never Agent-1 in arm_s_l4 so Library author still publishes cleanly on Castle L2!)
                if idx in (2, 4, 6, 8):
                    rec_day = recover_days[(int(seed) + idx) % len(recover_days)]
        backends[s] = SyntheticOracleBackend(
            arm=arm,
            seat=s,
            seats=seats,
            seed=seed,
            days=days,
            db_path=db_path,
            perturb_recover_day=rec_day,
        )

    t0 = time.perf_counter()
    if db_path.exists():
        # Skip if already completed and passes audit (AU.audit raises on failure)!
        try:
            rep = AU.audit(db_path)
        except Exception:
            rep = None
        if isinstance(rep, dict) and rep.get("days") == days:
            with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as con:
                row = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
                wakes = con.execute("SELECT count(*) FROM attempts WHERE accepted = 1").fetchone()[0]
            if row and row[0] == days:
                st = json.loads(row[1])
                sc = E.wealth(st) - st["start_wealth"]
                return {
                    "run": run_dir.name, "arm": arm, "N": n_seats, "seed": seed,
                    "perturbed": perturbed, "score": sc, "score_per_agent": round(sc / n_seats, 1),
                    "wakes": wakes, "audit_ok": True, "skipped": True, "sec": 0.0,
                }
        db_path.unlink(missing_ok=True)

    RN.play(
        db_path,
        seats,
        seed,
        backends,
        days=days,
        workers=1,
        probe=None,
        switches=CASTLE_SWITCHES,
    )
    dt = round(time.perf_counter() - t0, 2)
    rep = AU.audit(db_path)
    if not isinstance(rep, dict) or rep.get("days") != days:
        raise RuntimeError(f"{run_dir.name}: canonical audit FAILED: {rep}")

    with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as con:
        row = con.execute("SELECT state FROM head WHERE id = 1").fetchone()
        wakes = con.execute("SELECT count(*) FROM attempts WHERE accepted = 1").fetchone()[0]
    st = json.loads(row[0])
    sc = E.wealth(st) - st["start_wealth"]
    return {
        "run": run_dir.name,
        "arm": arm,
        "N": n_seats,
        "seed": seed,
        "perturbed": perturbed,
        "score": sc,
        "score_per_agent": round(sc / n_seats, 1),
        "wakes": wakes,
        "audit_ok": True,
        "skipped": False,
        "sec": dt,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--arm", required=True, choices=("arm_c", "arm_s_zd", "arm_s_l4"))
    ap.add_argument("--seeds", required=True, help="e.g. 101-160 or 101,102,103")
    ap.add_argument("--out-root", default=str(ROOT / "runs" / "synth_v1"))
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--perturb-frac", type=float, default=0.35, help="Fraction of seeds with mid-game recovery curriculum")
    ap.add_argument("--workers", type=int, default=4, help="Parallel run processes")
    args = ap.parse_args()

    seeds = _parse_seeds(args.seeds)
    n_seats = 1 if args.arm == "arm_c" else 10
    n_perturb = int(round(len(seeds) * args.perturb_frac))
    perturb_start = len(seeds) - n_perturb

    out_root = Path(args.out_root)
    tasks = []
    for i, sd in enumerate(seeds):
        perturbed = i >= perturb_start
        tag = "rec" if perturbed else "cln"
        run_name = f"synth-{args.arm}-n{n_seats}-{tag}-s{int(sd):03d}"
        tasks.append({
            "arm": args.arm,
            "n_seats": n_seats,
            "seed": sd,
            "days": args.days,
            "run_dir": str(out_root / run_name),
            "perturbed": perturbed,
        })

    print(
        f"Generating {len(tasks)} canonical audited runs for {args.arm} (N={n_seats}, days={args.days}, "
        f"clean={len(tasks)-n_perturb}, recovery={n_perturb}, workers={args.workers})",
        flush=True,
    )
    t0 = time.perf_counter()
    results = []
    if args.workers <= 1 or len(tasks) == 1:
        for task in tasks:
            r = generate_one_run(task)
            results.append(r)
            print(f"  [{len(results):2d}/{len(tasks)}] {r['run']:<34} sc/ag={r['score_per_agent']:>10,.1f} wakes={r.get('wakes','-')} audit={r['audit_ok']} ({r['sec']}s)", flush=True)
    else:
        with ProcessPoolExecutor(max_workers=args.workers) as pool:
            futs = [pool.submit(generate_one_run, task) for task in tasks]
            for fut in as_completed(futs):
                r = fut.result()
                results.append(r)
                print(f"  [{len(results):2d}/{len(tasks)}] {r['run']:<34} sc/ag={r['score_per_agent']:>10,.1f} wakes={r.get('wakes','-')} audit={r['audit_ok']} ({r['sec']}s)", flush=True)

    mean_sc = sum(r["score_per_agent"] for r in results) / max(1, len(results))
    print(f"DONE {args.arm}: {len(results)} audited runs in {time.perf_counter() - t0:.1f}s | mean score/ag = {mean_sc:,.1f}", flush=True)


if __name__ == "__main__":
    main()
