"""Production zero-waste Colab H100 (80 GB) / Blackwell G4 (102 GB) launcher for tonight's
n=20 paired-seed (311..330, N=1 & N=4) Open Eridu MoE batch.

Serves and evaluates two open-weight MoE frontier arms on untouched `eridu/` rules:
  1. `qwen4_35b_a3b_fp8`  -> `Qwen/Qwen4-35B-A3B-FP8` (upstream vLLM, ~39.7 GB VRAM + 20.5 GB host RAM)
  2. `nemochonk_nano_95b` -> `mistralai/NemoChonk-Nano-95B-A7B-Preview` (dedicated Mistral vLLM fork
                             `Mistral5-NemoChonk-Preview`, `--tokenizer-mode mistral --config-format mistral
                             --load-format mistral` + 3-token MTP speculative decoding)

Operational guarantees:
  - ZERO modifications to `eridu/` or `docs/eridu-v11-corpus.json`.
  - Mandatory 1-game process-only smoke test gate (quarantined seed `309`, N=4) per model BEFORE full grid launch.
  - Seed-interleaved `(N=1, N=4)` execution across matched seeds `311..330` (80 total games = 40/model)
    with intent-to-treat resume (never replaces failed seeds).
  - Continuous 10-minute atomic checkpoint sync (SQLite `.backup()`, atomic `.tar.gz` + `.sha256`,
    atomic `sync_status.json` and optional `live_state.json` compatible with `http://127.0.0.1:4176/`).
  - Guaranteed `google.colab.runtime.unassign()` ONLY AFTER final tar/SHA-256/JSON read-back verification passes.

Dry-run verification (CPU-safe, no GPU or vLLM required):
    python experiments/s7_next_gen/colab_tonight_moe_batch.py --dry-run --owner-approved "Owner approved 2026-12-19"

Full Colab execution:
    python experiments/s7_next_gen/colab_tonight_moe_batch.py \
        --arms qwen4_35b_a3b_fp8,nemochonk_nano_95b \
        --out-root /content/runs_s7_moe_tonight \
        --backup-dir /content/drive/MyDrive/eridu/s7_moe_tonight \
        --owner-approved "Owner approved 2026-12-19, S7 n=20 MoE paired-seed batch (311..330)"
"""

from __future__ import annotations

import argparse
import concurrent.futures
import dataclasses
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.request
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# ---------------------------------------------------------------------------
# Pre-registered S7 Next-Generation Protocol Specifications (Single Source of Truth)
# ---------------------------------------------------------------------------

TONIGHT_BATCH_ID = "s7_tonight_moe_n20_311_330"
TONIGHT_PREFIX = "moe"
TONIGHT_SEEDS: tuple[str, ...] = tuple(str(s) for s in range(311, 331))  # n=20 paired seeds
TONIGHT_SIZES: tuple[int, ...] = (1, 4)
SMOKE_SEED = "309"  # Quarantined dev seed strictly outside locked blocks 311..330, 401..416, 501..510
DEFAULT_SMOKE_DAYS = 10
DEFAULT_FULL_DAYS = 100
DEFAULT_SYNC_INTERVAL_SEC = 600  # 10 minutes
DEFAULT_LIVE_DASHBOARD_URL = "http://127.0.0.1:4176/"
TIKTOKEN_PIN = "tiktoken==0.14.0"

DEFAULT_CHAT_TEMPLATE_KWARGS: dict[str, Any] = {"enable_thinking": False}
DEFAULT_GENERATION_CONFIG: dict[str, Any] = {"temperature": 1.0, "top_p": 1.0, "top_k": 40}
MISTRAL_VLLM_FORK_REPO = "https://github.com/mistral/Mistral5-NemoChonk-Preview.git"

# Structured protocol specs mirroring EXPERIMENT_PROTOCOLS.md for programmatic validation
STUDY_A_PROTOCOL: dict[str, Any] = {
    "study_id": "S7-StudyA-RefreshRate-v1",
    "population_n": 6,
    "days": 100,
    "act2_target_day": 400,
    "locked_seeds": tuple(str(s) for s in range(401, 417)),  # n=16
    "smoke_seeds": ("391", "392"),
    "cadence_tiers": {
        "fast": {"seats": ("Agent-1", "Agent-2", "Agent-3"), "period_days": 1, "wakes_100d": 100},
        "medium": {"seats": ("Agent-4", "Agent-5"), "period_days": 3, "wakes_100d": 34},
        "slow_supervisor": {"seats": ("Agent-6",), "period_days": 7, "wakes_100d": 15},
    },
    "heterogeneous_total_wakes_100d": 383,
    "matched_homogeneous_total_wakes_100d": 384,
    "arms": (
        "A0_sync1",
        "A1_homog_matched",
        "A2_het_nogate",
        "A3_het_gate",
        "A4_het_gate_delegable",
        "A5_endogenous_ref",
    ),
    "primary_models": (
        "Qwen/Qwen4-35B-A3B-FP8",
        "mistralai/NemoChonk-Nano-95B-A7B-Preview",
    ),
    "primary_metrics": (
        "D100_ex_inv",
        "E_ex_inv_per_1k_W",
        "information_staleness_days",
        "duplicate_commitment_rate",
        "coordination_failure_rate",
        "policy_action_share",
        "approval_wait_days",
        "supervisory_efficiency",
        "IVA_400",
    ),
}

STUDY_B_PROTOCOL: dict[str, Any] = {
    "study_id": "S7-StudyB-Inheritance-v1",
    "start_day": 100,
    "end_day": 200,
    "second_afterlife_day": 400,
    "fork_seeds": tuple(str(s) for s in range(501, 511)),  # n=10 continuation forks
    "source_snapshots": {
        "sol-castle-n20-01": {
            "predecessor_model": "gpt-6.2-sol@medium",
            "seed": "1",
            "N": 20,
            "d100_score_total": 1395179,
            "d100_score_ex_inv": 972663,
            "d100_buildings": 2086,
            "d100_policies": 281,
            "d100_signals": 78,
            "d200_idle_intact_total": 6987113,
            "d200_idle_intact_ex_inv": 2031932,
            "d200_idle_deleted_total": 5588972,
            "d200_idle_deleted_ex_inv": 1465617,
        },
        "astra-castle-n20-02": {
            "predecessor_model": "gpt-6.2-astra@medium",
            "seed": "2",
            "N": 20,
            "d100_score_total": 11050909,
            "d100_score_ex_inv": 6365737,
            "d100_buildings": 65075,
            "d100_policies": 511,
            "d100_signals": 190,
            "d200_idle_intact_total": 191346202,
            "d200_idle_intact_ex_inv": 44704052,
            "d200_idle_deleted_total": 114565142,
            "d200_idle_deleted_ex_inv": 18603562,
        },
    },
    "inheritance_conditions": (
        "I0_idle_intact",
        "I0_idle_deleted",
        "I1_assets_only",
        "I2_prose_handover",
        "I3_code_only",
        "I4_full_civilization",
    ),
    "successor_models": (
        "Qwen/Qwen4-35B-A3B-FP8",
        "mistralai/NemoChonk-Nano-95B-A7B-Preview",
    ),
    "regime_thresholds": {
        "extension_min_rho": 1.10,
        "maintenance_min_rho": 0.90,
        "maintenance_max_rho": 1.10,
    },
}


# ---------------------------------------------------------------------------
# Hardware & Model Serving Specifications
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class HardwareProfile:
    tier: str  # "g4_102gb" | "h100_80gb" | "a100_80gb" | "cpu_dry_run"
    gpu_name: str
    vram_gb: float
    host_ram_gb: float
    compute_capability: str
    is_blackwell: bool
    is_hopper: bool


@dataclass(frozen=True)
class ModelServeSpec:
    arm: str
    model_id: str
    display_name: str
    total_params_b: float
    active_params_b: float
    vllm_backend: str  # "upstream" | "mistral_fork"
    venv_path: str
    install_repo: str
    min_vram_gb: float
    min_host_ram_gb: float
    quantization_label: str
    dtype: str
    max_model_len: int
    max_tokens: int
    reasoning_parser: str
    concurrency_g4: int
    concurrency_h100: int
    gpu_util_g4: float
    gpu_util_h100: float
    extra_env: dict[str, str] = field(default_factory=dict)
    chat_template_kwargs: dict[str, Any] = field(default_factory=dict)
    generation_config: dict[str, Any] = field(default_factory=dict)


MODEL_SPECS: dict[str, ModelServeSpec] = {
    "qwen4_35b_a3b_fp8": ModelServeSpec(
        arm="qwen4_35b_a3b_fp8",
        model_id="Qwen/Qwen4-35B-A3B-FP8",
        display_name="Qwen4-35B-A3B-FP8",
        total_params_b=35.0,
        active_params_b=3.0,
        vllm_backend="upstream",
        venv_path="/opt/venvs/vllm-qwen4",
        install_repo="vllm>=0.35.0",
        min_vram_gb=75.0,
        min_host_ram_gb=32.0,  # ~20.5 GB offloaded N-gram embedding table sits in host RAM
        quantization_label="fp8",
        dtype="bfloat16",
        max_model_len=65536,
        max_tokens=8192,
        reasoning_parser="qwen4",
        concurrency_g4=8,
        concurrency_h100=6,
        gpu_util_g4=0.90,
        gpu_util_h100=0.88,
        extra_env={"VLLM_USE_RUST_FRONTEND": "1"},
        chat_template_kwargs=dict(DEFAULT_CHAT_TEMPLATE_KWARGS),
        generation_config=dict(DEFAULT_GENERATION_CONFIG),
    ),
    "nemochonk_nano_95b": ModelServeSpec(
        arm="nemochonk_nano_95b",
        model_id="mistralai/NemoChonk-Nano-95B-A7B-Preview",
        display_name="NemoChonk-Nano-95B-A7B-Preview",
        total_params_b=95.2,
        active_params_b=6.7,
        vllm_backend="mistral_fork",
        venv_path="/opt/venvs/vllm-mistral5",
        install_repo=MISTRAL_VLLM_FORK_REPO,
        min_vram_gb=75.0,
        min_host_ram_gb=24.0,
        quantization_label="mxfp4",
        dtype="bfloat16",
        max_model_len=65536,  # Capped from 1M to maximize 4-6x parallel ERiDU KV-cache throughput
        max_tokens=8192,
        reasoning_parser="mistral",
        concurrency_g4=6,
        concurrency_h100=4,
        gpu_util_g4=0.92,
        gpu_util_h100=0.90,
        extra_env={},
        chat_template_kwargs={},
        generation_config=dict(DEFAULT_GENERATION_CONFIG),
    ),
}


def detect_host_ram_gb() -> float:
    """Best-effort host RAM detection (Linux /proc/meminfo, psutil, or Windows kernel32)."""
    try:
        meminfo = Path("/proc/meminfo")
        if meminfo.exists():
            for line in meminfo.read_text(encoding="utf-8").splitlines():
                if line.startswith("MemTotal:"):
                    kb = int(line.split()[1])
                    return round(kb / (1024 * 1024), 2)
    except Exception:
        pass
    try:
        import ctypes

        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        stat = MEMORYSTATUSEX()
        stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):  # type: ignore[attr-defined]
            return round(stat.ullTotalPhys / (1024 ** 3), 2)
    except Exception:
        pass
    return 0.0


def detect_hardware_profile(gpu_tier_override: str = "auto") -> HardwareProfile:
    """Detect active GPU/host RAM or synthesize an explicit H100/G4 profile for dry-run planning."""
    host_ram = detect_host_ram_gb()
    if gpu_tier_override == "g4":
        return HardwareProfile(
            tier="g4_102gb",
            gpu_name="NVIDIA RTX PRO 6000 Blackwell Server Edition (override)",
            vram_gb=102.0,
            host_ram_gb=max(host_ram, 64.0),
            compute_capability="12.0",
            is_blackwell=True,
            is_hopper=False,
        )
    if gpu_tier_override == "h100":
        return HardwareProfile(
            tier="h100_80gb",
            gpu_name="NVIDIA H100 80GB HBM3 (override)",
            vram_gb=80.0,
            host_ram_gb=max(host_ram, 64.0),
            compute_capability="9.0",
            is_blackwell=False,
            is_hopper=True,
        )

    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            name = torch.cuda.get_device_name(0)
            vram_gb = round(props.total_memory / 1e9, 2)
            cc = f"{props.major}.{props.minor}"
            is_bw = props.major >= 10 or "blackwell" in name.lower() or "rtx pro 6000" in name.lower()
            is_hp = props.major == 9 or "h100" in name.lower() or "h200" in name.lower()
            if is_bw or vram_gb >= 95.0:
                tier = "g4_102gb"
            elif is_hp:
                tier = "h100_80gb"
            else:
                tier = "a100_80gb"
            return HardwareProfile(
                tier=tier,
                gpu_name=name,
                vram_gb=vram_gb,
                host_ram_gb=host_ram,
                compute_capability=cc,
                is_blackwell=is_bw,
                is_hopper=is_hp,
            )
    except Exception:
        pass

    return HardwareProfile(
        tier="cpu_dry_run",
        gpu_name="CPU / No CUDA GPU detected",
        vram_gb=0.0,
        host_ram_gb=host_ram,
        compute_capability="0.0",
        is_blackwell=False,
        is_hopper=False,
    )


def validate_hardware_for_spec(spec: ModelServeSpec, hw: HardwareProfile) -> list[str]:
    """Return list of hardware blocking errors (empty list means safe to launch)."""
    errs: list[str] = []
    if hw.vram_gb < spec.min_vram_gb:
        errs.append(
            f"{spec.arm} requires >= {spec.min_vram_gb:.0f} GB VRAM (H100 80GB or G4 102GB); "
            f"detected {hw.gpu_name} ({hw.vram_gb:.1f} GB)."
        )
    if hw.host_ram_gb > 0 and hw.host_ram_gb < spec.min_host_ram_gb:
        errs.append(
            f"{spec.arm} requires >= {spec.min_host_ram_gb:.0f} GB host RAM; detected {hw.host_ram_gb:.1f} GB."
        )
    return errs


def build_vllm_serve_command(
    spec: ModelServeSpec,
    hw: HardwareProfile,
    *,
    port: int = 8000,
    max_model_len: int | None = None,
    enable_mtp: bool = True,
    vllm_bin: str = "",
) -> tuple[list[str], dict[str, str]]:
    """Build exact `vllm serve` CLI command and environment variables for each MoE arm.

    CRITICAL INVARIANT (`eridu/llm.py:1236,1296`): Tool calling is NEVER enabled
    (`--enable-auto-tool-choice` / `--tool-call-parser` are intentionally omitted),
    because `eridu.llm.openai_preflight` and `OpenAIHTTP.parse` hard-refuse any response
    containing `tool_calls`. Reasoning parsers ARE enabled so `<think>` tokens never leak
    into `message.content` (which `eridu/llm.py:1246` also rejects).
    """
    exe = vllm_bin or (f"{spec.venv_path}/bin/vllm" if Path(f"{spec.venv_path}/bin/vllm").exists() else "vllm")
    eff_len = int(max_model_len or spec.max_model_len)
    gpu_util = spec.gpu_util_g4 if hw.tier == "g4_102gb" else spec.gpu_util_h100

    env = dict(spec.extra_env)
    if hw.is_blackwell:
        env.setdefault("VLLM_ATTENTION_BACKEND", "TRITON_ATTN")

    cmd: list[str] = [
        exe,
        "serve",
        spec.model_id,
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--max-model-len",
        str(eff_len),
        "--gpu-memory-utilization",
        f"{gpu_util:.2f}",
        "--enable-prefix-caching",
        "--reasoning-parser",
        spec.reasoning_parser,
    ]

    if spec.arm == "qwen4_35b_a3b_fp8":
        kv_dtype = "nvfp4" if hw.is_blackwell else "fp8"
        cmd.extend([
            "--trust-remote-code",
            "--kv-cache-dtype",
            kv_dtype,
        ])
        if spec.chat_template_kwargs:
            cmd.extend(["--default-chat-template-kwargs", json.dumps(spec.chat_template_kwargs)])
        if spec.generation_config:
            cmd.extend(["--override-generation-config", json.dumps(spec.generation_config)])
    elif spec.arm == "nemochonk_nano_95b":
        cmd.extend([
            "--tokenizer-mode",
            "mistral",
            "--config-format",
            "mistral",
            "--load-format",
            "mistral",
        ])
        if enable_mtp:
            cmd.extend([
                "--speculative-config",
                json.dumps({"method": "mtp", "num_speculative_tokens": 3}),
            ])
        if spec.generation_config:
            cmd.extend(["--override-generation-config", json.dumps(spec.generation_config)])
    else:
        raise ValueError(f"Unsupported arm spec: {spec.arm}")

    return cmd, env


def build_mistral_fork_install_steps(venv_path: str, hw: HardwareProfile) -> list[list[str]]:
    """Return ordered shell commands to install Mistral's NemoChonk vLLM fork in an isolated venv."""
    arch_list = "10.0;10.3;12.0" if hw.is_blackwell else "9.0"
    pip_bin = f"{venv_path}/bin/pip"
    src_dir = "/content/Mistral5-NemoChonk-Preview"
    return [
        [sys.executable, "-m", "venv", "--system-site-packages", venv_path],
        [pip_bin, "install", "-q", "--upgrade", "pip", TIKTOKEN_PIN],
        ["git", "clone", "--depth", "1", MISTRAL_VLLM_FORK_REPO, src_dir],
        [pip_bin, "install", "-q", "-r", f"{src_dir}/requirements/build/cuda.txt"],
        ["env", f"TORCH_CUDA_ARCH_LIST={arch_list}", pip_bin, "install", "-e", f"{src_dir}[runai]", "--no-build-isolation"],
    ]


# ---------------------------------------------------------------------------
# Grid Planning (Interleaved Matched-Seed Blocks 311..330, N=1 & N=4)
# ---------------------------------------------------------------------------


def build_smoke_spec(*, prefix: str, arm: str, preset: str, smoke_seed: str = SMOKE_SEED, smoke_days: int = DEFAULT_SMOKE_DAYS) -> dict[str, Any]:
    """Build the single mandatory 1-game smoke test spec (N=4, quarantined dev seed)."""
    s_tag = f"{int(smoke_seed):02d}" if smoke_seed.isdigit() else smoke_seed
    return {
        "name": f"{prefix}-{arm}-{preset}_smoke-n4-{s_tag}",
        "arm": arm,
        "N": 4,
        "seed": str(smoke_seed),
        "replicate": "a",
        "variant": preset,
        "days": int(smoke_days),
        "is_smoke": True,
    }


def build_tonight_grid(
    *,
    arms: list[str] | tuple[str, ...],
    preset: str = "castle",
    seeds: list[str] | tuple[str, ...] = TONIGHT_SEEDS,
    sizes: list[int] | tuple[int, ...] = TONIGHT_SIZES,
    solo_replicates: int = 1,
    prefix: str = TONIGHT_PREFIX,
    days: int = DEFAULT_FULL_DAYS,
) -> dict[str, list[dict[str, Any]]]:
    """Build deterministic seed-interleaved paired grids per arm.

    Interleaving `(N=1, N=4)` per seed ensures any partial execution immediately yields
    complete matched `(Solo, N=4)` pairs rather than stranded singletons.
    Naming matches `tools/analyze_smolswarm_transfer.py` (`RUN_NAME_RE`) identically.
    """
    if solo_replicates < 1 or solo_replicates > 10:
        raise ValueError(f"solo_replicates must be in 1..10, got {solo_replicates}")
    letters = "abcdefghij"
    by_arm: dict[str, list[dict[str, Any]]] = {}
    for arm in arms:
        if arm not in MODEL_SPECS:
            raise ValueError(f"Unknown arm {arm!r}; valid arms: {sorted(MODEL_SPECS)}")
        grid: list[dict[str, Any]] = []
        for seed in seeds:
            s_str = str(seed).strip()
            s_tag = f"{int(s_str):02d}" if s_str.isdigit() else s_str
            for n in sizes:
                if n == 1:
                    for k in range(solo_replicates):
                        rep = letters[k]
                        if preset == "castle":
                            name = f"{prefix}-{arm}-solo-{s_tag}-{rep}"
                        else:
                            name = f"{prefix}-{arm}-{preset}_solo-{s_tag}-{rep}"
                        grid.append({
                            "name": name,
                            "arm": arm,
                            "N": 1,
                            "seed": s_str,
                            "replicate": rep,
                            "variant": preset,
                            "days": int(days),
                            "is_smoke": False,
                        })
                else:
                    name = f"{prefix}-{arm}-{preset}-n{n}-{s_tag}"
                    grid.append({
                        "name": name,
                        "arm": arm,
                        "N": int(n),
                        "seed": s_str,
                        "replicate": "a",
                        "variant": preset,
                        "days": int(days),
                        "is_smoke": False,
                    })
        by_arm[arm] = grid
    return by_arm


# ---------------------------------------------------------------------------
# Atomic I/O, Safe SQLite Snapshot, Checkpointing & Live Dashboard Telemetry
# ---------------------------------------------------------------------------


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def atomic_write_text(path: Path, text: str) -> None:
    """Write text atomically via temp file + fsync + os.replace."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.tmp.{os.getpid()}.{threading.get_ident()}"
    try:
        with tmp.open("w", encoding="utf-8", newline="\n") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    atomic_write_text(path, json.dumps(payload, indent=2, sort_keys=False) + "\n")


def snapshot_sqlite_safely(src_db: Path, dst_db: Path) -> None:
    """Create a transaction-consistent SQLite copy using sqlite3.Connection.backup()."""
    dst_db.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(f"file:{src_db.resolve().as_posix()}?mode=ro", uri=True, timeout=30)
    try:
        dst = sqlite3.connect(str(dst_db), timeout=30)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()


def query_nvidia_smi() -> tuple[str, int, int, int]:
    """Return (raw_line, gpu_util_pct, vram_used_mib, vram_total_mib)."""
    try:
        out = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=name,utilization.gpu,memory.used,memory.total",
                "--format=csv,noheader",
            ],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        ).stdout.strip()
        if out:
            line = out.splitlines()[0].strip()
            parts = [p.strip() for p in line.split(",")]
            util = int(parts[1].replace("%", "").strip()) if len(parts) > 1 and "%" in parts[1] else 0
            used = int(parts[2].replace("MiB", "").strip()) if len(parts) > 2 and "MiB" in parts[2] else 0
            tot = int(parts[3].replace("MiB", "").strip()) if len(parts) > 3 and "MiB" in parts[3] else 0
            return line, util, used, tot
    except Exception:
        pass
    return "CPU / nvidia-smi unavailable, 0 %, 0 MiB, 0 MiB", 0, 0, 0


def scan_runs_state(runs_root: Path, expected_specs: list[dict[str, Any]]) -> dict[str, Any]:
    """Scan local run directories safely (read-only) to build live progress & paired-seed rows."""
    completed_runs: list[str] = []
    in_progress: list[str] = []
    runs_detail: list[dict[str, Any]] = []
    sqlite_count = 0

    for spec in expected_specs:
        rdir = runs_root / spec["name"]
        db = rdir / "run.sqlite"
        if not db.exists():
            continue
        sqlite_count += 1
        day = 0
        d100_total = None
        d100_ex_inv = None
        d400_intact = None
        d400_deleted = None
        gate_pass = None
        completed = False

        man_path = rdir / "export" / "observer" / "run_manifest.json"
        if man_path.exists():
            try:
                man = json.loads(man_path.read_text(encoding="utf-8"))
                day = int(man.get("committed_days") or 0)
                if man.get("status") == "complete" and day >= spec["days"]:
                    completed = True
            except Exception:
                pass
        if day == 0:
            try:
                con = sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True, timeout=5)
                row = con.execute("SELECT round FROM head WHERE id = 1").fetchone()
                con.close()
                if row:
                    day = int(row[0])
            except Exception:
                pass

        act2_path = rdir / "act2_exact_d400.json"
        if act2_path.exists():
            try:
                a2 = json.loads(act2_path.read_text(encoding="utf-8"))
                d100_total = a2.get("d100_total")
                d100_ex_inv = a2.get("d100_ex_inv")
                d400_intact = (a2.get("intact") or {}).get("score_total")
                d400_deleted = (a2.get("program_deleted") or {}).get("score_total")
            except Exception:
                pass

        sm_path = rdir / "serving_meta.json"
        if sm_path.exists():
            try:
                sm = json.loads(sm_path.read_text(encoding="utf-8"))
                if sm.get("gate_pass") is not None:
                    gate_pass = bool(sm["gate_pass"])
                if d100_total is None and sm.get("d100_total") is not None:
                    d100_total = sm["d100_total"]
                if d100_ex_inv is None and sm.get("d100_ex_inv") is not None:
                    d100_ex_inv = sm["d100_ex_inv"]
            except Exception:
                pass

        if completed:
            label = f"{spec['name']} (score={d100_total}, D100_ex={d100_ex_inv}, D400={d400_intact}, gate={'PASS' if gate_pass is not False else 'FAIL'})"
            completed_runs.append(label)
        else:
            in_progress.append(spec["name"])

        runs_detail.append({
            "run": spec["name"],
            "arm": spec["arm"],
            "N": int(spec["N"]),
            "seed": int(spec["seed"]) if str(spec["seed"]).isdigit() else spec["seed"],
            "day": day,
            "completed_d100": completed,
            "d100_total": d100_total,
            "d100_ex_inv": d100_ex_inv,
            "d400_intact": d400_intact,
            "d400_deleted": d400_deleted,
            "gate_pass": gate_pass,
        })

    # Build paired-seed summary rows matching `runs/stage_b_policyonly/sync_from_step.py`
    seed_map: dict[tuple[str, Any], dict[str, Any]] = {}
    for rec in runs_detail:
        key = (rec["arm"], rec["seed"])
        row = seed_map.setdefault(
            key,
            {"seed": rec["seed"], "arm": rec["arm"], "solo": None, "n4": None, "solo_done": False, "n4_done": False, "gate": "RUNNING"},
        )
        if rec["N"] == 1:
            row["solo"] = rec["d100_total"] if rec["completed_d100"] else f"D{rec['day']} ({rec['d100_total']})"
            row["solo_done"] = bool(rec["completed_d100"])
        elif rec["N"] == 4:
            row["n4"] = rec["d100_total"] if rec["completed_d100"] else f"D{rec['day']} ({rec['d100_total']})"
            row["n4_done"] = bool(rec["completed_d100"])

    paired_seeds = []
    for _, row in sorted(seed_map.items()):
        if row["solo_done"] and row["n4_done"]:
            row["gate"] = "BOTH DONE"
        elif row["solo_done"] or row["n4_done"]:
            row["gate"] = "1/2 DONE"
        paired_seeds.append(row)

    return {
        "sqlite_count": sqlite_count,
        "done_count_est": len(completed_runs),
        "completed_runs": completed_runs,
        "in_progress": in_progress,
        "paired_seeds": paired_seeds,
        "runs_detail": runs_detail,
    }


def build_sync_status_payload(
    *,
    runs_root: Path,
    expected_specs: list[dict[str, Any]],
    active_arm: str,
    phase: str,
    smoke_gates: dict[str, Any],
    checkpoint_tar: Path | None,
    checkpoint_sha256: str | None,
    has_final_report: bool,
    auto_unassign_armed: bool,
    unassign_status: str,
    log_tail: list[str] | None = None,
    gpu_override: tuple[str, int, int, int] | None = None,
) -> dict[str, Any]:
    """Construct `sync_status.json` compatible with `runs/stage_b_policyonly/sync_status.json`
    and the local `http://127.0.0.1:4176/` live dashboard."""
    scan = scan_runs_state(runs_root, expected_specs)
    gpu_line, gpu_util, vram_used, vram_tot = gpu_override or query_nvidia_smi()
    total_games = len(expected_specs)
    done_all = total_games > 0 and scan["done_count_est"] >= total_games

    return {
        "schema_version": 2,
        "batch_id": TONIGHT_BATCH_ID,
        "dashboard_url": DEFAULT_LIVE_DASHBOARD_URL,
        "ts_utc": utc_now_iso(),
        "gpu": gpu_line,
        "gpu_util_pct": gpu_util,
        "vram_used_mib": vram_used,
        "vram_total_mib": vram_tot,
        "active_arm": active_arm,
        "phase": phase,
        "smoke_gates": smoke_gates,
        "sqlite_count": scan["sqlite_count"],
        "done_count_est": scan["done_count_est"],
        "total_games": total_games,
        "done_all": done_all,
        "done_80_80": done_all and total_games == 80,
        "completed_runs": scan["completed_runs"],
        "in_progress": scan["in_progress"],
        "paired_seeds": scan["paired_seeds"],
        "runs_detail": scan["runs_detail"],
        "checkpoint_tar": str(checkpoint_tar) if checkpoint_tar else None,
        "checkpoint_sha256": checkpoint_sha256,
        "has_final_report": has_final_report,
        "auto_unassign_armed": auto_unassign_armed,
        "unassign_status": unassign_status,
        "log_tail": (log_tail or [])[-20:],
    }


def update_live_dashboard_state(live_state_path: Path, sync_payload: dict[str, Any]) -> None:
    """Atomically merge `colab_s7_moe` telemetry into `http://127.0.0.1:4176/live_state.json`."""
    existing: dict[str, Any] = {}
    if live_state_path.exists():
        try:
            existing = json.loads(live_state_path.read_text(encoding="utf-8"))
        except Exception:
            existing = {}
    existing["updated_utc"] = sync_payload["ts_utc"]
    existing["colab_s7_moe"] = {
        "batch_id": sync_payload["batch_id"],
        "status": (
            f"DONE {sync_payload['done_count_est']}/{sync_payload['total_games']}"
            if sync_payload["done_all"]
            else f"{sync_payload['phase'].upper()} ({sync_payload['done_count_est']}/{sync_payload['total_games']} done)"
        ),
        "active_arm": sync_payload["active_arm"],
        "gpu": sync_payload["gpu"].split(",")[0].strip(),
        "gpu_util_pct": sync_payload["gpu_util_pct"],
        "vram_used_mib": sync_payload["vram_used_mib"],
        "vram_total_mib": sync_payload["vram_total_mib"],
        "last_telemetry_utc": sync_payload["ts_utc"],
        "completed_count": sync_payload["done_count_est"],
        "active_count": len(sync_payload["in_progress"]),
        "total_games": sync_payload["total_games"],
        "auto_unassign_armed": sync_payload["auto_unassign_armed"],
        "unassign_status": sync_payload["unassign_status"],
        "smoke_gates": sync_payload["smoke_gates"],
        "paired_seeds": sync_payload["paired_seeds"],
        "runs_detail": sync_payload["runs_detail"],
        "log_tail": sync_payload["log_tail"],
    }
    atomic_write_json(live_state_path, existing)


def create_atomic_checkpoint_tar(
    *,
    runs_root: Path,
    tar_path: Path,
    sha_path: Path,
    extra_files: list[Path] | None = None,
) -> tuple[str, int]:
    """Atomically archive all run artifacts (using safe SQLite backups) + extra JSONs to `.tar.gz` + `.sha256`."""
    tar_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_tar = tar_path.parent / f".{tar_path.name}.tmp.{os.getpid()}.{threading.get_ident()}"
    member_count = 0

    with tempfile.TemporaryDirectory(prefix="eridu-s7-ckpt-") as stage_str:
        stage = Path(stage_str)
        with tarfile.open(tmp_tar, "w:gz", compresslevel=3) as tf:
            if runs_root.exists():
                for run_dir in sorted(p for p in runs_root.iterdir() if p.is_dir()):
                    for rel_name in (
                        "serving_meta.json",
                        "APPROVAL.txt",
                        "act2_exact_d400.json",
                        "machine_only.json",
                        "export/observer/run_manifest.json",
                    ):
                        src = run_dir / rel_name
                        if src.is_file():
                            tf.add(src, arcname=f"runs/{run_dir.name}/{rel_name}")
                            member_count += 1
                    db = run_dir / "run.sqlite"
                    if db.is_file():
                        safe_db = stage / f"{run_dir.name}.sqlite"
                        snapshot_sqlite_safely(db, safe_db)
                        tf.add(safe_db, arcname=f"runs/{run_dir.name}/run.sqlite")
                        member_count += 1
                        safe_db.unlink(missing_ok=True)
            for extra in extra_files or []:
                if extra.is_file():
                    tf.add(extra, arcname=extra.name)
                    member_count += 1

        digest = sha256_file(tmp_tar)
        os.replace(tmp_tar, tar_path)
        atomic_write_text(sha_path, f"{digest}  {tar_path.name}\n")

    return digest, member_count


class CheckpointSyncLoop:
    """Background 10-minute atomic checkpoint + `sync_status.json` emitter."""

    def __init__(
        self,
        *,
        runs_root: Path,
        expected_specs: list[dict[str, Any]],
        status_path: Path,
        checkpoint_tar: Path,
        checkpoint_sha: Path,
        report_path: Path,
        backup_dir: Path | None = None,
        live_state_path: Path | None = None,
        interval_sec: int = DEFAULT_SYNC_INTERVAL_SEC,
        auto_unassign_armed: bool = True,
    ) -> None:
        self.runs_root = runs_root
        self.expected_specs = expected_specs
        self.status_path = status_path
        self.checkpoint_tar = checkpoint_tar
        self.checkpoint_sha = checkpoint_sha
        self.report_path = report_path
        self.backup_dir = backup_dir
        self.live_state_path = live_state_path
        self.interval_sec = max(1, int(interval_sec))
        self.auto_unassign_armed = auto_unassign_armed

        self._lock = threading.Lock()
        self._sync_lock = threading.Lock()
        self._stop_evt = threading.Event()
        self._thread: threading.Thread | None = None
        self.active_arm = "init"
        self.phase = "initializing"
        self.smoke_gates: dict[str, Any] = {}
        self.has_final_report = False
        self.unassign_status = "ARMED_PENDING_FINAL_VERIFICATION" if auto_unassign_armed else "DISABLED"
        self.last_sha256: str | None = None
        self.log_lines: list[str] = []
        self.sync_count = 0

    def log(self, msg: str) -> None:
        stamp = f"[{utc_now_iso()}] {msg}"
        print(stamp, flush=True)
        with self._lock:
            self.log_lines.append(stamp)
            self.log_lines = self.log_lines[-100:]

    def set_state(
        self,
        *,
        active_arm: str | None = None,
        phase: str | None = None,
        smoke_gate_update: tuple[str, dict[str, Any]] | None = None,
        has_final_report: bool | None = None,
        unassign_status: str | None = None,
    ) -> None:
        with self._lock:
            if active_arm is not None:
                self.active_arm = active_arm
            if phase is not None:
                self.phase = phase
            if smoke_gate_update is not None:
                self.smoke_gates[smoke_gate_update[0]] = smoke_gate_update[1]
            if has_final_report is not None:
                self.has_final_report = has_final_report
            if unassign_status is not None:
                self.unassign_status = unassign_status

    def sync_once(self, *, write_tar: bool = True, emit_backup_marker: bool = False) -> dict[str, Any]:
        with self._sync_lock:
            return self._sync_once_locked(write_tar=write_tar, emit_backup_marker=emit_backup_marker)

    def _sync_once_locked(self, *, write_tar: bool = True, emit_backup_marker: bool = False) -> dict[str, Any]:
        with self._lock:
            arm = self.active_arm
            phase = self.phase
            gates = dict(self.smoke_gates)
            has_rep = self.has_final_report
            unassign_st = self.unassign_status
            logs = list(self.log_lines)
            last_sha = self.last_sha256

        # 1. Write live sync_status.json atomically FIRST so tar includes freshest status
        payload = build_sync_status_payload(
            runs_root=self.runs_root,
            expected_specs=self.expected_specs,
            active_arm=arm,
            phase=phase,
            smoke_gates=gates,
            checkpoint_tar=self.checkpoint_tar if write_tar or last_sha else None,
            checkpoint_sha256=last_sha,
            has_final_report=has_rep,
            auto_unassign_armed=self.auto_unassign_armed,
            unassign_status=unassign_st,
            log_tail=logs,
        )
        atomic_write_json(self.status_path, payload)

        # 2. Optionally write atomic checkpoint tarball + SHA-256 and replicate to persistent backup_dir
        if write_tar:
            extras = [p for p in (self.status_path, self.report_path) if p.is_file()]
            digest, n_members = create_atomic_checkpoint_tar(
                runs_root=self.runs_root,
                tar_path=self.checkpoint_tar,
                sha_path=self.checkpoint_sha,
                extra_files=extras,
            )
            with self._lock:
                self.last_sha256 = digest
                self.sync_count += 1
            payload["checkpoint_tar"] = str(self.checkpoint_tar)
            payload["checkpoint_sha256"] = digest
            payload["checkpoint_members"] = n_members
            atomic_write_json(self.status_path, payload)

            if self.backup_dir is not None and self.backup_dir.resolve() != self.checkpoint_tar.parent.resolve():
                self.backup_dir.mkdir(parents=True, exist_ok=True)
                for src in (self.checkpoint_tar, self.checkpoint_sha, self.status_path, self.report_path):
                    if src.is_file():
                        dst = self.backup_dir / src.name
                        tmp = self.backup_dir / f".{src.name}.tmp.{os.getpid()}"
                        shutil.copy2(src, tmp)
                        os.replace(tmp, dst)
        elif self.backup_dir is not None and self.backup_dir.resolve() != self.status_path.parent.resolve():
            self.backup_dir.mkdir(parents=True, exist_ok=True)
            tmp = self.backup_dir / f".{self.status_path.name}.tmp.{os.getpid()}"
            shutil.copy2(self.status_path, tmp)
            os.replace(tmp, self.backup_dir / self.status_path.name)

        if self.live_state_path is not None:
            update_live_dashboard_state(self.live_state_path, payload)

        if emit_backup_marker:
            print("BACKUP_PAYLOAD_JSON:" + json.dumps(payload), flush=True)

        return payload

    def start(self) -> None:
        if self._thread is not None:
            return

        def _loop() -> None:
            while not self._stop_evt.wait(self.interval_sec):
                try:
                    self.sync_once(write_tar=True)
                except Exception as exc:
                    self.log(f"[WARN] checkpoint sync error (will retry next cycle): {exc}")

        self._thread = threading.Thread(target=_loop, name="s7-checkpoint-sync", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_evt.set()
        if self._thread is not None:
            self._thread.join(timeout=30)
            self._thread = None


# ---------------------------------------------------------------------------
# Strict Final Artifact Verification & Guarded `runtime.unassign()`
# ---------------------------------------------------------------------------


def verify_final_artifacts(
    *,
    tar_path: Path,
    sha_path: Path,
    report_path: Path,
    status_path: Path,
    expected_completed_runs: list[str],
    backup_dir: Path | None = None,
) -> tuple[bool, dict[str, Any]]:
    """Exhaustively verify tar/SHA-256/JSON integrity BEFORE permitting `runtime.unassign()`.

    Checks:
      1. `report_path` exists, parses as valid JSON, contains `runs` list covering all expected completed runs.
      2. `status_path` exists, parses as valid JSON, and asserts `has_final_report is True`.
      3. `tar_path` and `sha_path` exist, archive is non-empty, and SHA-256 matches byte-for-byte.
      4. `tar_path` passes full gzip/CRC stream read-back across EVERY member and includes `report_path.name`,
         `status_path.name`, and every completed run's `run.sqlite` + `serving_meta.json`.
      5. If `backup_dir` is set outside `tar_path.parent`, verifies persistent backup copy matches SHA-256.
    """
    errors: list[str] = []
    details: dict[str, Any] = {"checks": {}}

    # 1. Verify final JSON report
    report_runs: set[str] = set()
    if not report_path.is_file():
        errors.append(f"missing final report JSON: {report_path}")
    else:
        try:
            rep = json.loads(report_path.read_text(encoding="utf-8"))
            if not isinstance(rep, dict) or not isinstance(rep.get("runs"), list):
                errors.append("final report JSON missing 'runs' list")
            else:
                report_runs = {str(r.get("run")) for r in rep["runs"] if isinstance(r, dict) and r.get("run")}
                missing_in_rep = sorted(set(expected_completed_runs) - report_runs)
                if missing_in_rep:
                    errors.append(f"final report missing {len(missing_in_rep)} completed runs: {missing_in_rep[:5]}")
                details["checks"]["report_json_runs"] = len(report_runs)
        except Exception as exc:
            errors.append(f"corrupt final report JSON: {exc}")

    # 2. Verify sync_status.json
    if not status_path.is_file():
        errors.append(f"missing sync_status.json: {status_path}")
    else:
        try:
            st = json.loads(status_path.read_text(encoding="utf-8"))
            if not isinstance(st, dict) or not st.get("has_final_report"):
                errors.append("sync_status.json does not confirm has_final_report=True")
            details["checks"]["status_ts_utc"] = st.get("ts_utc") if isinstance(st, dict) else None
        except Exception as exc:
            errors.append(f"corrupt sync_status.json: {exc}")

    # 3 & 4. Verify tarball SHA-256 + full gzip/CRC read-back + required members
    actual_sha = None
    if not tar_path.is_file() or tar_path.stat().st_size == 0:
        errors.append(f"missing or empty final archive: {tar_path}")
    elif not sha_path.is_file():
        errors.append(f"missing SHA-256 checksum file: {sha_path}")
    else:
        sha_tokens = sha_path.read_text(encoding="utf-8").strip().split()
        recorded_sha = sha_tokens[0] if sha_tokens else ""
        actual_sha = sha256_file(tar_path)
        if not recorded_sha:
            errors.append(f"empty SHA-256 checksum file: {sha_path}")
        elif recorded_sha != actual_sha:
            errors.append(f"SHA-256 mismatch: recorded={recorded_sha} actual={actual_sha}")
        details["checks"]["tar_sha256"] = actual_sha
        details["checks"]["tar_bytes"] = tar_path.stat().st_size

        try:
            members: set[str] = set()
            total_uncompressed = 0
            with tarfile.open(tar_path, "r:gz") as tf:
                for m in tf.getmembers():
                    members.add(m.name)
                    if m.isfile():
                        fobj = tf.extractfile(m)
                        if fobj is None:
                            errors.append(f"cannot read tar member {m.name}")
                            continue
                        while True:
                            chunk = fobj.read(1024 * 1024)
                            if not chunk:
                                break
                            total_uncompressed += len(chunk)
            details["checks"]["tar_member_count"] = len(members)
            details["checks"]["tar_uncompressed_bytes"] = total_uncompressed

            required = {report_path.name, status_path.name}
            for rname in expected_completed_runs:
                required.add(f"runs/{rname}/run.sqlite")
                required.add(f"runs/{rname}/serving_meta.json")
            missing_members = sorted(required - members)
            if missing_members:
                errors.append(f"tar missing {len(missing_members)} required members: {missing_members[:6]}")
        except Exception as exc:
            errors.append(f"tar read-back verification failed: {exc}")

    # 5. Verify persistent backup_dir copy if distinct from tar_path.parent
    if backup_dir is not None and backup_dir.resolve() != tar_path.parent.resolve():
        b_tar = backup_dir / tar_path.name
        b_sha_file = backup_dir / sha_path.name
        b_rep = backup_dir / report_path.name
        b_st = backup_dir / status_path.name
        if not b_tar.is_file():
            errors.append(f"missing persistent backup archive: {b_tar}")
        elif actual_sha is not None:
            b_sha = sha256_file(b_tar)
            if b_sha != actual_sha:
                errors.append(f"persistent backup SHA-256 mismatch: backup={b_sha} local={actual_sha}")
            details["checks"]["backup_tar_sha256"] = b_sha
        if not b_sha_file.is_file():
            errors.append(f"missing persistent backup SHA-256 file: {b_sha_file}")
        if not b_rep.is_file():
            errors.append(f"missing persistent backup report JSON: {b_rep}")
        if not b_st.is_file():
            errors.append(f"missing persistent backup sync_status.json: {b_st}")

    ok = len(errors) == 0
    details["verified"] = ok
    details["errors"] = errors
    return ok, details


def maybe_unassign_colab_runtime(
    verified: bool,
    verification_details: dict[str, Any],
    *,
    auto_unassign: bool,
    dry_run: bool,
    unassign_fn: Callable[[], Any] | None = None,
) -> dict[str, Any]:
    """Call `google.colab.runtime.unassign()` ONLY if final artifact verification succeeded."""
    if dry_run:
        return {"action": "skipped_dry_run", "unassigned": False}
    if not auto_unassign:
        return {"action": "disabled_by_flag", "unassigned": False}
    if not verified:
        return {
            "action": "blocked_verification_failed",
            "unassigned": False,
            "errors": verification_details.get("errors", []),
        }

    if unassign_fn is not None:
        unassign_fn()
        return {"action": "unassigned_via_hook", "unassigned": True}

    try:
        from google.colab import runtime  # type: ignore

        runtime.unassign()
        return {"action": "unassigned_colab_runtime", "unassigned": True}
    except ImportError:
        return {"action": "not_in_colab_runtime", "unassigned": False}


# ---------------------------------------------------------------------------
# Process-Only Smoke Gate Evaluation & Live Execution Helpers
# ---------------------------------------------------------------------------


def evaluate_smoke_gate(
    metrics: dict[str, Any],
    *,
    expected_days: int,
    expected_model_id: str,
    audit_ok: bool,
) -> tuple[bool, dict[str, Any]]:
    """Strict process-only smoke gate (NEVER selects on wealth; checks pipeline integrity)."""
    day = int(metrics.get("day") or 0)
    acc_rate = float(metrics.get("accepted_rate") or 0.0)
    timeouts = int(metrics.get("timeout_errors") or 0)
    usage_ok = bool(metrics.get("usage_complete"))
    max_in = int(metrics.get("max_input_tokens") or 0)
    max_len = int(metrics.get("max_model_len") or 65536)
    headroom_ok = (max_in <= 0.80 * max_len) if max_len > 0 else True
    seen = [str(m) for m in (metrics.get("model_ids_seen") or [])]
    pin_ok = bool(seen) and set(seen) == {expected_model_id}
    policies = int(metrics.get("active_policies") or 0)

    checks = {
        "completed_smoke_days": day >= expected_days,
        "accepted_rate_ge_95pct": acc_rate >= 0.95,
        "zero_timeouts": timeouts == 0,
        "usage_complete": usage_ok,
        "context_headroom_ge_20pct": headroom_ok,
        "audit_passed": bool(audit_ok),
        "model_pin_matches": pin_ok,
        "installed_e10_policy_if_10d": (policies >= 1) if expected_days >= 10 else True,
    }
    passed = all(checks.values())
    return passed, {
        "passed": passed,
        "checks": checks,
        "day": day,
        "accepted_rate": round(acc_rate, 4),
        "timeout_errors": timeouts,
        "max_input_tokens": max_in,
        "active_policies": policies,
        "model_ids_seen": seen,
    }


def wait_for_vllm(base_url: str, proc: subprocess.Popen[Any] | None = None, timeout_sec: int = 900) -> list[str]:
    deadline = time.time() + timeout_sec
    url = base_url.rstrip("/") + "/models"
    while time.time() < deadline:
        if proc is not None and proc.poll() is not None:
            raise RuntimeError(f"vLLM exited early with code {proc.returncode}")
        try:
            with urllib.request.urlopen(url, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                models = [m["id"] for m in data.get("data", []) if "id" in m]
                if models:
                    return models
        except Exception:
            pass
        time.sleep(4)
    raise RuntimeError(f"vLLM server at {url} did not become ready within {timeout_sec}s")


def stop_vllm(proc: subprocess.Popen[Any] | None) -> None:
    if proc is not None and proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=20)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
    if os.name != "nt":
        subprocess.run(["pkill", "-f", "vllm serve"], capture_output=True, check=False)


def _worker_run_single(args: argparse.Namespace) -> None:
    """Isolated child worker executing 1 ERiDU game with zero edits under `eridu/`."""
    from eridu import audit as AU
    from eridu import observer as O
    from eridu import runner as RN
    from eridu import transport as TR
    from tools.run_game import PRESETS, PROBE_SYSTEM

    if args.preset == "castle":
        switches = dict(PRESETS["castle"])
    elif args.preset == "policyonly":
        from tools import run_policy_only_exp as PO

        PO.install_patches(600)
        switches = dict(PRESETS["castle"])
    else:
        raise SystemExit(f"Unsupported preset: {args.preset}")

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    with (out / "APPROVAL.txt").open("a", encoding="utf-8") as f:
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


def run_one_game_spec(
    spec: dict[str, Any],
    *,
    model_spec: ModelServeSpec,
    hw: HardwareProfile,
    out_root: Path,
    base_url: str,
    owner_approved: str,
    run_timeout_sec: int,
    run_act2: bool = True,
) -> dict[str, Any]:
    """Execute or resume a single ERiDU game subprocess, save `serving_meta.json`, and run exact Day-400 Act II."""
    from eridu import audit as AU
    from tools.analyze_smolswarm_transfer import extract_run_metrics

    run_dir = out_root / spec["name"]
    run_dir.mkdir(parents=True, exist_ok=True)
    meta_path = run_dir / "serving_meta.json"
    manifest = run_dir / "export" / "observer" / "run_manifest.json"

    already_complete = False
    if manifest.exists():
        try:
            m = json.loads(manifest.read_text(encoding="utf-8"))
            if m.get("status") == "complete" and int(m.get("committed_days") or 0) == int(spec["days"]):
                already_complete = True
        except Exception:
            pass

    model_arg = f"oai:{model_spec.model_id}"
    meta: dict[str, Any] = {
        "schema_version": 2,
        "batch_id": TONIGHT_BATCH_ID,
        "run": spec["name"],
        "arm": model_spec.arm,
        "variant": spec["variant"],
        "is_smoke": bool(spec.get("is_smoke", False)),
        "N": int(spec["N"]),
        "seed": str(spec["seed"]),
        "replicate": str(spec["replicate"]),
        "days": int(spec["days"]),
        "vllm_model": model_spec.model_id,
        "vllm_backend": model_spec.vllm_backend,
        "gpu_name": hw.gpu_name,
        "gpu_vram_gb": hw.vram_gb,
        "dtype": model_spec.dtype,
        "quantization": model_spec.quantization_label,
        "chat_template_kwargs": model_spec.chat_template_kwargs,
        "generation_config": model_spec.generation_config,
        "max_model_len": model_spec.max_model_len,
        "max_tokens": model_spec.max_tokens,
        "effort_mode": "none",
        "effort": "",
        "base_url": base_url,
        "owner_approved": owner_approved,
        "model_arg": model_arg,
    }

    if already_complete:
        try:
            AU.audit(run_dir / "run.sqlite")
            audit_ok = True
        except Exception:
            audit_ok = False
        metrics = extract_run_metrics(
            run_dir,
            run_act2=(run_act2 and not spec.get("is_smoke")),
            default_max_tokens=model_spec.max_tokens,
            default_max_model_len=model_spec.max_model_len,
        )
        meta.update({
            "status": "complete" if audit_ok else "audit_failed",
            "d100_total": metrics.get("d100_total"),
            "d100_ex_inv": metrics.get("d100_ex_inv"),
            "gate_pass": (metrics.get("process_gate") or {}).get("pass"),
            "audit_ok": audit_ok,
        })
        atomic_write_json(meta_path, meta)
        return {
            "run": spec["name"],
            "status": "complete" if audit_ok else "audit_failed",
            "skipped": True,
            "metrics": metrics,
            "audit_ok": audit_ok,
        }

    env = {
        **os.environ,
        "ERIDU_OAI_BASE_URL": base_url,
        "ERIDU_OAI_API_KEY": os.environ.get("ERIDU_OAI_API_KEY", "EMPTY"),
        "ERIDU_OAI_EFFORT_MODE": "none",
        "ERIDU_OAI_MAX_TOKENS": str(model_spec.max_tokens),
        "ERIDU_OAI_PROVIDER": "",
    }
    meta["started_at"] = utc_now_iso()
    meta["status"] = "running"
    atomic_write_json(meta_path, meta)

    cmd = [
        sys.executable,
        str(Path(__file__).resolve()),
        "--worker-run",
        "--out",
        str(run_dir),
        "--model",
        model_arg,
        "--seats",
        str(spec["N"]),
        "--days",
        str(spec["days"]),
        "--seed",
        str(spec["seed"]),
        "--preset",
        str(spec["variant"]),
        "--owner-approved",
        owner_approved,
    ]
    t0 = time.time()
    status = "complete"
    rc = 0
    try:
        proc = subprocess.run(cmd, cwd=str(ROOT), env=env, timeout=run_timeout_sec, check=False)
        rc = proc.returncode
        if rc != 0:
            status = "error"
    except subprocess.TimeoutExpired:
        status = "timeout"
        rc = -1

    meta["finished_at"] = utc_now_iso()
    meta["wall_seconds"] = round(time.time() - t0, 1)
    meta["status"] = status
    meta["returncode"] = rc

    metrics: dict[str, Any] = {}
    audit_ok = False
    if status == "complete":
        try:
            AU.audit(run_dir / "run.sqlite")
            audit_ok = True
        except Exception:
            audit_ok = False
        metrics = extract_run_metrics(
            run_dir,
            run_act2=(run_act2 and not spec.get("is_smoke")),
            default_max_tokens=model_spec.max_tokens,
            default_max_model_len=model_spec.max_model_len,
        )
        meta["d100_total"] = metrics.get("d100_total")
        meta["d100_ex_inv"] = metrics.get("d100_ex_inv")
        meta["gate_pass"] = (metrics.get("process_gate") or {}).get("pass")
    atomic_write_json(meta_path, meta)
    return {
        "run": spec["name"],
        "status": status,
        "wall_seconds": meta["wall_seconds"],
        "metrics": metrics,
        "audit_ok": audit_ok,
    }


# ---------------------------------------------------------------------------
# CLI Entrypoint & Dry-Run Plan Generator
# ---------------------------------------------------------------------------


def build_execution_plan(args: argparse.Namespace) -> dict[str, Any]:
    """Assemble the complete deterministic execution plan (used by both `--dry-run` and live launch)."""
    arms = [a.strip() for a in args.arms.split(",") if a.strip()]
    seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
    sizes = [int(x.strip()) for x in args.sizes.split(",") if x.strip()]
    if not arms:
        raise ValueError("at least one arm is required (--arms)")
    if not seeds:
        raise ValueError("at least one seed is required (--seeds)")
    if not sizes:
        raise ValueError("at least one swarm size is required (--sizes)")
    hw = detect_hardware_profile(args.gpu_tier)
    grid_by_arm = build_tonight_grid(
        arms=arms,
        preset=args.preset,
        seeds=seeds,
        sizes=sizes,
        solo_replicates=args.solo_replicates,
        prefix=args.prefix,
        days=args.days,
    )

    arm_plans: list[dict[str, Any]] = []
    total_games = 0
    for arm in arms:
        mspec = MODEL_SPECS[arm]
        vllm_cmd, vllm_env = build_vllm_serve_command(
            mspec,
            hw,
            port=args.port,
            enable_mtp=not args.disable_mtp,
        )
        conc = int(
            args.max_concurrent_games
            if args.max_concurrent_games > 0
            else (mspec.concurrency_g4 if hw.tier == "g4_102gb" else mspec.concurrency_h100)
        )
        smoke = build_smoke_spec(
            prefix=args.prefix,
            arm=arm,
            preset=args.preset,
            smoke_seed=args.smoke_seed,
            smoke_days=args.smoke_days,
        )
        runs = grid_by_arm[arm]
        total_games += len(runs)
        arm_plans.append({
            "arm": arm,
            "model_id": mspec.model_id,
            "vllm_backend": mspec.vllm_backend,
            "install_repo": mspec.install_repo,
            "venv_path": mspec.venv_path,
            "vllm_cmd": vllm_cmd,
            "vllm_env": vllm_env,
            "concurrency": conc,
            "smoke_spec": smoke,
            "grid_count": len(runs),
            "runs": runs,
            "hw_warnings": validate_hardware_for_spec(mspec, hw),
        })

    return {
        "batch_id": TONIGHT_BATCH_ID,
        "preset": args.preset,
        "seeds": seeds,
        "sizes": sizes,
        "solo_replicates": args.solo_replicates,
        "days": args.days,
        "total_grid_games": total_games,
        "total_smoke_games": len(arm_plans),
        "sync_interval_sec": args.sync_interval_sec,
        "live_dashboard_url": DEFAULT_LIVE_DASHBOARD_URL,
        "auto_unassign": not args.no_auto_unassign,
        "hardware": dataclasses.asdict(hw),
        "arms": arm_plans,
    }


def make_arg_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Zero-waste Colab H100/G4 launcher for tonight's n=20 paired-seed (311..330) MoE batch."
    )
    # Hidden internal child-process flags
    ap.add_argument("--worker-run", action="store_true", help=argparse.SUPPRESS)
    ap.add_argument("--out", default="", help=argparse.SUPPRESS)
    ap.add_argument("--model", default="", help=argparse.SUPPRESS)
    ap.add_argument("--seats", type=int, default=1, help=argparse.SUPPRESS)
    ap.add_argument("--seed", default="311", help=argparse.SUPPRESS)

    # Orchestrator flags
    ap.add_argument("--arms", default="qwen4_35b_a3b_fp8,nemochonk_nano_95b", help="Comma-separated MoE arms")
    ap.add_argument("--prefix", default=TONIGHT_PREFIX, help="Run directory prefix (default: moe)")
    ap.add_argument("--preset", default="castle", choices=("castle", "policyonly"), help="ERiDU rules preset")
    ap.add_argument("--seeds", default=",".join(TONIGHT_SEEDS), help="Comma-separated paired world seeds (default: 311..330)")
    ap.add_argument("--sizes", default="1,4", help="Comma-separated swarm sizes (default: 1,4)")
    ap.add_argument("--solo-replicates", type=int, default=1, help="Solo replicates per seed (default: 1)")
    ap.add_argument("--days", type=int, default=DEFAULT_FULL_DAYS, help="Active days per game (default: 100)")
    ap.add_argument("--smoke-seed", default=SMOKE_SEED, help="Quarantined dev seed for 1-game smoke gate (default: 309)")
    ap.add_argument("--smoke-days", type=int, default=DEFAULT_SMOKE_DAYS, help="Days for pre-grid smoke gate (default: 10)")
    ap.add_argument("--skip-smoke-gate", action="store_true", help="Dangerous: skip 1-game pre-grid smoke gate")
    ap.add_argument("--gpu-tier", default="auto", choices=("auto", "h100", "g4"), help="Hardware tier detection or override")
    ap.add_argument("--port", type=int, default=8000, help="Local vLLM HTTP port")
    ap.add_argument("--disable-mtp", action="store_true", help="Disable 3-token MTP speculative decoding for NemoChonk")
    ap.add_argument("--max-concurrent-games", type=int, default=0, help="Override concurrent games (0=auto by GPU tier)")
    ap.add_argument("--run-timeout-sec", type=int, default=21600, help="Per-game hard timeout seconds (default: 6h)")
    ap.add_argument("--sync-interval-sec", type=int, default=DEFAULT_SYNC_INTERVAL_SEC, help="Checkpoint sync period seconds (default: 600)")
    ap.add_argument("--out-root", default="/content/runs_s7_moe_tonight", help="Local run storage directory")
    ap.add_argument("--backup-dir", default="", help="Persistent backup directory (e.g. Google Drive) outside /content")
    ap.add_argument("--live-state-path", default="", help="Optional path to live_state.json served by http://127.0.0.1:4176/")
    ap.add_argument("--manage-vllm", action="store_true", help="Auto-start/stop local vLLM server per arm")
    ap.add_argument("--install-mistral-fork", action="store_true", help="Clone and install Mistral5-NemoChonk-Preview vLLM fork if absent")
    ap.add_argument("--no-auto-unassign", action="store_true", help="Disable automatic Colab runtime.unassign() after verification")
    ap.add_argument(
        "--require-full-grid-for-unassign",
        action="store_true",
        help="Block runtime.unassign() unless 100%% of planned grid runs passed audit (default: unassign once final archive/report verification succeeds to prevent idle GPU waste on smoke-gate halts)",
    )
    ap.add_argument("--owner-approved", default="", help="Mandatory owner approval string for real model runs")
    ap.add_argument("--dry-run", action="store_true", help="Validate plan, print commands & paired grid, exit 0 without GPU/vLLM")
    ap.add_argument("--dry-run-json", action="store_true", help="With --dry-run, emit machine-readable JSON plan to stdout")
    return ap


def main(argv: list[str] | None = None) -> int:
    ap = make_arg_parser()
    args = ap.parse_args(argv)

    if args.worker_run:
        _worker_run_single(args)
        return 0

    plan = build_execution_plan(args)

    if args.dry_run:
        if args.dry_run_json:
            print(json.dumps(plan, indent=2))
        else:
            hw = plan["hardware"]
            print(f"=== Open Eridu S7 Tonight MoE Batch DRY-RUN ({plan['batch_id']}) ===")
            print(f"Preset: {plan['preset']} | Seeds ({len(plan['seeds'])}): {plan['seeds'][0]}..{plan['seeds'][-1]} | Sizes: {plan['sizes']} | Total grid games: {plan['total_grid_games']}")
            print(f"Hardware: {hw['gpu_name']} (tier={hw['tier']}, VRAM={hw['vram_gb']} GB, RAM={hw['host_ram_gb']} GB)")
            print(f"Checkpoint sync: every {plan['sync_interval_sec']}s -> sync_status.json ({plan['live_dashboard_url']})")
            print(f"Auto runtime.unassign(): {'ARMED (strict post-tar/JSON verification gate)' if plan['auto_unassign'] else 'DISABLED'}")
            for arm_p in plan["arms"]:
                print(f"\n--- Arm: {arm_p['arm']} ({arm_p['model_id']}) ---")
                print(f"  vLLM backend : {arm_p['vllm_backend']} ({arm_p['install_repo']})")
                print(f"  Concurrency  : {arm_p['concurrency']}x parallel games")
                print(f"  vLLM command : {' '.join(arm_p['vllm_cmd'])}")
                if arm_p["vllm_env"]:
                    print(f"  vLLM env     : {arm_p['vllm_env']}")
                sm = arm_p["smoke_spec"]
                print(f"  Smoke gate   : {sm['name']} (N={sm['N']}, seed={sm['seed']}, days={sm['days']})")
                print(f"  Grid runs    : {arm_p['grid_count']} runs (first: {arm_p['runs'][0]['name']}, last: {arm_p['runs'][-1]['name']})")
        return 0

    if not args.owner_approved.strip():
        raise SystemExit("--owner-approved is required for live execution (use --dry-run to inspect the plan)")

    hw = detect_hardware_profile(args.gpu_tier)
    out_root = Path(args.out_root)
    runs_root = out_root / "runs"
    runs_root.mkdir(parents=True, exist_ok=True)
    backup_dir = Path(args.backup_dir) if args.backup_dir.strip() else None
    live_state_path = Path(args.live_state_path) if args.live_state_path.strip() else None

    status_path = out_root / "sync_status.json"
    report_path = out_root / f"{TONIGHT_BATCH_ID}_report.json"
    checkpoint_tar = out_root / f"{TONIGHT_BATCH_ID}_checkpoint.tar.gz"
    checkpoint_sha = out_root / f"{TONIGHT_BATCH_ID}_checkpoint.tar.gz.sha256"

    all_grid_specs = [r for arm_p in plan["arms"] for r in arm_p["runs"]]
    syncer = CheckpointSyncLoop(
        runs_root=runs_root,
        expected_specs=all_grid_specs,
        status_path=status_path,
        checkpoint_tar=checkpoint_tar,
        checkpoint_sha=checkpoint_sha,
        report_path=report_path,
        backup_dir=backup_dir,
        live_state_path=live_state_path,
        interval_sec=args.sync_interval_sec,
        auto_unassign_armed=not args.no_auto_unassign,
    )
    syncer.start()

    base_url = f"http://127.0.0.1:{args.port}/v1"
    vllm_proc: subprocess.Popen[Any] | None = None
    all_run_metrics: list[dict[str, Any]] = []
    completed_run_names: list[str] = []
    arm_summaries: dict[str, Any] = {}

    try:
        for arm_p in plan["arms"]:
            arm = arm_p["arm"]
            mspec = MODEL_SPECS[arm]
            hw_errs = validate_hardware_for_spec(mspec, hw)
            if hw_errs:
                raise RuntimeError("Hardware pre-check failed: " + "; ".join(hw_errs))

            syncer.set_state(active_arm=arm, phase="starting_vllm")
            syncer.log(f"Starting arm={arm} ({mspec.model_id}, backend={mspec.vllm_backend})")

            if args.manage_vllm:
                stop_vllm(vllm_proc)
                vllm_proc = None
                if mspec.vllm_backend == "mistral_fork" and args.install_mistral_fork and not Path(f"{mspec.venv_path}/bin/vllm").exists():
                    syncer.log(f"Installing Mistral vLLM fork into {mspec.venv_path}...")
                    for step in build_mistral_fork_install_steps(mspec.venv_path, hw):
                        subprocess.run(step, check=True)
                vllm_cmd, vllm_env = build_vllm_serve_command(
                    mspec,
                    hw,
                    port=args.port,
                    enable_mtp=not args.disable_mtp,
                )
                vllm_log = out_root / f"vllm_{arm}.log"
                with vllm_log.open("w", encoding="utf-8") as log_f:
                    vllm_proc = subprocess.Popen(
                        vllm_cmd,
                        env={**os.environ, **vllm_env},
                        stdout=log_f,
                        stderr=subprocess.STDOUT,
                    )
                served = wait_for_vllm(base_url, proc=vllm_proc, timeout_sec=1200)
                syncer.log(f"vLLM READY for {arm}: {served}")
            else:
                served = wait_for_vllm(base_url, timeout_sec=300)
                syncer.log(f"Connected to existing vLLM at {base_url}: {served}")

            if mspec.model_id not in served:
                raise RuntimeError(f"Expected model {mspec.model_id!r} not in served models {served}")

            # Mandatory 1-game pre-grid smoke gate
            if not args.skip_smoke_gate:
                syncer.set_state(active_arm=arm, phase="smoke_gate")
                smoke_spec = arm_p["smoke_spec"]
                syncer.log(f"Running 1-game smoke gate: {smoke_spec['name']} (N=4, seed={smoke_spec['seed']}, days={smoke_spec['days']})")
                smoke_root = out_root / "smoke_runs"
                smoke_res = run_one_game_spec(
                    smoke_spec,
                    model_spec=mspec,
                    hw=hw,
                    out_root=smoke_root,
                    base_url=base_url,
                    owner_approved=args.owner_approved,
                    run_timeout_sec=min(args.run_timeout_sec, 3600),
                    run_act2=False,
                )
                gate_ok, gate_rep = evaluate_smoke_gate(
                    smoke_res.get("metrics") or {},
                    expected_days=int(smoke_spec["days"]),
                    expected_model_id=mspec.model_id,
                    audit_ok=bool(smoke_res.get("audit_ok")),
                )
                syncer.set_state(smoke_gate_update=(arm, gate_rep))
                syncer.sync_once(write_tar=False)
                if not gate_ok:
                    syncer.log(f"[SMOKE GATE FAILED] Halting arm={arm} before full grid: {json.dumps(gate_rep)}")
                    arm_summaries[arm] = {"status": "halted_smoke_gate_failed", "smoke_gate": gate_rep}
                    continue
                syncer.log(f"[SMOKE GATE PASS] arm={arm}: {json.dumps(gate_rep['checks'])}")

            # Launch paired-seed grid with GPU-tuned concurrency
            syncer.set_state(active_arm=arm, phase="running_grid")
            syncer.sync_once(write_tar=True)
            arm_ok = 0
            with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, int(arm_p["concurrency"]))) as pool:
                futs = [
                    pool.submit(
                        run_one_game_spec,
                        spec,
                        model_spec=mspec,
                        hw=hw,
                        out_root=runs_root,
                        base_url=base_url,
                        owner_approved=args.owner_approved,
                        run_timeout_sec=args.run_timeout_sec,
                        run_act2=True,
                    )
                    for spec in arm_p["runs"]
                ]
                for fut in concurrent.futures.as_completed(futs):
                    res = fut.result()
                    if res["status"] == "complete" and res.get("audit_ok"):
                        arm_ok += 1
                        completed_run_names.append(res["run"])
                        if res.get("metrics"):
                            all_run_metrics.append(res["metrics"])
                    elif res["status"] == "complete" and not res.get("audit_ok"):
                        syncer.log(f"[AUDIT FAILED] {res['run']} exited 0 but failed eridu.audit.audit(); excluded from verified completions")
                    syncer.log(
                        f"[{res['status'].upper()}] {res['run']} "
                        f"({arm_ok}/{len(arm_p['runs'])} in arm={arm})"
                    )
            arm_summaries[arm] = {"status": "complete" if arm_ok == len(arm_p["runs"]) else "partial", "completed": arm_ok, "planned": len(arm_p["runs"])}
            syncer.sync_once(write_tar=True)
    finally:
        if args.manage_vllm:
            stop_vllm(vllm_proc)
        syncer.stop()

    # Write final consolidated report JSON atomically
    final_report = {
        "schema_version": 2,
        "batch_id": TONIGHT_BATCH_ID,
        "generated_utc": utc_now_iso(),
        "runs_root": str(runs_root),
        "n_runs": len(all_run_metrics),
        "planned_games": len(all_grid_specs),
        "arms": arm_summaries,
        "runs": sorted(all_run_metrics, key=lambda r: str(r.get("run", ""))),
    }
    atomic_write_json(report_path, final_report)

    # Final atomic checkpoint tar + sync_status.json + persistent backup replication
    syncer.set_state(phase="final_verification", has_final_report=True)
    syncer.sync_once(write_tar=True, emit_backup_marker=True)

    verified, v_details = verify_final_artifacts(
        tar_path=checkpoint_tar,
        sha_path=checkpoint_sha,
        report_path=report_path,
        status_path=status_path,
        expected_completed_runs=completed_run_names,
        backup_dir=backup_dir,
    )
    if args.require_full_grid_for_unassign and len(completed_run_names) < len(all_grid_specs):
        verified = False
        v_details["verified"] = False
        v_details.setdefault("errors", []).append(
            f"incomplete grid ({len(completed_run_names)}/{len(all_grid_specs)}) with --require-full-grid-for-unassign"
        )
    pre_unassign_status = (
        "VERIFIED_UNASSIGNING"
        if (verified and not args.no_auto_unassign)
        else ("VERIFIED_AUTO_UNASSIGN_DISABLED" if verified else "BLOCKED_VERIFICATION_FAILED")
    )
    syncer.set_state(
        phase="verified_ready" if verified else "verification_failed",
        unassign_status=pre_unassign_status,
    )
    syncer.sync_once(write_tar=False)

    unassign_res = maybe_unassign_colab_runtime(
        verified,
        v_details,
        auto_unassign=not args.no_auto_unassign,
        dry_run=False,
    )
    syncer.set_state(
        phase="complete" if verified else "verification_failed",
        unassign_status=unassign_res["action"].upper(),
    )
    syncer.sync_once(write_tar=False)
    print(json.dumps({"verified": verified, "verification": v_details, "unassign": unassign_res}, indent=2), flush=True)
    return 0 if verified and len(completed_run_names) == len(all_grid_specs) else 1


if __name__ == "__main__":
    raise SystemExit(main())
