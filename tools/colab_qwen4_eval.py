"""Colab H100/A100 vLLM evaluation harness for Qwen/Qwen4-35B-A3B scaling experiments (Phases 0 & 3).

Runs canonical ERiDU v11.1 (`castle` preset, untouched `rules_sha256 = bb110f46...`) directly against
a local vLLM OpenAI-compatible server on the same Colab VM (zero network round-trip latency),
automatically audits each run (`eridu.audit.audit`), exports observer artifacts, and runs Act II
`tools/machine_only.py --to 400`.

Designed for all 4 controlled arms:
  - Arm 0    (base):      --arm base      --vllm-model Qwen/Qwen4-35B-A3B
  - Arm C    (solo_n1):   --arm solo_n1   --vllm-model qwen4-solo-n1
  - Arm S-ZD (swarm_zd):  --arm swarm_zd  --vllm-model qwen4-swarm-zd
  - Arm S-L4 (swarm_l4):  --arm swarm_l4  --vllm-model qwen4-swarm-l4

Example vLLM launch on Colab H100 80GB:
    vllm serve Qwen/Qwen4-35B-A3B \\
        --quantization fp8 \\
        --enable-prefix-caching \\
        --max-model-len 65536 \\
        --enable-lora --max-lora-rank 32 \\
        --lora-modules \\
            qwen4-solo-n1=/content/drive/MyDrive/eridu/lora_solo_n1 \\
            qwen4-swarm-zd=/content/drive/MyDrive/eridu/lora_swarm_zd \\
            qwen4-swarm-l4=/content/drive/MyDrive/eridu/lora_swarm_l4 \\
        --port 8000

Example eval run:
    python tools/colab_qwen4_eval.py \\
        --arm base \\
        --vllm-model Qwen/Qwen4-35B-A3B \\
        --out-root /content/drive/MyDrive/eridu/runs_qwen4 \\
        --seeds 1,2 \\
        --sizes 1,2,3,5,10,20 \\
        --solo-replicates 5 \\
        --owner-approved "Owner Pruthvi Bhat, 2026-12-12, Qwen4-35B-A3B scaling study"
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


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


def build_eval_grid(arm: str, seeds: list[str], sizes: list[int], solo_replicates: int) -> list[tuple[str, int, str]]:
    """Build deterministic run names matching ERiDU v11.2 conventions."""
    letters = "abcdefghij"
    grid: list[tuple[str, int, str]] = []
    for seed in seeds:
        s_tag = f"{int(seed):02d}" if seed.isdigit() else seed
        for n in sizes:
            if n == 1:
                for k in range(solo_replicates):
                    grid.append((f"qwen4-{arm}-solo-{s_tag}-{letters[k]}", 1, seed))
            else:
                grid.append((f"qwen4-{arm}-castle-n{n}-{s_tag}", n, seed))
    return grid


def run_one(
    *,
    run_dir: Path,
    vllm_model: str,
    effort: str,
    seats: int,
    seed: str,
    days: int,
    base_url: str,
    effort_mode: str,
    max_tokens: int,
    owner_approved: str,
    run_timeout_sec: int = 3600,
) -> bool:
    manifest = run_dir / "export" / "observer" / "run_manifest.json"
    if manifest.exists():
        try:
            m = json.loads(manifest.read_text(encoding="utf-8"))
            if m.get("status") == "complete" and m.get("committed_days") == days:
                print(f"[skip] {run_dir.name} already complete ({days} days)", flush=True)
                return True
        except Exception:
            pass

    env = {
        **os.environ,
        "ERIDU_OAI_BASE_URL": base_url,
        "ERIDU_OAI_API_KEY": os.environ.get("ERIDU_OAI_API_KEY", "EMPTY"),
        "ERIDU_OAI_EFFORT_MODE": effort_mode,
        "ERIDU_OAI_MAX_TOKENS": str(max_tokens),
        "ERIDU_OAI_PROVIDER": "",  # Local vLLM: no OpenRouter provider pin
    }
    model_arg = f"oai:{vllm_model}@{effort}" if effort else f"oai:{vllm_model}"
    cmd = [
        sys.executable,
        str(ROOT / "tools" / "run_game.py"),
        "--out", str(run_dir),
        "--model", model_arg,
        "--seats", str(seats),
        "--days", str(days),
        "--seed", str(seed),
        "--preset", "castle",
        "--owner-approved", owner_approved,
    ]
    print(f"\n=== Running {run_dir.name} (N={seats}, seed={seed}, model={model_arg}) ===", flush=True)
    t0 = time.time()
    try:
        p = subprocess.run(cmd, cwd=str(ROOT), env=env, timeout=run_timeout_sec)
    except subprocess.TimeoutExpired:
        print(f"[TIMEOUT] {run_dir.name} exceeded {run_timeout_sec}s", flush=True)
        return False
    dt = round(time.time() - t0, 1)
    if p.returncode != 0:
        print(f"[ERROR] {run_dir.name} exited {p.returncode} after {dt}s", flush=True)
        return False

    # Run Act II machine_only --to 400 automatically
    mo_json = run_dir / "machine_only.json"
    if not mo_json.exists():
        print(f"[act2] {run_dir.name}: running machine_only --to 400 ...", flush=True)
        mo_p = subprocess.run(
            [sys.executable, str(ROOT / "tools" / "machine_only.py"), str(run_dir), "--to", "400"],
            cwd=str(ROOT),
            timeout=300,
        )
        if mo_p.returncode != 0:
            print(f"[WARN] {run_dir.name}: machine_only exited {mo_p.returncode}", flush=True)
    print(f"[done] {run_dir.name} finished in {dt}s", flush=True)
    return True


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--arm", required=True, help="Treatment label: base | solo_n1 | swarm_zd | swarm_l4")
    ap.add_argument("--vllm-model", required=True, help="Exact model/LoRA ID served by local vLLM")
    ap.add_argument("--effort", default="medium")
    ap.add_argument("--effort-mode", default="none", choices=("reasoning_effort", "none"),
                    help="Use 'none' for direct-JSON SFT LoRAs (matches training); 'reasoning_effort' optional for Arm 0 base")
    ap.add_argument("--max-tokens", type=int, default=16384,
                    help="Completion cap (keep prompt_tokens + max_tokens <= vLLM --max-model-len 65536)")
    ap.add_argument("--base-url", default="http://127.0.0.1:8000/v1")
    ap.add_argument("--out-root", default=str(ROOT / "runs"))
    ap.add_argument("--seeds", default="1,2")
    ap.add_argument("--sizes", default="1,2,3,5,10,20")
    ap.add_argument("--solo-replicates", type=int, default=5)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--owner-approved", required=True)
    ap.add_argument("--run-timeout-sec", type=int, default=3600, help="Hard per-run timeout seconds")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
    sizes = [int(x.strip()) for x in args.sizes.split(",") if x.strip()]
    grid = build_eval_grid(args.arm, seeds, sizes, args.solo_replicates)

    print(f"Planned grid for arm={args.arm} ({len(grid)} runs):")
    for name, n, s in grid:
        print(f"  {name:<34s} N={n:2d} seed={s}")

    if args.dry_run:
        return

    models = wait_for_vllm(args.base_url)
    print(f"Connected to vLLM at {args.base_url}; served models: {models}", flush=True)
    if args.vllm_model not in models:
        raise SystemExit(f"Requested --vllm-model {args.vllm_model!r} not in vLLM models {models}")

    out_root = Path(args.out_root)
    ok_count = 0
    for name, n, s in grid:
        wait_for_vllm(args.base_url, timeout_sec=60)
        ok = run_one(
            run_dir=out_root / name,
            vllm_model=args.vllm_model,
            effort=args.effort,
            seats=n,
            seed=s,
            days=args.days,
            base_url=args.base_url,
            effort_mode=args.effort_mode,
            max_tokens=args.max_tokens,
            owner_approved=args.owner_approved,
            run_timeout_sec=args.run_timeout_sec,
        )
        ok_count += int(ok)
    print(f"\nCompleted {ok_count}/{len(grid)} runs for arm={args.arm}.", flush=True)


if __name__ == "__main__":
    main()
