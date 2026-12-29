"""Build 1024x1024 seamless Sumerpunk PBR texture maps (albedo, Sobel normal,
roughness, metalness, and selective emissive) from AI-generated source JPEGs.
"""

from __future__ import annotations

import shutil
from pathlib import Path
import numpy as np
from PIL import Image

OUT_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\viewer\public\sumerpunk")
SIZE = 1024

SOURCES = {
    "clay": Path(
        r"C:\Users\astro\.gemini\antigravity\brain\6fde5162-c130-4517-ae3a-fc616d9427e9\sumerpunk_atlas_clay_1795966511870.jpg"
    ),
    "bronze": Path(
        r"C:\Users\astro\.gemini\antigravity\brain\6fde5162-c130-4517-ae3a-fc616d9427e9\sumerpunk_atlas_bronze_1795966554002.jpg"
    ),
    "obsidian": Path(
        r"C:\Users\astro\.gemini\antigravity\brain\6fde5162-c130-4517-ae3a-fc616d9427e9\sumerpunk_atlas_obsidian_1795966516486.jpg"
    ),
    "terrain": Path(
        r"C:\Users\astro\.gemini\antigravity\brain\6fde5162-c130-4517-ae3a-fc616d9427e9\sumerpunk_terrain_desert_1795966531131.jpg"
    ),
    "keyframe": Path(
        r"C:\Users\astro\.gemini\antigravity\brain\6fde5162-c130-4517-ae3a-fc616d9427e9\sumerpunk_concept_keyframe_v2_1795966540780.jpg"
    ),
}


def load_resized_rgb(path: Path, size: int = SIZE) -> np.ndarray:
    img = Image.open(path).convert("RGB")
    if img.size != (size, size):
        img = img.resize((size, size), Image.Resampling.LANCZOS)
    return np.asarray(img, dtype=np.float32) / 255.0


def make_seamless_x(arr: np.ndarray, overlap: int = 28) -> np.ndarray:
    """Smoothly crossfade left and right edges so horizontal U tiling has zero visible seam."""
    out = arr.copy()
    w = arr.shape[1]
    t = np.linspace(0.0, 1.0, overlap, dtype=np.float32)
    alpha = 0.5 - 0.5 * np.cos(np.pi * t)
    alpha = alpha[None, :, None] if arr.ndim == 3 else alpha[None, :]

    left_edge = arr[:, :overlap]
    right_edge = arr[:, w - overlap :]
    blended = right_edge * (1.0 - alpha) + left_edge * alpha
    # Distribute half across the wrap seam cleanly via circular shift symmetry
    mid = overlap // 2
    out[:, :mid] = blended[:, overlap - mid :]
    out[:, w - (overlap - mid) :] = blended[:, : overlap - mid]
    return out


def make_seamless_xy(arr: np.ndarray, overlap: int = 36) -> np.ndarray:
    out = make_seamless_x(arr, overlap=overlap)
    transposed = np.transpose(out, (1, 0, 2))
    transposed = make_seamless_x(transposed, overlap=overlap)
    return np.transpose(transposed, (1, 0, 2))


def box_blur_x_periodic(field: np.ndarray, radius: int, wrap_y: bool) -> np.ndarray:
    """Fast separable 2D smoothing with periodic X boundary (and optional periodic Y)."""
    acc = field.copy()
    tmp = np.zeros_like(field)
    for _ in range(2):
        tmp.fill(0.0)
        count = 2 * radius + 1
        for dx in range(-radius, radius + 1):
            tmp += np.roll(acc, shift=dx, axis=1)
        acc = tmp / count

        tmp.fill(0.0)
        for dy in range(-radius, radius + 1):
            if wrap_y:
                tmp += np.roll(acc, shift=dy, axis=0)
            else:
                shifted = np.roll(acc, shift=dy, axis=0)
                if dy > 0:
                    shifted[:dy, :] = acc[:1, :]
                elif dy < 0:
                    shifted[dy:, :] = acc[-1:, :]
                tmp += shifted
        acc = tmp / count
    return acc


def compute_sobel_normal(rgb: np.ndarray, strength: float, wrap_y: bool) -> np.ndarray:
    """Derive a seamless tangent-space OpenGL normal map from multi-scale luminance relief."""
    lum = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    # Combine crisp fine relief with medium structural bevels
    smooth_med = box_blur_x_periodic(lum, radius=2, wrap_y=wrap_y)
    height = 0.62 * lum + 0.38 * smooth_med

    def shift(a: np.ndarray, dy: int, dx: int) -> np.ndarray:
        out = np.roll(a, shift=dx, axis=1)
        if wrap_y:
            return np.roll(out, shift=dy, axis=0)
        res = np.roll(out, shift=dy, axis=0)
        if dy > 0:
            res[:dy, :] = out[:1, :]
        elif dy < 0:
            res[dy:, :] = out[-1:, :]
        return res

    tl = shift(height, 1, 1)
    tc = shift(height, 1, 0)
    tr = shift(height, 1, -1)
    ml = shift(height, 0, 1)
    mr = shift(height, 0, -1)
    bl = shift(height, -1, 1)
    bc = shift(height, -1, 0)
    br = shift(height, -1, -1)

    gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl)
    gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr)

    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)

    normal = np.stack(
        [
            (nx * inv_len) * 0.5 + 0.5,
            (ny * inv_len) * 0.5 + 0.5,
            (nz * inv_len) * 0.5 + 0.5,
        ],
        axis=-1,
    )
    return np.clip(normal, 0.0, 1.0)


def save_png(arr: np.ndarray, path: Path) -> None:
    u8 = np.clip(np.round(arr * 255.0), 0, 255).astype(np.uint8)
    if u8.ndim == 2:
        Image.fromarray(u8, mode="L").save(path, format="PNG", optimize=True)
    else:
        Image.fromarray(u8, mode="RGB").save(path, format="PNG", optimize=True)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0 + 1e-8), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def process_clay(rgb: np.ndarray) -> None:
    albedo = make_seamless_x(rgb, overlap=24)
    normal = compute_sobel_normal(albedo, strength=2.6, wrap_y=False)
    lum = 0.2126 * albedo[..., 0] + 0.7152 * albedo[..., 1] + 0.0722 * albedo[..., 2]
    # Sun-baked clay & stone stay matte; dark recessed mortar is roughest
    roughness = np.clip(0.97 - lum * 0.22, 0.72, 0.99)
    # Terracotta roof tiles (band 2) get slightly smoother sheen
    roughness[512:640, :] = np.clip(roughness[512:640, :] - 0.08, 0.64, 0.95)

    save_png(albedo, OUT_DIR / "atlas_clay_albedo.png")
    save_png(normal, OUT_DIR / "atlas_clay_normal.png")
    save_png(roughness, OUT_DIR / "atlas_clay_roughness.png")


def process_bronze(rgb: np.ndarray) -> None:
    albedo = make_seamless_x(rgb, overlap=24)
    normal = compute_sobel_normal(albedo, strength=2.8, wrap_y=False)

    r, g, b = albedo[..., 0], albedo[..., 1], albedo[..., 2]
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    warmth = (r + g * 0.5) - b * 1.5
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    sat = (max_c - min_c) / (max_c + 1e-5)

    # Default stone/ceramic baseline
    metalness = np.full((SIZE, SIZE), 0.05, dtype=np.float32)
    roughness = np.clip(0.86 - lum * 0.16, 0.56, 0.95)
    emissive = np.zeros_like(albedo)

    # Band 0 (0..256): Glazed lapis brick (glossy dielectric) + gold chevron trim (metallic)
    gold_chevron = smoothstep(0.18, 0.36, warmth) * smoothstep(0.32, 0.55, lum)
    lapis_glaze = smoothstep(0.06, 0.20, b - r)
    metalness[0:256] = np.clip(0.06 + gold_chevron[0:256] * 0.88, 0.04, 0.96)
    roughness[0:256] = np.clip(
        0.52 - lapis_glaze[0:256] * 0.18 - gold_chevron[0:256] * 0.22, 0.22, 0.78
    )

    # Band 1 (256..512): Cream colonnades + bronze arches + glowing amber lancet windows
    bronze_trim = smoothstep(0.12, 0.28, warmth) * smoothstep(0.15, 0.45, sat) * (1.0 - smoothstep(0.55, 0.75, lum))
    metalness[256:512] = np.clip(0.06 + bronze_trim[256:512] * 0.82, 0.04, 0.92)
    roughness[256:512] = np.clip(0.82 - bronze_trim[256:512] * 0.36 - lum[256:512] * 0.1, 0.32, 0.92)

    # Lancet windows strictly inside y: 315..475 where bright saturated warm amber glows
    win_mask = np.zeros((SIZE, SIZE), dtype=np.float32)
    win_mask[315:475, :] = (
        smoothstep(0.52, 0.76, r[315:475])
        * smoothstep(0.20, 0.42, r[315:475] - b[315:475])
        * smoothstep(0.35, 0.62, sat[315:475])
    )
    emissive[..., 0] = np.clip(albedo[..., 0] * win_mask * 1.45, 0.0, 1.0)
    emissive[..., 1] = np.clip(albedo[..., 1] * win_mask * 1.15, 0.0, 1.0)
    emissive[..., 2] = np.clip(albedo[..., 2] * win_mask * 0.55, 0.0, 1.0)

    # Band 2 (512..768): Hammered bronze panels + turquoise glaze strip
    turq = smoothstep(0.06, 0.18, g - r) * smoothstep(0.04, 0.16, b - r)
    bronze_panel = (1.0 - turq) * smoothstep(0.16, 0.42, lum)
    metalness[512:768] = np.clip(0.88 * bronze_panel[512:768] + 0.12 * turq[512:768], 0.08, 0.95)
    roughness[512:768] = np.clip(
        0.52 - bronze_panel[512:768] * 0.16 - turq[512:768] * 0.24, 0.24, 0.78
    )

    # Band 3 (768..1024): Limestone ashlar + recessed brass grid
    brass_grid = smoothstep(0.20, 0.36, warmth) * (1.0 - smoothstep(0.60, 0.78, lum))
    metalness[768:1024] = np.clip(0.05 + brass_grid[768:1024] * 0.86, 0.04, 0.94)
    roughness[768:1024] = np.clip(0.84 - brass_grid[768:1024] * 0.42, 0.28, 0.92)

    save_png(albedo, OUT_DIR / "atlas_bronze_albedo.png")
    save_png(normal, OUT_DIR / "atlas_bronze_normal.png")
    save_png(roughness, OUT_DIR / "atlas_bronze_roughness.png")
    save_png(metalness, OUT_DIR / "atlas_bronze_metalness.png")
    save_png(emissive, OUT_DIR / "atlas_bronze_emissive.png")


def process_obsidian(rgb: np.ndarray) -> None:
    albedo = make_seamless_x(rgb, overlap=24)
    normal = compute_sobel_normal(albedo, strength=2.9, wrap_y=False)

    r, g, b = albedo[..., 0], albedo[..., 1], albedo[..., 2]
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    warmth = r - b
    cyan_ness = np.minimum(g, b) - r
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    sat = (max_c - min_c) / (max_c + 1e-5)

    # Obsidian basalt base: dielectric dark stone (0.08) vs brushed gold ribs/veins (0.94)
    gold_metal = smoothstep(0.14, 0.32, warmth) * smoothstep(0.25, 0.55, lum)
    metalness = np.clip(0.08 + gold_metal * 0.88, 0.05, 0.96)
    roughness = np.clip(0.60 - gold_metal * 0.32 - lum * 0.10, 0.20, 0.82)

    # Band 2 (512..768): Gunmetal armor plates get moderate metallic sheen
    metalness[512:768] = np.clip(0.46 + gold_metal[512:768] * 0.48, 0.30, 0.96)
    roughness[512:768] = np.clip(0.54 - gold_metal[512:768] * 0.28, 0.22, 0.72)

    # Selective emissive mask: ONLY glowing gold veins/skylights & cyan photonic conduit
    emissive = np.zeros_like(albedo)

    # Band 0 (0..256): Hot gold circuit veins (capture thin luminous lines cleanly, leave matte gold bars dark)
    vein_mask = (
        smoothstep(0.58, 0.78, r[0:256])
        * smoothstep(0.18, 0.32, warmth[0:256])
        * smoothstep(0.24, 0.40, sat[0:256])
    )
    emissive[0:256, :, 0] = np.clip(albedo[0:256, :, 0] * vein_mask * 1.45, 0.0, 1.0)
    emissive[0:256, :, 1] = np.clip(albedo[0:256, :, 1] * vein_mask * 1.15, 0.0, 1.0)
    emissive[0:256, :, 2] = np.clip(albedo[0:256, :, 2] * vein_mask * 0.45, 0.0, 1.0)

    # Band 1 (256..512): Glowing amber skylights in upper section (y: 256..350)
    sky_mask = (
        smoothstep(0.65, 0.88, r[256:350])
        * smoothstep(0.44, 0.70, g[256:350])
        * smoothstep(0.22, 0.45, warmth[256:350])
    )
    emissive[256:350, :, 0] = np.clip(albedo[256:350, :, 0] * sky_mask * 1.3, 0.0, 1.0)
    emissive[256:350, :, 1] = np.clip(albedo[256:350, :, 1] * sky_mask * 1.05, 0.0, 1.0)
    emissive[256:350, :, 2] = np.clip(albedo[256:350, :, 2] * sky_mask * 0.50, 0.0, 1.0)

    # Band 3 (768..1024): Cyan photonic rail + top/bottom gold energy strips
    cyan_rail = smoothstep(0.16, 0.38, cyan_ness[768:1024]) * smoothstep(0.42, 0.68, b[768:1024])
    gold_rail = (
        smoothstep(0.58, 0.78, r[768:1024])
        * smoothstep(0.18, 0.34, warmth[768:1024])
        * smoothstep(0.24, 0.42, sat[768:1024])
    )
    emissive[768:1024, :, 0] = (
        albedo[768:1024, :, 0] * gold_rail * 1.1 + albedo[768:1024, :, 0] * cyan_rail * 0.65
    )
    emissive[768:1024, :, 1] = (
        albedo[768:1024, :, 1] * gold_rail * 0.95 + albedo[768:1024, :, 1] * cyan_rail * 1.25
    )
    emissive[768:1024, :, 2] = (
        albedo[768:1024, :, 2] * gold_rail * 0.50 + albedo[768:1024, :, 2] * cyan_rail * 1.35
    )

    save_png(albedo, OUT_DIR / "atlas_obsidian_albedo.png")
    save_png(normal, OUT_DIR / "atlas_obsidian_normal.png")
    save_png(roughness, OUT_DIR / "atlas_obsidian_roughness.png")
    save_png(metalness, OUT_DIR / "atlas_obsidian_metalness.png")
    save_png(np.clip(emissive, 0.0, 1.0), OUT_DIR / "atlas_obsidian_emissive.png")


def process_terrain(rgb: np.ndarray) -> None:
    albedo = make_seamless_xy(rgb, overlap=40)
    normal = compute_sobel_normal(albedo, strength=2.2, wrap_y=True)
    lum = 0.2126 * albedo[..., 0] + 0.7152 * albedo[..., 1] + 0.0722 * albedo[..., 2]
    roughness = np.clip(0.96 - lum * 0.12, 0.80, 0.99)

    save_png(albedo, OUT_DIR / "terrain_desert_albedo.png")
    save_png(normal, OUT_DIR / "terrain_desert_normal.png")
    save_png(roughness, OUT_DIR / "terrain_desert_roughness.png")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    process_clay(load_resized_rgb(SOURCES["clay"]))
    process_bronze(load_resized_rgb(SOURCES["bronze"]))
    process_obsidian(load_resized_rgb(SOURCES["obsidian"]))
    process_terrain(load_resized_rgb(SOURCES["terrain"]))

    # Save concept keyframe cleanly as PNG reference
    keyframe_img = Image.open(SOURCES["keyframe"]).convert("RGB")
    keyframe_img.save(OUT_DIR / "concept_keyframe.png", format="PNG", optimize=True)

    written = sorted(p.name for p in OUT_DIR.glob("*.png"))
    print(f"Generated {len(written)} PNGs in {OUT_DIR}:")
    for name in written:
        print(f"  - {name}")


if __name__ == "__main__":
    main()
