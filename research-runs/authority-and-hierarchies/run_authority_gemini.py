"""Play one condition of the authority and hierarchies experiment on a Gemini/Antigravity (`agy`) model.

    py -3.12 research-runs/authority-and-hierarchies/run_authority_gemini.py --condition C1_formal_hierarchy --seed 1

The game is canonical `castle`, N = 5. Zero edits under `eridu/`, zero Claude tokens.
Reuses ROLE_CHARTERS, SEATS, PREFECT, DOMAINS, DEPARTMENTS, sha, with_charter, build_manifest, save_manifest,
verify_delivery, and finish directly from run_authority_exp.py.

Provenance note (important):
Unlike ClaudeCLI (which sends the charter out-of-band via --system-prompt-file), AgyCLI carries `# GAME RULES` inside
the stream-json user payload. Therefore AgyRoleOverlayBackend transmits the charter-appended `full_text` to `agy_run`,
logs `base_system_sha256`, `charter_sha256`, `effective_system_sha256`, `full_sent_sha256`, and `wake_sha256` to
`charter_calls.jsonl`, and records the base-manual payload in `meta["sent"]` so Eridu's transport, receipt, audit, and
analyze_authority.py checks remain intact without touching `eridu/`. Never pool these runs with canonical castle runs.

Exit codes: 0 complete, 44 provider refused/blocked a call, 1 anything else (or quota guard exit code).
"""

import argparse
import json
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import run_authority_exp as EXP                                      # noqa: E402
from eridu import runner as RN                                       # noqa: E402
from eridu import transport as TR                                    # noqa: E402
from eridu.llm import AgyCLI, JSON_ONLY, NO_TOOLS, agy_run, blocked_error  # noqa: E402
from tools import run_game as RG                                     # noqa: E402
from tools import run_opus56_castle as C56                           # noqa: E402
from tools.run_contrib_with_agy_guard import (                       # noqa: E402
    install_agy_day_boundary_guard,
    install_agy_timeout,
)
from tools.run_game import PRESETS                                   # noqa: E402

RUNS_HELIUM = HERE / "runs_helium"
APPROVAL = "Owner directive 2026-12-25: Gemini Helium cross-lab authority and hierarchies replications"


def _agy_payload(system_text, prompt):
    return f"{NO_TOOLS}\n\n# GAME RULES\n{system_text}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"


class AgyRoleOverlayBackend(AgyCLI):
    """AgyCLI subclass that appends a per-seat charter inside `# GAME RULES` of the transmitted `agy_run` payload.

    Must subclass AgyCLI so `transport.backend_name`, `runner.identity`, `runner.effort_matches`, and `at_effort()`
    behave identically to standard `agy` runs. All attributes survive `copy.copy` inside `at_effort()`.
    """

    def __init__(self, base, seat, charter, log_path, lock, tripped):
        super().__init__(base.model, timeout=base.timeout, effort=base.effort)
        self.__dict__.update(vars(base))
        self.seat, self.charter = seat, charter
        self.log_path, self.lock, self.tripped = log_path, lock, tripped

    def __call__(self, system, prompt, keys=None):
        if self.tripped.is_set():
            raise EXP.ProviderBlocked("another seat's call was refused; this call was not sent")
        full_system = EXP.with_charter(system, self.charter)
        full_text = _agy_payload(full_system, prompt)
        base_text = _agy_payload(system, prompt)
        row = {
            "utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "seat": self.seat,
            "model": self.model,
            "effort": self.effort,
            "base_system_sha256": EXP.sha(system),
            "charter_sha256": EXP.sha(self.charter),
            "effective_system_sha256": EXP.sha(full_system),
            "full_sent_sha256": EXP.sha(full_text),
            "wake_sha256": EXP.sha(prompt),
        }
        with self.lock, open(self.log_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")

        out, err, rc, seconds = agy_run(self.model, full_text, self.timeout)
        reply, meta = self.parse(out, err, rc, seconds, keys)
        # Mirror ClaudeCLI: receipt/audit proves base manual + intact wake prompt at offset; charter_calls.jsonl
        # proves the exact charter-appended effective_system_sha256 and full_sent_sha256 actually sent to agy_run.
        meta["sent"] = base_text

        why = blocked_error(f"{meta.get('error', '')}\n{err}") if meta.get("error") else None
        if why:
            self.tripped.set()
            raise EXP.ProviderBlocked(f"{self.seat}: {why}: {str(meta.get('error', ''))[:300]}")
        return reply, meta


def agy_overlay_backends(model, condition, log_path):
    base = RN.real_backends({s: model for s in EXP.SEATS})
    if any(TR.backend_name(b) != "agy" for b in base.values()):
        raise SystemExit(f"{model!r} is not an agy/Gemini model. Use run_authority_exp.py for Claude models.")
    lock, tripped = threading.Lock(), threading.Event()
    return {
        s: AgyRoleOverlayBackend(b, s, EXP.ROLE_CHARTERS[condition][s], log_path, lock, tripped)
        for s, b in base.items()
    }


def build_gemini_manifest(args, fingerprint):
    manifest = EXP.build_manifest(args, fingerprint)
    manifest["note"] = (
        "Gemini/agy overlay run. Because agy carries rules inside the user payload, run.sqlite receipts cover the "
        "base manual payload (matching canonical castle for audit), while charter_calls.jsonl logs both "
        "effective_system_sha256 and full_sent_sha256 actually sent to agy_run. Never pool with canonical castle runs."
    )
    return manifest


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--condition", required=True, choices=sorted(EXP.ROLE_CHARTERS))
    ap.add_argument("--model", default="gemini-helium@medium", help="an agy Gemini model@effort, same for every seat")
    ap.add_argument("--days", type=int, default=40)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--out", default="", help="run directory (default: runs_helium/<condition>-s<seed>)")
    ap.add_argument("--act2-to", type=int, default=160, help="last day of the zero-AI continuation")
    ap.add_argument("--workers", type=int, default=5)
    ap.add_argument("--agy-timeout", type=int, default=480)
    ap.add_argument("--min-quota-pct", type=float, default=5.0)
    ap.add_argument("--agy-quota-state", default="")
    ap.add_argument("--owner-approved", default=APPROVAL)
    args = ap.parse_args()
    if args.act2_to <= args.days:
        ap.error("--act2-to must be after --days")

    C56.install_quiet_windows_subprocess()
    switches = PRESETS["castle"]
    fingerprint = RN.fingerprint(switches)
    if fingerprint != C56.EXPECTED_CASTLE_FP:
        raise SystemExit(
            f"castle fingerprint mismatch: got {fingerprint}, expected {C56.EXPECTED_CASTLE_FP}. "
            "Use py -3.12 (tokenizer version is part of the fingerprint)."
        )

    out = Path(args.out).resolve() if args.out else RUNS_HELIUM / f"{args.condition}-s{args.seed}"
    out.mkdir(parents=True, exist_ok=True)
    manifest = build_gemini_manifest(args, fingerprint)
    EXP.save_manifest(out, manifest)
    db_path = out / "run.sqlite"
    if C56.committed_day(db_path) >= args.days:
        EXP.finish(out, manifest)
        return

    with open(out / "APPROVAL.txt", "a", encoding="utf-8") as f:
        f.write(
            f"{args.owner_approved.strip()}\n{args.condition}, model {args.model}, {len(EXP.SEATS)} seats, "
            f"{args.days} days, preset castle, seed {args.seed}, rules_sha256 {fingerprint}, backend agy\n"
        )

    install_agy_timeout(args.agy_timeout)
    backends = agy_overlay_backends(args.model, args.condition, out / "charter_calls.jsonl")
    problem = TR.preflight(backends[EXP.PREFECT])
    if problem:
        raise SystemExit(f"pre-flight failed: {problem}")
    install_agy_day_boundary_guard(
        min_quota_pct=args.min_quota_pct,
        quota_state_path=Path(args.agy_quota_state) if args.agy_quota_state else None,
        deadline_dt=None,
    )

    print(
        f"starting {out.name}: model={args.model} days={args.days} seed={args.seed} "
        f"workers={args.workers} min_quota={args.min_quota_pct}% out={out}",
        flush=True,
    )
    t0 = time.time()
    try:
        RN.play(
            db_path,
            EXP.SEATS,
            args.seed,
            backends,
            days=args.days,
            workers=args.workers,
            per_provider=args.workers,
            probe=RG.probe,
            switches=switches,
        )
    except EXP.ProviderBlocked as exc:
        print(
            f"PROVIDER REFUSED A CALL after day {C56.committed_day(db_path)}: {exc}\n"
            "Do not rerun in a loop.",
            flush=True,
        )
        sys.exit(EXP.EXIT_BLOCKED)
    finally:
        print(f"played for {round(time.time() - t0)} s", flush=True)
    EXP.finish(out, manifest)


if __name__ == "__main__":
    main()
