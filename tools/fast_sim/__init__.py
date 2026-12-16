"""Bit-exact accelerated simulation harness for ERiDU (E-10 / E-11) playbook & swarm optimization.

Public API:
    from tools.fast_sim import run_sim, FastEngine, BuildingIndex
"""

from .engine_fast import FastDay, FastEngine
from .index import BuildingIndex, IndexSnapshot
from .runner import run_sim

__all__ = ["run_sim", "FastEngine", "FastDay", "BuildingIndex", "IndexSnapshot"]
