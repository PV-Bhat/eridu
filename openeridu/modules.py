"""OpenEridu Modular Cyber-Sumer Architecture (`modular_v1`) — 30 socket-snapped modules, 8 palettes, strict score-height curve."""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import math
from pathlib import Path
from typing import Any

from .archcode import compute_primitives_bounds

MODULAR_SCHEMA_VERSION = "modular_v1"
MAX_STACK_FLOORS: int = 45

_CATALOG_PATH = Path(__file__).resolve().with_name("modular_catalog.json")
MODULAR_CATALOG: dict[str, Any] = json.loads(_CATALOG_PATH.read_text(encoding="utf-8"))

HEIGHT_CURVE: dict[str, Any] = dict(MODULAR_CATALOG["heightCurve"])
MODULAR_PALETTES: list[dict[str, Any]] = list(MODULAR_CATALOG["palettes"])
MODULAR_MODULES: list[dict[str, Any]] = list(MODULAR_CATALOG["modules"])

PALETTES_BY_ID: dict[str, dict[str, Any]] = {p["id"]: p for p in MODULAR_PALETTES}
MODULES_BY_ID: dict[str, dict[str, Any]] = {m["id"]: m for m in MODULAR_MODULES}
MODULES_BY_SLOT: dict[str, list[dict[str, Any]]] = {
    slot: [m for m in MODULAR_MODULES if m["slot"] == slot]
    for slot in ("podium", "body", "setback", "crown", "wings")
}

MODULAR_TIER_COMPUTE_COSTS: dict[int, int] = {
    1: 0,
    2: 0,
    3: 0,
    4: 35,
    5: 75,
    6: 140,
}

MODULAR_TIER_HEIGHT_BOUNDS: dict[int, tuple[float, float]] = {
    1: (4.0, 14.0),
    2: (10.0, 24.0),
    3: (12.0, 38.0),
    4: (18.0, 68.0),
    5: (28.0, 135.0),
    6: (38.0, 260.0),
}


@dataclass(frozen=True)
class ModularValidationResult:
    valid: bool
    errors: list[str]
    normalized_stack: dict[str, Any]
    canonical_hash: str
    metrics: dict[str, Any]
    craft_score: int
    daylight_score: int
    throughput_multiplier: float
    total_height_meters: float
    compute_cost: int
    structural_notes: list[str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "valid": self.valid,
            "errors": list(self.errors),
            "modularStack": dict(self.normalized_stack),
            "canonicalModularHash": self.canonical_hash,
            "metrics": dict(self.metrics),
            "craftScore": self.craft_score,
            "daylightScore": self.daylight_score,
            "throughputMultiplier": self.throughput_multiplier,
            "totalHeightMeters": self.total_height_meters,
            "computeCost": self.compute_cost,
            "structuralNotes": list(self.structural_notes),
        }


def max_height_for_score(score: float) -> float:
    """Strict logarithmic score-to-height ceiling (meters) from `modular_catalog.json` `heightCurve`.

    Milestones:
      <=10k -> 14.0m | 100k -> 29.5m | 500k -> 45.7m | 933k -> 53.1m | 1M -> 54.0m
      10M -> 87.5m | 100M -> 130.0m | 1B -> 181.5m | 5B -> 222.8m | 20B+ -> 260.0m (cap reached at ~18.7B)
    """
    min_score = float(HEIGHT_CURVE.get("minScore", 10_000.0))
    base_m = float(HEIGHT_CURVE.get("baseMeters", 14.0))
    lin_c = float(HEIGHT_CURVE.get("linearCoeff", 11.0))
    quad_c = float(HEIGHT_CURVE.get("quadCoeff", 4.5))
    max_m = float(HEIGHT_CURVE.get("maxMeters", 260.0))
    s = float(score)
    if not math.isfinite(s) or s <= min_score:
        return round(base_m, 1)
    x = math.log10(max(min_score, s)) - math.log10(min_score)
    return round(min(max_m, base_m + lin_c * x + quad_c * (x ** 2)), 1)


def normalize_modular_stack(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize a 5-key combination spec (accepting legacy aliases) into canonical `{style, base, floors, roof, accent}`."""
    if not isinstance(raw, dict):
        return {"style": "", "base": "", "floors": [], "roof": "", "accent": "none"}

    style = raw.get("style")
    if not isinstance(style, str) or not style.strip():
        style = raw.get("palette") or raw.get("paletteId") or ""

    base = raw.get("base")
    if not isinstance(base, str) or not base.strip():
        base = raw.get("podium") or ""

    floors_raw = raw.get("floors")
    if floors_raw is None:
        floors_raw = raw.get("tiers")
    floors = [str(f).strip() for f in floors_raw] if isinstance(floors_raw, list) else []

    roof = raw.get("roof")
    if not isinstance(roof, str) or not roof.strip():
        roof = raw.get("crown") or ""

    accent = raw.get("accent")
    if not isinstance(accent, str) or not accent.strip():
        accent = raw.get("wings") or "none"

    return {
        "style": str(style).strip(),
        "base": str(base).strip(),
        "floors": floors,
        "roof": str(roof).strip(),
        "accent": str(accent).strip() or "none",
    }


def canonical_modular_spec_hash(stack: dict[str, Any]) -> str:
    """Bit-for-bit Python/TS canonical SHA-256 hex digest of the normalized 5-key combination JSON."""
    norm = normalize_modular_stack(stack)
    payload = json.dumps(norm, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def compute_modular_stack_metrics(stack: dict[str, Any]) -> dict[str, Any]:
    """Compute deterministic height, footprint, taper, tier, and compute metrics for a 5-key modular stack."""
    norm = normalize_modular_stack(stack)
    base_mod = MODULES_BY_ID.get(norm["base"])
    roof_mod = MODULES_BY_ID.get(norm["roof"])
    accent_mod = MODULES_BY_ID.get(norm["accent"]) or MODULES_BY_ID["none"]
    floor_mods = [MODULES_BY_ID[fid] for fid in norm["floors"] if fid in MODULES_BY_ID]

    base_h = float(base_mod["heightMeters"]) if base_mod else 0.0
    floors_h = sum(float(m["heightMeters"]) for m in floor_mods)
    roof_h = float(roof_mod["heightMeters"]) if roof_mod else 0.0
    total_h = round(base_h + floors_h + roof_h, 1)

    base_w_raw = float(base_mod["baseWidthMeters"]) if base_mod else 0.0
    accent_w_raw = float(accent_mod["baseWidthMeters"]) if accent_mod else 0.0
    base_w = round(max(base_w_raw, accent_w_raw), 1)

    cur_w = float(base_mod["topSocketMeters"]) if base_mod else 10.6
    for fm in floor_mods:
        cur_w = max(3.6, cur_w * float(fm["taperFactor"]))
    top_w = round(cur_w, 1)

    compute_cost = int(
        (int(base_mod["computeWeight"]) if base_mod else 0)
        + sum(int(m["computeWeight"]) for m in floor_mods)
        + (int(roof_mod["computeWeight"]) if roof_mod else 0)
        + (int(accent_mod["computeWeight"]) if accent_mod else 0)
    )

    tiers = [int(m["minTier"]) for m in ([base_mod, roof_mod, accent_mod] + floor_mods) if m is not None]
    min_req_tier = max(tiers) if tiers else 3
    setback_count = sum(1 for m in floor_mods if m["slot"] == "setback")
    unique_ids = {norm["base"], norm["roof"], *norm["floors"]}
    if norm["accent"] and norm["accent"] != "none":
        unique_ids.add(norm["accent"])

    return {
        "totalHeightMeters": total_h,
        "baseWidthMeters": base_w,
        "topWidthMeters": top_w,
        "computeCost": compute_cost,
        "minRequiredTier": min_req_tier,
        "floorCount": len(norm["floors"]),
        "setbackCount": setback_count,
        "uniqueModules": len(unique_ids),
        "canonicalHash": canonical_modular_spec_hash(norm),
    }


def validate_modular_stack(
    stack: dict[str, Any],
    *,
    tier: int | None = None,
    city_score: float | None = None,
) -> ModularValidationResult:
    """Deterministically validate a 5-key modular building combination and compute calibrated Craft & Daylight scores."""
    errors: list[str] = []
    notes: list[str] = []
    norm = normalize_modular_stack(stack)
    c_hash = canonical_modular_spec_hash(norm)

    if norm["style"] not in PALETTES_BY_ID:
        errors.append(f"Unknown style palette '{norm['style']}'.")

    base_mod = MODULES_BY_ID.get(norm["base"])
    if base_mod is None or base_mod["slot"] != "podium":
        errors.append(f"Invalid base podium module '{norm['base']}'.")

    if not norm["floors"]:
        errors.append("Field 'floors' must contain at least 1 body or setback module.")
    elif len(norm["floors"]) > MAX_STACK_FLOORS:
        errors.append(f"Field 'floors' exceeds maximum stack depth of {MAX_STACK_FLOORS} (got {len(norm['floors'])}).")

    floor_mods: list[dict[str, Any]] = []
    for idx, fid in enumerate(norm["floors"]):
        fm = MODULES_BY_ID.get(fid)
        if fm is None or fm["slot"] not in ("body", "setback"):
            errors.append(f"floors[{idx}] '{fid}' is not a valid body or setback module.")
        else:
            floor_mods.append(fm)

    roof_mod = MODULES_BY_ID.get(norm["roof"])
    if roof_mod is None or roof_mod["slot"] != "crown":
        errors.append(f"Invalid roof crown module '{norm['roof']}'.")

    accent_mod = MODULES_BY_ID.get(norm["accent"])
    if accent_mod is None or accent_mod["slot"] != "wings":
        errors.append(f"Invalid accent wings module '{norm['accent']}'.")

    metrics = compute_modular_stack_metrics(norm)
    total_h = float(metrics["totalHeightMeters"])
    min_req_tier = int(metrics["minRequiredTier"])

    eff_tier = int(tier) if tier is not None else max(3, min(6, min_req_tier))
    if tier is not None:
        if eff_tier not in MODULAR_TIER_HEIGHT_BOUNDS:
            errors.append(f"Tier {eff_tier} outside allowed modular range [3..6].")
        else:
            if min_req_tier > eff_tier:
                errors.append(
                    f"Combination requires Tier {min_req_tier} modules, exceeding declared Tier {eff_tier}."
                )
            lo_h, hi_h = MODULAR_TIER_HEIGHT_BOUNDS[eff_tier]
            if total_h < lo_h - 0.05 or total_h > hi_h + 0.05:
                errors.append(
                    f"Tier {eff_tier} modular height {total_h:.1f}m outside allowed range [{lo_h:.0f}m, {hi_h:.0f}m]."
                )

    if city_score is not None:
        cap_h = max_height_for_score(city_score)
        if total_h > cap_h + 0.05:
            errors.append(
                f"Height {total_h:.1f}m exceeds score-gated ceiling {cap_h:.1f}m for city score {int(city_score):,}."
            )
        else:
            notes.append(f"Score-gated height {total_h:.1f}m <= {cap_h:.1f}m cap (score {int(city_score):,}).")

    # Anti-monotony guard on tall Tier 5+ combinations (encourage distinct architectural articulation)
    if eff_tier >= 5 and len(floor_mods) >= 4 and len(set(norm["floors"])) < 2:
        errors.append("Tier 5+ combination must combine at least 2 distinct floor/setback modules.")

    # Calibrated, discriminating Craft (64..96) & Daylight (58..93) scores — NEVER pinned at 100/100!
    unique_mods = int(metrics["uniqueModules"])
    setbacks = int(metrics["setbackCount"])
    floor_cnt = len(floor_mods)
    all_tags = set()
    for m in ([base_mod, roof_mod, accent_mod] + floor_mods):
        if m:
            all_tags.update(m.get("tags") or [])

    has_accent = norm["accent"] != "none"
    has_garden_or_water = bool(all_tags & {"garden", "water", "palms", "aqueduct", "fountain"})
    has_monumental_crown = norm["roof"] in ("ribbed_lapis_dome", "gilded_armillary_observatory", "bronze_stepped_spire", "hanging_oasis_crown")
    diversity_ratio = len(set(norm["floors"])) / max(1, floor_cnt)

    craft_raw = (
        46.0
        + min(20.0, unique_mods * 2.65)
        + min(10.0, setbacks * 4.2)
        + (6.5 if has_accent else 0.0)
        + (5.0 if has_monumental_crown else 2.0)
        + min(6.0, diversity_ratio * 6.0)
        + (3.0 if has_garden_or_water else 0.0)
    )
    craft_score = int(max(50, min(96, round(craft_raw))))

    daylight_raw = (
        48.0
        + min(16.0, setbacks * 6.5)
        + (9.0 if has_garden_or_water else 0.0)
        + (7.0 if "colonnade" in all_tags or "arcade" in all_tags or "loggia" in all_tags else 2.0)
        + (6.0 if "observatory" in all_tags or "clerestory" in all_tags or "windows" in all_tags else 2.0)
        + min(7.0, diversity_ratio * 7.0)
    )
    daylight_score = int(max(45, min(93, round(daylight_raw))))

    base_mult = {1: 1.0, 2: 1.15, 3: 1.32, 4: 1.55, 5: 2.15, 6: 3.15}.get(eff_tier, 1.32)
    craft_gain = {1: 0.05, 2: 0.12, 3: 0.22, 4: 0.35, 5: 0.65, 6: 1.10}.get(eff_tier, 0.22)
    throughput_mult = round(base_mult + craft_gain * (craft_score / 100.0), 3)

    notes.append(
        f"Modular stack: {norm['base']} + {floor_cnt} floors ({setbacks} setbacks) + {norm['roof']}"
        + (f" + {norm['accent']}" if has_accent else "")
        + f" = {total_h:.1f}m."
    )
    notes.append(
        f"Palette '{norm['style']}' | Base {metrics['baseWidthMeters']:.1f}m -> Top {metrics['topWidthMeters']:.1f}m | {unique_mods} unique modules."
    )

    return ModularValidationResult(
        valid=len(errors) == 0,
        errors=errors,
        normalized_stack=norm,
        canonical_hash=c_hash,
        metrics=metrics,
        craft_score=craft_score,
        daylight_score=daylight_score,
        throughput_multiplier=throughput_mult,
        total_height_meters=total_h,
        compute_cost=MODULAR_TIER_COMPUTE_COSTS.get(eff_tier, 35),
        structural_notes=notes,
    )


def _m(color: str, *, roughness: float = 0.78, metalness: float = 0.06, texture: str = "ashlar_stone", emissive: str | None = None, opacity: float = 1.0) -> dict[str, Any]:
    mat: dict[str, Any] = {
        "color": color,
        "roughness": roughness,
        "metalness": metalness,
        "texture": texture,
    }
    if emissive:
        mat["emissive"] = emissive
        mat["emissiveIntensity"] = 1.45
    if opacity < 0.999:
        mat["opacity"] = opacity
    return mat


def _box(x: float, y: float, z: float, w: float, h: float, d: float, mat: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": "box",
        "pos": [round(x, 3), round(y, 3), round(z, 3)],
        "w": round(w, 3),
        "h": round(h, 3),
        "d": round(d, 3),
        "material": mat,
    }


def _prism(x: float, y: float, z: float, r_bot: float, r_top: float, h: float, sides: int, mat: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": "prism",
        "pos": [round(x, 3), round(y, 3), round(z, 3)],
        "rBot": round(r_bot, 3),
        "rTop": round(r_top, 3),
        "h": round(h, 3),
        "sides": sides,
        "material": mat,
    }


def _cone(x: float, y: float, z: float, r: float, h: float, sides: int, mat: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": "cone",
        "pos": [round(x, 3), round(y, 3), round(z, 3)],
        "rBot": round(r, 3),
        "h": round(h, 3),
        "sides": sides,
        "material": mat,
    }


def _dome(x: float, y: float, z: float, r: float, h: float, mat: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": "dome",
        "pos": [round(x, 3), round(y, 3), round(z, 3)],
        "r": round(r, 3),
        "h": round(h, 3),
        "material": mat,
    }


def _torus(x: float, y: float, z: float, r: float, tube: float, rot: list[float], mat: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": "torus",
        "pos": [round(x, 3), round(y, 3), round(z, 3)],
        "r": round(r, 3),
        "tube": round(tube, 3),
        "rot": [round(v, 4) for v in rot],
        "material": mat,
    }


def modular_stack_to_primitives(stack: dict[str, Any]) -> list[dict[str, Any]]:
    """Generate grounded, exact-height architectural primitives for every module in a 5-key combination.

    Guarantees `compute_primitives_bounds(primitives)['height']` matches `totalHeightMeters` within 0.05m!
    """
    norm = normalize_modular_stack(stack)
    pal = PALETTES_BY_ID.get(norm["style"], MODULAR_PALETTES[0])
    base_mod = MODULES_BY_ID.get(norm["base"], MODULES_BY_SLOT["podium"][0])
    roof_mod = MODULES_BY_ID.get(norm["roof"], MODULES_BY_SLOT["crown"][0])
    accent_mod = MODULES_BY_ID.get(norm["accent"], MODULES_BY_ID["none"])
    floor_mods = [MODULES_BY_ID[fid] for fid in norm["floors"] if fid in MODULES_BY_ID]

    wall_m = _m(pal["wall"], roughness=0.80, metalness=0.04, texture="ashlar_stone")
    stone_m = _m(pal["stone"], roughness=0.84, metalness=0.05, texture="ashlar_stone")
    roof_m = _m(pal["roof"], roughness=0.72, metalness=0.06, texture="terracotta_brick")
    glazed_m = _m(pal["glazed"], roughness=0.26, metalness=0.18, texture="glazed_tile")
    metal_m = _m(pal["metal"], roughness=0.30, metalness=0.72, texture="fluted_bronze")
    timber_m = _m(pal["timber"], roughness=0.82, metalness=0.04, texture="cedar_timber")
    glass_m = _m(pal["glass"], roughness=0.16, metalness=0.12, texture="mullioned_glass", opacity=0.76)
    foliage_m = _m(pal["foliage"], roughness=0.86, metalness=0.02, texture="plaster_relief")
    water_m = _m(pal["water"], roughness=0.18, metalness=0.10, texture="glazed_tile", opacity=0.86)
    em_m = _m(pal["emissive"], roughness=0.25, metalness=0.10, texture="mullioned_glass", emissive=pal["emissive"])

    ops: list[dict[str, Any]] = []

    # 1. PODIUM BASE [0 .. base_h]
    base_h = float(base_mod["heightMeters"])
    bw = float(base_mod["baseWidthMeters"])
    top_sock = float(base_mod["topSocketMeters"])
    bid = base_mod["id"]

    # Grounded plinth slab + main podium massing + top cornice
    ops.append(_box(0, 0, 0, bw, base_h * 0.22, bw, stone_m))
    ops.append(_box(0, base_h * 0.22, 0, top_sock + 1.2, base_h * 0.66, top_sock + 1.2, wall_m))
    ops.append(_box(0, base_h * 0.88, 0, top_sock + 1.6, base_h * 0.12, top_sock + 1.6, stone_m))

    if bid == "grand_stair_plinth":
        # Axial grand staircases on +Z and -Z + glowing bronze portal + corner lanterns
        for sz in (1, -1):
            for st in range(3):
                ops.append(_box(0, st * (base_h * 0.16), sz * (bw * 0.44 - st * 0.55), 4.6 - st * 0.5, base_h * 0.16, 1.3, stone_m))
            ops.append(_box(0, base_h * 0.24, sz * (top_sock * 0.5 + 0.62), 2.8, base_h * 0.56, 0.35, metal_m))
            ops.append(_box(0, base_h * 0.30, sz * (top_sock * 0.5 + 0.72), 2.0, base_h * 0.42, 0.22, em_m))
        for sx in (-1, 1):
            for sz in (-1, 1):
                ops.append(_box(sx * (bw * 0.43), base_h * 0.22, sz * (bw * 0.43), 0.75, base_h * 0.45, 0.75, metal_m))
                ops.append(_box(sx * (bw * 0.43), base_h * 0.67, sz * (bw * 0.43), 0.55, base_h * 0.18, 0.55, em_m))
    elif bid == "bazaar_arcade_base":
        # Vaulted colonnade piers + overhanging cedar/terracotta market awnings + warm shop bays
        for sx in (-1, 1):
            ops.append(_box(sx * (top_sock * 0.5 + 0.9), base_h * 0.54, 0, 1.4, base_h * 0.18, top_sock + 1.0, roof_m))
        for sz in (-1, 1):
            ops.append(_box(0, base_h * 0.54, sz * (top_sock * 0.5 + 0.9), top_sock + 1.0, base_h * 0.18, 1.4, roof_m))
            for bx in (-3.6, 0.0, 3.6):
                ops.append(_box(bx, base_h * 0.22, sz * (top_sock * 0.5 + 0.62), 2.1, base_h * 0.34, 0.26, em_m))
    elif bid == "fortified_bastion_base":
        # Battered fortress base + 4 thick chamfered corner bastions + gatehouse
        ops.append(_prism(0, 0, 0, bw * 0.54, top_sock * 0.58, base_h * 0.88, 8, stone_m))
        for sx in (-1, 1):
            for sz in (-1, 1):
                ops.append(_box(sx * (bw * 0.42), 0, sz * (bw * 0.42), 2.2, base_h * 0.96, 2.2, stone_m))
        ops.append(_box(0, base_h * 0.22, bw * 0.46, 3.2, base_h * 0.54, 0.5, metal_m))
        ops.append(_box(0, base_h * 0.32, bw * 0.48, 1.8, base_h * 0.32, 0.3, em_m))
    elif bid == "courtyard_cloister_base":
        # Turquoise reflecting basins + cypress planters + colonnade piers
        for sx in (-1, 1):
            ops.append(_box(sx * (bw * 0.40), base_h * 0.22, 0, 1.6, base_h * 0.12, bw * 0.70, water_m))
        for sz in (-1, 1):
            ops.append(_box(0, base_h * 0.22, sz * (bw * 0.40), bw * 0.70, base_h * 0.12, 1.6, water_m))
        for sx in (-1, 1):
            for sz in (-1, 1):
                ops.append(_cone(sx * (bw * 0.42), base_h * 0.28, sz * (bw * 0.42), 0.75, base_h * 0.62, 6, foliage_m))
    elif bid == "kiln_foundry_plinth":
        # Glowing hearth furnace grates + riveted copper flues
        ops.append(_box(0, base_h * 0.22, 0, top_sock + 1.4, base_h * 0.66, top_sock + 1.4, stone_m))
        for sz in (-1, 1):
            for bx in (-3.2, 0.0, 3.2):
                ops.append(_box(bx, base_h * 0.28, sz * (top_sock * 0.5 + 0.72), 1.8, base_h * 0.34, 0.28, em_m))
        for sx in (-1, 1):
            ops.append(_prism(sx * (bw * 0.42), base_h * 0.22, 0, 0.55, 0.45, base_h * 0.76, 8, metal_m))
    else:  # canal_colonnade_base
        # Glazed Ishtar lapis dado frieze + columned portico ring
        ops.append(_box(0, base_h * 0.68, 0, top_sock + 1.5, base_h * 0.20, top_sock + 1.5, glazed_m))
        for i in range(12):
            ang = (i / 12.0) * math.tau
            r_col = bw * 0.44
            ops.append(_prism(math.cos(ang) * r_col, base_h * 0.22, math.sin(ang) * r_col, 0.42, 0.38, base_h * 0.68, 8, wall_m))
        ops.append(_box(0, base_h * 0.24, top_sock * 0.5 + 0.65, 3.2, base_h * 0.48, 0.3, em_m))

    cur_y = base_h
    cur_w = top_sock

    # 2. STACKED BODY & SETBACK FLOORS [base_h .. base_h + sum(floors_h)]
    for fm in floor_mods:
        fh = float(fm["heightMeters"])
        fid = fm["id"]
        next_w = max(3.6, cur_w * float(fm["taperFactor"]))
        mid_w = (cur_w + next_w) * 0.5

        if fm["slot"] == "setback":
            # Setback collar transitioning cleanly from cur_w -> next_w
            if fid == "stepped_ziggurat_collar":
                for st in range(3):
                    t0 = st / 3.0
                    sw = cur_w - (cur_w - next_w) * (t0 + 0.15)
                    sh = fh / 3.0
                    ops.append(_box(0, cur_y + st * sh, 0, sw, sh, sw, wall_m if st != 1 else glazed_m))
                ops.append(_box(0, cur_y + fh - 0.35, 0, next_w + 0.6, 0.35, next_w + 0.6, metal_m))
            elif fid == "belvedere_colonnade_deck":
                ops.append(_box(0, cur_y, 0, cur_w + 0.6, fh * 0.25, cur_w + 0.6, stone_m))
                ops.append(_box(0, cur_y + fh * 0.25, 0, next_w, fh * 0.62, next_w, wall_m))
                ops.append(_box(0, cur_y + fh * 0.87, 0, next_w + 0.5, fh * 0.13, next_w + 0.5, metal_m))
                for sx in (-1, 1):
                    for sz in (-1, 1):
                        ops.append(_prism(sx * (cur_w * 0.46), cur_y + fh * 0.25, sz * (cur_w * 0.46), 0.35, 0.30, fh * 0.62, 6, wall_m))
            elif fid == "palm_oasis_setback":
                ops.append(_box(0, cur_y, 0, cur_w + 0.9, fh * 0.32, cur_w + 0.9, stone_m))
                ops.append(_box(0, cur_y + fh * 0.32, 0, next_w, fh * 0.68, next_w, wall_m))
                for sx in (-1, 1):
                    for sz in (-1, 1):
                        ops.append(_cone(sx * (cur_w * 0.44), cur_y + fh * 0.32, sz * (cur_w * 0.44), 0.82, fh * 0.64, 6, foliage_m))
            elif fid == "water_cascade_ledge":
                ops.append(_box(0, cur_y, 0, cur_w + 0.8, fh * 0.36, cur_w + 0.8, stone_m))
                ops.append(_box(0, cur_y + fh * 0.28, 0, cur_w + 0.4, fh * 0.16, cur_w + 0.4, water_m))
                ops.append(_box(0, cur_y + fh * 0.36, 0, next_w, fh * 0.64, next_w, glazed_m))
            elif fid == "arched_cloister_collar":
                ops.append(_prism(0, cur_y, 0, (cur_w + 1.4) * 0.62, (next_w + 0.5) * 0.62, fh * 0.52, 4, roof_m))
                ops.append(_box(0, cur_y + fh * 0.48, 0, next_w, fh * 0.52, next_w, wall_m))
            else:  # skybridge_gallery_collar
                ops.append(_box(0, cur_y, 0, cur_w + 0.5, fh * 0.24, cur_w + 0.5, metal_m))
                ops.append(_box(0, cur_y + fh * 0.24, 0, next_w + 0.3, fh * 0.58, next_w + 0.3, glass_m))
                ops.append(_box(0, cur_y + fh * 0.42, 0, next_w + 0.45, fh * 0.20, next_w + 0.45, em_m))
                ops.append(_box(0, cur_y + fh * 0.82, 0, next_w + 0.5, fh * 0.18, next_w + 0.5, metal_m))
        else:
            # Body floor module [cur_y .. cur_y + fh]
            if fid == "octagonal_rotunda_drum":
                ops.append(_prism(0, cur_y, 0, cur_w * 0.54, next_w * 0.54, fh * 0.88, 8, wall_m))
                ops.append(_prism(0, cur_y + fh * 0.88, 0, (next_w + 0.6) * 0.54, (next_w + 0.4) * 0.54, fh * 0.12, 8, metal_m))
                ops.append(_prism(0, cur_y + fh * 0.34, 0, mid_w * 0.55, mid_w * 0.55, fh * 0.24, 8, em_m))
            else:
                core_mat = glazed_m if fid == "ishtar_lapis_gallery" else (stone_m if fid == "kiln_furnace_tier" else wall_m)
                ops.append(_box(0, cur_y, 0, mid_w, fh * 0.88, mid_w, core_mat))
                ops.append(_box(0, cur_y + fh * 0.88, 0, mid_w + 0.55, fh * 0.12, mid_w + 0.55, stone_m if fid != "ishtar_lapis_gallery" else metal_m))

                # Recessed glowing window bands across flanks
                win_mat = em_m if fid in ("lancet_ashlar_hall", "kiln_furnace_tier", "cedar_lattice_atrium", "ishtar_lapis_gallery") else glass_m
                ops.append(_box(0, cur_y + fh * 0.26, 0, mid_w + 0.18, fh * 0.38, mid_w * 0.66, win_mat))
                ops.append(_box(0, cur_y + fh * 0.26, 0, mid_w * 0.66, fh * 0.38, mid_w + 0.18, win_mat))

                if fid in ("terracotta_loggia_tier", "cedar_lattice_atrium", "cantilever_chancery_hall"):
                    # Overhanging pitched terracotta tiled eave skirts!
                    eave_mat = timber_m if fid == "cedar_lattice_atrium" else roof_m
                    ops.append(_box(0, cur_y + fh * 0.72, 0, mid_w + 1.8, fh * 0.20, mid_w + 1.8, eave_mat))
                elif fid == "hanging_garden_terrace":
                    ops.append(_box(0, cur_y, 0, cur_w + 0.8, fh * 0.24, cur_w + 0.8, stone_m))
                    for sx in (-1, 1):
                        for sz in (-1, 1):
                            ops.append(_cone(sx * (cur_w * 0.46), cur_y + fh * 0.24, sz * (cur_w * 0.46), 0.72, fh * 0.68, 6, foliage_m))
                elif fid == "buttressed_nave_tier":
                    for sx in (-1, 1):
                        ops.append(_box(sx * (mid_w * 0.52), cur_y, 0, 0.85, fh * 0.92, mid_w * 0.28, stone_m))
                    for sz in (-1, 1):
                        ops.append(_box(0, cur_y, sz * (mid_w * 0.52), mid_w * 0.28, fh * 0.92, 0.85, stone_m))
                elif fid == "colonnaded_treasury_tier":
                    for i in range(8):
                        ang = (i / 8.0) * math.tau
                        rc = mid_w * 0.52
                        ops.append(_prism(math.cos(ang) * rc, cur_y, math.sin(ang) * rc, 0.34, 0.30, fh * 0.88, 8, wall_m))
                    ops.append(_box(0, cur_y + fh * 0.76, 0, mid_w + 0.7, fh * 0.14, mid_w + 0.7, metal_m))
                elif fid == "kiln_furnace_tier":
                    for sx in (-1, 1):
                        ops.append(_prism(sx * (mid_w * 0.52), cur_y, 0, 0.42, 0.38, fh * 0.96, 8, metal_m))

        cur_y = round(cur_y + fh, 3)
        cur_w = next_w

    # 3. CROWN ROOF [cur_y .. totalHeightMeters] — topmost point hits EXACTLY cur_y + roof_h!
    roof_h = float(roof_mod["heightMeters"])
    rid = roof_mod["id"]
    if rid == "terracotta_hipped_lantern":
        ops.append(_prism(0, cur_y, 0, (cur_w + 1.8) * 0.64, cur_w * 0.28, roof_h * 0.52, 4, roof_m))
        ops.append(_box(0, cur_y + roof_h * 0.50, 0, cur_w * 0.34, roof_h * 0.28, cur_w * 0.34, em_m))
        ops.append(_cone(0, cur_y + roof_h * 0.78, 0, cur_w * 0.26, roof_h * 0.22, 4, metal_m))
    elif rid == "ribbed_lapis_dome":
        drum_h = roof_h * 0.34
        dome_h = roof_h * 0.48
        fin_h = roof_h - drum_h - dome_h
        ops.append(_prism(0, cur_y, 0, cur_w * 0.48, cur_w * 0.44, drum_h, 8, wall_m))
        ops.append(_prism(0, cur_y + drum_h * 0.25, 0, cur_w * 0.49, cur_w * 0.48, drum_h * 0.45, 8, em_m))
        ops.append(_dome(0, cur_y + drum_h, 0, cur_w * 0.44, dome_h, glazed_m))
        ops.append(_cone(0, cur_y + drum_h + dome_h, 0, 0.45, fin_h, 8, metal_m))
    elif rid == "gilded_armillary_observatory":
        rot_h = roof_h * 0.42
        ring_r = min(cur_w * 0.36, roof_h * 0.28)
        ring_cy = cur_y + roof_h - ring_r - 0.24
        ops.append(_prism(0, cur_y, 0, cur_w * 0.48, cur_w * 0.42, rot_h, 8, wall_m))
        ops.append(_box(0, cur_y + rot_h, 0, cur_w * 0.26, max(0.4, ring_cy - (cur_y + rot_h)), cur_w * 0.26, em_m))
        ops.append(_torus(0, ring_cy, 0, ring_r, 0.24, [0.0, 0.0, 0.0], metal_m))
        ops.append(_torus(0, ring_cy, 0, ring_r, 0.24, [0.0, math.pi * 0.5, 0.0], metal_m))
        ops.append(_cone(0, cur_y + roof_h - 0.6, 0, 0.28, 0.6, 6, em_m))
    elif rid == "bronze_stepped_spire":
        ops.append(_box(0, cur_y, 0, cur_w * 0.78, roof_h * 0.26, cur_w * 0.78, glazed_m))
        ops.append(_box(0, cur_y + roof_h * 0.26, 0, cur_w * 0.54, roof_h * 0.26, cur_w * 0.54, metal_m))
        ops.append(_box(0, cur_y + roof_h * 0.52, 0, cur_w * 0.30, roof_h * 0.16, cur_w * 0.30, em_m))
        ops.append(_cone(0, cur_y + roof_h * 0.68, 0, cur_w * 0.20, roof_h * 0.32, 4, metal_m))
    elif rid == "wind_catcher_pavilion":
        ops.append(_box(0, cur_y, 0, cur_w * 0.82, roof_h * 0.42, cur_w * 0.82, wall_m))
        ops.append(_prism(0, cur_y + roof_h * 0.42, 0, cur_w * 0.56, cur_w * 0.28, roof_h * 0.24, 4, roof_m))
        for sx in (-1, 1):
            ops.append(_box(sx * (cur_w * 0.30), cur_y + roof_h * 0.20, 0, cur_w * 0.24, roof_h * 0.68, cur_w * 0.28, stone_m))
            ops.append(_box(sx * (cur_w * 0.30), cur_y + roof_h * 0.58, 0, cur_w * 0.26, roof_h * 0.18, cur_w * 0.20, timber_m))
            ops.append(_cone(sx * (cur_w * 0.30), cur_y + roof_h * 0.88, 0, cur_w * 0.16, roof_h * 0.12, 4, metal_m))
    else:  # hanging_oasis_crown
        ops.append(_box(0, cur_y, 0, cur_w + 0.6, roof_h * 0.24, cur_w + 0.6, stone_m))
        ops.append(_box(0, cur_y + roof_h * 0.24, 0, cur_w * 0.56, roof_h * 0.14, cur_w * 0.56, water_m))
        for sx in (-1, 1):
            for sz in (-1, 1):
                ops.append(_cone(sx * (cur_w * 0.42), cur_y + roof_h * 0.24, sz * (cur_w * 0.42), 0.78, roof_h * 0.48, 6, foliage_m))
        ops.append(_prism(0, cur_y + roof_h * 0.24, 0, cur_w * 0.28, cur_w * 0.24, roof_h * 0.46, 6, wall_m))
        ops.append(_dome(0, cur_y + roof_h * 0.70, 0, cur_w * 0.26, roof_h * 0.30, metal_m))

    # 4. GROUNDED SIDE WINGS (anchored cleanly at y = 0, never exceeding totalHeightMeters!)
    aid = accent_mod["id"]
    total_h = round(cur_y + roof_h, 3)
    if aid == "corner_watch_turrets":
        tur_h = min(total_h * 0.62, base_h + 7.6)
        off = max(bw * 0.47, 6.2)
        for sx in (-1, 1):
            for sz in (-1, 1):
                ops.append(_prism(sx * off, 0, sz * off, 1.35, 1.15, tur_h * 0.78, 8, stone_m))
                ops.append(_cone(sx * off, tur_h * 0.78, sz * off, 1.48, tur_h * 0.22, 8, roof_m))
    elif aid == "flying_stone_buttresses":
        but_h = min(total_h * 0.68, base_h + 9.2)
        off = max(bw * 0.49, 6.4)
        for sx, sz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ops.append(_box(sx * off, 0, sz * off, 1.5 if sx else 1.8, but_h * 0.76, 1.8 if sx else 1.5, stone_m))
            ops.append(_box(sx * (off - 0.9), but_h * 0.76, sz * (off - 0.9), 2.2 if sx else 1.4, but_h * 0.24, 1.4 if sx else 2.2, wall_m))
    elif aid == "brazier_pylon_flanks":
        pyl_h = min(total_h * 0.56, base_h + 5.8)
        off = max(bw * 0.47, 6.2)
        for sx in (-1, 1):
            for sz in (-1, 1):
                ops.append(_prism(sx * off, 0, sz * off, 1.25, 0.82, pyl_h * 0.78, 4, stone_m))
                ops.append(_box(sx * off, pyl_h * 0.55, sz * off, 1.0, pyl_h * 0.22, 1.0, glazed_m))
                ops.append(_cone(sx * off, pyl_h * 0.78, sz * off, 0.72, pyl_h * 0.22, 6, em_m))

    return ops


def _build_modular_blueprint(
    *,
    bp_id: str,
    name: str,
    tier: int,
    stack: dict[str, Any],
    design_note: str,
) -> dict[str, Any]:
    norm = normalize_modular_stack(stack)
    pal = PALETTES_BY_ID[norm["style"]]
    metrics = compute_modular_stack_metrics(norm)
    return {
        "id": bp_id,
        "name": name,
        "tier": tier,
        "format": MODULAR_SCHEMA_VERSION,
        "modularStack": norm,
        "paletteSummary": f"{metrics['totalHeightMeters']:.1f}m {pal['name']} ({metrics['floorCount']} floors, {metrics['setbackCount']} setbacks)",
        "designNote": design_note,
        "previewImageUrl": f"previews/{bp_id}.png",
    }


def curated_modular_blueprints(style: str = "golden_hour") -> list[dict[str, Any]]:
    """Return curated proportional (15m..48m) Tier 3-6 Cyber-Sumer modular building combinations."""
    if style == "kiln_twilight":
        return [
            _build_modular_blueprint(
                bp_id="bp-basalt-forge-hall-t3",
                name="Basalt Forge Hall",
                tier=3,
                stack={
                    "style": "kiln_basalt",
                    "base": "kiln_foundry_plinth",
                    "floors": ["kiln_furnace_tier", "lancet_ashlar_hall"],
                    "roof": "wind_catcher_pavilion",
                    "accent": "brazier_pylon_flanks",
                },
                design_note="Volcanic foundry podium stacked with glowing smelter slits and twin badgir vents.",
            ),
            _build_modular_blueprint(
                bp_id="bp-terracotta-guild-house-t3",
                name="Fired Terracotta Exchange",
                tier=3,
                stack={
                    "style": "terracotta_guild",
                    "base": "bazaar_arcade_base",
                    "floors": ["terracotta_loggia_tier", "cedar_lattice_atrium"],
                    "roof": "terracotta_hipped_lantern",
                    "accent": "none",
                },
                design_note="Merchant bazaar arcade with deep clay-tiled overhanging eaves and warm lantern cupola.",
            ),
            _build_modular_blueprint(
                bp_id="bp-ember-bastion-t4",
                name="Ember Bastion Keep",
                tier=4,
                stack={
                    "style": "kiln_basalt",
                    "base": "fortified_bastion_base",
                    "floors": ["kiln_furnace_tier", "buttressed_nave_tier", "stepped_ziggurat_collar", "lancet_ashlar_hall"],
                    "roof": "ribbed_lapis_dome",
                    "accent": "corner_watch_turrets",
                },
                design_note="Battered volcanic bastion braced by corner watch turrets and crowned with an octagonal dome.",
            ),
            _build_modular_blueprint(
                bp_id="bp-obsidian-rotunda-t4",
                name="Obsidian Star Rotunda",
                tier=4,
                stack={
                    "style": "obsidian_observatory",
                    "base": "canal_colonnade_base",
                    "floors": ["octagonal_rotunda_drum", "ishtar_lapis_gallery", "belvedere_colonnade_deck", "octagonal_rotunda_drum"],
                    "roof": "ribbed_lapis_dome",
                    "accent": "brazier_pylon_flanks",
                },
                design_note="Twilight slate observatory combining glazed lapis galleries and twin octagonal drums.",
            ),
            _build_modular_blueprint(
                bp_id="bp-verdigris-kiln-cloister-t4",
                name="Verdigris Kiln Cloister",
                tier=4,
                stack={
                    "style": "hanging_oasis",
                    "base": "courtyard_cloister_base",
                    "floors": ["terracotta_loggia_tier", "hanging_garden_terrace", "arched_cloister_collar", "cedar_lattice_atrium"],
                    "roof": "hanging_oasis_crown",
                    "accent": "flying_stone_buttresses",
                },
                design_note="Terraced volcanic oasis courtyard pairing cypress balconies with flying masonry buttresses.",
            ),
            _build_modular_blueprint(
                bp_id="bp-crimson-foundry-spire-t5",
                name="Crimson Foundry Spire",
                tier=5,
                stack={
                    "style": "kiln_basalt",
                    "base": "kiln_foundry_plinth",
                    "floors": ["kiln_furnace_tier", "colonnaded_treasury_tier", "stepped_ziggurat_collar", "buttressed_nave_tier", "skybridge_gallery_collar", "octagonal_rotunda_drum"],
                    "roof": "bronze_stepped_spire",
                    "accent": "flying_stone_buttresses",
                },
                design_note="Tier 5 twilight guild spire transitioning from forge arches through a bronze sky-gallery.",
            ),
            _build_modular_blueprint(
                bp_id="bp-astral-slate-chancery-t5",
                name="Astral Slate Chancery",
                tier=5,
                stack={
                    "style": "obsidian_observatory",
                    "base": "fortified_bastion_base",
                    "floors": ["cantilever_chancery_hall", "ishtar_lapis_gallery", "belvedere_colonnade_deck", "colonnaded_treasury_tier", "stepped_ziggurat_collar", "octagonal_rotunda_drum"],
                    "roof": "gilded_armillary_observatory",
                    "accent": "corner_watch_turrets",
                },
                design_note="Slate-and-gold chancery crowned with interlocked celestial armillary rings.",
            ),
            _build_modular_blueprint(
                bp_id="bp-crimson-ziggurat-crown-t6",
                name="Crimson Ziggurat Crown",
                tier=6,
                stack={
                    "style": "kiln_basalt",
                    "base": "fortified_bastion_base",
                    "floors": ["colonnaded_treasury_tier", "kiln_furnace_tier", "stepped_ziggurat_collar", "buttressed_nave_tier", "water_cascade_ledge", "ishtar_lapis_gallery", "skybridge_gallery_collar", "octagonal_rotunda_drum"],
                    "roof": "bronze_stepped_spire",
                    "accent": "flying_stone_buttresses",
                },
                design_note="Apex volcanic arcology blending basalt bastions, aqueduct cascade, and stepped bronze spire.",
            ),
            _build_modular_blueprint(
                bp_id="bp-obsidian-celestial-apex-t6",
                name="Obsidian Celestial Apex",
                tier=6,
                stack={
                    "style": "obsidian_observatory",
                    "base": "canal_colonnade_base",
                    "floors": ["cantilever_chancery_hall", "octagonal_rotunda_drum", "stepped_ziggurat_collar", "colonnaded_treasury_tier", "skybridge_gallery_collar", "ishtar_lapis_gallery", "belvedere_colonnade_deck", "octagonal_rotunda_drum"],
                    "roof": "gilded_armillary_observatory",
                    "accent": "brazier_pylon_flanks",
                },
                design_note="Twilight observatory landmark crowned by gilded celestial armillary rings and brazier pylons.",
            ),
        ]

    # Golden Hour — Ziggurat Metro 01 (11 varied proportional 18m..46.4m Cyber-Sumer combinations!)
    return [
        _build_modular_blueprint(
            bp_id="bp-cedar-guildhouse-t3",
            name="Cedar Mercantile Guildhouse",
            tier=3,
            stack={
                "style": "cedar_mercantile",
                "base": "bazaar_arcade_base",
                "floors": ["cedar_lattice_atrium", "terracotta_loggia_tier"],
                "roof": "terracotta_hipped_lantern",
                "accent": "none",
            },
            design_note="Warm ochre bazaar hall with carved cedar mashrabiya bays and clay-tiled hipped roof.",
        ),
        _build_modular_blueprint(
            bp_id="bp-kiln-atelier-t3",
            name="Terracotta Wind-Catcher Hall",
            tier=3,
            stack={
                "style": "terracotta_guild",
                "base": "kiln_foundry_plinth",
                "floors": ["kiln_furnace_tier", "lancet_ashlar_hall"],
                "roof": "wind_catcher_pavilion",
                "accent": "brazier_pylon_flanks",
            },
            design_note="Craftsman kiln podium with recessed ashlar windows and twin Mesopotamian wind-catchers.",
        ),
        _build_modular_blueprint(
            bp_id="bp-enki-oasis-hall-t4",
            name="Enki Oasis Cloister",
            tier=4,
            stack={
                "style": "hanging_oasis",
                "base": "courtyard_cloister_base",
                "floors": ["lancet_ashlar_hall", "hanging_garden_terrace", "palm_oasis_setback", "terracotta_loggia_tier"],
                "roof": "hanging_oasis_crown",
                "accent": "none",
            },
            design_note="Peristyle courtyard rising through hanging cypress terraces to a rooftop fountain sanctuary.",
        ),
        _build_modular_blueprint(
            bp_id="bp-ishtar-gate-tower-t4",
            name="Ishtar Lapis Pavilion",
            tier=4,
            stack={
                "style": "ishtar_lapis",
                "base": "canal_colonnade_base",
                "floors": ["ishtar_lapis_gallery", "lancet_ashlar_hall", "stepped_ziggurat_collar", "ishtar_lapis_gallery"],
                "roof": "ribbed_lapis_dome",
                "accent": "brazier_pylon_flanks",
            },
            design_note="Glazed cobalt-lapis gallery tower crowned by an 8-ribbed tholobate dome and brazier pylons.",
        ),
        _build_modular_blueprint(
            bp_id="bp-sumer-bazaar-keep-t4",
            name="Sumerian Stairway Keep",
            tier=4,
            stack={
                "style": "sumerian_travertine",
                "base": "grand_stair_plinth",
                "floors": ["terracotta_loggia_tier", "buttressed_nave_tier", "arched_cloister_collar", "cedar_lattice_atrium"],
                "roof": "terracotta_hipped_lantern",
                "accent": "corner_watch_turrets",
            },
            design_note="Grand travertine stair plinth anchored by four terracotta-roofed corner watch turrets.",
        ),
        _build_modular_blueprint(
            bp_id="bp-alabaster-rotunda-t4",
            name="Alabaster Citadel Rotunda",
            tier=4,
            stack={
                "style": "alabaster_citadel",
                "base": "fortified_bastion_base",
                "floors": ["octagonal_rotunda_drum", "lancet_ashlar_hall", "belvedere_colonnade_deck", "octagonal_rotunda_drum"],
                "roof": "ribbed_lapis_dome",
                "accent": "flying_stone_buttresses",
            },
            design_note="Fortified alabaster bastion supporting twin octagonal drums and a panoramic belvedere.",
        ),
        _build_modular_blueprint(
            bp_id="bp-babylon-hanging-ziggurat-t5",
            name="Hanging Gardens Ziggurat",
            tier=5,
            stack={
                "style": "hanging_oasis",
                "base": "courtyard_cloister_base",
                "floors": ["hanging_garden_terrace", "colonnaded_treasury_tier", "palm_oasis_setback", "hanging_garden_terrace", "water_cascade_ledge", "terracotta_loggia_tier"],
                "roof": "hanging_oasis_crown",
                "accent": "corner_watch_turrets",
            },
            design_note="Lush multi-terrace hanging garden ziggurat with turquoise cascade basins and verdigris eaves.",
        ),
        _build_modular_blueprint(
            bp_id="bp-ur-chancery-citadel-t5",
            name="Ur Grand Chancery",
            tier=5,
            stack={
                "style": "sumerian_travertine",
                "base": "grand_stair_plinth",
                "floors": ["cantilever_chancery_hall", "buttressed_nave_tier", "stepped_ziggurat_collar", "colonnaded_treasury_tier", "belvedere_colonnade_deck", "lancet_ashlar_hall"],
                "roof": "bronze_stepped_spire",
                "accent": "flying_stone_buttresses",
            },
            design_note="Corbeled civic chancery with fluted bronze spire and grounded flying stone buttresses.",
        ),
        _build_modular_blueprint(
            bp_id="bp-lapis-astrolabe-t5",
            name="Lapis Astrolabe Tower",
            tier=5,
            stack={
                "style": "ishtar_lapis",
                "base": "canal_colonnade_base",
                "floors": ["ishtar_lapis_gallery", "octagonal_rotunda_drum", "skybridge_gallery_collar", "colonnaded_treasury_tier", "stepped_ziggurat_collar", "octagonal_rotunda_drum"],
                "roof": "gilded_armillary_observatory",
                "accent": "brazier_pylon_flanks",
            },
            design_note="Glazed-lapis astronomical observatory combining a bronze sky-gallery with celestial armillary rings.",
        ),
        _build_modular_blueprint(
            bp_id="bp-eridu-crown-citadel-t6",
            name="Eridu Crown Citadel",
            tier=6,
            stack={
                "style": "alabaster_citadel",
                "base": "grand_stair_plinth",
                "floors": ["cantilever_chancery_hall", "terracotta_loggia_tier", "arched_cloister_collar", "colonnaded_treasury_tier", "belvedere_colonnade_deck", "ishtar_lapis_gallery", "stepped_ziggurat_collar", "lancet_ashlar_hall"],
                "roof": "bronze_stepped_spire",
                "accent": "corner_watch_turrets",
            },
            design_note="Tier 6 alabaster-and-indigo landmark uniting tiled cloisters, belvedere colonnades, and bronze pinnacle.",
        ),
        _build_modular_blueprint(
            bp_id="bp-anu-celestial-ziggurat-t6",
            name="Anu Celestial Ziggurat",
            tier=6,
            stack={
                "style": "ishtar_lapis",
                "base": "canal_colonnade_base",
                "floors": ["colonnaded_treasury_tier", "ishtar_lapis_gallery", "stepped_ziggurat_collar", "buttressed_nave_tier", "water_cascade_ledge", "hanging_garden_terrace", "skybridge_gallery_collar", "octagonal_rotunda_drum"],
                "roof": "gilded_armillary_observatory",
                "accent": "flying_stone_buttresses",
            },
            design_note="Apex Cyber-Sumer ziggurat combining peristyle treasury, aqueduct cascade, hanging gardens, and armillary crown.",
        ),
    ]


def golden_modular_stacks() -> list[dict[str, Any]]:
    """Return 10 diverse modular stacks spanning 13.5m guildhall -> 46.4m ziggurat -> 190m maxed-out arcology."""
    return [
        {
            "name": "guildhall_14m_cedar",
            "cityScore": 25_000,
            "tier": 3,
            "stack": {
                "style": "cedar_mercantile",
                "base": "bazaar_arcade_base",
                "floors": ["cedar_lattice_atrium"],
                "roof": "terracotta_hipped_lantern",
                "accent": "none",
            },
        },
        {
            "name": "kiln_atelier_19m",
            "cityScore": 60_000,
            "tier": 3,
            "stack": {
                "style": "terracotta_guild",
                "base": "kiln_foundry_plinth",
                "floors": ["kiln_furnace_tier", "lancet_ashlar_hall"],
                "roof": "wind_catcher_pavilion",
                "accent": "brazier_pylon_flanks",
            },
        },
        {
            "name": "oasis_cloister_27m",
            "cityScore": 140_000,
            "tier": 4,
            "stack": {
                "style": "hanging_oasis",
                "base": "courtyard_cloister_base",
                "floors": ["lancet_ashlar_hall", "hanging_garden_terrace", "palm_oasis_setback", "terracotta_loggia_tier"],
                "roof": "hanging_oasis_crown",
                "accent": "none",
            },
        },
        {
            "name": "ishtar_pavilion_29m",
            "cityScore": 220_000,
            "tier": 4,
            "stack": {
                "style": "ishtar_lapis",
                "base": "canal_colonnade_base",
                "floors": ["ishtar_lapis_gallery", "lancet_ashlar_hall", "stepped_ziggurat_collar", "ishtar_lapis_gallery"],
                "roof": "ribbed_lapis_dome",
                "accent": "brazier_pylon_flanks",
            },
        },
        {
            "name": "basalt_bastion_29m",
            "cityScore": 250_000,
            "tier": 4,
            "stack": {
                "style": "kiln_basalt",
                "base": "fortified_bastion_base",
                "floors": ["kiln_furnace_tier", "buttressed_nave_tier", "stepped_ziggurat_collar", "lancet_ashlar_hall"],
                "roof": "ribbed_lapis_dome",
                "accent": "corner_watch_turrets",
            },
        },
        {
            "name": "ur_chancery_38m",
            "cityScore": 500_000,
            "tier": 5,
            "stack": {
                "style": "sumerian_travertine",
                "base": "grand_stair_plinth",
                "floors": ["cantilever_chancery_hall", "buttressed_nave_tier", "stepped_ziggurat_collar", "colonnaded_treasury_tier", "belvedere_colonnade_deck", "lancet_ashlar_hall"],
                "roof": "bronze_stepped_spire",
                "accent": "flying_stone_buttresses",
            },
        },
        {
            "name": "anu_ziggurat_46m",
            "cityScore": 950_000,
            "tier": 6,
            "stack": {
                "style": "ishtar_lapis",
                "base": "canal_colonnade_base",
                "floors": ["colonnaded_treasury_tier", "ishtar_lapis_gallery", "stepped_ziggurat_collar", "buttressed_nave_tier", "water_cascade_ledge", "hanging_garden_terrace", "skybridge_gallery_collar", "octagonal_rotunda_drum"],
                "roof": "gilded_armillary_observatory",
                "accent": "flying_stone_buttresses",
            },
        },
        {
            "name": "metropolis_spire_80m_10M",
            "cityScore": 10_000_000,
            "tier": 6,
            "stack": {
                "style": "alabaster_citadel",
                "base": "grand_stair_plinth",
                "floors": [
                    "colonnaded_treasury_tier", "buttressed_nave_tier", "cantilever_chancery_hall",
                    "stepped_ziggurat_collar", "ishtar_lapis_gallery", "hanging_garden_terrace",
                    "water_cascade_ledge", "colonnaded_treasury_tier", "terracotta_loggia_tier",
                    "belvedere_colonnade_deck", "octagonal_rotunda_drum", "ishtar_lapis_gallery",
                    "skybridge_gallery_collar", "octagonal_rotunda_drum", "lancet_ashlar_hall",
                ],
                "roof": "bronze_stepped_spire",
                "accent": "corner_watch_turrets",
            },
        },
        {
            "name": "imperial_arcology_122m_100M",
            "cityScore": 100_000_000,
            "tier": 6,
            "stack": {
                "style": "obsidian_observatory",
                "base": "fortified_bastion_base",
                "floors": [
                    "buttressed_nave_tier", "colonnaded_treasury_tier", "cantilever_chancery_hall", "kiln_furnace_tier",
                    "stepped_ziggurat_collar", "ishtar_lapis_gallery", "buttressed_nave_tier", "hanging_garden_terrace",
                    "water_cascade_ledge", "colonnaded_treasury_tier", "octagonal_rotunda_drum", "cantilever_chancery_hall",
                    "belvedere_colonnade_deck", "ishtar_lapis_gallery", "buttressed_nave_tier", "terracotta_loggia_tier",
                    "skybridge_gallery_collar", "octagonal_rotunda_drum", "colonnaded_treasury_tier", "hanging_garden_terrace",
                    "stepped_ziggurat_collar", "octagonal_rotunda_drum", "ishtar_lapis_gallery", "lancet_ashlar_hall",
                ],
                "roof": "gilded_armillary_observatory",
                "accent": "flying_stone_buttresses",
            },
        },
        {
            "name": "sovereign_arcology_190m_3B",
            "cityScore": 3_000_000_000,
            "tier": 6,
            "stack": {
                "style": "ishtar_lapis",
                "base": "canal_colonnade_base",
                "floors": (
                    ["buttressed_nave_tier", "colonnaded_treasury_tier", "ishtar_lapis_gallery", "cantilever_chancery_hall", "stepped_ziggurat_collar"] * 6
                    + ["hanging_garden_terrace", "water_cascade_ledge", "octagonal_rotunda_drum", "skybridge_gallery_collar", "colonnaded_treasury_tier", "buttressed_nave_tier", "octagonal_rotunda_drum", "lancet_ashlar_hall"]
                ),
                "roof": "bronze_stepped_spire",
                "accent": "flying_stone_buttresses",
            },
        },
    ]
