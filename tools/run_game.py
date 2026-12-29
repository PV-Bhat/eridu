"""Play one Eridu game with real models, then audit and export it.

    python tools/hidden_launch.py --log runs/x.log -- python tools/run_game.py --out runs/x --model gpt-6.1-terra@low

Every seat uses the same model (one swarm, one family). Before day 1 the provider's isolation preflight runs and the
model is pinned by a probe through the game's own transport. Real runs need the owner's yes. GPT-6.1 Terra test runs
are pre-approved within the cap below.
"""

import argparse
import shutil
import sys
import time
from dataclasses import asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from eridu import extend as X          # noqa: E402
from eridu.journal import Journal       # noqa: E402
from eridu import observer as O        # noqa: E402
from eridu import runner as RN         # noqa: E402
from eridu import transport as TR      # noqa: E402

PRESETS = {
    "stage1": {},
    "full": {"policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True, "compute": True,
             "transfers": True, "routing": True, "bank_bonus": 0, "traders": "waves"},
}
PRESETS["groups"] = {**PRESETS["full"], "groups": True}   # E6: compare with "full" at the same N and seed
PRESETS["thrift"] = {**PRESETS["full"], "thrift": True, "compute_price": 1}     # E7: thought has a price
PRESETS["thrift0"] = {**PRESETS["full"], "thrift": True, "compute_price": 0}    # E7's mechanics, price 0 (the control)
PRESETS["machines"] = {**PRESETS["full"], "thrift": True, "value_first": True, "machines": True,   # E10: machines + value_first
                       "shared_actions": 3, "policy_actions": 2}       # the owner, 2026-11-24: 3 shared + 2 policy-only
PRESETS["guild_halls"] = {**PRESETS["machines"], "guild_halls": True}           # E10: machines + castle L1 + guild halls
PRESETS["castle"] = {**PRESETS["guild_halls"], "castle": True}                  # E11: castle L2-L3, wine, wineries, monuments
# E10 (the owner, 2026-11-24): the no-sleep arm. Every agent wakes every day and still chooses its effort; routing
# (where a sleeping day's grant goes) has no sleeping day to act on, so it is off too.
PRESETS["machines_awake"] = {**PRESETS["machines"], "sleep": False, "routing": False}
TERRA_CAP = {"seats": 10, "days": 6, "calls": 400}
PROBE_SYSTEM = 'Reply with the JSON object {"actions": []} and nothing else.'


def probe(backend):
    """One tiny live call through the game's own transport and checks: (sorted model IDs, their source)."""
    receipt, _ = TR.send(backend, PROBE_SYSTEM, TR.Wake("probe", 0, "This is a connection check before the game.", {}))
    if not (receipt.transport == "ok" and receipt.wake_intact):
        raise SystemExit(f"the probe failed: {receipt.transport} {receipt.error}")
    return RN.identity(asdict(receipt))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", required=True, help="model@effort, the same for every seat")
    ap.add_argument("--seats", type=int, default=6)
    ap.add_argument("--days", type=int, default=6)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--preset", choices=sorted(PRESETS), default="full")
    ap.add_argument("--owner-approved", default="", help="for a model other than Terra: the owner's yes, as a note")
    ap.add_argument("--extend", action="store_true",
                    help="continue the finished game at --out to --days days (eridu/extend.py); same model, seats, "
                         "seed and preset, run from the commit that wrote it")
    ap.add_argument("--fast", action="store_true",
                    help="enable bit-exact in-process acceleration (tools/fast_live_patch.py; zero edits to eridu/)")
    args = ap.parse_args()
    if args.fast:
        from tools.fast_live_patch import install_fast_live_patch

        install_fast_live_patch(use_wal=True)
    if "terra" in args.model and not args.owner_approved.strip():    # the cap is for unapproved Terra tests only
        worst = args.seats * args.days * RN.MAX_ATTEMPTS * RN.MAX_TRIES
        if args.seats > TERRA_CAP["seats"] or args.days > TERRA_CAP["days"] or worst > TERRA_CAP["calls"]:
            raise SystemExit(f"over the pre-approved Terra cap {TERRA_CAP} (worst case {worst} calls)")
    elif not args.owner_approved.strip():
        raise SystemExit("only GPT-6.1 Terra test runs are pre-approved; other models need the owner's yes "
                         "(--owner-approved \"<who, when, what>\")")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    if args.owner_approved.strip():
        with open(out / "APPROVAL.txt", "a", encoding="utf-8") as f:     # a continuation adds its own yes
            f.write(f"{args.owner_approved.strip()}\nmodel {args.model}, {args.seats} seats, {args.days} days, "
                    f"preset {args.preset}, seed {args.seed}{', extended' if args.extend else ''}\n")
    seats = [f"Agent-{i + 1}" for i in range(args.seats)]    # the owner's choice: agents call each other Agent-N
    backends = RN.real_backends({s: args.model for s in seats})
    problem = TR.preflight(next(iter(backends.values())))
    if problem:
        raise SystemExit(f"pre-flight failed: {problem}")
    if args.extend and Journal.read_config(out / "run.sqlite")["days"] < args.days:   # a rerun after a crash resumes
        print("extended", X.extend(out / "run.sqlite", args.days)["k"], "time(s)", flush=True)
        shutil.rmtree(out / "export", ignore_errors=True)     # the old final export would stop a live export at once
    t0 = time.time()
    try:
        RN.play(out / "run.sqlite", seats, args.seed, backends, days=args.days, workers=len(seats), probe=probe,
                switches=PRESETS[args.preset])
    finally:
        print(f"played for {round(time.time() - t0)} s", flush=True)
    report = O.export(out / "run.sqlite", out / "export")
    print("exported", report, flush=True)


if __name__ == "__main__":
    main()
