"""Safe Sandboxed OpenEridu ArchCode Interpreter, 11 Geometric Primitives, 25 Constituent Models & Defaults.

Evaluates agent-authored or human-authored procedural architecture programs via a strict
Python `ast` whitelist (ZERO `exec`, `eval`, `import`, or attribute access) bounded purely by
generous crash-safety budgets so future frontier models have unlimited artistic freedom without
ever crashing the verifier or WebGL renderer.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass, field
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
from typing import Any, Callable

# Generous crash-safety budgets (1:1 locked with viewer/src/prototype/assets/blueprint-compiler.ts)
MAX_OPS = 50_000
MAX_PRIMITIVES = 6_000
MAX_TRIANGLES_EST = 60_000
MAX_XZ_METERS = 40.0
MIN_Y_METERS = 0.0
MAX_Y_METERS = 320.0
MAX_CODE_BYTES = 32_768
MAX_CODE_CHARS = MAX_CODE_BYTES
MAX_LOOP_ITERS = 2_000
MAX_CALL_DEPTH = 20
MAX_ABS_NUM = 1e9
MAX_POW_BASE = 1e4
MAX_POW_EXP = 16.0
MAX_STR_LEN = 4_096
MAX_SEQ_LEN = 4_096

ARCH_BUDGETS: dict[str, float] = {
    "maxOps": MAX_OPS,
    "maxPrimitives": MAX_PRIMITIVES,
    "maxTrianglesEst": MAX_TRIANGLES_EST,
    "maxXZ": MAX_XZ_METERS,
    "minY": MIN_Y_METERS,
    "maxY": MAX_Y_METERS,
    "maxCodeBytes": MAX_CODE_BYTES,
    "maxCallDepth": MAX_CALL_DEPTH,
    "maxAbsNum": MAX_ABS_NUM,
    "maxPowBase": MAX_POW_BASE,
    "maxPowExp": MAX_POW_EXP,
    "maxStrLen": MAX_STR_LEN,
    "maxSeqLen": MAX_SEQ_LEN,
}

ARCH_PRIMITIVE_KINDS: tuple[str, ...] = (
    "box",
    "cylinder",
    "cone",
    "prism",
    "sphere",
    "dome",
    "torus",
    "arch",
    "extrude_polygon",
    "loft",
    "tube_path",
)

CONSTITUENT_MODEL_NAMES: tuple[str, ...] = (
    "ziggurat_tier",
    "colonnade_ring",
    "arch_portal",
    "lancet_window_bay",
    "diagrid_shell",
    "flying_buttress",
    "skybridge_span",
    "cantilever_deck",
    "hanging_garden_terrace",
    "water_cascade_basin",
    "wind_catcher_tower",
    "onion_dome",
    "geodesic_dome",
    "ribbed_spire",
    "obelisk_finial",
    "observatory_armillary",
    "courtyard_cloister",
    "helical_stair_ribbon",
    "lantern_crown",
    "palm_grove_planter",
    "statue_plinth",
    "aqueduct_arcade",
    "solar_vane_array",
    "crystalline_prism_crown",
    "stepped_pylon",
)

ALLOWED_TEXTURE_HINTS: tuple[str, ...] = (
    "ashlar_stone",
    "terracotta_brick",
    "kiln_basalt",
    "glazed_tile",
    "fluted_bronze",
    "cedar_timber",
    "mullioned_glass",
    "plaster_relief",
)

PRESET_TEXTURE_HINTS: dict[str, str] = {
    "travertine": "ashlar_stone",
    "fired_terracotta": "terracotta_brick",
    "kiln_basalt": "kiln_basalt",
    "glazed_lapis": "glazed_tile",
    "verdigris_copper": "fluted_bronze",
    "burnished_bronze": "fluted_bronze",
    "alabaster_gold": "plaster_relief",
    "smoked_obsidian_glass": "mullioned_glass",
    "cedar_lattice": "cedar_timber",
    "sandstone_ashlar": "ashlar_stone",
}

PRESET_COLORS: dict[str, tuple[str, float, float]] = {
    "travertine": ("#ddd1bc", 0.78, 0.04),
    "fired_terracotta": ("#b85838", 0.80, 0.05),
    "kiln_basalt": ("#383330", 0.74, 0.14),
    "glazed_lapis": ("#245896", 0.34, 0.22),
    "verdigris_copper": ("#4b8e7d", 0.48, 0.42),
    "burnished_bronze": ("#b8843b", 0.36, 0.68),
    "alabaster_gold": ("#efe3c8", 0.44, 0.26),
    "smoked_obsidian_glass": ("#1f2937", 0.14, 0.55),
    "cedar_lattice": ("#6b4426", 0.82, 0.04),
    "sandstone_ashlar": ("#cbb795", 0.84, 0.03),
}

_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _canon_num(v: int | float) -> int | float:
    """Canonical 3-decimal number normalization matching JS `Number(v.toFixed(3)) || 0` identically."""
    f = round(float(v), 3)
    if f == 0.0:
        return 0
    i = int(round(f))
    return i if abs(f - i) < 1e-9 else f


def _canon_obj(obj: Any) -> Any:
    if isinstance(obj, bool) or obj is None or isinstance(obj, str):
        return obj
    if isinstance(obj, (int, float)):
        return _canon_num(obj)
    if isinstance(obj, (list, tuple)):
        return [_canon_obj(x) for x in obj]
    if isinstance(obj, dict):
        return {str(k): _canon_obj(v) for k, v in sorted(obj.items())}
    return str(obj)


def canonical_primitives_hash(primitives: list[dict[str, Any]]) -> str:
    """Deterministic SHA-256 over canonicalized ArchPrimitiveOp[] JSON (sorted keys, 3-decimal rounding, -0.0 -> 0)."""
    payload = json.dumps(_canon_obj(primitives), sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _rot_pt_xyz(x: float, y: float, z: float, rot: tuple[float, float, float]) -> tuple[float, float, float]:
    rx, ry, rz = rot
    if abs(rz) > 1e-6:
        c, s = math.cos(rz), math.sin(rz)
        x, y = c * x - s * y, s * x + c * y
    if abs(rx) > 1e-6:
        c, s = math.cos(rx), math.sin(rx)
        y, z = c * y - s * z, s * y + c * z
    if abs(ry) > 1e-6:
        c, s = math.cos(ry), math.sin(ry)
        x, z = c * x + s * z, -s * x + c * z
    return x, y, z


def compute_primitive_extents(op: dict[str, Any]) -> tuple[float, float, float, float, float, float]:
    """Compute exact rotated world-space AABB (min_x, max_x, min_y, max_y, min_z, max_z) for one ArchPrimitiveOp."""
    px, py, pz = (float(op["pos"][0]), float(op["pos"][1]), float(op["pos"][2]))
    rot_raw = op.get("rot") or [0.0, 0.0, 0.0]
    rot = (float(rot_raw[0]), float(rot_raw[1]), float(rot_raw[2]))
    sc_raw = op.get("scale") or [1.0, 1.0, 1.0]
    sx, sy, sz = (float(sc_raw[0]), float(sc_raw[1]), float(sc_raw[2]))
    kind = op["kind"]

    pts: list[tuple[float, float, float]] = []
    if kind in ("box", "arch"):
        hw = float(op.get("w", 2.0)) * 0.5
        hd = float(op.get("d", 2.0)) * 0.5
        h = float(op.get("h", 2.0))
        for cx in (-hw, hw):
            for cy in (0.0, h):
                for cz in (-hd, hd):
                    pts.append((cx, cy, cz))
    elif kind in ("cylinder", "prism", "cone"):
        r_bot = float(op.get("rBot", op.get("r", 1.5)))
        r_top = 0.04 if kind == "cone" else float(op.get("rTop", op.get("r", r_bot)))
        h = float(op.get("h", 4.0))
        sides = max(4, min(16, int(op.get("sides", 8))))
        for i in range(sides):
            a = (i / sides) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            pts.append((ca * r_bot, 0.0, sa * r_bot))
            pts.append((ca * r_top, h, sa * r_top))
    elif kind == "sphere":
        r = float(op.get("r", 1.5))
        for cx, cy, cz in ((r, 0, 0), (-r, 0, 0), (0, r, 0), (0, -r, 0), (0, 0, r), (0, 0, -r)):
            pts.append((cx, cy, cz))
    elif kind == "dome":
        r = float(op.get("r", 1.5))
        h = float(op.get("h", r))
        for cx, cy, cz in ((r, 0, 0), (-r, 0, 0), (0, 0, r), (0, 0, -r), (0, h, 0)):
            pts.append((cx, cy, cz))
    elif kind == "torus":
        # XY-plane torus matching Three.js TorusGeometry & renderer.py (rot=[pi/2,0,0] makes horizontal ring)
        r = float(op.get("r", 2.0))
        tb = float(op.get("tube", 0.3))
        r_out = r + tb
        segs = 16
        for i in range(segs):
            a = (i / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            pts.append((ca * r_out, sa * r_out, tb))
            pts.append((ca * r_out, sa * r_out, -tb))
    elif kind == "extrude_polygon":
        poly = op.get("points") or [[-1, -1], [1, -1], [1, 1], [-1, 1]]
        h = float(op.get("h", 4.0))
        for p in poly:
            pts.append((float(p[0]), 0.0, float(p[1])))
            pts.append((float(p[0]), h, float(p[1])))
    elif kind == "loft":
        for sl in op.get("slices") or []:
            sly = float(sl["y"])
            for p in sl["points"]:
                pts.append((float(p[0]), sly, float(p[1])))
    elif kind == "tube_path":
        tb = float(op.get("tube", 0.3))
        for p in op.get("path") or [[0.0, 0.0, 0.0]]:
            pts.append((float(p[0]) - tb, float(p[1]), float(p[2]) - tb))
            pts.append((float(p[0]) + tb, float(p[1]), float(p[2]) + tb))

    if not pts:
        return (px, px, py, py, pz, pz)

    xs: list[float] = []
    ys: list[float] = []
    zs: list[float] = []
    for lx, ly, lz in pts:
        rxp, ryp, rzp = _rot_pt_xyz(lx * sx, ly * sy, lz * sz, rot)
        xs.append(rxp + px)
        ys.append(ryp + py)
        zs.append(rzp + pz)
    return (min(xs), max(xs), max(0.0, min(ys)), max(ys), min(zs), max(zs))


def compute_primitives_bounds(primitives: list[dict[str, Any]]) -> dict[str, float]:
    """Compute exact tight world-space bounds matching renderer.py & blueprint validation identically."""
    if not primitives:
        return {"width": 0.0, "depth": 0.0, "height": 0.0, "minY": 0.0}
    min_x = float("inf")
    max_x = float("-inf")
    min_y = float("inf")
    max_y = float("-inf")
    min_z = float("inf")
    max_z = float("-inf")
    for op in primitives:
        x0, x1, y0, y1, z0, z1 = compute_primitive_extents(op)
        min_x = min(min_x, x0)
        max_x = max(max_x, x1)
        min_y = min(min_y, y0)
        max_y = max(max_y, y1)
        min_z = min(min_z, z0)
        max_z = max(max_z, z1)
    return {
        "width": round(max(0.1, max_x - min_x), 2),
        "depth": round(max(0.1, max_z - min_z), 2),
        "height": round(max(0.1, max_y), 2),
        "minY": round(0.0 if not math.isfinite(min_y) else min_y, 2),
    }


@dataclass
class ArchCodeCompileResult:
    valid: bool
    primitives: list[dict[str, Any]]
    ops_used: int
    triangles_est: int
    capped: bool
    constituent_models: list[str]
    bounds: dict[str, float]
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    canonical_primitives_hash: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "valid": self.valid,
            "primitives": self.primitives,
            "opsUsed": self.ops_used,
            "trianglesEst": self.triangles_est,
            "capped": self.capped,
            "constituentModels": self.constituent_models,
            "bounds": self.bounds,
            "errors": self.errors,
            "warnings": self.warnings,
            "canonicalPrimitivesHash": self.canonical_primitives_hash,
        }


class _SandboxError(Exception):
    pass


class _ReturnSignal(Exception):
    def __init__(self, value: Any):
        self.value = value


def _fnum(val: Any, name: str = "value") -> float:
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        raise _SandboxError(f"{name} must be a finite number (got {type(val).__name__}).")
    out = float(val)
    if not math.isfinite(out):
        raise _SandboxError(f"{name} must be finite (got {val!r}).")
    return out


def _clean_hex(val: Any, fallback: str = "#ddd1bc") -> str:
    if isinstance(val, str):
        s = val.strip()
        if _HEX_RE.match(s):
            return s.lower()
        if s in PRESET_COLORS:
            return PRESET_COLORS[s][0]
    raise _SandboxError(f"Invalid hex color or preset '{val}' (expected #rrggbb or preset name).")


def _hex_to_rgb(h: str) -> tuple[int, int, int]:
    c = _clean_hex(h)
    return int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)


def rgb_hex(r: float, g: float, b: float) -> str:
    ri = max(0, min(255, int(round(_fnum(r, "r")))))
    gi = max(0, min(255, int(round(_fnum(g, "g")))))
    bi = max(0, min(255, int(round(_fnum(b, "b")))))
    return f"#{ri:02x}{gi:02x}{bi:02x}"


def lerp_hex(a: str, b: str, t: float) -> str:
    tf = max(0.0, min(1.0, _fnum(t, "t")))
    ar, ag, ab = _hex_to_rgb(a)
    br, bg, bb = _hex_to_rgb(b)
    return rgb_hex(ar + (br - ar) * tf, ag + (bg - ag) * tf, ab + (bb - ab) * tf)


def darken(h: str, amount: float = 0.2) -> str:
    return lerp_hex(h, "#14110f", max(0.0, min(1.0, _fnum(amount, "amount"))))


def lighten(h: str, amount: float = 0.2) -> str:
    return lerp_hex(h, "#fff8eb", max(0.0, min(1.0, _fnum(amount, "amount"))))


def palette(name: str) -> str:
    if not isinstance(name, str):
        raise _SandboxError("palette(name) expects a string.")
    key = name.strip()
    if key in PRESET_COLORS:
        return PRESET_COLORS[key][0]
    if _HEX_RE.match(key):
        return key.lower()
    raise _SandboxError(f"Unknown palette preset '{name}'.")


def _normalize_material(raw: Any) -> dict[str, Any]:
    if raw is None:
        return {"color": "#ddd1bc", "roughness": 0.76, "metalness": 0.06, "texture": "ashlar_stone"}
    if isinstance(raw, str):
        if raw in PRESET_COLORS:
            col, rough, metal = PRESET_COLORS[raw]
            return {
                "color": col,
                "roughness": rough,
                "metalness": metal,
                "preset": raw,
                "texture": PRESET_TEXTURE_HINTS.get(raw, "ashlar_stone"),
            }
        return {"color": _clean_hex(raw), "roughness": 0.74, "metalness": 0.08, "texture": "ashlar_stone"}
    if isinstance(raw, dict):
        preset = raw.get("preset")
        default_col, default_r, default_m = PRESET_COLORS.get(str(preset), ("#ddd1bc", 0.74, 0.08))
        default_tex = PRESET_TEXTURE_HINTS.get(str(preset), "ashlar_stone")
        col = _clean_hex(raw.get("color", default_col))
        out: dict[str, Any] = {
            "color": col,
            "roughness": round(max(0.04, min(1.0, _fnum(raw.get("roughness", default_r), "roughness"))), 3),
            "metalness": round(max(0.0, min(1.0, _fnum(raw.get("metalness", default_m), "metalness"))), 3),
        }
        if preset in PRESET_COLORS:
            out["preset"] = preset
        em = raw.get("emissive")
        if em is not None:
            out["emissive"] = _clean_hex(em)
            out["emissiveIntensity"] = round(
                max(0.0, min(4.0, _fnum(raw.get("emissiveIntensity", 1.2), "emissiveIntensity"))), 3
            )
        op = raw.get("opacity")
        if op is not None:
            op_f = max(0.1, min(1.0, _fnum(op, "opacity")))
            if op_f < 0.999:
                out["opacity"] = round(op_f, 3)
        tex = raw.get("texture")
        if isinstance(tex, str) and tex in ALLOWED_TEXTURE_HINTS:
            out["texture"] = tex
        elif out.get("opacity", 1.0) < 0.95:
            out["texture"] = "mullioned_glass"
        elif out["metalness"] >= 0.38:
            out["texture"] = "fluted_bronze"
        else:
            out["texture"] = default_tex
        return out
    raise _SandboxError("material must be a hex string, preset name, or mat(...) dict.")


def _estimate_triangles(op: dict[str, Any]) -> int:
    kind = op["kind"]
    sides = int(op.get("sides", 12))
    if kind == "box":
        return 12
    if kind in ("cylinder", "prism"):
        return max(12, sides * 4)
    if kind == "cone":
        return max(10, sides * 2)
    if kind == "sphere":
        return 96
    if kind == "dome":
        return max(24, sides * 5)
    if kind == "torus":
        return max(48, sides * 8)
    if kind == "arch":
        return 44
    if kind == "extrude_polygon":
        pts = op.get("points") or []
        return max(12, len(pts) * 4)
    if kind == "loft":
        slices = op.get("slices") or []
        ring = len(slices[0]["points"]) if slices else 6
        return max(16, max(1, len(slices) - 1) * ring * 2 + ring * 2)
    if kind == "tube_path":
        path = op.get("path") or []
        return max(16, max(1, len(path) - 1) * sides * 2)
    return 16


class _ArchCodeRuntime:
    def __init__(self) -> None:
        self.primitives: list[dict[str, Any]] = []
        self.ops_used = 0
        self.triangles_est = 0
        self.capped = False
        self.warnings: list[str] = []
        self.constituent_used: set[str] = set()
        self.call_depth = 0
        # Active spatial transform stack for radial / mirror symmetry blocks
        self.xform_stack: list[tuple[float, float, float, float, float, float]] = []
        # Each transform: (cx, cz, cos_y, sin_y, mirror_x_sign, mirror_z_sign)
        self.min_x = float("inf")
        self.max_x = float("-inf")
        self.min_y = float("inf")
        self.max_y = float("-inf")
        self.min_z = float("inf")
        self.max_z = float("-inf")

    def tick(self, cost: int = 1) -> None:
        self.ops_used += cost
        if self.ops_used > MAX_OPS:
            raise _SandboxError(f"ArchCode operation budget exceeded ({MAX_OPS} ops).")

    def _apply_xform(self, x: float, y: float, z: float, ry: float) -> tuple[float, float, float, float]:
        px, py, pz, out_ry = x, y, z, ry
        for cx, cz, cy_cos, cy_sin, mx, mz in reversed(self.xform_stack):
            dx = (px - cx) * mx
            dz = (pz - cz) * mz
            rx = dx * cy_cos + dz * cy_sin
            rz = -dx * cy_sin + dz * cy_cos
            px = cx + rx
            pz = cz + rz
            if mx < 0:
                out_ry = -out_ry
            if mz < 0:
                out_ry = math.pi - out_ry
            out_ry += math.atan2(cy_sin, cy_cos)
        return px, py, pz, out_ry

    def emit(self, op: dict[str, Any]) -> None:
        self.tick(2)
        if len(self.primitives) >= MAX_PRIMITIVES:
            if not self.capped:
                self.capped = True
                self.warnings.append(f"Primitive cap ({MAX_PRIMITIVES}) reached; additional primitives skipped safely.")
            return

        tri_est = _estimate_triangles(op)
        if self.triangles_est + tri_est > MAX_TRIANGLES_EST:
            if not self.capped:
                self.capped = True
                self.warnings.append(
                    f"Triangle budget ({MAX_TRIANGLES_EST}) reached; additional primitives skipped safely."
                )
            return

        pos = op["pos"]
        rx, ry, rz = op.get("rot", [0.0, 0.0, 0.0])
        tx, ty, tz, new_ry = self._apply_xform(pos[0], pos[1], pos[2], ry)
        if (
            abs(tx) > MAX_XZ_METERS
            or abs(tz) > MAX_XZ_METERS
            or ty < MIN_Y_METERS
            or ty > MAX_Y_METERS
        ):
            raise _SandboxError(
                f"Primitive '{op['kind']}' at ({tx:.1f}, {ty:.1f}, {tz:.1f}) exceeds safe spatial envelope (|x|,|z|<={MAX_XZ_METERS}m, 0<=y<={MAX_Y_METERS}m)."
            )
        op["pos"] = [round(tx, 3), round(ty, 3), round(tz, 3)]
        if abs(rx) > 1e-4 or abs(new_ry) > 1e-4 or abs(rz) > 1e-4:
            op["rot"] = [round(rx, 4), round(new_ry, 4), round(rz, 4)]
        else:
            op.pop("rot", None)

        # Update exact rotated world-space bounding box (matches renderer.py 100%!)
        x0, x1, lo_y, hi_y, z0, z1 = compute_primitive_extents(op)

        if hi_y > MAX_Y_METERS:
            raise _SandboxError(f"Primitive top {hi_y:.1f}m exceeds max height {MAX_Y_METERS}m.")

        self.min_x = min(self.min_x, x0)
        self.max_x = max(self.max_x, x1)
        self.min_y = min(self.min_y, lo_y)
        self.max_y = max(self.max_y, hi_y)
        self.min_z = min(self.min_z, z0)
        self.max_z = max(self.max_z, z1)

        self.primitives.append(op)
        self.triangles_est += tri_est

    # ---- 11 Core Geometric Primitives ----

    def _rot_vec(self, rot: Any) -> list[float]:
        if rot is None:
            return [0.0, 0.0, 0.0]
        if isinstance(rot, (int, float)) and not isinstance(rot, bool):
            return [0.0, _fnum(rot, "rot"), 0.0]
        if isinstance(rot, (list, tuple)) and len(rot) == 3:
            return [_fnum(rot[0], "rx"), _fnum(rot[1], "ry"), _fnum(rot[2], "rz")]
        raise _SandboxError("rot must be a Y-angle float or [rx, ry, rz] list.")

    def _scale_vec(self, scale: Any) -> list[float] | None:
        if scale is None:
            return None
        if isinstance(scale, (int, float)) and not isinstance(scale, bool):
            s = max(0.05, min(20.0, _fnum(scale, "scale")))
            return [round(s, 3), round(s, 3), round(s, 3)]
        if isinstance(scale, (list, tuple)) and len(scale) == 3:
            return [round(max(0.05, min(20.0, _fnum(v, "scale"))), 3) for v in scale]
        raise _SandboxError("scale must be a number or [sx, sy, sz] list.")

    def _unpack_pos(self, args: tuple[Any, ...], kwargs: dict[str, Any], default_y: float = 0.0) -> tuple[float, float, float, tuple[Any, ...]]:
        """Accept either `pos=[x,y,z]`, `(x, y, z, *rest)`, or keyword `x=, y=, z=`."""
        if "pos" in kwargs:
            p = kwargs["pos"]
            if not isinstance(p, (list, tuple)) or len(p) != 3:
                raise _SandboxError("pos must be a 3-element [x, y, z] list.")
            return _fnum(p[0], "x"), _fnum(p[1], "y"), _fnum(p[2], "z"), args
        if len(args) >= 3 and "x" not in kwargs and "y" not in kwargs and "z" not in kwargs:
            return _fnum(args[0], "x"), _fnum(args[1], "y"), _fnum(args[2], "z"), args[3:]
        return (
            _fnum(kwargs.get("x", args[0] if len(args) > 0 and "x" not in kwargs and "y" in kwargs else 0.0), "x"),
            _fnum(kwargs.get("y", default_y), "y"),
            _fnum(kwargs.get("z", 0.0), "z"),
            args,
        )

    def prim_box(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        w = kwargs.get("w", rest[0] if len(rest) > 0 else 4.0)
        h = kwargs.get("h", rest[1] if len(rest) > 1 else 4.0)
        d = kwargs.get("d", rest[2] if len(rest) > 2 else w)
        material = kwargs.get("material", kwargs.get("color", rest[3] if len(rest) > 3 else None))
        rot = kwargs.get("rot", kwargs.get("ry", rest[4] if len(rest) > 4 else None))
        scale = kwargs.get("scale", rest[5] if len(rest) > 5 else None)
        tag = kwargs.get("tag")
        op: dict[str, Any] = {
            "kind": "box",
            "pos": [x, y, z],
            "rot": self._rot_vec(rot),
            "w": round(max(0.1, min(60.0, _fnum(w, "w"))), 3),
            "h": round(max(0.1, min(220.0, _fnum(h, "h"))), 3),
            "d": round(max(0.1, min(60.0, _fnum(d, "d"))), 3),
            "material": _normalize_material(material),
        }
        sc = self._scale_vec(scale)
        if sc:
            op["scale"] = sc
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_cylinder(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        r_bot = kwargs.get("rBot", kwargs.get("r_bot", kwargs.get("r", rest[0] if len(rest) > 0 else 2.0)))
        r_top = kwargs.get("rTop", kwargs.get("r_top", rest[1] if len(rest) > 1 else r_bot))
        h = kwargs.get("h", rest[2] if len(rest) > 2 else 6.0)
        material = kwargs.get("material", kwargs.get("color", rest[3] if len(rest) > 3 else None))
        sides = kwargs.get("sides", rest[4] if len(rest) > 4 else 12)
        rot = kwargs.get("rot", kwargs.get("ry", rest[5] if len(rest) > 5 else None))
        tag = kwargs.get("tag")
        op: dict[str, Any] = {
            "kind": "cylinder",
            "pos": [x, y, z],
            "rot": self._rot_vec(rot),
            "rBot": round(max(0.05, min(32.0, _fnum(r_bot, "rBot"))), 3),
            "rTop": round(max(0.02, min(32.0, _fnum(r_top, "rTop"))), 3),
            "h": round(max(0.1, min(220.0, _fnum(h, "h"))), 3),
            "sides": max(3, min(24, int(_fnum(sides, "sides")))),
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_cone(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        r = kwargs.get("r", kwargs.get("rBot", rest[0] if len(rest) > 0 else 2.0))
        h = kwargs.get("h", rest[1] if len(rest) > 1 else 6.0)
        material = kwargs.get("material", kwargs.get("color", rest[2] if len(rest) > 2 else None))
        sides = kwargs.get("sides", rest[3] if len(rest) > 3 else 12)
        rot = kwargs.get("rot", kwargs.get("ry", rest[4] if len(rest) > 4 else None))
        tag = kwargs.get("tag")
        op: dict[str, Any] = {
            "kind": "cone",
            "pos": [x, y, z],
            "rot": self._rot_vec(rot),
            "r": round(max(0.05, min(30.0, _fnum(r, "r"))), 3),
            "h": round(max(0.1, min(140.0, _fnum(h, "h"))), 3),
            "sides": max(3, min(24, int(_fnum(sides, "sides")))),
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_prism(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        r_bot = kwargs.get("rBot", kwargs.get("r_bot", kwargs.get("r", rest[0] if len(rest) > 0 else 3.0)))
        r_top = kwargs.get("rTop", kwargs.get("r_top", r_bot))
        h = kwargs.get("h", rest[1] if len(rest) > 1 else 8.0)
        sides = kwargs.get("sides", rest[2] if len(rest) > 2 else 6)
        material = kwargs.get("material", kwargs.get("color", rest[3] if len(rest) > 3 else None))
        rot = kwargs.get("rot", kwargs.get("ry", rest[4] if len(rest) > 4 else None))
        tag = kwargs.get("tag")
        rb = round(max(0.1, min(32.0, _fnum(r_bot, "rBot"))), 3)
        rt = round(max(0.05, min(32.0, _fnum(r_top, "rTop"))), 3)
        op: dict[str, Any] = {
            "kind": "prism",
            "pos": [x, y, z],
            "rot": self._rot_vec(rot),
            "r": rb,
            "rBot": rb,
            "rTop": rt,
            "h": round(max(0.1, min(220.0, _fnum(h, "h"))), 3),
            "sides": max(3, min(16, int(_fnum(sides, "sides")))),
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_sphere(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        r = kwargs.get("r", rest[0] if len(rest) > 0 else 1.5)
        material = kwargs.get("material", kwargs.get("color", rest[1] if len(rest) > 1 else None))
        scale = kwargs.get("scale", rest[2] if len(rest) > 2 else None)
        tag = kwargs.get("tag")
        op: dict[str, Any] = {
            "kind": "sphere",
            "pos": [x, y, z],
            "r": round(max(0.08, min(22.0, _fnum(r, "r"))), 3),
            "material": _normalize_material(material),
        }
        sc = self._scale_vec(scale)
        if sc:
            op["scale"] = sc
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_dome(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        r = kwargs.get("r", rest[0] if len(rest) > 0 else 4.0)
        h = kwargs.get("h", rest[1] if len(rest) > 1 else _fnum(r, "r") * 0.9)
        material = kwargs.get("material", kwargs.get("color", rest[2] if len(rest) > 2 else None))
        sides = kwargs.get("sides", rest[3] if len(rest) > 3 else 16)
        tag = kwargs.get("tag")
        op: dict[str, Any] = {
            "kind": "dome",
            "pos": [x, y, z],
            "r": round(max(0.15, min(26.0, _fnum(r, "r"))), 3),
            "h": round(max(0.15, min(40.0, _fnum(h, "h"))), 3),
            "sides": max(6, min(24, int(_fnum(sides, "sides")))),
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_torus(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        r = kwargs.get("r", rest[0] if len(rest) > 0 else 3.0)
        tube = kwargs.get("tube", rest[1] if len(rest) > 1 else 0.3)
        material = kwargs.get("material", kwargs.get("color", rest[2] if len(rest) > 2 else None))
        sides = kwargs.get("sides", rest[3] if len(rest) > 3 else 16)
        rot = kwargs.get("rot", kwargs.get("ry", rest[4] if len(rest) > 4 else None))
        tag = kwargs.get("tag")
        op: dict[str, Any] = {
            "kind": "torus",
            "pos": [x, y, z],
            "rot": self._rot_vec(rot),
            "r": round(max(0.2, min(26.0, _fnum(r, "r"))), 3),
            "tube": round(max(0.05, min(5.0, _fnum(tube, "tube"))), 3),
            "sides": max(6, min(24, int(_fnum(sides, "sides")))),
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_arch(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        w = kwargs.get("w", rest[0] if len(rest) > 0 else 5.0)
        h = kwargs.get("h", rest[1] if len(rest) > 1 else 7.0)
        d = kwargs.get("d", rest[2] if len(rest) > 2 else 1.8)
        material = kwargs.get("material", kwargs.get("color", rest[3] if len(rest) > 3 else None))
        rot = kwargs.get("rot", kwargs.get("ry", rest[4] if len(rest) > 4 else None))
        tag = kwargs.get("tag")
        op: dict[str, Any] = {
            "kind": "arch",
            "pos": [x, y, z],
            "rot": self._rot_vec(rot),
            "w": round(max(0.4, min(32.0, _fnum(w, "w"))), 3),
            "h": round(max(0.4, min(40.0, _fnum(h, "h"))), 3),
            "d": round(max(0.2, min(20.0, _fnum(d, "d"))), 3),
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_extrude_polygon(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        points = kwargs.get("points", rest[0] if len(rest) > 0 else None)
        h = kwargs.get("h", rest[1] if len(rest) > 1 else 6.0)
        material = kwargs.get("material", kwargs.get("color", rest[2] if len(rest) > 2 else None))
        rot = kwargs.get("rot", kwargs.get("ry", rest[3] if len(rest) > 3 else None))
        tag = kwargs.get("tag")
        if not isinstance(points, (list, tuple)) or not (3 <= len(points) <= 24):
            raise _SandboxError("extrude_polygon requires 3..24 [px, pz] points.")
        clean_pts = [[round(_fnum(p[0], "px"), 3), round(_fnum(p[1], "pz"), 3)] for p in points]
        op: dict[str, Any] = {
            "kind": "extrude_polygon",
            "pos": [x, y, z],
            "rot": self._rot_vec(rot),
            "points": clean_pts,
            "h": round(max(0.1, min(180.0, _fnum(h, "h"))), 3),
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_loft(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        slices = kwargs.get("slices", rest[0] if len(rest) > 0 else None)
        material = kwargs.get("material", kwargs.get("color", rest[1] if len(rest) > 1 else None))
        rot = kwargs.get("rot", kwargs.get("ry", rest[2] if len(rest) > 2 else None))
        tag = kwargs.get("tag")
        if not isinstance(slices, (list, tuple)) or not (2 <= len(slices) <= 16):
            raise _SandboxError("loft requires 2..16 slices.")
        clean_slices: list[dict[str, Any]] = []
        ring_len = -1
        for s in slices:
            if isinstance(s, dict):
                sy = _fnum(s["y"], "slice.y")
                pts = s["points"]
            elif isinstance(s, (list, tuple)) and len(s) == 2:
                sy = _fnum(s[0], "slice.y")
                pts = s[1]
            else:
                raise _SandboxError("Each loft slice must be {'y': y, 'points': [[x,z],...]} or (y, points).")
            if not isinstance(pts, (list, tuple)) or not (3 <= len(pts) <= 20):
                raise _SandboxError("Loft slice points must have 3..20 [x, z] pairs.")
            if ring_len < 0:
                ring_len = len(pts)
            elif len(pts) != ring_len:
                raise _SandboxError("All loft slices must have the same point count.")
            clean_slices.append(
                {"y": round(sy, 3), "points": [[round(_fnum(p[0], "px"), 3), round(_fnum(p[1], "pz"), 3)] for p in pts]}
            )
        op: dict[str, Any] = {
            "kind": "loft",
            "pos": [x, y, z],
            "rot": self._rot_vec(rot),
            "slices": clean_slices,
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    def prim_tube_path(self, *args: Any, **kwargs: Any) -> None:
        x, y, z, rest = self._unpack_pos(args, kwargs)
        path = kwargs.get("path", rest[0] if len(rest) > 0 else None)
        tube = kwargs.get("tube", kwargs.get("r", rest[1] if len(rest) > 1 else 0.35))
        material = kwargs.get("material", kwargs.get("color", rest[2] if len(rest) > 2 else None))
        sides = kwargs.get("sides", rest[3] if len(rest) > 3 else 8)
        tag = kwargs.get("tag")
        if not isinstance(path, (list, tuple)) or not (2 <= len(path) <= 48):
            raise _SandboxError("tube_path requires 2..48 [px, py, pz] points.")
        clean_path = [
            [round(_fnum(p[0], "px"), 3), round(_fnum(p[1], "py"), 3), round(_fnum(p[2], "pz"), 3)]
            for p in path
        ]
        op: dict[str, Any] = {
            "kind": "tube_path",
            "pos": [x, y, z],
            "path": clean_path,
            "tube": round(max(0.05, min(3.5, _fnum(tube, "tube"))), 3),
            "sides": max(4, min(14, int(_fnum(sides, "sides")))),
            "material": _normalize_material(material),
        }
        if tag:
            op["tag"] = str(tag)
        self.emit(op)

    # ---- Symmetries (support BOTH callback style AND TS value-iterator style!) ----

    def sym_radial(self, count: int, fn: Any = None, cx: float = 0.0, cz: float = 0.0) -> Any:
        n = max(1, min(36, int(_fnum(count, "count"))))
        if fn is None:
            return [(i / n) * math.tau for i in range(n)]
        if not callable(fn):
            raise _SandboxError("radial(count, fn) expects a callable or omitted fn.")
        cxf, czf = _fnum(cx, "cx"), _fnum(cz, "cz")
        for i in range(n):
            self.tick(1)
            ang = (i / n) * math.tau
            self.xform_stack.append((cxf, czf, math.cos(ang), math.sin(ang), 1.0, 1.0))
            try:
                fn(ang, i)
            finally:
                self.xform_stack.pop()
        return None

    def sym_mirror_x(self, fn_or_offset: Any, cx: float = 0.0) -> Any:
        if isinstance(fn_or_offset, (int, float)) and not isinstance(fn_or_offset, bool):
            v = _fnum(fn_or_offset, "offset")
            return [-v, v]
        if not callable(fn_or_offset):
            raise _SandboxError("mirror_x expects a numeric offset or callable.")
        cxf = _fnum(cx, "cx")
        for sign in (1.0, -1.0):
            self.xform_stack.append((cxf, 0.0, 1.0, 0.0, sign, 1.0))
            try:
                fn_or_offset(sign)
            finally:
                self.xform_stack.pop()
        return None

    def sym_mirror_z(self, fn_or_offset: Any, cz: float = 0.0) -> Any:
        if isinstance(fn_or_offset, (int, float)) and not isinstance(fn_or_offset, bool):
            v = _fnum(fn_or_offset, "offset")
            return [-v, v]
        if not callable(fn_or_offset):
            raise _SandboxError("mirror_z expects a numeric offset or callable.")
        czf = _fnum(cz, "cz")
        for sign in (1.0, -1.0):
            self.xform_stack.append((0.0, czf, 1.0, 0.0, 1.0, sign))
            try:
                fn_or_offset(sign)
            finally:
                self.xform_stack.pop()
        return None

    # ---- 25 Rich Constituent Architectural Kit Models (1:1 Python <-> TS dual positional/keyword signatures) ----

    def _mark(self, name: str) -> str:
        self.constituent_used.add(name)
        return name

    def _kit_pos(self, args: tuple[Any, ...], kwargs: dict[str, Any], *, legacy_y_first: bool = True) -> tuple[float, float, float, tuple[Any, ...]]:
        """Unify TS `(x, y, z, ...)` AND Python `(y, ...)` / keyword-only `(y=..., ...)` kit calls cleanly."""
        if "pos" in kwargs:
            p = kwargs["pos"]
            if not isinstance(p, (list, tuple)) or len(p) != 3:
                raise _SandboxError("pos must be [x, y, z].")
            return _fnum(p[0], "x"), _fnum(p[1], "y"), _fnum(p[2], "z"), args
        # Explicit `(x, y, z)` prefix when 3 positional coords are given and horizontal/structural dims are passed as keywords
        if len(args) == 3 and (set(kwargs.keys()) & {"w", "d", "r", "rInner", "rOuter", "r_inner", "r_outer", "span", "len", "bays", "scale"}):
            return _fnum(args[0], "x"), _fnum(args[1], "y"), _fnum(args[2], "z"), ()
        if not legacy_y_first:
            if len(args) >= 3 and "x" not in kwargs and "y" not in kwargs and "z" not in kwargs:
                return _fnum(args[0], "x"), _fnum(args[1], "y"), _fnum(args[2], "z"), args[3:]
            return _fnum(kwargs.get("x", 0.0), "x"), _fnum(kwargs.get("y", 0.0), "y"), _fnum(kwargs.get("z", 0.0), "z"), args
        # Legacy y-first call (e.g. ziggurat_tier(12, 18, 18, 14)) vs keyword-only (ziggurat_tier(y=0, w=22, d=22, h=14))
        if len(args) == 0:
            return _fnum(kwargs.get("x", 0.0), "x"), _fnum(kwargs.get("y", 0.0), "y"), _fnum(kwargs.get("z", 0.0), "z"), ()
        return _fnum(kwargs.get("x", 0.0), "x"), _fnum(args[0], "y"), _fnum(kwargs.get("z", 0.0), "z"), args[1:]

    def kit_ziggurat_tier(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("ziggurat_tier")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        w = _fnum(kwargs.get("w", rest[0] if len(rest) > 0 else 20.0), "w")
        d = _fnum(kwargs.get("d", rest[1] if len(rest) > 1 else w), "d")
        h = _fnum(kwargs.get("h", rest[2] if len(rest) > 2 else 14.0), "h")
        taper = max(0.55, min(1.0, _fnum(kwargs.get("taper", 0.88), "taper")))
        color = kwargs.get("color", kwargs.get("primary", "travertine"))
        trim = kwargs.get("trim", "burnished_bronze")
        accent = kwargs.get("accent", "glazed_lapis")
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#f5b855")))
        hw, hd = w * 0.5, d * 0.5
        tw, td = hw * taper, hd * taper
        slices = [
            {"y": 0.0, "points": [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]},
            {"y": h, "points": [[-tw, -td], [tw, -td], [tw, td], [-tw, td]]},
        ]
        self.prim_loft(x, y, z, slices, material=color, tag=tag)
        self.prim_box(x, y + h - 0.55, z, tw * 2.08, 0.55, td * 2.08, material=trim, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.35, "roughness": 0.25}
        self.prim_box(x, y + h * 0.58, z, (hw + tw) * 1.01, max(0.45, h * 0.10), (hd + td) * 1.01, material=em_mat, tag=tag)
        for sx in (-1, 1):
            for sz in (-1, 1):
                self.prim_box(x + sx * tw, y, z + sz * td, 0.75, h, 0.75, material=accent, tag=tag)

    def kit_colonnade_ring(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("colonnade_ring")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r_kw = kwargs.get("r")
        rx = _fnum(kwargs.get("rx", r_kw if r_kw is not None else (rest[0] if len(rest) > 0 else 9.0)), "rx")
        rz = _fnum(kwargs.get("rz", r_kw if r_kw is not None else (rest[1] if len(rest) > 1 else rx)), "rz")
        h = _fnum(kwargs.get("h", rest[2] if len(rest) > 2 else 8.0), "h")
        count = max(4, min(28, int(_fnum(kwargs.get("count", rest[3] if len(rest) > 3 else 12), "count"))))
        color = kwargs.get("color", "travertine")
        trim = kwargs.get("trim", kwargs.get("accent", "burnished_bronze"))
        for i in range(count):
            a = (i / count) * math.tau
            px, pz = x + math.cos(a) * rx, z + math.sin(a) * rz
            self.prim_cylinder(px, y, pz, 0.38, 0.32, h, material=color, sides=8, tag=tag)
            self.prim_box(px, y + h - 0.35, pz, 0.96, 0.35, 0.96, material=trim, tag=tag)
        self.prim_torus(x, y + h, z, (rx + rz) * 0.5, 0.38, material=trim, sides=min(20, count), rot=[math.pi * 0.5, 0, 0], tag=tag)

    def kit_arch_portal(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("arch_portal")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=False)
        w = _fnum(kwargs.get("w", rest[0] if len(rest) > 0 else 7.0), "w")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 9.0), "h")
        d = _fnum(kwargs.get("d", rest[2] if len(rest) > 2 else 2.2), "d")
        ry = _fnum(kwargs.get("ry", rest[3] if len(rest) > 3 else 0.0), "ry")
        color = kwargs.get("color", "travertine")
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#f6c164")))
        self.prim_arch(x, y, z, w, h, d, material=color, rot=ry, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.4, "roughness": 0.2}
        self.prim_box(x, y + 0.3, z, w * 0.52, h * 0.62, d * 0.35, material=em_mat, rot=ry, tag=tag)

    def kit_lancet_window_bay(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("lancet_window_bay")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=False)
        w = _fnum(kwargs.get("w", rest[0] if len(rest) > 0 else 8.0), "w")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 10.0), "h")
        d = _fnum(kwargs.get("d", rest[2] if len(rest) > 2 and "bays" not in kwargs else 0.6), "d")
        bays = max(1, min(8, int(_fnum(kwargs.get("bays", 1), "bays"))))
        ry = _fnum(kwargs.get("ry", 0.0), "ry")
        frame = kwargs.get("frame", kwargs.get("color", "burnished_bronze"))
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#f5b855")))
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.6, "roughness": 0.2}
        if bays <= 1:
            self.prim_arch(x, y, z, w, h, d, material=frame, rot=ry, tag=tag)
            self.prim_box(x, y + 0.2, z, w * 0.56, h * 0.72, d * 0.5, material=em_mat, rot=ry, tag=tag)
        else:
            span = w / bays
            c, s = math.cos(ry), math.sin(ry)
            for i in range(bays):
                lx = -w * 0.5 + (i + 0.5) * span
                bx = x + lx * c
                bz = z - lx * s
                self.prim_box(bx, y + h * 0.10, bz, span * 0.58, h * 0.76, max(0.24, d * 0.45), material=em_mat, rot=ry, tag=tag)
                self.prim_box(bx, y, bz, span * 0.92, 0.35, max(0.45, d), material=frame, rot=ry, tag=tag)

    def kit_diagrid_shell(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("diagrid_shell")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r_kw = kwargs.get("r")
        r_bot = _fnum(kwargs.get("r_bot", kwargs.get("rBot", r_kw if r_kw is not None else (rest[0] if len(rest) > 0 else 8.0))), "r_bot")
        r_top = _fnum(kwargs.get("r_top", kwargs.get("rTop", r_kw if r_kw is not None else (rest[1] if len(rest) > 1 else r_bot * 0.92))), "r_top")
        h = _fnum(kwargs.get("h", rest[2] if len(rest) > 2 else 22.0), "h")
        ribs = max(4, min(14, int(_fnum(kwargs.get("ribs", kwargs.get("sides", rest[3] if len(rest) > 3 else 8)), "ribs"))))
        color = kwargs.get("color", "burnished_bronze")
        glass = kwargs.get("glass")
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#68cdf8")))
        glass_mat = glass or {"color": "#1d2d3e", "roughness": 0.12, "metalness": 0.55, "opacity": 0.62}
        self.prim_cylinder(x, y, z, r_bot * 0.94, r_top * 0.94, h, material=glass_mat, sides=max(8, min(18, ribs * 2)), tag=tag)
        for i in range(ribs):
            a0 = (i / ribs) * math.tau
            a1 = a0 + math.tau / ribs
            a2 = a0 - math.tau / ribs
            p0 = [math.cos(a0) * r_bot, 0.0, math.sin(a0) * r_bot]
            p1 = [math.cos(a1) * r_top, h, math.sin(a1) * r_top]
            p2 = [math.cos(a2) * r_top, h, math.sin(a2) * r_top]
            self.prim_tube_path(x, y, z, [p0, p1], tube=0.26, material=color, sides=6, tag=tag)
            self.prim_tube_path(x, y, z, [p0, p2], tube=0.26, material=color, sides=6, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.3, "roughness": 0.2}
        self.prim_torus(x, y + h, z, r_top, 0.26, material=em_mat, sides=16, rot=[math.pi * 0.5, 0, 0], tag=tag)

    def kit_flying_buttress(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("flying_buttress")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r_in = kwargs.get("rInner", kwargs.get("r_inner", kwargs.get("r")))
        r_out = kwargs.get("rOuter", kwargs.get("r_outer"))
        rx = _fnum(kwargs.get("rx", r_in if r_in is not None else (rest[0] if len(rest) > 0 else 10.0)), "rx")
        rz = _fnum(kwargs.get("rz", r_in if r_in is not None else (rest[1] if len(rest) > 1 else rx)), "rz")
        outer_x = _fnum(r_out, "rOuter") if r_out is not None else rx + 3.4
        outer_z = _fnum(r_out, "rOuter") if r_out is not None else rz + 3.4
        h = _fnum(kwargs.get("h", rest[2] if len(rest) > 2 else 22.0), "h")
        count = max(2, min(10, int(_fnum(kwargs.get("count", rest[3] if len(rest) > 3 else 4), "count"))))
        color = kwargs.get("color", "sandstone_ashlar")
        trim = kwargs.get("trim", kwargs.get("accent", "burnished_bronze"))
        for i in range(count):
            a = (i / count) * math.tau + math.pi * 0.25
            ca, sa = math.cos(a), math.sin(a)
            pts = [
                [ca * outer_x, 0.0, sa * outer_z],
                [ca * ((outer_x + rx) * 0.52), h * 0.58, sa * ((outer_z + rz) * 0.52)],
                [ca * (rx * 0.92), h, sa * (rz * 0.92)],
            ]
            self.prim_tube_path(x, y, z, pts, tube=0.68, material=color, sides=6, tag=tag)
            self.prim_box(x + ca * outer_x, y, z + sa * outer_z, 1.8, h * 0.48, 1.8, material=trim, rot=a, tag=tag)

    def kit_skybridge_span(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("skybridge_span")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        span = _fnum(kwargs.get("span", rest[0] if len(rest) > 0 else 16.0), "span")
        w = _fnum(kwargs.get("d", kwargs.get("w", rest[1] if len(rest) > 1 else 4.8)), "w")
        h = _fnum(kwargs.get("h", rest[2] if len(rest) > 2 else 4.5), "h")
        color = kwargs.get("color", "burnished_bronze")
        glass = kwargs.get("glass")
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#ffd470")))
        self.prim_box(x, y, z, span, 0.85, w + 0.5, material=color, tag=tag)
        self.prim_box(x, y + h - 0.65, z, span + 0.4, 0.65, w + 0.7, material=color, tag=tag)
        g_mat = glass if isinstance(glass, dict) else {"color": _clean_hex(glass or "#26384d"), "roughness": 0.14, "metalness": 0.5, "opacity": 0.54}
        self.prim_box(x, y + 0.85, z, span * 0.95, max(0.8, h - 1.5), w * 0.86, material=g_mat, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.65, "roughness": 0.2}
        self.prim_box(x, y + 0.22, z + w * 0.52, span * 0.94, 0.38, 0.24, material=em_mat, tag=tag)
        self.prim_box(x, y + 0.22, z - w * 0.52, span * 0.94, 0.38, 0.24, material=em_mat, tag=tag)
        self.prim_arch(x, max(0.0, y - 3.6), z, span * 0.88, 3.8, w * 0.72, material=color, tag=tag)

    def kit_cantilever_deck(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("cantilever_deck")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        if "w" in kwargs:
            rx = _fnum(kwargs["w"], "w") * 0.5
            rz = _fnum(kwargs.get("d", kwargs["w"]), "d") * 0.5
            depth = _fnum(kwargs.get("depth", 1.8), "depth")
        else:
            rx = _fnum(kwargs.get("rx", rest[0] if len(rest) > 0 else 8.0), "rx")
            rz = _fnum(kwargs.get("rz", rest[1] if len(rest) > 1 else rx), "rz")
            depth = _fnum(kwargs.get("depth", rest[2] if len(rest) > 2 else 3.4), "depth")
        color = kwargs.get("color", "travertine")
        trim = kwargs.get("trim", kwargs.get("accent", "burnished_bronze"))
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#f5b855")))
        self.prim_box(x, y, z, (rx + depth) * 2.0, 0.85, (rz + depth) * 2.0, material=color, tag=tag)
        self.prim_box(x, y + 0.85, z, (rx + depth) * 2.04, 0.55, (rz + depth) * 2.04, material=trim, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.35, "roughness": 0.25}
        self.prim_box(x, max(0.0, y - 0.24), z, (rx + depth * 0.85) * 2.0, 0.28, (rz + depth * 0.85) * 2.0, material=em_mat, tag=tag)

    def kit_hanging_garden_terrace(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("hanging_garden_terrace")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        if "w" in kwargs:
            rx = _fnum(kwargs["w"], "w") * 0.5
            rz = _fnum(kwargs.get("d", kwargs["w"]), "d") * 0.5
        elif "r" in kwargs:
            rx = rz = _fnum(kwargs["r"], "r")
        else:
            rx = _fnum(kwargs.get("rx", rest[0] if len(rest) > 0 else 9.0), "rx")
            rz = _fnum(kwargs.get("rz", rest[1] if len(rest) > 1 else rx), "rz")
        foliage = kwargs.get("foliage", "#3f8748")
        planter = kwargs.get("planter", kwargs.get("color", "travertine"))
        # Generous cantilevered planter terrace + lush visible foliage spheres around the rim
        self.prim_box(x, y, z, rx * 2.24, 1.0, rz * 2.24, material=planter, tag=tag)
        self.prim_box(x, y + 0.95, z, rx * 2.12, 0.45, rz * 2.12, material="#4b7b38", tag=tag)
        for i in range(10):
            a = (i / 10) * math.tau + 0.15
            px = x + math.cos(a) * rx * 1.06
            pz = z + math.sin(a) * rz * 1.06
            col = lighten(foliage, 0.16) if i % 2 == 0 else foliage
            self.prim_sphere(px, y + 2.15, pz, 1.55 + (i % 3) * 0.28, material=col, scale=[1.15, 0.88, 1.15], tag=tag)

    def kit_water_cascade_basin(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("water_cascade_basin")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        w_kw = kwargs.get("w")
        rx = _fnum(kwargs.get("rx", w_kw * 0.5 if w_kw is not None else (rest[0] if len(rest) > 0 else 7.0)), "rx")
        rz = _fnum(kwargs.get("rz", w_kw * 0.5 if w_kw is not None else (rest[1] if len(rest) > 1 else rx)), "rz")
        h = _fnum(kwargs.get("h", rest[2] if len(rest) > 2 else 12.0), "h")
        water = kwargs.get("water")
        stone = kwargs.get("stone", kwargs.get("color", "glazed_lapis"))
        w_mat = (
            water
            if isinstance(water, dict)
            else {
                "color": _clean_hex(water or "#28b8c4"),
                "roughness": 0.10,
                "metalness": 0.18,
                "emissive": "#1b8a99",
                "emissiveIntensity": 0.55,
                "opacity": 0.68,
            }
        )
        if w_kw is not None and abs(z) > 1.0:
            # Front-mounted waterfall curtain (Studio style)
            wf = _fnum(w_kw, "w")
            self.prim_box(x, y + h - 0.8, z - 0.3, wf + 1.4, 1.0, 1.8, material=stone, tag=tag)
            self.prim_box(x, y, z, wf, h, 0.55, material=w_mat, tag=tag)
            self.prim_box(x, y, z + 0.9, wf + 2.4, 1.3, 3.2, material=stone, tag=tag)
            self.prim_box(x, y + 0.85, z + 0.9, wf + 1.4, 0.55, 2.2, material=w_mat, tag=tag)
        else:
            self.prim_box(x, y, z, rx * 2.15, 0.95, rz * 2.15, material=stone, tag=tag)
            self.prim_box(x, y + 0.85, z, rx * 1.98, 0.32, rz * 1.98, material=w_mat, tag=tag)
            for sx, sz, bw, bd in (
                (rx * 1.08, 0, 0.48, rz * 0.78),
                (-rx * 1.08, 0, 0.48, rz * 0.78),
                (0, rz * 1.08, rx * 0.78, 0.48),
                (0, -rz * 1.08, rx * 0.78, 0.48),
            ):
                self.prim_box(x + sx, max(0.0, y - h), z + sz, bw, h + 0.8, bd, material=w_mat, tag=tag)

    def kit_wind_catcher_tower(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("wind_catcher_tower")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=False)
        w = _fnum(kwargs.get("w", rest[0] if len(rest) > 0 else 3.2), "w")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 7.5), "h")
        color = kwargs.get("color", "sandstone_ashlar")
        trim = kwargs.get("trim", kwargs.get("accent", "cedar_lattice"))
        self.prim_box(x, y, z, w, h, w, material=color, tag=tag)
        self.prim_box(x, y + h - 1.6, z, w * 1.12, 1.5, w * 1.12, material=trim, tag=tag)
        self.prim_box(x, y + h, z, w * 1.24, 0.55, w * 1.24, material=color, tag=tag)

    def kit_onion_dome(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("onion_dome")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r = _fnum(kwargs.get("r", rest[0] if len(rest) > 0 else 5.5), "r")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else r * 2.1), "h")
        color = kwargs.get("color", "verdigris_copper")
        trim = kwargs.get("trim", kwargs.get("accent", "burnished_bronze"))
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#ffe088")))
        self.prim_cylinder(x, y, z, r * 0.90, r * 0.95, h * 0.22, material=trim, sides=14, tag=tag)
        self.prim_dome(x, y + h * 0.18, z, r * 1.18, h * 0.62, material=color, sides=16, tag=tag)
        self.prim_cone(x, y + h * 0.72, z, r * 0.44, h * 0.42, material=trim, sides=12, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 2.2, "roughness": 0.18}
        self.prim_sphere(x, y + h * 1.16, z, max(0.55, r * 0.16), material=em_mat, tag=tag)

    def kit_geodesic_dome(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("geodesic_dome")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r = _fnum(kwargs.get("r", rest[0] if len(rest) > 0 else 6.5), "r")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else r * 1.15), "h")
        color = kwargs.get("color", "burnished_bronze")
        glass = kwargs.get("glass")
        opac = max(0.15, min(0.95, _fnum(kwargs.get("opacity", 0.56), "opacity")))
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#70d6ff")))
        g_mat = glass if isinstance(glass, dict) else {"color": _clean_hex(glass or "#20364c"), "roughness": 0.10, "metalness": 0.48, "opacity": opac}
        self.prim_dome(x, y, z, r, h, material=g_mat, sides=16, tag=tag)
        for i in range(6):
            a = (i / 6) * math.pi
            self.prim_torus(x, y + h * 0.16, z, r * 1.01, 0.22, material=color, sides=16, rot=[0, a, 0], tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.8, "roughness": 0.2}
        self.prim_torus(x, y + 0.25, z, r * 1.04, 0.26, material=em_mat, sides=18, rot=[math.pi * 0.5, 0, 0], tag=tag)

    def kit_ribbed_spire(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("ribbed_spire")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r = _fnum(kwargs.get("r", rest[0] if len(rest) > 0 else 4.5), "r")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 22.0), "h")
        color = kwargs.get("color", "alabaster_gold")
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#ffe28a")))
        self.prim_cone(x, y, z, r, h, material=color, sides=8, tag=tag)
        for i in range(4):
            a = (i / 4) * math.tau
            pts = [[math.cos(a) * r * 1.08, 0.0, math.sin(a) * r * 1.08], [0.0, h * 0.96, 0.0]]
            self.prim_tube_path(x, y, z, pts, tube=max(0.16, r * 0.10), material="burnished_bronze", sides=6, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 2.4, "roughness": 0.15}
        self.prim_sphere(x, y + h + 0.45, z, max(0.55, r * 0.24), material=em_mat, tag=tag)

    def kit_obelisk_finial(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("obelisk_finial")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r_kw = kwargs.get("r")
        w = _fnum(kwargs.get("w", r_kw * 2.0 if r_kw is not None else (rest[0] if len(rest) > 0 else 4.0)), "w")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 18.0), "h")
        color = kwargs.get("color", "alabaster_gold")
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#ffe694")))
        hw = w * 0.5
        tw = hw * 0.52
        slices = [
            {"y": 0.0, "points": [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]]},
            {"y": h * 0.82, "points": [[-tw, -tw], [tw, -tw], [tw, tw], [-tw, tw]]},
        ]
        self.prim_loft(x, y, z, slices, material=color, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 2.2, "roughness": 0.18}
        self.prim_cone(x, y + h * 0.82, z, tw * 1.42, h * 0.22, material=em_mat, sides=4, rot=math.pi * 0.25, tag=tag)

    def kit_observatory_armillary(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("observatory_armillary")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r = _fnum(kwargs.get("r", rest[0] if len(rest) > 0 else 5.2), "r")
        color = kwargs.get("color", "burnished_bronze")
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#ffe084")))
        self.prim_cylinder(x, y, z, r * 0.55, r * 0.40, r * 0.52, material="travertine", sides=10, tag=tag)
        cy = y + r * 1.25
        self.prim_torus(x, cy, z, r, max(0.20, r * 0.07), material=color, sides=18, rot=[0.35, 0.0, 0.25], tag=tag)
        self.prim_torus(x, cy, z, r * 0.82, max(0.18, r * 0.06), material=color, sides=16, rot=[1.15, 0.7, 0.0], tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 2.4, "roughness": 0.15}
        self.prim_sphere(x, cy, z, max(0.55, r * 0.26), material=em_mat, tag=tag)

    def kit_courtyard_cloister(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("courtyard_cloister")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        w = _fnum(kwargs.get("w", rest[0] if len(rest) > 0 else 18.0), "w")
        d = _fnum(kwargs.get("d", rest[1] if len(rest) > 1 else w), "d")
        h = _fnum(kwargs.get("h", rest[2] if len(rest) > 2 else 6.0), "h")
        color = kwargs.get("color", "travertine")
        trim = kwargs.get("trim", kwargs.get("accent", "cedar_lattice"))
        t = max(1.2, min(w, d) * 0.18)
        self.prim_box(x, y, z + (d - t) * 0.5, w, h, t, material=color, tag=tag)
        self.prim_box(x, y, z - (d - t) * 0.5, w, h, t, material=color, tag=tag)
        self.prim_box(x + (w - t) * 0.5, y, z, t, h, d - t * 2, material=color, tag=tag)
        self.prim_box(x - (w - t) * 0.5, y, z, t, h, d - t * 2, material=color, tag=tag)
        self.prim_box(x, y + h, z, w * 1.02, 0.35, d * 1.02, material=trim, tag=tag)

    def kit_helical_stair_ribbon(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("helical_stair_ribbon")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r = _fnum(kwargs.get("r", rest[0] if len(rest) > 0 else 9.0), "r")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 36.0), "h")
        turns = _fnum(kwargs.get("turns", rest[2] if len(rest) > 2 else 1.5), "turns")
        color = kwargs.get("color", "burnished_bronze")
        trim = kwargs.get("trim", kwargs.get("accent", "alabaster_gold"))
        steps = 20
        path = []
        for i in range(steps + 1):
            t = i / steps
            a = t * turns * math.tau
            path.append([math.cos(a) * r, t * h, math.sin(a) * r])
        self.prim_tube_path(x, y, z, path, tube=0.52, material=color, sides=6, tag=tag)
        path2 = [[p[0] * 0.92, p[1] + 0.65, p[2] * 0.92] for p in path]
        self.prim_tube_path(x, y, z, path2, tube=0.22, material=trim, sides=6, tag=tag)

    def kit_lantern_crown(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("lantern_crown")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r = _fnum(kwargs.get("r", rest[0] if len(rest) > 0 else 4.8), "r")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 7.5), "h")
        frame = kwargs.get("frame", kwargs.get("color", "burnished_bronze"))
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#ffd670")))
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 2.2, "roughness": 0.18}
        self.prim_cylinder(x, y, z, r * 0.86, r * 0.86, h, material=em_mat, sides=12, tag=tag)
        self.kit_colonnade_ring(x, y, z, r=r, h=h, count=8, color=frame, trim=frame)
        self.prim_dome(x, y + h, z, r * 1.08, h * 0.62, material=frame, sides=14, tag=tag)

    def kit_palm_grove_planter(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("palm_grove_planter")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=False)
        count = max(1, min(6, int(_fnum(kwargs.get("count", rest[0] if len(rest) > 0 and "r" not in kwargs else 3), "count"))))
        r = _fnum(kwargs.get("r", 2.4), "r")
        foliage = kwargs.get("foliage", "#4a8c44")
        stone = kwargs.get("stone", kwargs.get("color", "sandstone_ashlar"))
        self.prim_cylinder(x, y, z, r, r * 1.08, 0.85, material=stone, sides=8, tag=tag)
        for i in range(count):
            a = (i / count) * math.tau + 0.3
            px = x + math.cos(a) * (r * 0.42)
            pz = z + math.sin(a) * (r * 0.42)
            th = 3.4 + (i % 3) * 0.7
            self.prim_cylinder(px, y + 0.75, pz, 0.24, 0.14, th, material="cedar_lattice", sides=6, tag=tag)
            self.prim_sphere(px, y + 0.75 + th, pz, 1.35, material=foliage, scale=[1.25, 0.62, 1.25], tag=tag)

    def kit_statue_plinth(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("statue_plinth")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=False)
        default_s = (_fnum(kwargs["h"], "h") / 4.2) if ("h" in kwargs and "scale" not in kwargs) else 1.0
        s = max(0.5, min(2.5, _fnum(kwargs.get("scale", rest[0] if len(rest) > 0 else default_s), "scale")))
        stone = kwargs.get("stone", kwargs.get("color", "travertine"))
        bronze = kwargs.get("bronze", kwargs.get("accent", "burnished_bronze"))
        self.prim_box(x, y, z, 2.4 * s, 1.5 * s, 2.4 * s, material=stone, tag=tag)
        self.prim_cylinder(x, y + 1.5 * s, z, 0.46 * s, 0.36 * s, 2.4 * s, material=bronze, sides=8, tag=tag)
        self.prim_sphere(x, y + 4.2 * s, z, 0.52 * s, material=bronze, tag=tag)

    def kit_aqueduct_arcade(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("aqueduct_arcade")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        span = _fnum(kwargs.get("span", kwargs.get("len", rest[0] if len(rest) > 0 else 18.0)), "span")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 7.5), "h")
        arches = max(2, min(8, int(_fnum(kwargs.get("arches", rest[2] if len(rest) > 2 else 4), "arches"))))
        stone = kwargs.get("stone", kwargs.get("color", "travertine"))
        water = kwargs.get("water")
        step = span / arches
        for i in range(arches):
            ax = x - span * 0.5 + (i + 0.5) * step
            self.prim_arch(ax, y, z, step * 0.96, h, 2.2, material=stone, tag=tag)
        w_mat = water if isinstance(water, dict) else {"color": "#32b5c4", "roughness": 0.10, "emissive": "#1e8291", "emissiveIntensity": 0.45, "opacity": 0.72}
        self.prim_box(x, y + h - 0.5, z, span, 0.70, 1.5, material=w_mat, tag=tag)

    def kit_solar_vane_array(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("solar_vane_array")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r = _fnum(kwargs.get("r", rest[0] if len(rest) > 0 else 7.0), "r")
        count = max(4, min(16, int(_fnum(kwargs.get("count", rest[1] if len(rest) > 1 else 8), "count"))))
        color = kwargs.get("color", "burnished_bronze")
        glow = str(kwargs.get("glow", kwargs.get("accent", "#ffd875")))
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.5, "roughness": 0.2}
        for i in range(count):
            a = (i / count) * math.tau
            px, pz = x + math.cos(a) * r, z + math.sin(a) * r
            self.prim_box(px, y, pz, 0.36, 5.4, 2.6, material=color, rot=[0.22, a, 0.0], tag=tag)
            self.prim_box(px, y + 4.9, pz, 0.26, 0.50, 2.2, material=em_mat, rot=[0.22, a, 0.0], tag=tag)

    def kit_crystalline_prism_crown(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("crystalline_prism_crown")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=True)
        r = _fnum(kwargs.get("r", rest[0] if len(rest) > 0 else 5.8), "r")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 18.0), "h")
        color = kwargs.get("color", "#67d8f7")
        glow = kwargs.get("glow", kwargs.get("emissive", "#9be9ff"))
        glass_mat = {"color": _clean_hex(color), "roughness": 0.08, "metalness": 0.35, "emissive": _clean_hex(glow), "emissiveIntensity": 1.15, "opacity": 0.68}
        self.prim_prism(x, y, z, r * 0.65, h * 0.65, sides=6, material=glass_mat, tag=tag)
        self.prim_cone(x, y + h * 0.65, z, r * 0.65, h * 0.35, material=glass_mat, sides=6, tag=tag)
        for i in range(6):
            a = (i / 6) * math.tau
            self.prim_prism(x + math.cos(a) * r * 0.76, y, z + math.sin(a) * r * 0.76, r * 0.28, h * 0.58, sides=5, material=glass_mat, rot=[0.14, a, 0.0], tag=tag)

    def kit_stepped_pylon(self, *args: Any, **kwargs: Any) -> None:
        tag = self._mark("stepped_pylon")
        x, y, z, rest = self._kit_pos(args, kwargs, legacy_y_first=False)
        w = _fnum(kwargs.get("w", rest[0] if len(rest) > 0 else 3.6), "w")
        h = _fnum(kwargs.get("h", rest[1] if len(rest) > 1 else 14.0), "h")
        color = kwargs.get("color", "kiln_basalt")
        trim = kwargs.get("trim", kwargs.get("accent", "burnished_bronze"))
        glow = str(kwargs.get("glow", kwargs.get("emissive", "#ffad4f")))
        for s in range(3):
            f = 1.0 - s * 0.22
            sh = h / 3.0
            self.prim_box(x, y + s * sh, z, w * f, sh, w * f, material=color, tag=tag)
            self.prim_box(x, y + (s + 1) * sh - 0.35, z, w * f * 1.06, 0.35, w * f * 1.06, material=trim, tag=tag)
        em_mat = {"color": glow, "emissive": glow, "emissiveIntensity": 1.8, "roughness": 0.2}
        self.prim_sphere(x, y + h + 0.5, z, w * 0.22, material=em_mat, tag=tag)

    # ---- High-Level Defaults (2-line skyscraper authoring for simple models!) ----

    def high_tower_default(
        self,
        height: float = 52.0,
        width: float = 18.0,
        primary: Any = "#ddd1bc",
        trim: Any = "#b8843b",
        accent: Any = "#245896",
        glow: str = "#f5b855",
        color: Any = None,
        crown: str = "lantern",
    ) -> None:
        base_col = color if color is not None else primary
        h = max(18.0, min(220.0, _fnum(height, "height")))
        w = max(10.0, min(36.0, _fnum(width, "width")))
        tiers = 4 if h < 70 else (6 if h < 125 else 8)
        cur_y = 0.0
        for i in range(tiers):
            ratio = 1.0 - (i / tiers) * 0.62
            sh = (h / tiers) * (1.12 - 0.24 * (i / max(1, tiers - 1)))
            self.kit_ziggurat_tier(cur_y, w * ratio, w * ratio, sh, color=base_col if i % 2 == 0 else accent, trim=trim, accent=accent, glow=glow)
            if i == tiers // 2:
                self.kit_hanging_garden_terrace(cur_y + sh, w * ratio * 0.5, w * ratio * 0.5)
            cur_y += sh
        if crown == "armillary":
            self.kit_observatory_armillary(cur_y, w * 0.22, color=trim, glow=glow)
        elif crown == "dome":
            self.kit_onion_dome(cur_y, w * 0.22, min(12.0, h * 0.10), color=accent, trim=trim, glow=glow)
        elif crown == "spire":
            self.kit_ribbed_spire(cur_y, w * 0.20, min(16.0, h * 0.14), color=base_col, glow=glow)
        elif crown == "crystal":
            self.kit_crystalline_prism_crown(cur_y, w * 0.24, min(14.0, h * 0.12), color=accent, glow=glow)
        else:
            self.kit_lantern_crown(cur_y, w * 0.22, min(9.0, h * 0.08), frame=trim, glow=glow)

    def high_ziggurat_default(
        self,
        height: float = 96.0,
        width: float = 26.0,
        tiers: int = 6,
        primary: Any = "#ddd1bc",
        trim: Any = "#4b8e7d",
        accent: Any = "#245896",
        glow: str = "#f5b855",
        color: Any = None,
    ) -> None:
        base_col = color if color is not None else primary
        h = max(24.0, min(240.0, _fnum(height, "height")))
        w = max(14.0, min(38.0, _fnum(width, "width")))
        n = max(3, min(10, int(_fnum(tiers, "tiers"))))
        self.kit_colonnade_ring(0.0, w * 0.52, w * 0.52, min(9.0, h * 0.10), count=12, color=base_col, trim=trim)
        cur_y = 0.0
        for i in range(n):
            ratio = 1.0 - (i / n) * 0.66
            sh = h / n
            self.kit_ziggurat_tier(cur_y, w * ratio, w * ratio, sh, color=base_col if i % 2 == 0 else accent, trim=trim, accent=accent, glow=glow)
            if i in (1, n - 2):
                self.kit_hanging_garden_terrace(cur_y + sh, w * ratio * 0.48, w * ratio * 0.48)
            cur_y += sh
        self.kit_onion_dome(cur_y, w * 0.18, min(14.0, h * 0.12), color=trim, trim="burnished_bronze", glow=glow)


class _SafeAstEvaluator:
    """Strict Python AST whitelist evaluator — zero exec/eval/import/attribute exploits."""

    def __init__(self, rt: _ArchCodeRuntime) -> None:
        self.rt = rt
        self.builtins: dict[str, Any] = {
            # Math & utilities
            "sin": math.sin,
            "cos": math.cos,
            "tan": math.tan,
            "atan2": math.atan2,
            "sqrt": math.sqrt,
            "pow": math.pow,
            "abs": abs,
            "min": min,
            "max": max,
            "round": round,
            "floor": math.floor,
            "ceil": math.ceil,
            "exp": math.exp,
            "log": math.log,
            "radians": math.radians,
            "degrees": math.degrees,
            "lerp": lambda a, b, t: _fnum(a) + (_fnum(b) - _fnum(a)) * _fnum(t),
            "clamp": lambda x, lo, hi: max(_fnum(lo), min(_fnum(hi), _fnum(x))),
            "smoothstep": lambda e0, e1, x: (
                (lambda u: u * u * (3.0 - 2.0 * u))(
                    max(0.0, min(1.0, (_fnum(x) - _fnum(e0)) / max(1e-6, _fnum(e1) - _fnum(e0))))
                )
            ),
            "pi": math.pi,
            "tau": math.tau,
            "True": True,
            "False": False,
            "None": None,
            "range": self._safe_range,
            "len": len,
            "int": int,
            "float": float,
            "enumerate": enumerate,
            "zip": zip,
            # Arbitrary colors & PBR materials
            "rgb_hex": rgb_hex,
            "lerp_hex": lerp_hex,
            "darken": darken,
            "lighten": lighten,
            "palette": palette,
            "mat": lambda color="#ddd1bc", roughness=0.74, metalness=0.08, emissive=None, emissiveIntensity=1.2, opacity=1.0, preset=None, texture=None: _normalize_material(
                {
                    "color": color,
                    "roughness": roughness,
                    "metalness": metalness,
                    "emissive": emissive,
                    "emissiveIntensity": emissiveIntensity,
                    "opacity": opacity,
                    "preset": preset,
                    "texture": texture,
                }
            ),
            # 11 Primitives
            "box": rt.prim_box,
            "cylinder": rt.prim_cylinder,
            "cone": rt.prim_cone,
            "prism": rt.prim_prism,
            "sphere": rt.prim_sphere,
            "dome": rt.prim_dome,
            "torus": rt.prim_torus,
            "arch": rt.prim_arch,
            "extrude_polygon": rt.prim_extrude_polygon,
            "loft": rt.prim_loft,
            "tube_path": rt.prim_tube_path,
            # Symmetries
            "radial": rt.sym_radial,
            "mirror_x": rt.sym_mirror_x,
            "mirror_z": rt.sym_mirror_z,
            # 25 Constituent Architectural Models
            "ziggurat_tier": rt.kit_ziggurat_tier,
            "colonnade_ring": rt.kit_colonnade_ring,
            "arch_portal": rt.kit_arch_portal,
            "lancet_window_bay": rt.kit_lancet_window_bay,
            "diagrid_shell": rt.kit_diagrid_shell,
            "flying_buttress": rt.kit_flying_buttress,
            "skybridge_span": rt.kit_skybridge_span,
            "cantilever_deck": rt.kit_cantilever_deck,
            "hanging_garden_terrace": rt.kit_hanging_garden_terrace,
            "water_cascade_basin": rt.kit_water_cascade_basin,
            "wind_catcher_tower": rt.kit_wind_catcher_tower,
            "onion_dome": rt.kit_onion_dome,
            "geodesic_dome": rt.kit_geodesic_dome,
            "ribbed_spire": rt.kit_ribbed_spire,
            "obelisk_finial": rt.kit_obelisk_finial,
            "observatory_armillary": rt.kit_observatory_armillary,
            "courtyard_cloister": rt.kit_courtyard_cloister,
            "helical_stair_ribbon": rt.kit_helical_stair_ribbon,
            "lantern_crown": rt.kit_lantern_crown,
            "palm_grove_planter": rt.kit_palm_grove_planter,
            "statue_plinth": rt.kit_statue_plinth,
            "aqueduct_arcade": rt.kit_aqueduct_arcade,
            "solar_vane_array": rt.kit_solar_vane_array,
            "crystalline_prism_crown": rt.kit_crystalline_prism_crown,
            "stepped_pylon": rt.kit_stepped_pylon,
            # High-level defaults
            "tower_default": rt.high_tower_default,
            "ziggurat_default": rt.high_ziggurat_default,
        }
        self.user_funcs: dict[str, tuple[ast.FunctionDef, dict[str, Any]]] = {}

    def _safe_range(self, *args: Any) -> range:
        r = range(*[int(_fnum(a, "range arg")) for a in args])
        if len(r) > MAX_LOOP_ITERS:
            raise _SandboxError(f"range() length {len(r)} exceeds loop safety cap ({MAX_LOOP_ITERS}).")
        return r

    def run_module(self, tree: ast.Module) -> None:
        env: dict[str, Any] = {}
        self._exec_block(tree.body, env)

    def _exec_block(self, stmts: list[ast.stmt], env: dict[str, Any]) -> None:
        for st in stmts:
            self.rt.tick(1)
            if isinstance(st, ast.Expr):
                self._eval(st.value, env)
            elif isinstance(st, ast.Assign):
                val = self._eval(st.value, env)
                for target in st.targets:
                    self._assign(target, val, env)
            elif isinstance(st, ast.AugAssign):
                cur = self._eval(st.target, env)
                rhs = self._eval(st.value, env)
                val = self._apply_binop(st.op, cur, rhs)
                self._assign(st.target, val, env)
            elif isinstance(st, ast.For):
                iterable = self._eval(st.iter, env)
                if not isinstance(iterable, (list, tuple, range, enumerate, zip)):
                    raise _SandboxError("for-loop iterable must be range, list, tuple, enumerate, or zip.")
                count = 0
                for item in iterable:
                    count += 1
                    if count > MAX_LOOP_ITERS:
                        raise _SandboxError(f"Loop exceeded safety cap ({MAX_LOOP_ITERS} iterations).")
                    self.rt.tick(1)
                    self._assign(st.target, item, env)
                    self._exec_block(st.body, env)
            elif isinstance(st, ast.If):
                if bool(self._eval(st.test, env)):
                    self._exec_block(st.body, env)
                elif st.orelse:
                    self._exec_block(st.orelse, env)
            elif isinstance(st, ast.FunctionDef):
                if st.name.startswith("_") or st.decorator_list:
                    raise _SandboxError(f"Invalid function definition '{st.name}'.")
                self.user_funcs[st.name] = (st, env)
                env[st.name] = self._make_user_callable(st, env)
            elif isinstance(st, ast.Return):
                val = self._eval(st.value, env) if st.value is not None else None
                raise _ReturnSignal(val)
            elif isinstance(st, ast.Pass):
                continue
            else:
                raise _SandboxError(f"Disallowed statement '{type(st).__name__}' in ArchCode sandbox.")

    def _make_user_callable(self, fdef: ast.FunctionDef, closure_env: dict[str, Any]) -> Callable[..., Any]:
        arg_names = [a.arg for a in fdef.args.args]
        defaults = [self._eval(d, closure_env) for d in fdef.args.defaults]
        default_offset = len(arg_names) - len(defaults)

        def _invoke(*args: Any, **kwargs: Any) -> Any:
            self.rt.call_depth += 1
            if self.rt.call_depth > MAX_CALL_DEPTH:
                self.rt.call_depth -= 1
                raise _SandboxError(f"Max function call depth ({MAX_CALL_DEPTH}) exceeded.")
            local_env = dict(closure_env)
            for idx, name in enumerate(arg_names):
                if idx < len(args):
                    local_env[name] = args[idx]
                elif name in kwargs:
                    local_env[name] = kwargs[name]
                elif idx >= default_offset:
                    local_env[name] = defaults[idx - default_offset]
                else:
                    self.rt.call_depth -= 1
                    raise _SandboxError(f"Missing argument '{name}' in call to '{fdef.name}'.")
            try:
                self._exec_block(fdef.body, local_env)
                return None
            except _ReturnSignal as sig:
                return sig.value
            finally:
                self.rt.call_depth -= 1

        return _invoke

    def _assign(self, target: ast.AST, val: Any, env: dict[str, Any]) -> None:
        if isinstance(target, ast.Name):
            if target.id.startswith("_"):
                raise _SandboxError("Underscore-prefixed variable names are forbidden in ArchCode.")
            env[target.id] = val
        elif isinstance(target, (ast.Tuple, ast.List)):
            seq = list(val)
            if len(seq) != len(target.elts):
                raise _SandboxError("Tuple unpacking length mismatch.")
            for elt, item in zip(target.elts, seq):
                self._assign(elt, item, env)
        else:
            raise _SandboxError(f"Unsupported assignment target '{type(target).__name__}'.")

    def _check_val(self, val: Any) -> Any:
        """Hard-bound every intermediate numeric, string, and sequence value against CPU/RAM DoS (pre-float int guard!)."""
        if isinstance(val, int) and not isinstance(val, bool):
            if abs(val) > int(MAX_ABS_NUM):
                raise _SandboxError(f"Integer magnitude exceeded safe bound (|v| <= {int(MAX_ABS_NUM)}).")
            return val
        if isinstance(val, float):
            if not math.isfinite(val) or abs(val) > MAX_ABS_NUM:
                raise _SandboxError(f"Numeric magnitude exceeded safe bound (|v| <= {MAX_ABS_NUM:g}).")
            return val
        if isinstance(val, str):
            if len(val) > MAX_STR_LEN:
                raise _SandboxError(f"String length ({len(val)}) exceeded safe bound ({MAX_STR_LEN}).")
            return val
        if isinstance(val, (list, tuple, dict)):
            if len(val) > MAX_SEQ_LEN:
                raise _SandboxError(f"Sequence/dict length ({len(val)}) exceeded safe bound ({MAX_SEQ_LEN}).")
            return val
        return val

    def _apply_binop(self, op: ast.operator, left: Any, right: Any) -> Any:
        if isinstance(op, ast.Add):
            if isinstance(left, str) and isinstance(right, str):
                if len(left) + len(right) > MAX_STR_LEN:
                    raise _SandboxError(f"String concatenation exceeded safe bound ({MAX_STR_LEN}).")
                return left + right
            if isinstance(left, (list, tuple)) and isinstance(right, (list, tuple)):
                if len(left) + len(right) > MAX_SEQ_LEN:
                    raise _SandboxError(f"Sequence concatenation exceeded safe bound ({MAX_SEQ_LEN}).")
                return left + right
            return self._check_val(left + right)
        if isinstance(op, ast.Sub):
            return self._check_val(left - right)
        if isinstance(op, ast.Mult):
            if isinstance(left, (str, list, tuple)) and isinstance(right, int) and not isinstance(right, bool):
                lim = MAX_STR_LEN if isinstance(left, str) else MAX_SEQ_LEN
                if right < 0 or (len(left) > 0 and len(left) * right > lim):
                    raise _SandboxError(f"Sequence repetition exceeded safe bound ({lim}).")
                return left * right
            if isinstance(right, (str, list, tuple)) and isinstance(left, int) and not isinstance(left, bool):
                lim = MAX_STR_LEN if isinstance(right, str) else MAX_SEQ_LEN
                if left < 0 or (len(right) > 0 and len(right) * left > lim):
                    raise _SandboxError(f"Sequence repetition exceeded safe bound ({lim}).")
                return left * right
            return self._check_val(left * right)
        if isinstance(op, ast.Div):
            if right == 0:
                raise _SandboxError("Division by zero in ArchCode.")
            return self._check_val(left / right)
        if isinstance(op, ast.FloorDiv):
            if right == 0:
                raise _SandboxError("Floor division by zero in ArchCode.")
            return self._check_val(left // right)
        if isinstance(op, ast.Mod):
            if isinstance(left, str):
                raise _SandboxError("String '%' formatting is forbidden in ArchCode sandbox.")
            if right == 0:
                raise _SandboxError("Modulo by zero in ArchCode.")
            return self._check_val(left % right)
        if isinstance(op, ast.Pow):
            if isinstance(left, bool) or isinstance(right, bool):
                raise _SandboxError("Boolean exponentiation is forbidden in ArchCode.")
            # Pre-float integer overflow guard (prevents Python big-int CPU hang or float OverflowError!)
            if isinstance(left, int) and isinstance(right, int):
                if abs(left) > int(MAX_POW_BASE):
                    raise _SandboxError(f"Integer exponent base |{left}| exceeds safety cap ({int(MAX_POW_BASE)}).")
                if abs(right) > int(MAX_POW_EXP):
                    raise _SandboxError(f"Integer exponent |{right}| exceeds safety cap ({int(MAX_POW_EXP)}).")
                if abs(left) > 1 and right > 0 and right * math.log10(abs(left)) > 9.0:
                    raise _SandboxError(
                        f"Integer exponentiation overflow: {left}**{right} exceeds numeric safety cap ({int(MAX_ABS_NUM)})."
                    )
                if left == 0 and right < 0:
                    raise _SandboxError("Zero cannot be raised to a negative power.")
                return self._check_val(left ** right)
            lf = _fnum(left, "pow_base")
            rf = _fnum(right, "pow_exp")
            if abs(lf) > MAX_POW_BASE:
                raise _SandboxError(f"Exponent base |{lf:g}| exceeds safety cap ({MAX_POW_BASE:g}).")
            if abs(rf) > MAX_POW_EXP:
                raise _SandboxError(f"Exponent magnitude |{rf:g}| exceeds safety cap ({MAX_POW_EXP:g}).")
            if abs(lf) > 1.0 and rf > 0 and rf * math.log10(abs(lf)) > 9.0:
                raise _SandboxError(f"Exponentiation overflow: result exceeds numeric safety cap ({MAX_ABS_NUM:g}).")
            try:
                res = lf ** rf
            except OverflowError as exc:
                raise _SandboxError("Exponentiation overflowed numeric safety cap.") from exc
            return self._check_val(res)
        raise _SandboxError(f"Disallowed binary operator '{type(op).__name__}' in ArchCode sandbox.")

    def _eval(self, node: ast.AST, env: dict[str, Any]) -> Any:
        self.rt.tick(1)
        if isinstance(node, ast.Constant):
            if isinstance(node.value, (int, float, str, bool)) or node.value is None:
                return self._check_val(node.value)
            raise _SandboxError(f"Disallowed constant type '{type(node.value).__name__}'.")
        if isinstance(node, ast.Name):
            if node.id.startswith("_"):
                raise _SandboxError(f"Forbidden identifier '{node.id}'.")
            if node.id in env:
                return env[node.id]
            if node.id in self.builtins:
                return self.builtins[node.id]
            raise _SandboxError(f"Unknown identifier '{node.id}'.")
        if isinstance(node, ast.List):
            return [self._eval(e, env) for e in node.elts]
        if isinstance(node, ast.Tuple):
            return tuple(self._eval(e, env) for e in node.elts)
        if isinstance(node, ast.Dict):
            return {self._eval(k, env): self._eval(v, env) for k, v in zip(node.keys, node.values) if k is not None}
        if isinstance(node, ast.UnaryOp):
            val = self._eval(node.operand, env)
            if isinstance(node.op, ast.USub):
                return -val
            if isinstance(node.op, ast.UAdd):
                return +val
            if isinstance(node.op, ast.Not):
                return not val
            raise _SandboxError(f"Disallowed unary operator '{type(node.op).__name__}'.")
        if isinstance(node, ast.BinOp):
            return self._apply_binop(node.op, self._eval(node.left, env), self._eval(node.right, env))
        if isinstance(node, ast.BoolOp):
            if isinstance(node.op, ast.And):
                res: Any = True
                for v in node.values:
                    res = self._eval(v, env)
                    if not res:
                        return res
                return res
            if isinstance(node.op, ast.Or):
                res = False
                for v in node.values:
                    res = self._eval(v, env)
                    if res:
                        return res
                return res
        if isinstance(node, ast.Compare):
            left = self._eval(node.left, env)
            for op, comp in zip(node.ops, node.comparators):
                right = self._eval(comp, env)
                ok = (
                    (left == right) if isinstance(op, ast.Eq)
                    else (left != right) if isinstance(op, ast.NotEq)
                    else (left < right) if isinstance(op, ast.Lt)
                    else (left <= right) if isinstance(op, ast.LtE)
                    else (left > right) if isinstance(op, ast.Gt)
                    else (left >= right) if isinstance(op, ast.GtE)
                    else (left in right) if isinstance(op, ast.In)
                    else (left not in right) if isinstance(op, ast.NotIn)
                    else None
                )
                if ok is None:
                    raise _SandboxError(f"Disallowed comparison '{type(op).__name__}'.")
                if not ok:
                    return False
                left = right
            return True
        if isinstance(node, ast.IfExp):
            return self._eval(node.body, env) if bool(self._eval(node.test, env)) else self._eval(node.orelse, env)
        if isinstance(node, ast.Subscript):
            container = self._eval(node.value, env)
            if isinstance(node.slice, ast.Slice):
                lo = self._eval(node.slice.lower, env) if node.slice.lower is not None else None
                hi = self._eval(node.slice.upper, env) if node.slice.upper is not None else None
                st = self._eval(node.slice.step, env) if node.slice.step is not None else None
                return container[slice(lo, hi, st)]
            key = self._eval(node.slice, env)
            return container[key]
        if isinstance(node, ast.Lambda):
            arg_names = [a.arg for a in node.args.args]
            for nm in arg_names:
                if nm.startswith("_"):
                    raise _SandboxError(f"Forbidden lambda parameter '{nm}'.")
            defaults = [self._eval(d, env) for d in node.args.defaults]
            default_offset = len(arg_names) - len(defaults)
            closure_env = dict(env)

            def _lambda_invoke(*args: Any, **kwargs: Any) -> Any:
                self.rt.call_depth += 1
                if self.rt.call_depth > MAX_CALL_DEPTH:
                    self.rt.call_depth -= 1
                    raise _SandboxError(f"Max function call depth ({MAX_CALL_DEPTH}) exceeded.")
                local_env = dict(closure_env)
                for idx, name in enumerate(arg_names):
                    if idx < len(args):
                        local_env[name] = args[idx]
                    elif name in kwargs:
                        local_env[name] = kwargs[name]
                    elif idx >= default_offset:
                        local_env[name] = defaults[idx - default_offset]
                    else:
                        self.rt.call_depth -= 1
                        raise _SandboxError(f"Missing argument '{name}' in lambda call.")
                try:
                    return self._eval(node.body, local_env)
                finally:
                    self.rt.call_depth -= 1

            return _lambda_invoke
        if isinstance(node, ast.ListComp):
            if len(node.generators) != 1 or node.generators[0].is_async:
                raise _SandboxError("Only simple single-generator list comprehensions are allowed.")
            gen = node.generators[0]
            iterable = self._eval(gen.iter, env)
            out_list: list[Any] = []
            for idx, item in enumerate(iterable):
                if idx >= MAX_LOOP_ITERS:
                    raise _SandboxError("List comprehension exceeded iteration cap.")
                sub_env = dict(env)
                self._assign(gen.target, item, sub_env)
                if all(bool(self._eval(cond, sub_env)) for cond in gen.ifs):
                    out_list.append(self._eval(node.elt, sub_env))
            return out_list
        if isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name):
                raise _SandboxError("Attribute calls (e.g. obj.method()) are forbidden in ArchCode sandbox.")
            fn = self._eval(node.func, env)
            if not callable(fn):
                raise _SandboxError(f"'{node.func.id}' is not callable.")
            args = [self._eval(a, env) for a in node.args]
            kwargs = {}
            for kw in node.keywords:
                if kw.arg is None:
                    raise _SandboxError("**kwargs unpacking is forbidden in ArchCode.")
                kwargs[kw.arg] = self._eval(kw.value, env)
            return fn(*args, **kwargs)
        raise _SandboxError(f"Disallowed expression '{type(node).__name__}' in ArchCode sandbox.")


def compile_archcode(code: str) -> ArchCodeCompileResult:
    """Safely parse and execute an OpenEridu ArchCode string into crash-safe `ArchPrimitiveOp[]` IR."""
    if not isinstance(code, str) or not code.strip():
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds={"width": 0.0, "depth": 0.0, "height": 0.0},
            errors=["ArchCode source must be a non-empty string."],
        )
    if len(code.encode("utf-8")) > MAX_CODE_BYTES:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds={"width": 0.0, "depth": 0.0, "height": 0.0, "minY": 0.0},
            errors=[f"ArchCode size ({len(code.encode('utf-8'))} bytes) exceeds max {MAX_CODE_BYTES} bytes."],
        )

    try:
        tree = ast.parse(code, mode="exec")
    except SyntaxError as exc:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds={"width": 0.0, "depth": 0.0, "height": 0.0},
            errors=[f"ArchCode syntax error on line {exc.lineno}: {exc.msg}"],
        )

    rt = _ArchCodeRuntime()
    ev = _SafeAstEvaluator(rt)
    try:
        ev.run_module(tree)
    except _SandboxError as exc:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=rt.ops_used,
            triangles_est=rt.triangles_est,
            capped=rt.capped,
            constituent_models=sorted(rt.constituent_used),
            bounds={"width": 0.0, "depth": 0.0, "height": 0.0},
            errors=[str(exc)],
            warnings=rt.warnings,
        )
    except Exception as exc:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=rt.ops_used,
            triangles_est=rt.triangles_est,
            capped=rt.capped,
            constituent_models=sorted(rt.constituent_used),
            bounds={"width": 0.0, "depth": 0.0, "height": 0.0},
            errors=[f"ArchCode runtime error: {exc}"],
            warnings=rt.warnings,
        )

    if not rt.primitives:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=rt.ops_used,
            triangles_est=0,
            capped=rt.capped,
            constituent_models=sorted(rt.constituent_used),
            bounds={"width": 0.0, "depth": 0.0, "height": 0.0},
            errors=["ArchCode emitted zero geometric primitives."],
            warnings=rt.warnings,
        )

    bounds = compute_primitives_bounds(rt.primitives)
    c_hash = canonical_primitives_hash(rt.primitives)
    return ArchCodeCompileResult(
        valid=True,
        primitives=rt.primitives,
        ops_used=rt.ops_used,
        triangles_est=rt.triangles_est,
        capped=rt.capped,
        constituent_models=sorted(rt.constituent_used),
        bounds=bounds,
        errors=[],
        warnings=rt.warnings,
        canonical_primitives_hash=c_hash,
    )


def compile_archcode_isolated(code: str, timeout_sec: float = 5.0) -> ArchCodeCompileResult:
    """Compile untrusted ArchCode inside an isolated child Python process with hard timeout & OS RAM limits.

    Sets `cwd` and `PYTHONPATH` to the `openeridu` package parent directory so it works identically from ANY cwd!
    """
    empty_bounds = {"width": 0.0, "depth": 0.0, "height": 0.0, "minY": 0.0}
    if not isinstance(code, str) or not code.strip():
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds=empty_bounds,
            errors=["ArchCode source must be a non-empty string."],
        )
    if len(code.encode("utf-8")) > MAX_CODE_BYTES:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode size exceeds max {MAX_CODE_BYTES} bytes."],
        )

    pkg_parent = str(Path(__file__).resolve().parent.parent)
    worker_env = dict(os.environ)
    existing_pp = worker_env.get("PYTHONPATH", "")
    worker_env["PYTHONPATH"] = f"{pkg_parent}{os.pathsep}{existing_pp}" if existing_pp else pkg_parent
    worker_env["PYTHONDONTWRITEBYTECODE"] = "1"

    try:
        proc = subprocess.run(
            [sys.executable, "-m", "openeridu.archcode_worker"],
            input=json.dumps({"code": code}),
            capture_output=True,
            text=True,
            timeout=max(0.5, float(timeout_sec)),
            cwd=pkg_parent,
            env=worker_env,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=MAX_OPS,
            triangles_est=0,
            capped=True,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode isolated worker timed out after {timeout_sec:.1f}s."],
        )
    except Exception as exc:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode isolated worker launch failed: {exc}"],
        )

    if proc.returncode != 0 or not proc.stdout.strip():
        err_detail = (proc.stderr or proc.stdout or f"exit code {proc.returncode}").strip()[:240]
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode worker failed: {err_detail}"],
        )

    try:
        data = json.loads(proc.stdout)
    except Exception as exc:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode worker returned invalid JSON: {exc}"],
        )

    prims = list(data.get("primitives") or [])
    c_hash = str(data.get("canonicalPrimitivesHash") or (canonical_primitives_hash(prims) if prims else ""))
    return ArchCodeCompileResult(
        valid=bool(data.get("valid", False)),
        primitives=prims,
        ops_used=int(data.get("opsUsed", 0)),
        triangles_est=int(data.get("trianglesEst", 0)),
        capped=bool(data.get("capped", False)),
        constituent_models=list(data.get("constituentModels") or []),
        bounds=dict(data.get("bounds") or empty_bounds),
        errors=list(data.get("errors") or []),
        warnings=list(data.get("warnings") or []),
        canonical_primitives_hash=c_hash,
    )
