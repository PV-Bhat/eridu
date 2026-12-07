"""CPU-only Agent Self-Render 4-View Architectural Sheet Generator (1024x1024 PNG, NumPy + Pillow).

Lets multimodal LLM agents (and humans) visually inspect their procedural buildings before
submitting blueprints:
  - Panel 1 (Top-Left): Sunlit 3/4 Isometric Hero
  - Panel 2 (Top-Right): Meter-Scaled Front Elevation with elevation ticks
  - Panel 3 (Bottom-Left): Top-Down Architectural Plan
  - Panel 4 (Bottom-Right): Kiln Twilight Emissive Glow
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .archcode import PRESET_COLORS, compile_archcode, compute_primitives_bounds
from .modules import compute_modular_stack_metrics, modular_stack_to_primitives, normalize_modular_stack


def _load_font(size: int) -> Any:
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _hex_rgb(col: str) -> tuple[int, int, int]:
    s = (col or "#ddd1bc").strip()
    if s in PRESET_COLORS:
        s = PRESET_COLORS[s][0]
    if len(s) == 7 and s.startswith("#"):
        return int(s[1:3], 16), int(s[3:5], 16), int(s[5:7], 16)
    return (216, 204, 184)


def _rot_xyz(pts: np.ndarray, rot: tuple[float, float, float]) -> np.ndarray:
    rx, ry, rz = rot
    out = pts
    if abs(rz) > 1e-5:
        c, s = math.cos(rz), math.sin(rz)
        m = np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]])
        out = out @ m.T
    if abs(rx) > 1e-5:
        c, s = math.cos(rx), math.sin(rx)
        m = np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]])
        out = out @ m.T
    if abs(ry) > 1e-5:
        c, s = math.cos(ry), math.sin(ry)
        m = np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]])
        out = out @ m.T
    return out


def _quad_faces(
    p0: list[float], p1: list[float], p2: list[float], p3: list[float]
) -> list[list[list[float]]]:
    return [[p0, p1, p2, p3]]


def _primitive_to_polys(op: dict[str, Any]) -> list[np.ndarray]:
    """Convert one ArchPrimitiveOp into a list of 3D convex polygon vertex arrays (Nx3) in world meters."""
    kind = op["kind"]
    px, py, pz = op["pos"]
    rot = tuple(op.get("rot", [0.0, 0.0, 0.0]))
    scale = op.get("scale", [1.0, 1.0, 1.0])
    polys: list[list[list[float]]] = []

    if kind in ("box", "arch"):
        hw = float(op.get("w", 2.0)) * 0.5
        hd = float(op.get("d", 2.0)) * 0.5
        h = float(op.get("h", 2.0))
        v = [
            [-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd],
            [-hw, h, -hd], [hw, h, -hd], [hw, h, hd], [-hw, h, hd],
        ]
        polys.extend(
            [
                [v[0], v[1], v[5], v[4]],
                [v[1], v[2], v[6], v[5]],
                [v[2], v[3], v[7], v[6]],
                [v[3], v[0], v[4], v[7]],
                [v[4], v[5], v[6], v[7]],
            ]
        )
    elif kind in ("cylinder", "prism", "cone"):
        sides = max(4, min(10, int(op.get("sides", 8))))
        r_bot = float(op.get("rBot", op.get("r", 1.5)))
        r_top = 0.04 if kind == "cone" else float(op.get("rTop", op.get("r", r_bot)))
        h = float(op.get("h", 4.0))
        bot = [[math.cos((i / sides) * math.tau) * r_bot, 0.0, math.sin((i / sides) * math.tau) * r_bot] for i in range(sides)]
        top = [[math.cos((i / sides) * math.tau) * r_top, h, math.sin((i / sides) * math.tau) * r_top] for i in range(sides)]
        for i in range(sides):
            n = (i + 1) % sides
            polys.append([bot[i], bot[n], top[n], top[i]])
        if r_top > 0.05:
            polys.append(top)
    elif kind in ("sphere", "dome"):
        r = float(op.get("r", 1.5))
        h = float(op.get("h", r)) if kind == "dome" else r * 2.0
        segs = 8
        rings = 4
        y_off = 0.0 if kind == "dome" else -r
        for ri in range(rings):
            t0 = (ri / rings) * (math.pi * 0.5 if kind == "dome" else math.pi)
            t1 = ((ri + 1) / rings) * (math.pi * 0.5 if kind == "dome" else math.pi)
            if kind == "dome":
                y0, rr0 = math.sin(t0) * h, math.cos(t0) * r
                y1, rr1 = math.sin(t1) * h, math.cos(t1) * r
            else:
                y0, rr0 = -math.cos(t0) * r, math.sin(t0) * r
                y1, rr1 = -math.cos(t1) * r, math.sin(t1) * r
            for si in range(segs):
                a0 = (si / segs) * math.tau
                a1 = ((si + 1) / segs) * math.tau
                polys.append(
                    [
                        [math.cos(a0) * rr0, y0, math.sin(a0) * rr0],
                        [math.cos(a1) * rr0, y0, math.sin(a1) * rr0],
                        [math.cos(a1) * rr1, y1, math.sin(a1) * rr1],
                        [math.cos(a0) * rr1, y1, math.sin(a0) * rr1],
                    ]
                )
        void = y_off
        _ = void
    elif kind == "torus":
        # XY-plane torus matching Three.js TorusGeometry & archcode.py compute_primitive_extents 1:1
        r = float(op.get("r", 2.0))
        tb = float(op.get("tube", 0.3))
        segs = 14
        for i in range(segs):
            a0 = (i / segs) * math.tau
            a1 = ((i + 1) / segs) * math.tau
            r_in, r_out = max(0.05, r - tb), r + tb
            polys.append(
                [
                    [math.cos(a0) * r_in, math.sin(a0) * r_in, tb],
                    [math.cos(a1) * r_in, math.sin(a1) * r_in, tb],
                    [math.cos(a1) * r_out, math.sin(a1) * r_out, -tb],
                    [math.cos(a0) * r_out, math.sin(a0) * r_out, -tb],
                ]
            )
    elif kind == "extrude_polygon":
        pts = op.get("points") or [[-1, -1], [1, -1], [1, 1], [-1, 1]]
        h = float(op.get("h", 4.0))
        n = len(pts)
        top = [[p[0], h, p[1]] for p in pts]
        bot = [[p[0], 0.0, p[1]] for p in pts]
        for i in range(n):
            ni = (i + 1) % n
            polys.append([bot[i], bot[ni], top[ni], top[i]])
        polys.append(top)
    elif kind == "loft":
        slices = op.get("slices") or []
        for si in range(len(slices) - 1):
            s0, s1 = slices[si], slices[si + 1]
            p0, p1 = s0["points"], s1["points"]
            n = len(p0)
            for i in range(n):
                ni = (i + 1) % n
                polys.append(
                    [
                        [p0[i][0], s0["y"], p0[i][1]],
                        [p0[ni][0], s0["y"], p0[ni][1]],
                        [p1[ni][0], s1["y"], p1[ni][1]],
                        [p1[i][0], s1["y"], p1[i][1]],
                    ]
                )
        if slices:
            last = slices[-1]
            polys.append([[p[0], last["y"], p[1]] for p in last["points"]])
    elif kind == "tube_path":
        path = op.get("path") or []
        tb = float(op.get("tube", 0.3))
        for i in range(len(path) - 1):
            a, b = path[i], path[i + 1]
            polys.append(
                [
                    [a[0] - tb, a[1], a[2] - tb],
                    [a[0] + tb, a[1], a[2] + tb],
                    [b[0] + tb, b[1], b[2] + tb],
                    [b[0] - tb, b[1], b[2] - tb],
                ]
            )

    out: list[np.ndarray] = []
    sc = np.array(scale, dtype=np.float64)
    shift = np.array([px, py, pz], dtype=np.float64)
    for p in polys:
        arr = np.array(p, dtype=np.float64) * sc
        arr = _rot_xyz(arr, rot) + shift
        out.append(arr)
    return out


def _spec_sections_to_primitives(spec: dict[str, Any]) -> list[dict[str, Any]]:
    """Fallback conversion from declarative BlueprintSpec sections/appendages when `primitives` absent."""
    bw = float(spec.get("baseWidth", 20.0))
    bd = float(spec.get("baseDepth", 20.0))
    cur_y = 0.0
    ops: list[dict[str, Any]] = []
    for sec in spec.get("sections", []):
        w = bw * float(sec.get("widthRatio", 1.0))
        d = bd * float(sec.get("depthRatio", 1.0))
        h = float(sec.get("height", 12.0))
        col = PRESET_COLORS.get(sec.get("materialPrimary", "travertine"), ("#ddd1bc", 0.78, 0.04))[0]
        trim = PRESET_COLORS.get(sec.get("materialTrim", "burnished_bronze"), ("#b8843b", 0.4, 0.6))[0]
        em = sec.get("emissiveColor", "#f5b855")
        ops.append({"kind": "box", "pos": [0, cur_y, 0], "w": w, "h": h, "d": d, "material": {"color": col}})
        ops.append({"kind": "box", "pos": [0, cur_y + h - 0.5, 0], "w": w * 1.04, "h": 0.5, "d": d * 1.04, "material": {"color": trim}})
        ops.append({"kind": "box", "pos": [0, cur_y + h * 0.45, 0], "w": w * 1.01, "h": max(0.5, h * 0.14), "d": d * 1.01, "material": {"color": em, "emissive": em, "emissiveIntensity": 1.4}})
        cur_y += h
    return ops


def _draw_panel(
    img: Image.Image,
    rect: tuple[int, int, int, int],
    faces: list[tuple[np.ndarray, tuple[int, int, int], tuple[int, int, int] | None, float, float]],
    mode: str,
    max_h: float,
    max_r: float,
    label: str,
) -> None:
    x0, y0, x1, y1 = rect
    pw, ph = x1 - x0, y1 - y0
    panel = Image.new("RGB", (pw, ph))
    draw = ImageDraw.Draw(panel)

    # Background sky gradient per panel mood
    if mode == "twilight":
        top_c, bot_c = (20, 16, 28), (74, 42, 34)
    elif mode == "plan":
        top_c, bot_c = (28, 25, 22), (38, 34, 29)
    elif mode == "elevation":
        top_c, bot_c = (32, 38, 48), (58, 52, 46)
    else:
        top_c, bot_c = (48, 86, 134), (222, 184, 136)

    for py_i in range(ph):
        t = py_i / max(1, ph - 1)
        rc = int(top_c[0] + (bot_c[0] - top_c[0]) * t)
        gc = int(top_c[1] + (bot_c[1] - top_c[1]) * t)
        bc = int(top_c[2] + (bot_c[2] - top_c[2]) * t)
        draw.line([(0, py_i), (pw, py_i)], fill=(rc, gc, bc))

    # Orthographic camera basis per view (right, up with up[1] > 0, and fwd pointing TOWARD camera so larger depth = closer to viewer!)
    if mode in ("iso", "twilight"):
        yaw, pitch = math.radians(38.0), math.radians(24.0)
        # Camera sits in (+X, +Y, +Z) looking toward origin: cam_dir points FROM origin TOWARD camera
        cam_dir = np.array([math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)])
        world_up = np.array([0.0, 1.0, 0.0])
        right = np.cross(world_up, cam_dir)
        right = right / max(1e-6, float(np.linalg.norm(right)))
        up = np.cross(cam_dir, right)
        up = up / max(1e-6, float(np.linalg.norm(up)))
        fwd = cam_dir
        center = np.array([0.0, max_h * 0.48, 0.0])
        extent = max(max_h * 0.62, max_r * 1.45, 16.0)
    elif mode == "elevation":
        right = np.array([1.0, 0.0, 0.0])
        up = np.array([0.0, 1.0, 0.0])
        fwd = np.array([0.0, 0.0, 1.0])
        center = np.array([0.0, max_h * 0.50, 0.0])
        extent = max(max_h * 0.58, max_r * 1.35, 16.0)
    else:  # plan (camera directly above at +Y looking down -> higher Y has larger depth and draws on top!)
        right = np.array([1.0, 0.0, 0.0])
        up = np.array([0.0, 0.0, -1.0])
        fwd = np.array([0.0, 1.0, 0.0])
        center = np.array([0.0, 0.0, 0.0])
        extent = max(max_r * 1.35, 14.0)

    scale_px = (min(pw, ph) * 0.42) / max(1.0, extent)
    cx_px, cy_px = pw * 0.5, ph * 0.53

    # Subtle ground shadow ellipse on isometric/twilight hero panels
    if mode in ("iso", "twilight"):
        g_y = cy_px - (0.0 - center[1]) * up[1] * scale_px
        rx_g = max_r * 1.15 * scale_px
        ry_g = max_r * 0.42 * scale_px
        sh_col = (24, 18, 16) if mode == "twilight" else (112, 96, 78)
        draw.ellipse([cx_px - rx_g, g_y - ry_g, cx_px + rx_g, g_y + ry_g], fill=sh_col)

    # Meter-scale elevation grid lines with larger, crisp high-contrast ticks
    tick_font = _load_font(15)
    label_font = _load_font(14)
    if mode == "elevation":
        step_m = 25 if max_h > 90 else (10 if max_h > 35 else 5)
        for m in range(0, int(max_h) + step_m, step_m):
            gy = int(cy_px - (m - center[1]) * scale_px)
            if 44 < gy < ph - 16:
                draw.line([(66, gy), (pw - 14, gy)], fill=(86, 82, 76), width=1)
                draw.rectangle([6, gy - 10, 62, gy + 9], fill=(26, 22, 19))
                draw.text((10, gy - 8), f"{m}m", fill=(242, 224, 184), font=tick_font)

    sun_dir = np.array([0.56, 0.72, 0.41])
    sun_dir = sun_dir / np.linalg.norm(sun_dir)

    # Depth-sort faces (painter's algorithm) and render with directional shading
    projected: list[tuple[float, list[tuple[float, float]], tuple[int, int, int], tuple[int, int, int] | None]] = []
    for verts, rgb, em_rgb, em_int, opacity in faces:
        rel = verts - center
        depth = float(np.mean(rel @ fwd))
        if len(verts) >= 3:
            n = np.cross(verts[1] - verts[0], verts[2] - verts[0])
            nl = float(np.linalg.norm(n))
            n = n / nl if nl > 1e-6 else np.array([0.0, 1.0, 0.0])
        else:
            n = np.array([0.0, 1.0, 0.0])

        ndotl = abs(float(np.dot(n, sun_dir)))
        if mode == "twilight":
            shade = 0.24 + 0.34 * ndotl
            r_f = rgb[0] * shade * 1.05
            g_f = rgb[1] * shade * 0.90
            b_f = rgb[2] * shade * 0.88
            if em_rgb is not None:
                boost = min(2.2, 0.95 + em_int * 0.55)
                r_f = min(255.0, r_f * 0.25 + em_rgb[0] * boost)
                g_f = min(255.0, g_f * 0.25 + em_rgb[1] * boost)
                b_f = min(255.0, b_f * 0.25 + em_rgb[2] * boost)
        else:
            shade = 0.44 + 0.56 * ndotl
            r_f = rgb[0] * shade
            g_f = rgb[1] * shade
            b_f = rgb[2] * shade
            if em_rgb is not None:
                r_f = min(255.0, r_f * 0.45 + em_rgb[0] * 0.82)
                g_f = min(255.0, g_f * 0.45 + em_rgb[1] * 0.82)
                b_f = min(255.0, b_f * 0.45 + em_rgb[2] * 0.82)

        if opacity < 0.95:
            # Blend translucent glass/water softly toward panel sky tone
            sky_blend = 1.0 - opacity
            r_f = r_f * opacity + bot_c[0] * sky_blend
            g_f = g_f * opacity + bot_c[1] * sky_blend
            b_f = b_f * opacity + bot_c[2] * sky_blend

        fill_col = (
            max(0, min(255, int(r_f))),
            max(0, min(255, int(g_f))),
            max(0, min(255, int(b_f))),
        )
        outline_col = (
            max(0, fill_col[0] - 26),
            max(0, fill_col[1] - 24),
            max(0, fill_col[2] - 22),
        ) if em_rgb is None else None

        sx = rel @ right * scale_px + cx_px
        sy = cy_px - (rel @ up * scale_px)
        pts2d = [(float(sx[i]), float(sy[i])) for i in range(len(verts))]
        projected.append((depth, pts2d, fill_col, outline_col))

    # Sort back-to-front along view forward axis
    projected.sort(key=lambda item: item[0])
    for _, pts2d, fill_col, outline_col in projected:
        draw.polygon(pts2d, fill=fill_col, outline=outline_col)

    # Panel title badge & border
    draw.rectangle([0, 0, pw - 1, ph - 1], outline=(105, 86, 66), width=1)
    draw.rectangle([10, 10, 248, 36], fill=(22, 18, 15))
    draw.text((18, 15), label, fill=(244, 220, 168), font=label_font)
    img.paste(panel, (x0, y0))


def render_building_preview(
    spec_or_code: dict[str, Any] | str,
    out_path: str | Path | None = None,
    *,
    title: str | None = None,
    meta_line: str | None = None,
) -> Path | bytes:
    """Render a 1024x1024 4-View Architectural Self-Render PNG Sheet (zero GPU needed)."""
    primitives: list[dict[str, Any]] = []
    display_title = title or "OpenEridu Architectural Blueprint"
    display_meta = meta_line or ""

    if isinstance(spec_or_code, str):
        compiled = compile_archcode(spec_or_code)
        if not compiled.valid:
            raise ValueError(f"ArchCode compile failed: {'; '.join(compiled.errors)}")
        primitives = compiled.primitives
        if not display_meta:
            display_meta = (
                f"Height {compiled.bounds['height']:.1f}m | {len(primitives)} primitives | "
                f"{len(compiled.constituent_models)} kit models"
            )
    elif isinstance(spec_or_code, dict):
        display_title = title or str(spec_or_code.get("name", spec_or_code.get("id", display_title)))
        raw_mod = spec_or_code.get("modularStack")
        if raw_mod is None and any(k in spec_or_code for k in ("style", "base", "floors", "roof", "podium", "tiers", "crown")):
            raw_mod = spec_or_code
        if isinstance(raw_mod, dict):
            norm_stack = normalize_modular_stack(raw_mod)
            primitives = modular_stack_to_primitives(norm_stack)
            if not display_meta:
                metrics = compute_modular_stack_metrics(norm_stack)
                tier = spec_or_code.get("tier", metrics["minRequiredTier"])
                display_meta = (
                    f"Tier {tier} Modular | Style: {norm_stack['style']} | "
                    f"{metrics['floorCount']} floors | {len(primitives)} primitives"
                )
        elif isinstance(spec_or_code.get("primitives"), list) and spec_or_code["primitives"]:
            primitives = spec_or_code["primitives"]
        elif isinstance(spec_or_code.get("archCode"), str) and spec_or_code["archCode"].strip():
            compiled = compile_archcode(spec_or_code["archCode"])
            if not compiled.valid:
                raise ValueError(f"ArchCode compile failed: {'; '.join(compiled.errors)}")
            primitives = compiled.primitives
        else:
            primitives = _spec_sections_to_primitives(spec_or_code)
        if not display_meta:
            tier = spec_or_code.get("tier", "?")
            kits = spec_or_code.get("constituentModels") or []
            display_meta = f"Tier {tier} | {len(primitives)} primitives | Kits: {', '.join(kits[:4]) or 'custom'}"
    else:
        raise TypeError("spec_or_code must be a BlueprintSpec dict or ArchCode string.")

    # Convert primitives into shaded faces & compute exact bounds matching archcode.py 100%!
    exact_bounds = compute_primitives_bounds(primitives)
    faces: list[tuple[np.ndarray, tuple[int, int, int], tuple[int, int, int] | None, float, float]] = []
    max_h = max(10.0, float(exact_bounds["height"]))
    max_r = max(8.0, float(max(exact_bounds["width"], exact_bounds["depth"])) * 0.52)
    for op in primitives:
        mat = op.get("material") or {}
        rgb = _hex_rgb(str(mat.get("color", "#ddd1bc")))
        em_hex = mat.get("emissive")
        em_rgb = _hex_rgb(str(em_hex)) if em_hex else None
        em_int = float(mat.get("emissiveIntensity", 1.2 if em_rgb else 0.0))
        opacity = float(mat.get("opacity", 1.0))
        for poly in _primitive_to_polys(op):
            max_r = max(max_r, float(np.max(np.hypot(poly[:, 0], poly[:, 2]))))
            faces.append((poly, rgb, em_rgb, em_int, opacity))

    # Compose 1024x1024 4-panel sheet with crisp Cyber-Sumer title banner
    title_font = _load_font(17)
    meta_font = _load_font(13)
    sheet = Image.new("RGB", (1024, 1024), (24, 19, 15))
    draw = ImageDraw.Draw(sheet)
    draw.rectangle([0, 0, 1024, 64], fill=(22, 17, 14))
    draw.line([(0, 63), (1024, 63)], fill=(186, 134, 64), width=2)
    draw.text((20, 10), f"OPEN-ERIDU ARCHITECTURAL SHEET  |  {display_title}", fill=(248, 228, 182), font=title_font)
    draw.text((20, 36), f"{display_meta}  |  Max Height: {max_h:.1f}m  |  Footprint Radius: {max_r:.1f}m", fill=(196, 180, 156), font=meta_font)

    _draw_panel(sheet, (0, 64, 512, 544), faces, "iso", max_h, max_r, "1. SUNLIT 3/4 HERO")
    _draw_panel(sheet, (512, 64, 1024, 544), faces, "elevation", max_h, max_r, "2. METER ELEVATION")
    _draw_panel(sheet, (0, 544, 512, 1024), faces, "plan", max_h, max_r, "3. TOP-DOWN PLAN")
    _draw_panel(sheet, (512, 544, 1024, 1024), faces, "twilight", max_h, max_r, "4. KILN TWILIGHT GLOW")

    out_img = sheet.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)

    if out_path is not None:
        dest = Path(out_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        out_img.save(dest, format="PNG", optimize=True)
        return dest

    import io

    buf = io.BytesIO()
    out_img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def preview_building(
    spec_or_code: dict[str, Any] | str,
    out_path: str | Path,
    *,
    title: str | None = None,
) -> dict[str, Any]:
    """Agent-callable helper: compile & self-render a building into a 1024x1024 4-view PNG sheet."""
    dest = render_building_preview(spec_or_code, out_path=out_path, title=title)
    assert isinstance(dest, Path)
    return {
        "ok": True,
        "previewPath": str(dest),
        "bytes": dest.stat().st_size,
        "resolution": [1024, 1024],
    }
