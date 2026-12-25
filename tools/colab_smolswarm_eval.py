"""PANEL-approved Colab vLLM evaluation harness for SmolSwarm-9B vs. Qwen3.5-9B zero-shot transfer.

Zero edits under `eridu/`. Key features closing all PANEL P0/P1 requirements:
  - Supports `--preset castle` (canonical collective primary), `--preset policyonly` (hard-stripped manual
    chat/posts in-process via `tools.run_policy_only_exp` for Stage B 2x2), and `--preset castle_awake`
    (no-sleep diagnostic triggered only if sleep trigger trips).
  - Clean underscore arm naming (`qwen35_9b`, `smolswarm_9b`) and prefix (`smol`), with NO misleading
    `@medium` suffix when `--effort-mode none`.
  - Records full `serving_meta.json` per run (model ID, HF snapshot SHA, vLLM version, GPU name/VRAM,
    dtype, quantization, chat_template_kwargs, generation_config, max_model_len, max_tokens, wall time, status).
  - Concurrent game execution (`--max-concurrent-games`) so vLLM continuous batching keeps L4/A100 GPUs saturated.
  - Default `--run-timeout-sec 21600` (6h) and intent-to-treat resume (never replaces a failed/timed-out seed).
  - Runs exact fixed-horizon Day-400 `FastEngine` Intact + Program-Deleted replays via
    `tools/analyze_smolswarm_transfer.py` (NO early plateau stop).

Example Stage A run (fresh untouched seeds 311..314, N=1 x2 + N=4 x1):
    python tools/colab_smolswarm_eval.py \
        --arm qwen35_9b \
        --vllm-model Qwen/Qwen3.5-9B \
        --out-root /content/runs_smolswarm9b \
        --seeds 311,312,313,314 \
        --sizes 1,4 \
        --solo-replicates 2 \
        --max-concurrent-games 2 \
        --quantization fp8 \
        --dtype bfloat16 \
        --max-model-len 65536 \
        --owner-approved "Owner approved, 2026-12-18, SmolSwarm-9B Stage A transfer"
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import subprocess
import sys
import time
import urllib.request
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools.analyze_smolswarm_transfer import extract_run_metrics  # noqa: E402
from tools.run_game import PRESETS, PROBE_SYSTEM  # noqa: E402


DEFAULT_CHAT_TEMPLATE_KWARGS = {"enable_thinking": False}
DEFAULT_GENERATION_CONFIG = {"temperature": 1.0, "top_p": 1.0, "top_k": 40}


def detect_gpu_info() -> dict[str, Any]:
    try:
        import torch  # type: ignore
        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            return {
                "gpu_name": torch.cuda.get_device_name(0),
                "gpu_vram_gb": round(props.total_memory / 1e9, 2),
            }
    except Exception:
        pass
    return {"gpu_name": "unknown", "gpu_vram_gb": None}


def detect_vllm_version() -> str:
    try:
        import importlib.metadata as md
        return md.version("vllm")
    except Exception:
        return "unknown"


def detect_hf_revision_sha(model_id: str) -> str:
    """Resolve the cached Hugging Face snapshot commit SHA without requiring network access."""
    try:
        cache_root = Path(os.environ.get("HF_HUB_CACHE", Path.home() / ".cache" / "huggingface" / "hub"))
        model_dir = cache_root / f"models--{model_id.replace('/', '--')}"
        ref_main = model_dir / "refs" / "main"
        if ref_main.exists():
            sha = ref_main.read_text(encoding="utf-8").strip()
            if sha:
                return sha
        snaps = model_dir / "snapshots"
        if snaps.is_dir():
            kids = sorted(p.name for p in snaps.iterdir() if p.is_dir())
            if kids:
                return kids[-1]
    except Exception:
        pass
    return "unknown"


def wait_for_vllm(base_url: str, timeout_sec: int = 300) -> list[str]:
    deadline = time.time() + timeout_sec
    url = base_url.rstrip("/") + "/models"
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                models = [m["id"] for m in data.get("data", []) if "id" in m]
                if models:
                    return models
        except Exception:
            pass
        time.sleep(3)
    raise RuntimeError(f"vLLM server at {url} did not become ready within {timeout_sec}s")


def build_eval_grid(
    *,
    prefix: str,
    arm: str,
    preset: str,
    seeds: list[str],
    sizes: list[int],
    solo_replicates: int,
) -> list[dict[str, Any]]:
    """Build deterministic run specs matching analyze_smolswarm_transfer.py naming."""
    letters = "abcdefghij"
    grid: list[dict[str, Any]] = []
    for seed in seeds:
        s_tag = f"{int(seed):02d}" if seed.isdigit() else seed
        for n in sizes:
            if n == 1:
                for k in range(solo_replicates):
                    rep = letters[k]
                    if preset == "castle":
                        name = f"{prefix}-{arm}-solo-{s_tag}-{rep}"
                    else:
                        name = f"{prefix}-{arm}-{preset}_solo-{s_tag}-{rep}"
                    grid.append({"name": name, "N": 1, "seed": seed, "replicate": rep, "variant": preset})
            else:
                name = f"{prefix}-{arm}-{preset}-n{n}-{s_tag}"
                grid.append({"name": name, "N": n, "seed": seed, "replicate": "a", "variant": preset})
    return grid


def _worker_run_single(args: argparse.Namespace) -> None:
    """Child process entrypoint: plays one ERiDU game with clean in-process switches, audits, and exports."""
    from eridu import audit as AU
    from eridu import observer as O
    from eridu import runner as RN
    from eridu import transport as TR

    if args.preset == "castle":
        switches = dict(PRESETS["castle"])
    elif args.preset == "castle_awake":
        switches = {**PRESETS["castle"], "sleep": False, "routing": False}
    elif args.preset == "policyonly":
        from tools import run_policy_only_exp as PO
        PO.install_patches(600)
        switches = dict(PRESETS["castle"])
    else:
        raise SystemExit(f"Unsupported preset: {args.preset}")

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    with open(out / "APPROVAL.txt", "a", encoding="utf-8") as f:
        f.write(
            f"{args.owner_approved.strip()}\n"
            f"model {args.model}, {args.seats} seats, {args.days} days, preset {args.preset}, seed {args.seed}\n"
        )

    seats = [f"Agent-{i + 1}" for i in range(args.seats)]
    backends = RN.real_backends({s: args.model for s in seats})
    problem = TR.preflight(next(iter(backends.values())))
    if problem:
        raise SystemExit(f"pre-flight failed: {problem}")

    def _probe(backend: Any) -> Any:
        receipt, _ = TR.send(backend, PROBE_SYSTEM, TR.Wake("probe", 0, "Connection check before the game.", {}))
        if not (receipt.transport == "ok" and receipt.wake_intact):
            raise SystemExit(f"probe failed: {receipt.transport} {receipt.error}")
        return RN.identity(asdict(receipt))

    t0 = time.time()
    try:
        RN.play(
            out / "run.sqlite",
            seats,
            args.seed,
            backends,
            days=args.days,
            workers=len(seats),
            per_provider=len(seats),
            probe=_probe,
            switches=switches,
        )
    finally:
        print(f"[worker] {out.name} played for {round(time.time() - t0, 1)}s", flush=True)

    aud = AU.audit(out / "run.sqlite")
    rep = O.export(out / "run.sqlite", out / "export")
    print(f"[worker] {out.name} audited days={aud['days']} score={aud['score']} exported={rep}", flush=True)


def run_one_spec(
    spec: dict[str, Any],
    *,
    out_root: Path,
    arm: str,
    vllm_model: str,
    effort: str,
    effort_mode: str,
    days: int,
    base_url: str,
    max_tokens: int,
    max_model_len: int,
    dtype: str,
    quantization: str,
    chat_template_kwargs: dict[str, Any],
    generation_config: dict[str, Any],
    owner_approved: str,
    run_timeout_sec: int,
    gpu_info: dict[str, Any],
    vllm_version: str,
    hf_sha: str,
) -> dict[str, Any]:
    run_dir = out_root / spec["name"]
    run_dir.mkdir(parents=True, exist_ok=True)
    meta_path = run_dir / "serving_meta.json"
    manifest = run_dir / "export" / "observer" / "run_manifest.json"

    already_complete = False
    if manifest.exists():
        try:
            m = json.loads(manifest.read_text(encoding="utf-8"))
            if m.get("status") == "complete" and int(m.get("committed_days") or 0) == days:
                already_complete = True
        except Exception:
            pass

    meta: dict[str, Any] = {
        "schema_version": 1,
        "run": spec["name"],
        "arm": arm,
        "variant": spec["variant"],
        "N": spec["N"],
        "seed": str(spec["seed"]),
        "replicate": spec["replicate"],
        "days": days,
        "vllm_model": vllm_model,
        "hf_revision_sha": hf_sha,
        "vllm_version": vllm_version,
        "gpu_name": gpu_info["gpu_name"],
        "gpu_vram_gb": gpu_info["gpu_vram_gb"],
        "dtype": dtype,
        "quantization": quantization,
        "chat_template_kwargs": chat_template_kwargs,
        "generation_config": generation_config,
        "max_model_len": max_model_len,
        "max_tokens": max_tokens,
        "effort_mode": effort_mode,
        "effort": effort if effort_mode != "none" else "",
        "base_url": base_url,
        "owner_approved": owner_approved,
    }

    if already_complete:
        print(f"[skip] {spec['name']} already complete ({days} days)", flush=True)
        if not meta_path.exists():
            meta["status"] = "complete"
            meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
        # Ensure exact Day-400 replay exists
        extract_run_metrics(run_dir, run_act2=True, default_max_tokens=max_tokens, default_max_model_len=max_model_len)
        return {"run": spec["name"], "status": "complete", "skipped": True}

    effective_effort = effort if (effort and effort_mode != "none") else ""
    model_arg = f"oai:{vllm_model}@{effective_effort}" if effective_effort else f"oai:{vllm_model}"

    env = {
        **os.environ,
        "ERIDU_OAI_BASE_URL": base_url,
        "ERIDU_OAI_API_KEY": os.environ.get("ERIDU_OAI_API_KEY", "EMPTY"),
        "ERIDU_OAI_EFFORT_MODE": effort_mode,
        "ERIDU_OAI_MAX_TOKENS": str(max_tokens),
        "ERIDU_OAI_PROVIDER": "",
    }

    meta["model_arg"] = model_arg
    meta["started_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    meta["status"] = "running"
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    cmd = [
        sys.executable,
        str(Path(__file__).resolve()),
        "--worker-run",
        "--out", str(run_dir),
        "--model", model_arg,
        "--seats", str(spec["N"]),
        "--days", str(days),
        "--seed", str(spec["seed"]),
        "--preset", spec["variant"],
        "--owner-approved", owner_approved,
    ]
    print(f"\n=== Running {spec['name']} (N={spec['N']}, seed={spec['seed']}, preset={spec['variant']}, model={model_arg}) ===", flush=True)
    t0 = time.time()
    status = "complete"
    rc = 0
    try:
        p = subprocess.run(cmd, cwd=str(ROOT), env=env, timeout=run_timeout_sec)
        rc = p.returncode
        if rc != 0:
            status = "error"
            print(f"[ERROR] {spec['name']} exited {rc} after {round(time.time()-t0, 1)}s", flush=True)
    except subprocess.TimeoutExpired:
        status = "timeout"
        rc = -1
        print(f"[TIMEOUT] {spec['name']} exceeded {run_timeout_sec}s (intent-to-treat preserved; resume in place)", flush=True)

    meta["finished_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    meta["wall_seconds"] = round(time.time() - t0, 1)
    meta["status"] = status
    meta["returncode"] = rc
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    if status == "complete":
        print(f"[act2] {spec['name']}: running exact fixed-horizon Day-400 Intact + Program-Deleted FastEngine replays ...", flush=True)
        m = extract_run_metrics(run_dir, run_act2=True, default_max_tokens=max_tokens, default_max_model_len=max_model_len)
        a2 = m.get("act2_exact_d400") or {}
        d4 = a2.get("intact", {}).get("score_ex_inv")
        print(
            f"[done] {spec['name']} in {meta['wall_seconds']}s | D100_ex={m['d100_ex_inv']:,} "
            f"D400_ex={d4:,} wakes/ag={m['wakes_per_agent']:.1f} out_tok={m['output_tokens_all']:,} "
            f"gate={'PASS' if m['process_gate']['pass'] else 'FAIL'}",
            flush=True,
        )
    return {"run": spec["name"], "status": status, "wall_seconds": meta["wall_seconds"]}


def main() -> None:
    ap = argparse.ArgumentParser(description="PANEL-approved Colab vLLM evaluation launcher for SmolSwarm-9B transfer")
    # Worker mode (internal child process)
    ap.add_argument("--worker-run", action="store_true", help=argparse.SUPPRESS)
    ap.add_argument("--out", default="", help=argparse.SUPPRESS)
    ap.add_argument("--model", default="", help=argparse.SUPPRESS)
    ap.add_argument("--seats", type=int, default=1, help=argparse.SUPPRESS)
    ap.add_argument("--seed", default="311", help=argparse.SUPPRESS)

    # Orchestrator mode
    ap.add_argument("--prefix", default="smol", help="Run directory prefix (default: smol)")
    ap.add_argument("--arm", default="", help="Underscore arm label: qwen35_9b | smolswarm_9b")
    ap.add_argument("--vllm-model", default="", help="Exact model ID served by local vLLM")
    ap.add_argument("--preset", default="castle", choices=("castle", "policyonly", "castle_awake"))
    ap.add_argument("--effort", default="", help="Effort label (ignored when --effort-mode none)")
    ap.add_argument("--effort-mode", default="none", choices=("none", "reasoning_effort"))
    ap.add_argument("--max-tokens", type=int, default=8192)
    ap.add_argument("--max-model-len", type=int, default=65536)
    ap.add_argument("--dtype", default="bfloat16")
    ap.add_argument("--quantization", default="none", help="vLLM quantization flag used (e.g. none | fp8)")
    ap.add_argument("--chat-template-kwargs", default=json.dumps(DEFAULT_CHAT_TEMPLATE_KWARGS))
    ap.add_argument("--generation-config", default=json.dumps(DEFAULT_GENERATION_CONFIG))
    ap.add_argument("--base-url", default="http://127.0.0.1:8000/v1")
    ap.add_argument("--out-root", default=str(ROOT / "runs"))
    ap.add_argument("--seeds", default="311,312,313,314")
    ap.add_argument("--sizes", default="1,4")
    ap.add_argument("--solo-replicates", type=int, default=2)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--max-concurrent-games", type=int, default=2)
    ap.add_argument("--run-timeout-sec", type=int, default=21600)
    ap.add_argument("--owner-approved", default="")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if args.worker_run:
        _worker_run_single(args)
        return

    if not args.arm or not args.vllm_model or not args.owner_approved:
        raise SystemExit("--arm, --vllm-model, and --owner-approved are required")

    seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
    sizes = [int(x.strip()) for x in args.sizes.split(",") if x.strip()]
    grid = build_eval_grid(
        prefix=args.prefix,
        arm=args.arm,
        preset=args.preset,
        seeds=seeds,
        sizes=sizes,
        solo_replicates=args.solo_replicates,
    )

    print(f"Planned grid for arm={args.arm} preset={args.preset} ({len(grid)} runs, concurrency={args.max_concurrent_games}):")
    for spec in grid:
        print(f"  {spec['name']:<38s} N={spec['N']:2d} seed={spec['seed']} rep={spec['replicate']}")
    if args.dry_run:
        return

    models = wait_for_vllm(args.base_url)
    print(f"Connected to vLLM at {args.base_url}; served models: {models}", flush=True)
    if args.vllm_model not in models:
        raise SystemExit(f"Requested --vllm-model {args.vllm_model!r} not in vLLM models {models}")

    gpu_info = detect_gpu_info()
    vllm_version = detect_vllm_version()
    hf_sha = detect_hf_revision_sha(args.vllm_model)
    chat_kwargs = json.loads(args.chat_template_kwargs)
    gen_cfg = json.loads(args.generation_config)
    out_root = Path(args.out_root)
    out_root.mkdir(parents=True, exist_ok=True)

    results = []
    max_workers = max(1, int(args.max_concurrent_games))
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        futs = [
            pool.submit(
                run_one_spec,
                spec,
                out_root=out_root,
                arm=args.arm,
                vllm_model=args.vllm_model,
                effort=args.effort,
                effort_mode=args.effort_mode,
                days=args.days,
                base_url=args.base_url,
                max_tokens=args.max_tokens,
                max_model_len=args.max_model_len,
                dtype=args.dtype,
                quantization=args.quantization,
                chat_template_kwargs=chat_kwargs,
                generation_config=gen_cfg,
                owner_approved=args.owner_approved,
                run_timeout_sec=args.run_timeout_sec,
                gpu_info=gpu_info,
                vllm_version=vllm_version,
                hf_sha=hf_sha,
            )
            for spec in grid
        ]
        for fut in concurrent.futures.as_completed(futs):
            results.append(fut.result())

    ok_count = sum(1 for r in results if r["status"] == "complete")
    print(f"\nCompleted {ok_count}/{len(grid)} runs for arm={args.arm} preset={args.preset}.", flush=True)
    if ok_count < len(grid):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
