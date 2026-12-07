"""Isolated subprocess worker for compiling untrusted OpenEridu ArchCode safely with OS memory/CPU limits."""

from __future__ import annotations

import json
import sys


def _apply_posix_limits(max_mem_mb: int = 512, max_cpu_sec: int = 6) -> None:
    """Apply hard virtual-memory and CPU limits on POSIX/Linux CI runners."""
    try:
        import resource  # type: ignore

        mem_bytes = max_mem_mb * 1024 * 1024
        try:
            soft, hard = resource.getrlimit(resource.RLIMIT_AS)
            target = mem_bytes if hard < 0 else min(mem_bytes, hard)
            resource.setrlimit(resource.RLIMIT_AS, (target, target))
        except (ValueError, OSError):
            pass
        try:
            soft_c, hard_c = resource.getrlimit(resource.RLIMIT_CPU)
            target_c = max_cpu_sec if hard_c < 0 else min(max_cpu_sec, hard_c)
            resource.setrlimit(resource.RLIMIT_CPU, (target_c, target_c))
        except (ValueError, OSError):
            pass
    except ImportError:
        # Windows does not expose POSIX resource limits; subprocess timeout still enforces wall-clock safety.
        pass


def main() -> int:
    _apply_posix_limits()
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw)
        code = payload.get("code", "")
    except Exception as exc:
        sys.stdout.write(json.dumps({"valid": False, "errors": [f"Worker payload error: {exc}"]}))
        return 0

    from .archcode import compile_archcode

    res = compile_archcode(code)
    sys.stdout.write(json.dumps(res.to_dict(), separators=(",", ":"), ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
