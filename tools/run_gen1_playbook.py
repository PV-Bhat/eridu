"""Play a Gen-1 Directed Evolution ERiDU game with a data-driven Genomic Playbook injected in-process.

Mirrors `tools/run_opus_prompt_exp.py` + `tools/run_contrib_with_agy_guard.py`:
  - Applies the `contrib` cooperative-contribution opening PLUS `--playbook <file>` strictly in-process
    via `eridu.wake.manual` monkey-patch (ZERO edits under `eridu/`).
  - Full canonical `eridu.runner.play`, `eridu.audit.audit`, `eridu.observer.export`, and `machine_only --to 400`.
  - Records exact playbook SHA-256 and variant metadata in `<out>/PLAYBOOK_META.json`.

Usage:
    python tools/run_gen1_playbook.py --out runs/neon-gen1-n10-s101 --model gemini-4-neon@medium --seats 10 --days 100 --seed 101 --playbook data/gen1_swarm_playbook_prompt.txt --workers 4
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from dataclasses import asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import audit as AU  # noqa: E402
from eridu import observer as O  # noqa: E402
from eridu import runner as RN  # noqa: E402
from eridu import transport as TR  # noqa: E402
from eridu import wake as W  # noqa: E402
from tools.run_game import PRESETS, PROBE_SYSTEM  # noqa: E402
from tools.run_opus_prompt_exp import NEW_OPENING, OLD_OPENING  # noqa: E402

_ORIG_MANUAL = W.manual


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def install_playbook_patch(playbook_text: str, *, include_contrib: bool = True) -> None:
    pb = playbook_text.strip()

    def render_manual(switches=None) -> str:
        base = _ORIG_MANUAL(switches)
        if include_contrib:
            if base.count(OLD_OPENING) != 1:
                raise AssertionError("OLD_OPENING did not match exactly once in eridu.wake.manual")
            base = base.replace(OLD_OPENING, NEW_OPENING, 1)
        if pb:
            anchor = "\n\nWealth = "
            idx = base.find(anchor)
            if idx < 0:
                raise AssertionError("Anchor '\\n\\nWealth = ' not found in manual")
            base = base[:idx] + "\n\n" + pb + base[idx:]
        return base

    W.manual = render_manual
    W._manual_tokens.cache_clear()


def probe(backend):
    receipt, _ = TR.send(backend, PROBE_SYSTEM, TR.Wake("probe", 0, "This is a connection check before the game.", {}))
    if not (receipt.transport == "ok" and receipt.wake_intact):
        raise SystemExit(f"the probe failed: {receipt.transport} {receipt.error}")
    return RN.identity(asdict(receipt))


def main() -> None:
    from tools.fast_live_patch import install_fast_live_patch

    install_fast_live_patch(use_wal=True)
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", required=True, help="e.g. gemini-4-neon@medium or oai:deepseek/deepseek-v3.2")
    ap.add_argument("--seats", type=int, default=10)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--seed", default="101")
    ap.add_argument("--preset", choices=sorted(PRESETS), default="castle")
    ap.add_argument("--playbook", type=Path, required=True)
    ap.add_argument("--no-contrib", action="store_true", help="Use default objective instead of contrib opening")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--agy-timeout", type=int, default=480)
    ap.add_argument("--owner-approved", required=True)
    ap.add_argument("--skip-machine-only", action="store_true")
    args = ap.parse_args()

    os.environ.setdefault("ERIDU_AGY_TIMEOUT", str(args.agy_timeout))
    playbook_text = args.playbook.read_text(encoding="utf-8")
    install_playbook_patch(playbook_text, include_contrib=not args.no_contrib)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    with open(out / "APPROVAL.txt", "a", encoding="utf-8") as f:
        f.write(
            f"{args.owner_approved.strip()}\n"
            f"model {args.model}, {args.seats} seats, {args.days} days, preset {args.preset}, seed {args.seed}, "
            f"playbook {args.playbook.name} (sha256={_sha256(playbook_text)[:16]})\n"
        )
    (out / "PLAYBOOK_META.json").write_text(
        json.dumps(
            {
                "variant": "gen1-genomic-playbook",
                "include_contrib": not args.no_contrib,
                "playbook_path": str(args.playbook),
                "playbook_sha256": _sha256(playbook_text),
                "manual_sha256": _sha256(W.manual(PRESETS[args.preset])),
                "model": args.model,
                "seats": args.seats,
                "days": args.days,
                "seed": str(args.seed),
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    seats = [f"Agent-{i + 1}" for i in range(args.seats)]
    backends = RN.real_backends({s: args.model for s in seats})
    problem = TR.preflight(next(iter(backends.values())))
    if problem:
        raise SystemExit(f"pre-flight failed: {problem}")

    db_path = out / "run.sqlite"
    print(
        f"[gen1] Starting {out.name}: model={args.model}, N={args.seats}, seed={args.seed}, "
        f"days={args.days}, workers={args.workers}, playbook={args.playbook.name}",
        flush=True,
    )
    t0 = time.time()
    try:
        RN.play(
            db_path,
            seats,
            str(args.seed),
            backends,
            days=args.days,
            workers=min(args.workers, len(seats)),
            probe=probe,
            switches=PRESETS[args.preset],
        )
    finally:
        print(f"[gen1] played for {round(time.time() - t0)} s", flush=True)

    rep = AU.audit(db_path)
    print(f"[gen1] audit PASSED: {rep}", flush=True)

    shutil.rmtree(out / "export", ignore_errors=True)
    exp = O.export(db_path, out / "export")
    print(f"[gen1] exported observer: {exp}", flush=True)

    if not args.skip_machine_only:
        print(f"[gen1] running machine_only --to 400 ...", flush=True)
        subprocess.run(
            [sys.executable, str(ROOT / "tools" / "machine_only.py"), str(out), "--to", "400"],
            cwd=str(ROOT),
            timeout=300,
        )


if __name__ == "__main__":
    main()
