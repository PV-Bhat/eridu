"""Observer-only file serving guard ported from `viewer/data-guard.js`.

A file under `/data/` or `/cache/events/` is served ONLY when its resolved real path
(symlinks and junctions expanded, case-folded on Windows) lies inside an `observer/`
folder under an allowed root (`runs/` or `viewer/fixtures/`), or inside a `private/`
folder when `allow_private=True`.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Iterable


def _fold(p: str) -> str:
    return p.lower() if os.name == "nt" else p


def allowed_file(roots: Iterable[str | Path], requested: str | Path, allow_private: bool = False) -> Path | None:
    """Return the resolved `Path` if allowed, otherwise `None`."""
    try:
        real = Path(os.path.realpath(str(requested)))
    except OSError:
        return None
    if not real.is_file():
        return None

    real_folded = _fold(str(real))
    for root in roots:
        try:
            real_root = Path(os.path.realpath(str(root)))
        except OSError:
            continue
        if not real_root.exists():
            continue
        root_folded = _fold(str(real_root))
        try:
            rel = os.path.relpath(real_folded, root_folded)
        except ValueError:
            # Different drive letters on Windows
            continue
        if not rel or rel == "." or rel.startswith("..") or os.path.isabs(rel):
            continue
        parts = rel.split(os.sep)
        if "observer" in parts:
            return real
        if allow_private and "private" in parts:
            return real
    return None
