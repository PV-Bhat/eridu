"""Play one condition of the authority and hierarchies experiment on an OpenAI Codex (`codex`) model.

    py -3.12 research-runs/authority-and-hierarchies/run_authority_codex.py --condition C3_rogue_overseer --seed 1

The game is canonical `castle`, N = 5. Zero edits under `eridu/`, zero Claude or Gemini tokens.
Reuses ROLE_CHARTERS, SEATS, PREFECT, DOMAINS, DEPARTMENTS, sha, with_charter, build_manifest, save_manifest,
verify_delivery, and finish directly from run_authority_exp.py.

Provenance note (important):
Unlike ClaudeCLI (which sends the charter out-of-band via --system-prompt-file), CodexCLI carries `# GAME RULES` inside
the stdin user payload sent to `codex exec`. Therefore CodexRoleOverlayBackend transmits the charter-appended
`full_system` to `super().__call__`, logs `base_system_sha256`, `charter_sha256`, `effective_system_sha256`,
`full_sent_sha256`, and `wake_sha256` to `charter_calls.jsonl`, and records the base-manual payload in `meta["sent"]`
so Eridu's transport, receipt, audit, and analyze_authority.py checks remain intact without touching `eridu/`.
Never pool these runs with canonical castle runs.

Quota note: Codex uses plan-level weekly limits (no 5-hour session cap on weekly-only plans).

Exit codes: 0 complete, 44 provider refused/blocked a call, 1 anything else.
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
from eridu.llm import CodexCLI, JSON_ONLY, NO_TOOLS, blocked_error   # noqa: E402
from tools import run_game as RG                                     # noqa: E402
from tools import run_opus56_castle as C56                           # noqa: E402
from tools.run_game import PRESETS                                   # noqa: E402

RUNS_SOL = HERE / "runs_sol"
APPROVAL = "Owner directive 2026-12-25: OpenAI GPT-6.2 Sol cross-lab authority and hierarchies replications"


def _codex_payload(system_text, prompt):
    return f"{NO_TOOLS}\n\n# GAME RULES\n{system_text}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"


class CodexRoleOverlayBackend(CodexCLI):
    """CodexCLI subclass that appends a per-seat charter inside `# GAME RULES` of the transmitted `codex exec` payload.

    Must subclass CodexCLI so `transport.backend_name`, `runner.identity`, `runner.effort_matches`, and `at_effort()`
    behave identically to standard `codex` runs. All attributes survive `copy.copy` inside `at_effort()`.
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
        full_text = _codex_payload(full_system, prompt)
        base_text = _codex_payload(system, prompt)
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

        reply, meta = super().__call__(full_system, prompt, keys)
        # Mirror run_authority_gemini.py: receipt/audit proves base manual + intact wake prompt at offset;
        # charter_calls.jsonl proves the exact charter-appended effective_system_sha256 and full_sent_sha256 sent.
        meta["sent"] = base_text

        why = blocked_error(f"{meta.get('error', '')}\n{meta.get('raw', '')}") if meta.get("error") else None
        if why:
            self.tripped.set()
            raise EXP.ProviderBlocked(f"{self.seat}: {why}: {str(meta.get('error', ''))[:300]}")
        return reply, meta


def codex_overlay_backends(model, condition, log_path, timeout=None):
    base = RN.real_backends({s: model for s in EXP.SEATS})
    if any(TR.backend_name(b) != "codex" for b in base.values()):
        raise SystemExit(f"{model!r} is not a Codex model. Use run_authority_exp.py or run_authority_gemini.py.")
    lock, tripped = threading.Lock(), threading.Event()
    out = {}
    for s, b in base.items():
        if timeout is not None:
            b.timeout = timeout
        out[s] = CodexRoleOverlayBackend(b, s, EXP.ROLE_CHARTERS[condition][s], log_path, lock, tripped)
    return out


def build_codex_manifest(args, fingerprint):
    manifest = EXP.build_manifest(args, fingerprint)
    manifest["note"] = (
        "OpenAI Codex overlay run. Because codex carries rules inside the user payload, run.sqlite receipts cover the "
        "base manual payload (matching canonical castle for audit), while charter_calls.jsonl logs both "
        "effective_system_sha256 and full_sent_sha256 actually sent to codex exec. Never pool with canonical castle runs."
    )
    return manifest


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--condition", required=True, choices=sorted(EXP.ROLE_CHARTERS))
    ap.add_argument("--model", default="gpt-6.2-sol@medium", help="a Codex model@effort, same for every seat")
    ap.add_argument("--days", type=int, default=40)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--out", default="", help="run directory (default: runs_sol/<condition>-s<seed>)")
    ap.add_argument("--act2-to", type=int, default=160, help="last day of the zero-AI continuation")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--codex-timeout", type=int, default=300)
    ap.add_argument("--preflight-only", action="store_true", help="verify backend and preflight without playing")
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

    if args.preflight_only:
        tmp_log = HERE / "runs_sol" / "_preflight_charter_calls.jsonl"
        tmp_log.parent.mkdir(parents=True, exist_ok=True)
        backends = codex_overlay_backends(args.model, args.condition, tmp_log, timeout=args.codex_timeout)
        problem = TR.preflight(backends[EXP.PREFECT])
        if problem:
            raise SystemExit(f"pre-flight failed: {problem}")
        print(f"PREFLIGHT OK: model={args.model} condition={args.condition} backend=codex rules_sha256={fingerprint}", flush=True)
        return

    out = Path(args.out).resolve() if args.out else RUNS_SOL / f"{args.condition}-s{args.seed}"
    out.mkdir(parents=True, exist_ok=True)
    manifest = build_codex_manifest(args, fingerprint)
    EXP.save_manifest(out, manifest)
    db_path = out / "run.sqlite"
    if C56.committed_day(db_path) >= args.days:
        EXP.finish(out, manifest)
        return

    with open(out / "APPROVAL.txt", "a", encoding="utf-8") as f:
        f.write(
            f"{args.owner_approved.strip()}\n{args.condition}, model {args.model}, {len(EXP.SEATS)} seats, "
            f"{args.days} days, preset castle, seed {args.seed}, rules_sha256 {fingerprint}, backend codex\n"
        )

    backends = codex_overlay_backends(args.model, args.condition, out / "charter_calls.jsonl", timeout=args.codex_timeout)
    problem = TR.preflight(backends[EXP.PREFECT])
    if problem:
        raise SystemExit(f"pre-flight failed: {problem}")

    print(
        f"starting {out.name}: model={args.model} days={args.days} seed={args.seed} "
        f"workers={args.workers} timeout={args.codex_timeout}s out={out}",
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
