"""OpenEridu BlueprintSpec v1 grammar, deterministic structural validator, and curated Cyber-Sumer library."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
import hashlib
import json
import math
import re
from typing import Any

from .archcode import ArchCodeCompileResult, canonical_primitives_hash, compile_archcode
from .modules import (
    MODULAR_SCHEMA_VERSION,
    canonical_modular_spec_hash,
    curated_modular_blueprints,
    max_height_for_score,
    normalize_modular_stack,
    validate_modular_stack,
)

PLAN_SHAPES: tuple[str, ...] = (
    "rect",
    "chamfered_oct",
    "cruciform",
    "u_courtyard",
    "o_atrium",
    "twin_tower",
    "tri_wing",
    "hex_prism",
    "battered_ziggurat",
)

FACADE_STYLES: tuple[str, ...] = (
    "fluted_ribs",
    "colonnade_arcade",
    "recessed_lancet",
    "bronze_diagrid",
    "stepped_curtain",
    "hanging_terrace",
    "vertical_fins",
    "carved_relief",
)

WINDOW_PATTERNS: tuple[str, ...] = (
    "amber_lanterns",
    "lapis_strips",
    "furnace_slits",
    "grand_arch_bays",
    "observatory_oculus",
)

APPENDAGE_KINDS: tuple[str, ...] = (
    "skybridge",
    "buttresses",
    "cantilever_balcony",
    "corner_turrets",
    "hanging_garden",
    "water_cascade",
    "wind_catcher",
    "astronomical_dome",
    "obelisk_spire",
    "bronze_beacon",
)

CYBER_SUMER_MATERIALS: tuple[str, ...] = (
    "travertine",
    "fired_terracotta",
    "kiln_basalt",
    "glazed_lapis",
    "verdigris_copper",
    "burnished_bronze",
    "alabaster_gold",
    "smoked_obsidian_glass",
    "cedar_lattice",
    "sandstone_ashlar",
)

CROWN_APPENDAGES: frozenset[str] = frozenset(
    {"astronomical_dome", "obelisk_spire", "bronze_beacon"}
)
CIVIC_APPENDAGES: frozenset[str] = frozenset(
    {"skybridge", "hanging_garden", "water_cascade"}
)
MONUMENTAL_PLANS: frozenset[str] = frozenset(
    {
        "twin_tower",
        "cruciform",
        "o_atrium",
        "tri_wing",
        "battered_ziggurat",
        "chamfered_oct",
    }
)
OVERHANG_SUPPORTS: frozenset[str] = frozenset(
    {"buttresses", "colonnade_arcade", "cantilever_balcony"}
)

TIER_COMPUTE_COSTS: dict[int, int] = {
    1: 0,
    2: 0,
    3: 0,
    4: 35,
    5: 75,
    6: 140,
}

TIER_HEIGHT_BOUNDS: dict[int, tuple[float, float]] = {
    1: (4.0, 14.0),
    2: (10.0, 24.0),
    3: (12.0, 38.0),
    4: (18.0, 68.0),
    5: (28.0, 135.0),
    6: (38.0, 260.0),
}


def _score_height_cap(score: float) -> float:
    return max_height_for_score(score)

_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$")


@dataclass(frozen=True)
class BlueprintValidationResult:
    valid: bool
    errors: list[str]
    craft_score: int
    daylight_score: int
    throughput_multiplier: float
    total_height_meters: float
    blueprint_hash: str
    structural_notes: list[str]
    compute_cost: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "valid": self.valid,
            "errors": list(self.errors),
            "craftScore": self.craft_score,
            "daylightScore": self.daylight_score,
            "throughputMultiplier": self.throughput_multiplier,
            "totalHeightMeters": self.total_height_meters,
            "blueprintHash": self.blueprint_hash,
            "structuralNotes": list(self.structural_notes),
            "computeCost": self.compute_cost,
        }


@dataclass
class BlueprintRecord:
    spec: dict[str, Any]
    authorSeat: str
    designedDay: int
    computeSpent: int
    licenseFeeCoin: int
    licenseFeeCompute: float
    licensees: list[str] = field(default_factory=list)
    builtCount: int = 1
    craftScore: int = 0
    daylightScore: int = 0
    throughputMultiplier: float = 1.0
    totalHeightMeters: float = 0.0
    blueprintHash: str = ""
    authorNickname: str | None = None
    originatorSeatId: str = ""
    originatorNickname: str | None = None
    adoptedBySeats: list[str] = field(default_factory=list)
    adoptionCount: int = 0
    resourceDiscountPct: int = 15
    format: str = "modular_v1"
    canonicalModularHash: str | None = None
    structuralNotes: list[str] = field(default_factory=list)
    scoreHeightCapMeters: float | None = None

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        if not data.get("originatorSeatId"):
            data["originatorSeatId"] = self.authorSeat
        if data["authorNickname"] is None:
            data.pop("authorNickname", None)
        if data["originatorNickname"] is None:
            data.pop("originatorNickname", None)
        if data["scoreHeightCapMeters"] is None:
            data.pop("scoreHeightCapMeters", None)
        if data["canonicalModularHash"] is None:
            data.pop("canonicalModularHash", None)
        return data


def canonical_blueprint_hash(spec: dict[str, Any]) -> str:
    """Compute a deterministic SHA-256 digest of a BlueprintSpec dictionary."""
    payload = json.dumps(spec, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _is_finite_number(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(float(val))


def compile_and_attach_archcode(
    spec: dict[str, Any],
    *,
    preview_url: str | None = None,
) -> dict[str, Any]:
    """Return a copy of `spec` normalized for `modular_v1` (or with compiled ArchCode `primitives`) and `previewImageUrl`."""
    enriched = json.loads(json.dumps(spec))
    if isinstance(enriched.get("modularStack"), dict):
        enriched["format"] = MODULAR_SCHEMA_VERSION
        enriched["modularStack"] = normalize_modular_stack(enriched["modularStack"])
    else:
        code = enriched.get("archCode")
        if isinstance(code, str) and code.strip():
            compiled = compile_archcode(code)
            if not compiled.valid:
                raise ValueError(f"ArchCode compile failed for {enriched.get('id')}: {'; '.join(compiled.errors)}")
            enriched["primitives"] = compiled.primitives
            enriched["constituentModels"] = compiled.constituent_models
    if preview_url:
        enriched["previewImageUrl"] = preview_url
    return enriched


def validate_blueprint(
    spec: dict[str, Any],
    *,
    compiled_result: ArchCodeCompileResult | None = None,
    city_score: float | None = None,
) -> BlueprintValidationResult:
    """Deterministically validate a BlueprintSpec (declarative and/or ArchCode) and score architectural craft.

    When `compiled_result` is provided (e.g. from `compile_archcode_isolated` in `verify_submission.py`),
    untrusted `archCode` is NEVER executed in-process.
    """
    errors: list[str] = []
    notes: list[str] = []

    if not isinstance(spec, dict):
        return BlueprintValidationResult(
            valid=False,
            errors=["Blueprint spec must be a JSON object."],
            craft_score=0,
            daylight_score=0,
            throughput_multiplier=1.0,
            total_height_meters=0.0,
            blueprint_hash="",
            structural_notes=[],
            compute_cost=0,
        )

    bp_hash = canonical_blueprint_hash(spec)

    bp_id = spec.get("id")
    if not isinstance(bp_id, str) or not _ID_RE.match(bp_id):
        errors.append("Field 'id' must match ^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$.")

    name = spec.get("name")
    if not isinstance(name, str) or not (2 <= len(name.strip()) <= 80):
        errors.append("Field 'name' must be a string between 2 and 80 characters.")

    tier = spec.get("tier")
    if not isinstance(tier, int) or isinstance(tier, bool) or tier not in TIER_HEIGHT_BOUNDS:
        errors.append("Field 'tier' must be an integer between 1 and 6.")
        tier_safe = 1
    else:
        tier_safe = tier

    # Primary modular_v1 path: 5-key socket-snapped combination (`style`, `base`, `floors`, `roof`, `accent`)!
    raw_mod_stack = spec.get("modularStack")
    if isinstance(raw_mod_stack, dict):
        mres = validate_modular_stack(raw_mod_stack, tier=tier_safe, city_score=city_score)
        all_errors = list(errors) + list(mres.errors)
        return BlueprintValidationResult(
            valid=len(all_errors) == 0,
            errors=all_errors,
            craft_score=mres.craft_score,
            daylight_score=mres.daylight_score,
            throughput_multiplier=mres.throughput_multiplier,
            total_height_meters=mres.total_height_meters,
            blueprint_hash=mres.canonical_hash,
            structural_notes=mres.structural_notes,
            compute_cost=mres.compute_cost,
        )

    # Optional arbitrary customColors palette (#rrggbb)
    custom_colors = spec.get("customColors")
    custom_color_count = 0
    if custom_colors is not None:
        if not isinstance(custom_colors, dict):
            errors.append("Field 'customColors' must be an object mapping names to #rrggbb hex strings.")
        else:
            for ck, cv in custom_colors.items():
                if not isinstance(ck, str) or not ck.strip() or len(ck) > 40:
                    errors.append(f"customColors key {ck!r} must be a non-empty string (<=40 chars).")
                elif not isinstance(cv, str) or not _HEX_RE.match(cv):
                    errors.append(f"customColors[{ck!r}] must be a valid #rrggbb hex string (got {cv!r}).")
                else:
                    custom_color_count += 1

    # Optional ArchCode program compilation & safety verification (never executes in-process if compiled_result supplied!)
    arch_code = spec.get("archCode")
    compiled_arch = compiled_result
    if arch_code is not None:
        if not isinstance(arch_code, str) or not arch_code.strip():
            errors.append("Field 'archCode' must be a non-empty string when present.")
        else:
            if compiled_arch is None:
                compiled_arch = compile_archcode(arch_code)
            if not compiled_arch.valid:
                errors.extend(f"archCode: {e}" for e in compiled_arch.errors)
            elif not compiled_arch.primitives:
                errors.append("archCode produced zero geometric primitives.")
            else:
                embedded = spec.get("primitives")
                if isinstance(embedded, list):
                    if len(embedded) != len(compiled_arch.primitives):
                        errors.append(
                            f"Embedded primitives count ({len(embedded)}) does not match compiled archCode ({len(compiled_arch.primitives)})."
                        )
                    elif canonical_primitives_hash(embedded) != canonical_primitives_hash(compiled_arch.primitives):
                        errors.append(
                            "Embedded primitives IR canonical SHA-256 diverges from compiled archCode."
                        )
                notes.append(
                    f"ArchCode compiled: {len(compiled_arch.primitives)} primitives, "
                    f"{len(compiled_arch.constituent_models)} kit models, "
                    f"{compiled_arch.bounds['height']:.1f}m envelope."
                )

    # Pure-ArchCode path (future-proof 10-gen blueprints without legacy declarative sections)
    raw_sections = spec.get("sections")
    if compiled_arch is not None and compiled_arch.valid and (raw_sections is None or raw_sections == []):
        total_height = round(float(compiled_arch.bounds["height"]), 2)
        min_h, max_h = TIER_HEIGHT_BOUNDS[tier_safe]
        if total_height < min_h or total_height > max_h:
            errors.append(
                f"Tier {tier_safe} ArchCode height {total_height:.1f}m outside allowed range [{min_h:.0f}m, {max_h:.0f}m]."
            )
        if city_score is not None:
            cap_h = _score_height_cap(city_score)
            if total_height > cap_h + 0.05:
                errors.append(
                    f"Height {total_height:.1f}m exceeds score-gated ceiling {cap_h:.1f}m for city score {int(city_score):,}."
                )
        if compiled_arch.bounds["minY"] > 1.5:
            errors.append(f"ArchCode structure floats above ground (minY={compiled_arch.bounds['minY']:.1f}m).")
        kinds_used = {p["kind"] for p in compiled_arch.primitives}
        colors_used = {p["material"]["color"] for p in compiled_arch.primitives if isinstance(p.get("material"), dict) and p["material"].get("color")}
        has_emissive = any(isinstance(p.get("material"), dict) and p["material"].get("emissive") for p in compiled_arch.primitives)
        has_glass = any(isinstance(p.get("material"), dict) and float(p["material"].get("opacity", 1.0)) < 0.95 for p in compiled_arch.primitives)
        if tier_safe >= 4 and len(compiled_arch.primitives) < 8:
            errors.append("Box-spam rejected: Tier 4+ ArchCode skyscraper must compose >= 8 geometric primitives.")
        craft_score = int(
            min(
                100,
                round(
                    42
                    + min(18, len(kinds_used) * 3.5)
                    + min(16, len(compiled_arch.constituent_models) * 4.0)
                    + min(12, len(colors_used) * 2.0)
                    + (6 if has_emissive else 0)
                    + (6 if has_glass else 0)
                ),
            )
        )
        daylight_score = int(
            min(
                100,
                round(
                    52
                    + min(18, len(kinds_used) * 3.0)
                    + min(16, len(compiled_arch.constituent_models) * 4.0)
                    + (8 if has_glass else 0)
                    + (6 if has_emissive else 0)
                ),
            )
        )
        base_mult = {1: 1.0, 2: 1.15, 3: 1.32, 4: 1.55, 5: 2.15, 6: 3.15}[tier_safe]
        craft_gain = {1: 0.05, 2: 0.12, 3: 0.22, 4: 0.35, 5: 0.65, 6: 1.10}[tier_safe]
        throughput_multiplier = round(base_mult + craft_gain * (craft_score / 100.0), 3)
        return BlueprintValidationResult(
            valid=len(errors) == 0,
            errors=errors,
            craft_score=craft_score,
            daylight_score=daylight_score,
            throughput_multiplier=throughput_multiplier,
            total_height_meters=total_height,
            blueprint_hash=bp_hash,
            structural_notes=notes,
            compute_cost=TIER_COMPUTE_COSTS[tier_safe],
        )

    plan = spec.get("plan")
    if not isinstance(plan, str) or plan not in PLAN_SHAPES:
        errors.append(f"Invalid plan shape '{plan}'.")
        plan_safe = "rect"
    else:
        plan_safe = plan

    base_w = spec.get("baseWidth")
    base_d = spec.get("baseDepth")
    if not _is_finite_number(base_w) or not (8.0 <= float(base_w) <= 44.0):
        errors.append("Field 'baseWidth' must be a number in [8, 44] meters.")
        base_w_f = 16.0
    else:
        base_w_f = float(base_w)

    if not _is_finite_number(base_d) or not (8.0 <= float(base_d) <= 44.0):
        errors.append("Field 'baseDepth' must be a number in [8, 44] meters.")
        base_d_f = 16.0
    else:
        base_d_f = float(base_d)

    sections = spec.get("sections")
    if not isinstance(sections, list) or not (1 <= len(sections) <= 12):
        errors.append("Field 'sections' must be a list of 1 to 12 section objects.")
        sections_list: list[dict[str, Any]] = []
    else:
        sections_list = [s for s in sections if isinstance(s, dict)]
        if len(sections_list) != len(sections):
            errors.append("Every entry in 'sections' must be a JSON object.")

    appendages = spec.get("appendages")
    if not isinstance(appendages, list) or len(appendages) > 12:
        errors.append("Field 'appendages' must be a list of at most 12 appendage objects.")
        appendages_list: list[dict[str, Any]] = []
    else:
        appendages_list = [a for a in appendages if isinstance(a, dict)]
        if len(appendages_list) != len(appendages):
            errors.append("Every entry in 'appendages' must be a JSON object.")

    # Index appendages per section for structural overhang checks
    section_appendages: dict[int, set[str]] = {}
    unique_appendage_kinds: set[str] = set()
    for idx, app in enumerate(appendages_list):
        kind = app.get("kind")
        if not isinstance(kind, str) or kind not in APPENDAGE_KINDS:
            errors.append(f"appendages[{idx}].kind '{kind}' is not a valid appendage.")
            continue
        at_sec = app.get("atSection")
        if (
            not isinstance(at_sec, int)
            or isinstance(at_sec, bool)
            or at_sec < 0
            or at_sec >= len(sections_list)
        ):
            errors.append(f"appendages[{idx}].atSection ({at_sec}) is out of section bounds.")
            continue
        scale = app.get("scale", 1.0)
        if not _is_finite_number(scale) or not (0.4 <= float(scale) <= 2.2):
            errors.append(f"appendages[{idx}].scale must be in [0.4, 2.2].")
        mat = app.get("material")
        if mat is not None and (not isinstance(mat, str) or mat not in CYBER_SUMER_MATERIALS):
            errors.append(f"appendages[{idx}].material '{mat}' is invalid.")
        section_appendages.setdefault(at_sec, set()).add(kind)
        unique_appendage_kinds.add(kind)

    # Validate each section and track structural metrics
    total_height = 0.0
    areas: list[float] = []
    facades_used: set[str] = set()
    windows_used: set[str] = set()
    materials_used: set[str] = set()
    section_signatures: set[tuple[Any, ...]] = set()
    twist_active = False
    taper_active = False

    for idx, sec in enumerate(sections_list):
        wr = sec.get("widthRatio")
        dr = sec.get("depthRatio")
        h = sec.get("height")
        if not _is_finite_number(wr) or not (0.18 <= float(wr) <= 1.05):
            errors.append(f"sections[{idx}].widthRatio must be in [0.18, 1.05].")
            wr_f = 0.8
        else:
            wr_f = float(wr)

        if not _is_finite_number(dr) or not (0.18 <= float(dr) <= 1.05):
            errors.append(f"sections[{idx}].depthRatio must be in [0.18, 1.05].")
            dr_f = 0.8
        else:
            dr_f = float(dr)

        if not _is_finite_number(h) or not (2.5 <= float(h) <= 42.0):
            errors.append(f"sections[{idx}].height must be in [2.5, 42.0] meters.")
            h_f = 8.0
        else:
            h_f = float(h)

        ox = sec.get("offsetX", 0.0)
        oz = sec.get("offsetZ", 0.0)
        if not _is_finite_number(ox) or not (-6.5 <= float(ox) <= 6.5):
            errors.append(f"sections[{idx}].offsetX must be in [-6.5, 6.5].")
        if not _is_finite_number(oz) or not (-6.5 <= float(oz) <= 6.5):
            errors.append(f"sections[{idx}].offsetZ must be in [-6.5, 6.5].")

        twist = sec.get("twistDeg", 0.0)
        if not _is_finite_number(twist) or not (-60.0 <= float(twist) <= 60.0):
            errors.append(f"sections[{idx}].twistDeg must be in [-60, 60].")
        elif abs(float(twist)) >= 3.0:
            twist_active = True

        taper = sec.get("taperTop", 1.0)
        if not _is_finite_number(taper) or not (0.35 <= float(taper) <= 1.05):
            errors.append(f"sections[{idx}].taperTop must be in [0.35, 1.05].")
        elif float(taper) <= 0.94:
            taper_active = True

        facade = sec.get("facade")
        if not isinstance(facade, str) or facade not in FACADE_STYLES:
            errors.append(f"sections[{idx}].facade '{facade}' is invalid.")
        else:
            facades_used.add(facade)

        win = sec.get("windowPattern")
        if not isinstance(win, str) or win not in WINDOW_PATTERNS:
            errors.append(f"sections[{idx}].windowPattern '{win}' is invalid.")
        else:
            windows_used.add(win)

        for mk in ("materialPrimary", "materialTrim", "materialAccent"):
            mv = sec.get(mk)
            if not isinstance(mv, str) or mv not in CYBER_SUMER_MATERIALS:
                errors.append(f"sections[{idx}].{mk} '{mv}' is invalid.")
            else:
                materials_used.add(mv)

        em = sec.get("emissiveColor")
        if em is not None and (not isinstance(em, str) or not _HEX_RE.match(em)):
            errors.append(f"sections[{idx}].emissiveColor '{em}' must be #rrggbb.")

        total_height += h_f
        areas.append((base_w_f * wr_f) * (base_d_f * dr_f))
        section_signatures.add((round(wr_f, 2), round(dr_f, 2), facade, sec.get("materialPrimary")))

    total_height = round(total_height, 2)
    if compiled_arch is not None and compiled_arch.valid and compiled_arch.bounds.get("height", 0) > 0:
        # Strict single source of truth: totalHeightMeters matches compiled ArchCode bounds identically!
        total_height = round(float(compiled_arch.bounds["height"]), 2)

    # Structural physics: height bounds, slenderness, setbacks, unsupported overhangs, box-spam guard
    min_h, max_h = TIER_HEIGHT_BOUNDS[tier_safe]
    if total_height < min_h or total_height > max_h:
        errors.append(
            f"Tier {tier_safe} height {total_height:.1f}m outside allowed range [{min_h:.0f}m, {max_h:.0f}m]."
        )
    if city_score is not None:
        cap_h = _score_height_cap(city_score)
        if total_height > cap_h + 0.05:
            errors.append(
                f"Height {total_height:.1f}m exceeds score-gated ceiling {cap_h:.1f}m for city score {int(city_score):,}."
            )
        else:
            notes.append(f"Score-gated height {total_height:.1f}m <= {cap_h:.1f}m cap (score {int(city_score):,}).")

    min_base_dim = min(base_w_f, base_d_f)
    slenderness = total_height / max(1.0, min_base_dim)
    if slenderness > 11.5:
        errors.append(
            f"Slenderness ratio {slenderness:.2f} exceeds structural limit 11.5 (widen base footprint)."
        )
    else:
        notes.append(f"Slenderness {slenderness:.2f}:1 within seismic envelope.")

    setback_count = 0
    for idx in range(1, len(sections_list)):
        prev_area = areas[idx - 1]
        cur_area = areas[idx]
        if cur_area <= 0.90 * prev_area + 1e-6:
            setback_count += 1
        elif cur_area > 0.90 * prev_area + 1e-6:
            # Non-setback upper massing requires explicit structural support (buttresses, colonnade_arcade, or cantilever_balcony)
            prev_fac = sections_list[idx - 1].get("facade")
            cur_fac = sections_list[idx].get("facade")
            support_apps = section_appendages.get(idx - 1, set()) | section_appendages.get(idx, set())
            has_support = (
                prev_fac == "colonnade_arcade"
                or cur_fac == "colonnade_arcade"
                or bool(support_apps & OVERHANG_SUPPORTS)
            )
            if not has_support:
                errors.append(
                    f"Unsupported massing/overhang at sections[{idx}] (upper_area={cur_area:.1f} > 0.90*lower_area={0.90*prev_area:.1f}) without buttresses, colonnade_arcade, or cantilever_balcony."
                )

    # Anti-box-spam check for skyscrapers (T4+)
    if tier_safe >= 4 and len(section_signatures) < 2:
        errors.append("Box-spam rejected: skyscraper sections must vary massing, facade, or primary material.")

    # Compute deterministic Daylight Score (0..100)
    plan_daylight_bonus = {
        "o_atrium": 24,
        "u_courtyard": 20,
        "twin_tower": 22,
        "cruciform": 19,
        "tri_wing": 20,
        "chamfered_oct": 16,
        "hex_prism": 15,
        "battered_ziggurat": 17,
        "rect": 8,
    }.get(plan_safe, 8)

    window_daylight_bonus = 0
    for w in windows_used:
        window_daylight_bonus += {
            "grand_arch_bays": 10,
            "observatory_oculus": 9,
            "lapis_strips": 8,
            "amber_lanterns": 7,
            "furnace_slits": 5,
        }.get(w, 5)
    window_daylight_bonus = min(22, window_daylight_bonus)

    setback_daylight = min(24, setback_count * 6)
    civic_daylight = 0
    if "hanging_garden" in unique_appendage_kinds:
        civic_daylight += 8
    if "cantilever_balcony" in unique_appendage_kinds:
        civic_daylight += 6
    if "skybridge" in unique_appendage_kinds:
        civic_daylight += 5
    if "water_cascade" in unique_appendage_kinds:
        civic_daylight += 5
    if "wind_catcher" in unique_appendage_kinds:
        civic_daylight += 4

    daylight_score = int(
        max(
            35,
            min(
                94,
                round(
                    18.0
                    + plan_daylight_bonus * 0.78
                    + window_daylight_bonus * 0.72
                    + setback_daylight * 0.68
                    + min(15.0, civic_daylight * 0.85)
                ),
            ),
        )
    )

    # Compute deterministic, discriminating Craft Score (0..100 — spans ~68..96 across T4..T6 without 100-pinning!)
    plan_craft_bonus = 10.0 if plan_safe in MONUMENTAL_PLANS else (7.0 if plan_safe != "rect" else 3.0)
    sec_craft = min(14.0, len(sections_list) * 1.75)
    setback_craft = min(14.0, setback_count * 2.15)
    facade_craft = min(14.0, len(facades_used) * 2.4)
    mat_craft = min(12.0, len(materials_used) * 1.6)
    app_craft = min(14.0, len(unique_appendage_kinds) * 3.4)
    crown_civic_bonus = 0.0
    if unique_appendage_kinds & CROWN_APPENDAGES:
        crown_civic_bonus += 3.0
    if unique_appendage_kinds & CIVIC_APPENDAGES:
        crown_civic_bonus += 3.0
    if twist_active:
        crown_civic_bonus += 2.5
    if taper_active:
        crown_civic_bonus += 2.0
    if compiled_arch is not None and compiled_arch.valid:
        kit_cnt = len(compiled_arch.constituent_models)
        prim_kinds = len({p["kind"] for p in compiled_arch.primitives})
        crown_civic_bonus += min(6.0, kit_cnt * 0.95) + min(4.0, prim_kinds * 0.65)
    if custom_color_count >= 3:
        crown_civic_bonus += 2.0
    elif custom_color_count >= 1:
        crown_civic_bonus += 1.0

    craft_score = int(
        max(
            0,
            min(
                98,
                round(
                    plan_craft_bonus
                    + sec_craft
                    + setback_craft
                    + facade_craft
                    + mat_craft
                    + app_craft
                    + min(18.0, crown_civic_bonus)
                ),
            ),
        )
    )

    # Tier milestone enforcement (T4 / T5 / T6)
    if tier_safe >= 4:
        if len(sections_list) < 4:
            errors.append("Tier 4+ requires >= 4 vertical sections.")
        if setback_count < 2:
            errors.append("Tier 4+ requires >= 2 true setbacks (upper_area <= 0.90 * lower_area).")
        if len(facades_used) < 2:
            errors.append("Tier 4+ requires >= 2 distinct facade styles.")
        if len(appendages_list) < 1:
            errors.append("Tier 4+ requires >= 1 architectural appendage.")
        if len(materials_used) < 3:
            errors.append("Tier 4+ requires >= 3 distinct Cyber-Sumer PBR materials.")
        if daylight_score < 55:
            errors.append(f"Tier 4+ requires daylightScore >= 55 (got {daylight_score}).")

    if tier_safe >= 5:
        if len(sections_list) < 6:
            errors.append("Tier 5+ requires >= 6 vertical sections.")
        if plan_safe == "rect":
            errors.append("Tier 5+ requires a non-plain-rect architectural plan.")
        if len(appendages_list) < 2:
            errors.append("Tier 5+ requires >= 2 architectural appendages.")
        if daylight_score < 65:
            errors.append(f"Tier 5+ requires daylightScore >= 65 (got {daylight_score}).")
        if craft_score < 72:
            errors.append(f"Tier 5+ requires craftScore >= 72 (got {craft_score}).")

    if tier_safe >= 6:
        if len(sections_list) < 8:
            errors.append("Tier 6 requires >= 8 vertical sections.")
        if plan_safe not in MONUMENTAL_PLANS:
            errors.append(f"Tier 6 requires a monumental plan ({', '.join(sorted(MONUMENTAL_PLANS))}).")
        if len(appendages_list) < 3:
            errors.append("Tier 6 requires >= 3 architectural appendages.")
        if not (unique_appendage_kinds & CROWN_APPENDAGES):
            errors.append("Tier 6 requires a monumental crown appendage (astronomical_dome, obelisk_spire, or bronze_beacon).")
        if not (unique_appendage_kinds & CIVIC_APPENDAGES):
            errors.append("Tier 6 requires a civic appendage (skybridge, hanging_garden, or water_cascade).")
        if craft_score < 82:
            errors.append(f"Tier 6 requires craftScore >= 82 (got {craft_score}).")

    # Structural notes for viewer provenance inspector
    notes.append(f"{len(sections_list)} stacked sections ({setback_count} structural setbacks), {total_height:.1f}m total.")
    notes.append(f"{len(facades_used)} facade articulations across {len(materials_used)} Cyber-Sumer PBR materials.")
    if unique_appendage_kinds:
        notes.append("Appendages: " + ", ".join(sorted(unique_appendage_kinds)) + ".")

    # Deterministic throughput multiplier rewarded for higher tiers & genuine craft
    base_mult = {1: 1.0, 2: 1.15, 3: 1.32, 4: 1.55, 5: 2.15, 6: 3.15}[tier_safe]
    craft_gain = {1: 0.05, 2: 0.12, 3: 0.22, 4: 0.35, 5: 0.65, 6: 1.10}[tier_safe]
    throughput_multiplier = round(base_mult + craft_gain * (craft_score / 100.0), 3)

    return BlueprintValidationResult(
        valid=len(errors) == 0,
        errors=errors,
        craft_score=craft_score,
        daylight_score=daylight_score,
        throughput_multiplier=throughput_multiplier,
        total_height_meters=total_height,
        blueprint_hash=bp_hash,
        structural_notes=notes,
        compute_cost=TIER_COMPUTE_COSTS[tier_safe],
    )


def _reconcile_blueprint_copy(spec: dict[str, Any]) -> None:
    """Dynamically reconcile paletteSummary & architectNote with compiled ArchCode bounds & tier (zero stale numbers!)."""
    code = spec.get("archCode")
    if not isinstance(code, str) or not code.strip():
        return
    compiled = compile_archcode(code)
    if not compiled.valid:
        return
    exact_h = compiled.bounds["height"]
    tier = int(spec.get("tier", 4))
    sec_count = len(spec.get("sections") or [])
    kits = compiled.constituent_models
    if isinstance(spec.get("paletteSummary"), str):
        # Replace any hardcoded "<N>m " prefix with exact compiled height!
        ps = re.sub(r"\b\d{2,3}m\b", f"{exact_h:.1f}m", spec["paletteSummary"])
        if f"{exact_h:.1f}m" not in ps:
            ps = f"{exact_h:.1f}m {ps[0].lower()}{ps[1:]}" if ps else f"{exact_h:.1f}m Cyber-Sumer tower"
        spec["paletteSummary"] = ps
    if isinstance(spec.get("architectNote"), str):
        # Remove misleading "eight-tier" / "six-tier" phrasing that conflicts with Tier 4/5/6!
        note = re.sub(r"\b(?:eight|seven|six|five|four)-tier\b", f"{sec_count}-section Tier {tier}", spec["architectNote"], flags=re.IGNORECASE)
        note = re.sub(r"\b\d{2,3}m\b", f"{exact_h:.1f}m", note)
        spec["architectNote"] = note


def curated_archcode_blueprints(style: str = "golden_hour") -> list[dict[str, Any]]:
    """Return legacy/Lab curated ArchCode Cyber-Sumer skyscrapers (for backward-compatible ArchCode Lab testing)."""
    specs = _crimson_basalt_catalog() if style == "kiln_twilight" else _ziggurat_metro_catalog()
    for sp in specs:
        arch = _CURATED_ARCHCODE.get(sp["id"])
        if arch:
            sp["customColors"] = dict(arch["customColors"])
            sp["archCode"] = arch["archCode"].strip()
            _reconcile_blueprint_copy(sp)
    return specs


def curated_cyber_sumer_blueprints(style: str = "golden_hour") -> list[dict[str, Any]]:
    """Return the primary curated catalog of modular_v1 Cyber-Sumer building combinations."""
    return curated_modular_blueprints(style)


_CURATED_ARCHCODE: dict[str, dict[str, Any]] = {
    # ================= ZIGGURAT METRO 01 (PROPORTIONAL 24m–50m MUSEUM-GRADE CYBER-SUMER LANDMARKS) =================
    "bp-enki-colonnade-t4": {
        "customColors": {"limestone": "#d8cab0", "cedar": "#6b4426", "verdigris": "#458576", "amberGlow": "#f2b855"},
        "archCode": """
base = mat("#d8cab0", roughness=0.80, metalness=0.05, texture="ashlar_stone")
ashlar = mat("#c8b28c", roughness=0.84, metalness=0.04, texture="ashlar_stone")
cedar = mat("#6b4426", roughness=0.82, metalness=0.04, texture="cedar_timber")
bronze = mat("#b5823b", roughness=0.30, metalness=0.72, texture="fluted_bronze")
lapis = mat("#204e84", roughness=0.26, metalness=0.18, texture="glazed_tile")
courtyard_cloister(0, 0, 0, w=20, d=18, h=7.5, color=base, trim=cedar)
colonnade_ring(0, 0, 0, r=9.2, h=7.5, count=14, color=base, accent=bronze)
arch_portal(0, 0, 9.1, w=5.6, h=6.4, d=2.0, color=base, glow="#f2b855")
ziggurat_tier(0, 7.5, 0, w=17.2, d=15.6, h=7.5, color=ashlar, trim=bronze, accent=lapis, glow="#f2b855")
lancet_window_bay(0, 8.8, 7.6, w=11.0, h=5.0, bays=4, color=bronze, glow="#f2b855")
lancet_window_bay(0, 8.8, -7.6, w=11.0, h=5.0, bays=4, color=bronze, glow="#f2b855", ry=pi)
hanging_garden_terrace(0, 15.0, 0, w=15.4, d=14.0, foliage="#3b7c46", color=base)
ziggurat_tier(0, 15.8, 0, w=13.2, d=12.0, h=6.4, color=base, trim="#458576", accent=bronze, glow="#f5c468")
wind_catcher_tower(-3.6, 22.2, 0, w=2.6, h=4.8, color=ashlar, accent=cedar)
wind_catcher_tower(3.6, 22.2, 0, w=2.6, h=4.8, color=ashlar, accent=cedar)
palm_grove_planter(-7.4, 0, 7.4, count=3, foliage="#458444", stone=base)
""",
    },
    "bp-uruk-kiln-exchange-t4": {
        "customColors": {"terracotta": "#b05234", "basalt": "#38312d", "bronze": "#b5823b", "lapis": "#22528a"},
        "archCode": """
terra = mat("#b05234", roughness=0.80, metalness=0.05, texture="terracotta_brick")
basalt = mat("#38312d", roughness=0.74, metalness=0.14, texture="kiln_basalt")
sand = mat("#cbb591", roughness=0.82, metalness=0.04, texture="ashlar_stone")
bronze = mat("#b5823b", roughness=0.30, metalness=0.72, texture="fluted_bronze")
prism(0, 0, 0, rBot=9.8, rTop=9.2, h=8.0, sides=8, material=basalt)
colonnade_ring(0, 0, 0, r=9.8, h=8.0, count=12, color=sand, accent=bronze)
flying_buttress(0, 0, 0, rInner=8.4, rOuter=11.8, h=11.0, count=4, color=basalt, accent=bronze)
prism(0, 8.0, 0, rBot=8.2, rTop=7.4, h=8.0, sides=8, material=terra)
lancet_window_bay(0, 9.2, 7.4, w=8.4, h=5.5, bays=4, color=bronze, glow="#f5a244")
lancet_window_bay(0, 9.2, -7.4, w=8.4, h=5.5, bays=4, color=bronze, glow="#f5a244", ry=pi)
prism(0, 16.0, 0, rBot=6.8, rTop=5.8, h=7.2, sides=8, material=sand)
torus(0, 16.2, 0, r=6.9, tube=0.35, rot=[pi * 0.5, 0, 0], material=bronze)
lantern_crown(0, 23.2, 0, r=4.2, h=5.2, color=bronze, glow="#f6b852")
""",
    },
    "bp-dilmun-granary-spire-t4": {
        "customColors": {"ashlar": "#ccb792", "travertine": "#dcd0b8", "verdigris": "#428474", "bronze": "#b5823b"},
        "archCode": """
ashlar = mat("#ccb792", roughness=0.84, metalness=0.03, texture="ashlar_stone")
trav = mat("#dcd0b8", roughness=0.78, metalness=0.04, texture="ashlar_stone")
verd = mat("#428474", roughness=0.42, metalness=0.48, texture="fluted_bronze")
bronze = mat("#b5823b", roughness=0.30, metalness=0.72, texture="fluted_bronze")
ziggurat_tier(0, 0, 0, w=20.0, d=20.0, h=7.5, color=ashlar, trim=bronze, accent="#6b4426", glow="#f3bd62")
colonnade_ring(0, 0, 0, r=9.8, h=7.5, count=12, color=trav, accent=bronze)
prism(0, 7.5, 0, rBot=8.4, rTop=7.6, h=7.5, sides=8, material=trav)
radial(4, lambda a, i: stepped_pylon(7.8, 7.5, 0, w=2.2, h=7.2, color=ashlar, trim=bronze, glow="#f3bd62"))
prism(0, 15.0, 0, rBot=6.8, rTop=6.0, h=6.4, sides=8, material=ashlar)
cantilever_deck(0, 21.4, 0, w=13.4, d=13.4, color=trav, accent=bronze, glow="#60c4f0")
onion_dome(0, 22.3, 0, r=4.4, h=6.0, color=verd, trim=bronze, glow="#ffe08a")
""",
    },
    "bp-nippur-scribe-hall-t4": {
        "customColors": {"travertine": "#dcd0b8", "lapis": "#20528e", "gold": "#e8d8b5", "bronze": "#b5823b"},
        "archCode": """
trav = mat("#dcd0b8", roughness=0.78, metalness=0.04, texture="ashlar_stone")
lapis = mat("#20528e", roughness=0.24, metalness=0.20, texture="glazed_tile")
gold = mat("#e8d8b5", roughness=0.46, metalness=0.22, texture="plaster_relief")
bronze = mat("#b5823b", roughness=0.30, metalness=0.72, texture="fluted_bronze")
colonnade_ring(0, 0, 0, r=10.0, h=7.5, count=14, color=trav, accent=bronze)
ziggurat_tier(0, 0, 0, w=20.0, d=16.4, h=7.5, color=trav, trim=lapis, accent=bronze, glow="#f4c064")
arch_portal(0, 0, 8.4, w=5.6, h=6.2, d=2.0, color=trav, glow="#f4c064")
ziggurat_tier(0, 7.5, 0, w=16.8, d=13.8, h=7.5, color="#c8b490", trim=lapis, accent=gold, glow="#62c4f0")
lancet_window_bay(0, 8.6, 6.8, w=10.6, h=5.0, bays=4, color=lapis, glow="#f4c064")
lancet_window_bay(0, 8.6, -6.8, w=10.6, h=5.0, bays=4, color=lapis, glow="#f4c064", ry=pi)
ziggurat_tier(0, 15.0, 0, w=13.4, d=11.0, h=6.4, color=trav, trim=bronze, accent=lapis, glow="#f4c064")
cantilever_deck(0, 21.4, 0, w=13.2, d=10.8, color=gold, accent=bronze, glow="#ffe08a")
onion_dome(0, 22.3, 0, r=4.2, h=6.0, color=lapis, trim=bronze, glow="#ffe08a")
statue_plinth(0, 0, 10.2, scale=1.0, stone=trav, bronze=bronze)
""",
    },
    "bp-ishtar-hanging-arcology-t5": {
        "customColors": {"lapis": "#1e508c", "turquoise": "#29b5c2", "verdigris": "#428675", "travertine": "#d8cab0"},
        "archCode": """
trav = mat("#d8cab0", roughness=0.78, metalness=0.04, texture="ashlar_stone")
sand = mat("#c8b28c", roughness=0.84, metalness=0.04, texture="ashlar_stone")
lapis = mat("#1e508c", roughness=0.22, metalness=0.20, texture="glazed_tile")
verd = mat("#428675", roughness=0.42, metalness=0.46, texture="fluted_bronze")
bronze = mat("#b5823b", roughness=0.30, metalness=0.72, texture="fluted_bronze")
turq = mat("#29b5c2", roughness=0.10, metalness=0.20, emissive="#1b8a99", emissiveIntensity=0.45, opacity=0.68, texture="mullioned_glass")
colonnade_ring(0, 0, 0, r=12.6, h=7.5, count=16, color=trav, accent=bronze)
ziggurat_tier(0, 0, 0, w=24.0, d=24.0, h=7.5, color=trav, trim=bronze, accent=lapis, glow="#f5be60")
arch_portal(0, 0, 12.2, w=6.8, h=6.4, d=2.4, color=lapis, glow="#f5be60")
ziggurat_tier(0, 7.5, 0, w=20.4, d=20.4, h=7.2, color=sand, trim=verd, accent=lapis, glow="#f5be60")
hanging_garden_terrace(0, 14.7, 0, w=19.2, d=19.2, foliage="#3b7f47", color=trav)
ziggurat_tier(0, 15.6, 0, w=16.8, d=16.8, h=7.0, color=lapis, trim=bronze, accent="#e8d8b5", glow="#60c4f0")
lancet_window_bay(0, 16.6, 8.2, w=10.8, h=4.8, bays=4, color=bronze, glow="#f5be60")
lancet_window_bay(0, 16.6, -8.2, w=10.8, h=4.8, bays=4, color=bronze, glow="#f5be60", ry=pi)
water_cascade_basin(0, 22.6, 0, rx=7.4, rz=7.4, h=8.0, water=turq, stone=lapis)
ziggurat_tier(0, 23.2, 0, w=13.2, d=13.2, h=6.4, color=trav, trim=bronze, accent=verd, glow="#f8ca72")
onion_dome(0, 29.6, 0, r=4.8, h=7.2, color=verd, trim=bronze, glow="#ffe28e")
""",
    },
    "bp-lagash-twin-citadel-t5": {
        "customColors": {"obsidian": "#223040", "bronze": "#b8843c", "sandstone": "#cbb692", "lapis": "#20508a"},
        "archCode": """
sand = mat("#cbb692", roughness=0.82, metalness=0.04, texture="ashlar_stone")
trav = mat("#dbd0b8", roughness=0.78, metalness=0.04, texture="ashlar_stone")
lapis = mat("#20508a", roughness=0.22, metalness=0.20, texture="glazed_tile")
obs = mat("#223040", roughness=0.14, metalness=0.48, opacity=0.62, texture="mullioned_glass")
bronze = mat("#b8843c", roughness=0.28, metalness=0.74, texture="fluted_bronze")
ziggurat_tier(0, 0, 0, w=26.0, d=18.4, h=7.5, color=sand, trim=bronze, accent=lapis, glow="#f4bc5c")
arch_portal(0, 0, 9.2, w=7.6, h=6.4, d=2.4, color=sand, glow="#f4bc5c")
for sx in (-6.8, 6.8):
    ziggurat_tier(sx, 7.5, 0, w=10.4, d=12.4, h=8.5, color=trav, trim=bronze, accent=lapis, glow="#f4bc5c")
    diagrid_shell(sx, 16.0, 0, r=4.8, h=8.5, ribs=6, color=bronze, glass=obs, glow="#64c8f6")
    ziggurat_tier(sx, 24.5, 0, w=7.8, d=9.2, h=6.8, color=sand, trim=bronze, accent=lapis, glow="#f8ca72")
    lantern_crown(sx, 31.3, 0, r=3.0, h=4.8, color=bronze, glow="#ffe292")
skybridge_span(0, 18.5, 0, span=14.0, h=4.0, d=4.6, color=bronze, glass=obs, glow="#ffd470")
aqueduct_arcade(0, 0, -9.0, span=14.0, h=6.0, arches=4, stone=sand)
""",
    },
    "bp-eridu-atrium-nexus-t5": {
        "customColors": {"atriumGlass": "#264660", "lapis": "#20528e", "alabaster": "#e8dac0", "bronze": "#b5823b"},
        "archCode": """
trav = mat("#d8cab0", roughness=0.78, metalness=0.04, texture="ashlar_stone")
lapis = mat("#20528e", roughness=0.24, metalness=0.20, texture="glazed_tile")
alab = mat("#e8dac0", roughness=0.52, metalness=0.18, texture="plaster_relief")
glass = mat("#264660", roughness=0.12, metalness=0.46, opacity=0.58, texture="mullioned_glass")
bronze = mat("#b5823b", roughness=0.30, metalness=0.72, texture="fluted_bronze")
courtyard_cloister(0, 0, 0, w=24.0, d=24.0, h=7.5, color=trav, trim="#6b4426")
colonnade_ring(0, 0, 0, r=11.8, h=7.5, count=14, color=trav, accent=bronze)
courtyard_cloister(0, 7.5, 0, w=20.4, d=20.4, h=7.5, color=lapis, trim=alab)
hanging_garden_terrace(0, 15.0, 0, w=19.2, d=19.2, foliage="#3e844a", color=trav)
diagrid_shell(0, 15.8, 0, r=8.2, h=9.6, ribs=8, color=bronze, glass=glass, glow="#ffd878")
cantilever_deck(0, 25.4, 0, w=16.0, d=16.0, color=alab, accent=bronze, glow="#ffe08c")
prism(0, 26.2, 0, rBot=6.4, rTop=5.6, h=7.2, sides=8, material=alab)
helical_stair_ribbon(0, 7.5, 0, r=10.0, h=17.5, turns=1.25, color=bronze, trim=alab)
wind_catcher_tower(0, 33.4, 0, w=3.6, h=4.8, color=trav, accent="#458576")
""",
    },
    "bp-shamash-triwing-foundry-t5": {
        "customColors": {"kilnClay": "#b25232", "basalt": "#352e2b", "sandstone": "#cbb692", "bronze": "#b8843c"},
        "archCode": """
clay = mat("#b25232", roughness=0.80, metalness=0.05, texture="terracotta_brick")
basalt = mat("#352e2b", roughness=0.74, metalness=0.14, texture="kiln_basalt")
sand = mat("#cbb692", roughness=0.82, metalness=0.04, texture="ashlar_stone")
bronze = mat("#b8843c", roughness=0.28, metalness=0.74, texture="fluted_bronze")
colonnade_ring(0, 0, 0, r=11.4, h=7.5, count=12, color=sand, accent=bronze)
for i in range(4):
    y = i * 7.2
    ang = i * 0.14
    r = 10.6 - i * 1.45
    pts = [[cos(ang + (k / 6.0) * tau) * (r if k % 2 == 0 else r * 0.60), sin(ang + (k / 6.0) * tau) * (r if k % 2 == 0 else r * 0.60)] for k in range(6)]
    extrude_polygon(0, y, 0, pts, 7.2, material=basalt if i % 2 == 0 else clay)
    torus(0, y + 6.8, 0, r * 0.66, 0.28, rot=[pi * 0.5, 0, 0], material=mat("#f5b048", emissive="#f5b048", emissiveIntensity=1.35))
flying_buttress(0, 0, 0, rInner=9.0, rOuter=12.6, h=12.5, count=3, color=basalt, accent=bronze)
solar_vane_array(0, 28.8, 0, r=5.4, count=6, color=bronze, glow="#ffd472")
obelisk_finial(0, 29.0, 0, w=4.0, h=9.0, color="#e8d8b5", glow="#ffe28a")
""",
    },
    # --- TIER 6 PROPORTIONAL SOVEREIGN LANDMARKS (43m–47m for ~900k–1M score city; Studio allows up to 260m for 5B+!) ---
    "bp-anu-celestial-ziggurat-t6": {
        "customColors": {"travertine": "#d8cab0", "celestialLapis": "#1e4f8c", "verdigris": "#428474", "bronze": "#ba863c"},
        "archCode": """
trav = mat("#d8cab0", roughness=0.78, metalness=0.04, texture="ashlar_stone")
sand = mat("#c8b28c", roughness=0.84, metalness=0.04, texture="ashlar_stone")
lapis = mat("#1e4f8c", roughness=0.22, metalness=0.20, texture="glazed_tile")
verd = mat("#428474", roughness=0.40, metalness=0.48, texture="fluted_bronze")
bronze = mat("#ba863c", roughness=0.28, metalness=0.76, texture="fluted_bronze")
gold = mat("#e8d8b5", roughness=0.46, metalness=0.24, texture="plaster_relief")
turq = mat("#29b5c2", roughness=0.10, metalness=0.18, emissive="#1b8a99", emissiveIntensity=0.45, opacity=0.68, texture="mullioned_glass")
colonnade_ring(0, 0, 0, r=14.6, h=7.5, count=16, color=trav, accent=bronze)
ziggurat_tier(0, 0, 0, w=28.0, d=28.0, h=8.0, color=trav, trim=bronze, accent=lapis, glow="#f5be60")
arch_portal(0, 0, 14.0, w=7.4, h=6.8, d=2.6, color=lapis, glow="#f5be60")
ziggurat_tier(0, 8.0, 0, w=23.6, d=23.6, h=7.5, color=sand, trim=lapis, accent=bronze, glow="#f5be60")
flying_buttress(0, 0, 0, rInner=12.4, rOuter=16.4, h=14.0, count=4, color=trav, accent=bronze)
hanging_garden_terrace(0, 15.5, 0, w=22.4, d=22.4, foliage="#3b7e47", color=trav)
ziggurat_tier(0, 16.5, 0, w=19.2, d=19.2, h=7.5, color=lapis, trim=gold, accent=bronze, glow="#62c6f4")
lancet_window_bay(0, 17.6, 9.4, w=12.0, h=5.0, bays=4, color=bronze, glow="#f5be60")
lancet_window_bay(0, 17.6, -9.4, w=12.0, h=5.0, bays=4, color=bronze, glow="#f5be60", ry=pi)
water_cascade_basin(0, 24.0, 0, rx=8.6, rz=8.6, h=8.5, water=turq, stone=lapis)
ziggurat_tier(0, 24.6, 0, w=15.0, d=15.0, h=7.0, color=gold, trim=verd, accent=bronze, glow="#ffd472")
ziggurat_tier(0, 31.6, 0, w=11.4, d=11.4, h=6.0, color=trav, trim=bronze, accent=lapis, glow="#ffe08c")
geodesic_dome(0, 37.6, 0, r=4.8, h=5.2, color=bronze, glow="#72d2ff")
observatory_armillary(0, 42.0, 0, r=2.3, color=bronze, glow="#ffe698")
""",
    },
    "bp-babylon-twin-skybridge-t6": {
        "customColors": {"basalt": "#352f2c", "travertine": "#d8cab0", "lapis": "#20528e", "bronze": "#ba863c"},
        "archCode": """
basalt = mat("#352f2c", roughness=0.74, metalness=0.14, texture="kiln_basalt")
trav = mat("#d8cab0", roughness=0.78, metalness=0.04, texture="ashlar_stone")
lapis = mat("#20528e", roughness=0.22, metalness=0.20, texture="glazed_tile")
gold = mat("#e8d8b5", roughness=0.46, metalness=0.22, texture="plaster_relief")
obs = mat("#1f2c3c", roughness=0.14, metalness=0.52, opacity=0.60, texture="mullioned_glass")
bronze = mat("#ba863c", roughness=0.28, metalness=0.76, texture="fluted_bronze")
ziggurat_tier(0, 0, 0, w=30.0, d=21.0, h=8.0, color=basalt, trim=bronze, accent=lapis, glow="#f5bc5c")
arch_portal(0, 0, 10.6, w=9.2, h=6.8, d=3.0, color=basalt, glow="#f5bc5c")
for sx in (-8.4, 8.4):
    ziggurat_tier(sx, 8.0, 0, w=11.2, d=15.0, h=9.0, color=trav, trim=bronze, accent=lapis, glow="#f5bc5c")
    diagrid_shell(sx, 17.0, 0, r=5.0, h=9.5, ribs=6, color=bronze, glass=obs, glow="#62c6f4")
    ziggurat_tier(sx, 26.5, 0, w=8.8, d=11.4, h=8.5, color=lapis, trim=gold, accent=bronze, glow="#ffd470")
    onion_dome(sx, 35.0, 0, r=3.8, h=7.8, color="#428474", trim=bronze, glow="#ffe698")
skybridge_span(0, 20.0, 0, span=17.0, h=4.2, d=5.0, color=bronze, glass=obs, glow="#ffd470")
skybridge_span(0, 30.5, 0, span=16.6, h=3.6, d=4.2, color=gold, glass=obs, glow="#ffe08c")
hanging_garden_terrace(0, 24.4, 0, w=12.6, d=6.2, foliage="#3b7f47", color=trav)
""",
    },
    "bp-euphrates-cruciform-crown-t6": {
        "customColors": {"sandstone": "#cbb692", "terracotta": "#b05234", "lapis": "#20528e", "gold": "#e8d8b5"},
        "archCode": """
sand = mat("#cbb692", roughness=0.82, metalness=0.04, texture="ashlar_stone")
trav = mat("#d8cab0", roughness=0.78, metalness=0.04, texture="ashlar_stone")
terra = mat("#b05234", roughness=0.80, metalness=0.05, texture="terracotta_brick")
lapis = mat("#20528e", roughness=0.22, metalness=0.20, texture="glazed_tile")
gold = mat("#e8d8b5", roughness=0.46, metalness=0.22, texture="plaster_relief")
bronze = mat("#ba863c", roughness=0.28, metalness=0.74, texture="fluted_bronze")
colonnade_ring(0, 0, 0, r=13.4, h=7.5, count=16, color=sand, accent=bronze)
y = 0.0
for span, thick, h, col in [(26.0, 10.6, 8.0, sand), (22.0, 9.2, 7.6, trav), (18.4, 7.8, 7.4, terra), (14.8, 6.4, 7.0, lapis), (11.4, 5.2, 6.0, gold)]:
    box(0, y, 0, span, h, thick, material=col)
    box(0, y, 0, thick, h, span, material=col)
    box(0, y + h - 0.5, 0, span * 1.03, 0.5, thick * 1.03, material=bronze)
    y += h
flying_buttress(0, 0, 0, rInner=11.4, rOuter=15.0, h=13.5, count=4, color=sand, accent=bronze)
water_cascade_basin(0, 15.6, 0, rx=9.4, rz=9.4, h=7.5, stone=lapis)
hanging_garden_terrace(0, 23.0, 0, w=16.8, d=16.8, foliage="#3b7f47", color=sand)
ribbed_spire(0, 36.0, 0, r=3.8, h=9.5, color=gold, glow="#ffe698")
""",
    },
    "bp-nanna-solar-atrium-t6": {
        "customColors": {"lapis": "#1e5292", "crystal": "#5ec6ea", "alabaster": "#eae0c6", "verdigris": "#428675"},
        "archCode": """
trav = mat("#d8cab0", roughness=0.78, metalness=0.04, texture="ashlar_stone")
lapis = mat("#1e5292", roughness=0.22, metalness=0.20, texture="glazed_tile")
obs = mat("#1e3044", roughness=0.12, metalness=0.48, opacity=0.58, texture="mullioned_glass")
bronze = mat("#ba863c", roughness=0.28, metalness=0.74, texture="fluted_bronze")
slices = [
    {"y": i * 7.2, "points": [[cos(i * 0.12 + (k / 8.0) * tau) * (13.6 - i * 1.65), sin(i * 0.12 + (k / 8.0) * tau) * (13.6 - i * 1.65)] for k in range(8)]}
    for i in range(6)
]
loft(0, 0, 0, slices[:3], material=trav)
loft(0, 0, 0, slices[2:], material=obs)
colonnade_ring(0, 0, 0, r=13.2, h=7.2, count=14, color=trav, accent=lapis)
hanging_garden_terrace(0, 14.4, 0, w=21.2, d=21.2, foliage="#3d8248", color=trav)
solar_vane_array(0, 28.8, 0, r=8.2, count=8, color=bronze, glow="#62c8f4")
crystalline_prism_crown(0, 36.0, 0, r=4.6, h=9.5, color="#5ec6ea", glow="#9ce8ff")
""",
    },
    # ================= CRIMSON BASALT ARCOLOGY 02 (PROPORTIONAL 22m–45m VOLCANIC BASALT & VERDIGRIS LANDMARKS) =================
    "bp-basalt-forge-keep-t4": {
        "customColors": {"basalt": "#332d2a", "terracotta": "#ab4e30", "verdigris": "#3f8676", "bronze": "#b5823b"},
        "archCode": """
basalt = mat("#332d2a", roughness=0.74, metalness=0.14, texture="kiln_basalt")
terra = mat("#ab4e30", roughness=0.80, metalness=0.05, texture="terracotta_brick")
verd = mat("#3f8676", roughness=0.42, metalness=0.46, texture="fluted_bronze")
bronze = mat("#b5823b", roughness=0.28, metalness=0.74, texture="fluted_bronze")
prism(0, 0, 0, rBot=10.0, rTop=9.2, h=8.0, sides=8, material=basalt)
flying_buttress(0, 0, 0, rInner=8.6, rOuter=12.0, h=11.0, count=4, color=basalt, accent=terra)
diagrid_shell(0, 8.0, 0, r=7.8, h=8.0, ribs=6, color=bronze, glow="#f49844")
prism(0, 16.0, 0, rBot=6.6, rTop=5.6, h=7.0, sides=8, material=terra)
lantern_crown(0, 23.0, 0, r=3.8, h=5.0, color=verd, glow="#ff8c42")
""",
    },
    "bp-verdigris-foundry-t4": {
        "customColors": {"verdigris": "#3f8878", "crimsonClay": "#b04e30", "basalt": "#332d2a", "bronze": "#b5823b"},
        "archCode": """
verd = mat("#3f8878", roughness=0.42, metalness=0.46, texture="fluted_bronze")
clay = mat("#b04e30", roughness=0.80, metalness=0.05, texture="terracotta_brick")
basalt = mat("#332d2a", roughness=0.74, metalness=0.14, texture="kiln_basalt")
bronze = mat("#b5823b", roughness=0.28, metalness=0.74, texture="fluted_bronze")
courtyard_cloister(0, 0, 0, w=20.0, d=17.4, h=7.5, color=basalt, trim=verd)
ziggurat_tier(0, 7.5, 0, w=17.0, d=14.6, h=7.5, color=clay, trim=bronze, accent=basalt, glow="#ff8a40")
cantilever_deck(0, 15.0, 0, w=16.4, d=14.0, color=basalt, accent=verd, glow="#f6b258")
ziggurat_tier(0, 15.8, 0, w=13.4, d=11.4, h=6.8, color=basalt, trim=verd, accent=bronze, glow="#f6b258")
onion_dome(0, 22.6, 0, r=4.4, h=7.2, color=verd, trim=bronze, glow="#ffd074")
""",
    },
    "bp-cinder-citadel-t4": {
        "customColors": {"cinder": "#b24e30", "tealGlow": "#52c6bc", "basalt": "#332d2a", "bronze": "#b5823b"},
        "archCode": """
cinder = mat("#b24e30", roughness=0.80, metalness=0.05, texture="terracotta_brick")
basalt = mat("#332d2a", roughness=0.74, metalness=0.14, texture="kiln_basalt")
obs = mat("#1f2834", roughness=0.14, metalness=0.52, opacity=0.62, texture="mullioned_glass")
bronze = mat("#b5823b", roughness=0.28, metalness=0.74, texture="fluted_bronze")
for i, (r, h, col) in enumerate([(9.6, 7.5, cinder), (8.0, 7.5, basalt), (6.4, 7.0, obs), (5.0, 6.0, cinder)]):
    y = [0, 7.5, 15.0, 22.0][i]
    prism(0, y, 0, rBot=r, rTop=r * 0.92, h=h, sides=6, rot=i * 0.14, material=col)
    torus(0, y + h * 0.5, 0, r * 0.96, 0.24, rot=[pi * 0.5, 0, 0], material=mat("#52c6bc" if i == 2 else "#f5843c", emissive="#52c6bc" if i == 2 else "#f5843c", emissiveIntensity=1.4))
radial(3, lambda a, i: stepped_pylon(7.6, 0, 0, w=2.2, h=8.5, color=basalt, trim=bronze, glow="#f5843c"))
hanging_garden_terrace(0, 28.0, 0, w=10.4, d=10.4, foliage="#3f8876", color=cinder)
""",
    },
    "bp-obsidian-triwing-t5": {
        "customColors": {"obsidian": "#1c2532", "crimson": "#b24c2e", "verdigris": "#428c7a", "bronze": "#b8843c"},
        "archCode": """
obs = mat("#1c2532", roughness=0.12, metalness=0.56, opacity=0.62, texture="mullioned_glass")
crimson = mat("#b24c2e", roughness=0.80, metalness=0.05, texture="terracotta_brick")
basalt = mat("#332d2a", roughness=0.74, metalness=0.14, texture="kiln_basalt")
bronze = mat("#b8843c", roughness=0.28, metalness=0.74, texture="fluted_bronze")
for i in range(4):
    y = i * 8.0
    r = 11.4 - i * 1.65
    ang = i * 0.16
    pts = [[cos(ang + (k / 6.0) * tau) * (r if k % 2 == 0 else r * 0.58), sin(ang + (k / 6.0) * tau) * (r if k % 2 == 0 else r * 0.58)] for k in range(6)]
    extrude_polygon(0, y, 0, pts, 8.0, material=obs if i == 2 else (crimson if i == 1 else basalt))
flying_buttress(0, 0, 0, rInner=9.4, rOuter=13.0, h=13.0, count=3, color=basalt, accent=bronze)
hanging_garden_terrace(0, 16.0, 0, w=16.8, d=16.8, foliage="#428c7a", color=basalt)
obelisk_finial(0, 32.0, 0, w=4.0, h=9.5, color=bronze, glow="#ffd878")
""",
    },
    "bp-nergal-atrium-forge-t5": {
        "customColors": {"basalt": "#312b29", "copper": "#428e7c", "crimson": "#b04e30", "bronze": "#b8843c"},
        "archCode": """
basalt = mat("#312b29", roughness=0.74, metalness=0.14, texture="kiln_basalt")
crimson = mat("#b04e30", roughness=0.80, metalness=0.05, texture="terracotta_brick")
copper = mat("#428e7c", roughness=0.40, metalness=0.48, texture="fluted_bronze")
bronze = mat("#b8843c", roughness=0.28, metalness=0.74, texture="fluted_bronze")
courtyard_cloister(0, 0, 0, w=24.0, d=24.0, h=8.0, color=basalt, trim=crimson)
courtyard_cloister(0, 8.0, 0, w=20.6, d=20.6, h=8.0, color=crimson, trim=bronze)
water_cascade_basin(0, 16.0, 0, rx=9.6, rz=9.6, h=8.0, stone=copper)
diagrid_shell(0, 16.8, 0, r=8.2, h=10.2, ribs=8, color=copper, glow="#56ccc2")
cantilever_deck(0, 27.0, 0, w=15.8, d=15.8, color=crimson, accent=bronze, glow="#ffc464")
prism(0, 27.8, 0, rBot=6.2, rTop=5.4, h=7.2, sides=8, material=copper)
onion_dome(0, 35.0, 0, r=4.8, h=7.8, color=copper, trim=bronze, glow="#ffe08c")
""",
    },
    "bp-crimson-ziggurat-crown-t6": {
        "customColors": {"volcanicBasalt": "#2f2927", "crimsonKiln": "#b44a2c", "verdigris": "#408f7c", "bronze": "#b8843c"},
        "archCode": """
basalt = mat("#2f2927", roughness=0.74, metalness=0.14, texture="kiln_basalt")
crimson = mat("#b44a2c", roughness=0.80, metalness=0.05, texture="terracotta_brick")
verd = mat("#408f7c", roughness=0.40, metalness=0.48, texture="fluted_bronze")
bronze = mat("#b8843c", roughness=0.28, metalness=0.76, texture="fluted_bronze")
colonnade_ring(0, 0, 0, r=14.2, h=7.5, count=16, color=basalt, accent=bronze)
ziggurat_tier(0, 0, 0, w=27.0, d=27.0, h=8.0, color=basalt, trim=verd, accent=crimson, glow="#ff8038")
arch_portal(0, 0, 13.6, w=7.2, h=6.8, d=2.6, color=crimson, glow="#ff8038")
ziggurat_tier(0, 8.0, 0, w=22.6, d=22.6, h=7.6, color=crimson, trim=bronze, accent=basalt, glow="#ff9242")
flying_buttress(0, 0, 0, rInner=12.0, rOuter=15.8, h=14.0, count=4, color=basalt, accent=bronze)
hanging_garden_terrace(0, 15.6, 0, w=21.0, d=21.0, foliage="#408f7c", color=basalt)
ziggurat_tier(0, 16.6, 0, w=18.0, d=18.0, h=7.4, color=basalt, trim=verd, accent=bronze, glow="#54ccc2")
water_cascade_basin(0, 24.0, 0, rx=8.2, rz=8.2, h=8.0, stone=verd)
ziggurat_tier(0, 24.8, 0, w=14.0, d=14.0, h=7.0, color=crimson, trim=bronze, accent=verd, glow="#ffbc58")
ziggurat_tier(0, 31.8, 0, w=10.6, d=10.6, h=6.2, color=basalt, trim=verd, accent=bronze, glow="#ffd472")
lantern_crown(0, 38.0, 0, r=4.2, h=6.2, color=bronze, glow="#ffe08c")
""",
    },
    "bp-obsidian-twin-arch-t6": {
        "customColors": {"obsidian": "#1b2430", "crimson": "#b44c2e", "bronze": "#ba843a", "verdigris": "#408f7c"},
        "archCode": """
basalt = mat("#2f2927", roughness=0.74, metalness=0.14, texture="kiln_basalt")
crimson = mat("#b44c2e", roughness=0.80, metalness=0.05, texture="terracotta_brick")
verd = mat("#408f7c", roughness=0.40, metalness=0.48, texture="fluted_bronze")
obs = mat("#1b2430", roughness=0.12, metalness=0.58, opacity=0.60, texture="mullioned_glass")
bronze = mat("#ba843a", roughness=0.28, metalness=0.76, texture="fluted_bronze")
ziggurat_tier(0, 0, 0, w=29.0, d=20.0, h=8.0, color=basalt, trim=bronze, accent=crimson, glow="#ff8038")
arch_portal(0, 0, 10.2, w=8.8, h=7.0, d=2.8, color=basalt, glow="#ff8038")
for sx in (-8.2, 8.2):
    ziggurat_tier(sx, 8.0, 0, w=11.0, d=14.4, h=9.0, color=crimson, trim=bronze, accent=basalt, glow="#ff9644")
    diagrid_shell(sx, 17.0, 0, r=4.8, h=10.0, ribs=6, color=bronze, glass=obs, glow="#56ccc2")
    ziggurat_tier(sx, 27.0, 0, w=8.2, d=10.6, h=8.0, color=verd, trim=bronze, accent=basalt, glow="#ffd474")
    ribbed_spire(sx, 35.0, 0, r=3.2, h=9.5, color=bronze, glow="#ffe698")
skybridge_span(0, 20.0, 0, span=16.6, h=4.2, d=4.8, color=bronze, glass=obs, glow="#ffb054")
hanging_garden_terrace(0, 24.4, 0, w=12.4, d=6.0, foliage="#408f7c", color=basalt)
""",
    },
    "bp-copper-cruciform-observatory-t6": {
        "customColors": {"patina": "#40907e", "basalt": "#2f2927", "crimson": "#b44c2e", "cyanGlow": "#62d4cc"},
        "archCode": """
patina = mat("#40907e", roughness=0.40, metalness=0.48, texture="fluted_bronze")
basalt = mat("#2f2927", roughness=0.74, metalness=0.14, texture="kiln_basalt")
crimson = mat("#b44c2e", roughness=0.80, metalness=0.05, texture="terracotta_brick")
obs = mat("#1c2634", roughness=0.12, metalness=0.56, opacity=0.60, texture="mullioned_glass")
bronze = mat("#ba843a", roughness=0.28, metalness=0.76, texture="fluted_bronze")
colonnade_ring(0, 0, 0, r=13.0, h=7.5, count=16, color=basalt, accent=patina)
y = 0.0
for span, thick, h, col in [(25.0, 10.2, 8.0, basalt), (21.2, 8.8, 7.6, crimson), (17.6, 7.4, 7.2, basalt), (14.2, 6.2, 6.8, obs), (11.0, 5.0, 6.2, patina)]:
    box(0, y, 0, span, h, thick, material=col)
    box(0, y, 0, thick, h, span, material=col)
    box(0, y + h - 0.45, 0, span * 1.03, 0.45, thick * 1.03, material=bronze)
    y += h
flying_buttress(0, 0, 0, rInner=11.0, rOuter=14.6, h=13.5, count=4, color=basalt, accent=patina)
water_cascade_basin(0, 15.6, 0, rx=9.0, rz=9.0, h=7.5, stone=patina)
cantilever_deck(0, 29.6, 0, w=14.8, d=14.8, color=basalt, accent=bronze, glow="#ffd67c")
geodesic_dome(0, 35.8, 0, r=4.8, h=5.2, color=patina, glow="#62d4cc")
observatory_armillary(0, 40.4, 0, r=2.4, color=bronze, glow="#ffe698")
""",
    },
}


def _sec(
    wr: float,
    dr: float,
    h: float,
    facade: str,
    win: str,
    p: str,
    t: str,
    a: str,
    em: str = "#f5b855",
    ox: float = 0.0,
    oz: float = 0.0,
    twist: float = 0.0,
    taper: float = 1.0,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "widthRatio": wr,
        "depthRatio": dr,
        "height": h,
        "facade": facade,
        "windowPattern": win,
        "materialPrimary": p,
        "materialTrim": t,
        "materialAccent": a,
        "emissiveColor": em,
    }
    if ox != 0.0:
        out["offsetX"] = ox
    if oz != 0.0:
        out["offsetZ"] = oz
    if twist != 0.0:
        out["twistDeg"] = twist
    if taper != 1.0:
        out["taperTop"] = taper
    return out


def _ziggurat_metro_catalog() -> list[dict[str, Any]]:
    """12 distinct Tier 4-6 Cyber-Sumer skyscrapers spanning ALL 9 plans, 8 facades, 5 windows, 10 appendages & 10 materials."""
    return [
        # --- TIER 4 (32..68m) ---
        {
            "id": "bp-enki-colonnade-t4",
            "name": "Enki Trade Colonnade",
            "tier": 4,
            "plan": "u_courtyard",
            "baseWidth": 20,
            "baseDepth": 18,
            "sections": [
                _sec(1.0, 1.0, 12, "colonnade_arcade", "grand_arch_bays", "travertine", "burnished_bronze", "glazed_lapis", "#f6c164"),
                _sec(0.86, 0.86, 13, "fluted_ribs", "amber_lanterns", "sandstone_ashlar", "fired_terracotta", "burnished_bronze", "#f5b855"),
                _sec(0.72, 0.72, 12, "hanging_terrace", "amber_lanterns", "travertine", "cedar_lattice", "verdigris_copper", "#f8cb74"),
                _sec(0.56, 0.56, 11, "carved_relief", "observatory_oculus", "alabaster_gold", "burnished_bronze", "glazed_lapis", "#ffe08a", taper=0.88),
            ],
            "appendages": [
                {"kind": "hanging_garden", "atSection": 2, "scale": 1.0, "material": "verdigris_copper"},
                {"kind": "wind_catcher", "atSection": 3, "scale": 0.95, "material": "sandstone_ashlar"},
            ],
            "paletteSummary": "Travertine limestone, cedar lattice & burnished bronze",
            "architectNote": "Open U-courtyard exchange bringing shaded breeze and daylight deep into merchant floors.",
        },
        {
            "id": "bp-uruk-kiln-exchange-t4",
            "name": "Uruk Kiln Exchange",
            "tier": 4,
            "plan": "hex_prism",
            "baseWidth": 18,
            "baseDepth": 18,
            "sections": [
                _sec(1.0, 1.0, 13, "carved_relief", "furnace_slits", "fired_terracotta", "kiln_basalt", "burnished_bronze", "#ff9e44"),
                _sec(0.86, 0.86, 14, "vertical_fins", "amber_lanterns", "sandstone_ashlar", "fired_terracotta", "burnished_bronze", "#f7b552"),
                _sec(0.72, 0.72, 13, "stepped_curtain", "lapis_strips", "fired_terracotta", "burnished_bronze", "glazed_lapis", "#6ec8f5", twist=6.0),
                _sec(0.56, 0.56, 12, "bronze_diagrid", "amber_lanterns", "kiln_basalt", "alabaster_gold", "burnished_bronze", "#ffbb55", taper=0.85),
            ],
            "appendages": [
                {"kind": "buttresses", "atSection": 0, "scale": 1.0, "material": "kiln_basalt"},
                {"kind": "bronze_beacon", "atSection": 3, "scale": 1.0, "material": "burnished_bronze"},
            ],
            "paletteSummary": "Fired terracotta, kiln basalt & bronze diagrid",
            "architectNote": "Hexagonal thermal stack channeling kiln warmth into upper foundry lofts.",
        },
        {
            "id": "bp-dilmun-granary-spire-t4",
            "name": "Dilmun Granary Spire",
            "tier": 4,
            "plan": "chamfered_oct",
            "baseWidth": 19,
            "baseDepth": 19,
            "sections": [
                _sec(1.0, 1.0, 14, "colonnade_arcade", "grand_arch_bays", "sandstone_ashlar", "travertine", "cedar_lattice", "#f7c46c"),
                _sec(0.84, 0.84, 15, "recessed_lancet", "amber_lanterns", "travertine", "cedar_lattice", "burnished_bronze", "#f4b956"),
                _sec(0.70, 0.70, 14, "fluted_ribs", "lapis_strips", "alabaster_gold", "glazed_lapis", "burnished_bronze", "#60c4f0"),
                _sec(0.52, 0.52, 12, "hanging_terrace", "observatory_oculus", "travertine", "verdigris_copper", "alabaster_gold", "#ffe28c", taper=0.86),
            ],
            "appendages": [
                {"kind": "cantilever_balcony", "atSection": 2, "scale": 1.0, "material": "cedar_lattice"},
                {"kind": "corner_turrets", "atSection": 1, "scale": 0.9, "material": "travertine"},
            ],
            "paletteSummary": "Sandstone ashlar, alabaster gold & verdigris copper",
            "architectNote": "Chamfered octagonal granary tower crowned with cedar observation terraces.",
        },
        {
            "id": "bp-nippur-scribe-hall-t4",
            "name": "Nippur Scribe Archive",
            "tier": 4,
            "plan": "rect",
            "baseWidth": 20,
            "baseDepth": 16,
            "sections": [
                _sec(1.0, 1.0, 13, "colonnade_arcade", "grand_arch_bays", "travertine", "glazed_lapis", "burnished_bronze", "#f5c56b"),
                _sec(0.84, 0.84, 13, "recessed_lancet", "lapis_strips", "sandstone_ashlar", "glazed_lapis", "alabaster_gold", "#6acbf7"),
                _sec(0.70, 0.70, 12, "vertical_fins", "amber_lanterns", "travertine", "cedar_lattice", "burnished_bronze", "#f4be5e"),
                _sec(0.55, 0.55, 11, "carved_relief", "observatory_oculus", "alabaster_gold", "glazed_lapis", "burnished_bronze", "#ffe494"),
            ],
            "appendages": [
                {"kind": "wind_catcher", "atSection": 3, "scale": 1.0, "material": "travertine"},
                {"kind": "cantilever_balcony", "atSection": 2, "scale": 0.95, "material": "burnished_bronze"},
            ],
            "paletteSummary": "Travertine, glazed lapis & carved cedar",
            "architectNote": "Stepped rectilinear tablet archive with passive wind-catchers over reading rooms.",
        },
        # --- TIER 5 (68..125m) ---
        {
            "id": "bp-ishtar-hanging-arcology-t5",
            "name": "Ishtar Hanging Arcology",
            "tier": 5,
            "plan": "battered_ziggurat",
            "baseWidth": 26,
            "baseDepth": 26,
            "sections": [
                _sec(1.0, 1.0, 16, "colonnade_arcade", "grand_arch_bays", "travertine", "glazed_lapis", "burnished_bronze", "#f6c164", taper=0.94),
                _sec(0.88, 0.88, 16, "hanging_terrace", "amber_lanterns", "sandstone_ashlar", "verdigris_copper", "glazed_lapis", "#f5be5b", taper=0.93),
                _sec(0.76, 0.76, 16, "fluted_ribs", "lapis_strips", "glazed_lapis", "alabaster_gold", "burnished_bronze", "#60c8f5", taper=0.92),
                _sec(0.65, 0.65, 15, "hanging_terrace", "grand_arch_bays", "travertine", "verdigris_copper", "alabaster_gold", "#f8cb74", taper=0.92),
                _sec(0.54, 0.54, 15, "bronze_diagrid", "amber_lanterns", "smoked_obsidian_glass", "burnished_bronze", "alabaster_gold", "#ffd270", taper=0.90),
                _sec(0.42, 0.42, 14, "carved_relief", "observatory_oculus", "alabaster_gold", "glazed_lapis", "burnished_bronze", "#ffe494", taper=0.84),
            ],
            "appendages": [
                {"kind": "hanging_garden", "atSection": 1, "scale": 1.15, "material": "verdigris_copper"},
                {"kind": "water_cascade", "atSection": 3, "scale": 1.05, "material": "glazed_lapis"},
                {"kind": "astronomical_dome", "atSection": 5, "scale": 1.0, "material": "verdigris_copper"},
            ],
            "paletteSummary": "Battered ziggurat limestone, glazed lapis & cascading aqueduct gardens",
            "architectNote": "Six-tier Neo-Sumerian garden ziggurat integrating gravity-fed turquoise cascades.",
        },
        {
            "id": "bp-lagash-twin-citadel-t5",
            "name": "Lagash Twin Spire Citadel",
            "tier": 5,
            "plan": "twin_tower",
            "baseWidth": 28,
            "baseDepth": 20,
            "sections": [
                _sec(1.0, 1.0, 16, "colonnade_arcade", "grand_arch_bays", "sandstone_ashlar", "burnished_bronze", "kiln_basalt", "#f6be60"),
                _sec(0.88, 0.88, 17, "vertical_fins", "amber_lanterns", "travertine", "smoked_obsidian_glass", "burnished_bronze", "#f5b855"),
                _sec(0.78, 0.76, 17, "bronze_diagrid", "lapis_strips", "smoked_obsidian_glass", "burnished_bronze", "glazed_lapis", "#66ccf8"),
                _sec(0.68, 0.66, 16, "stepped_curtain", "amber_lanterns", "travertine", "alabaster_gold", "burnished_bronze", "#f8c96e"),
                _sec(0.56, 0.56, 15, "recessed_lancet", "grand_arch_bays", "alabaster_gold", "burnished_bronze", "glazed_lapis", "#ffd97d"),
                _sec(0.44, 0.44, 14, "fluted_ribs", "observatory_oculus", "alabaster_gold", "verdigris_copper", "burnished_bronze", "#ffe496", taper=0.86),
            ],
            "appendages": [
                {"kind": "skybridge", "atSection": 3, "scale": 1.1, "material": "burnished_bronze"},
                {"kind": "corner_turrets", "atSection": 0, "scale": 1.0, "material": "sandstone_ashlar"},
                {"kind": "bronze_beacon", "atSection": 5, "scale": 1.05, "material": "burnished_bronze"},
            ],
            "paletteSummary": "Twin travertine & smoked-obsidian towers linked by a bronze skybridge",
            "architectNote": "Dual merchant guild spires joined mid-air by a sunlit trading concourse.",
        },
        {
            "id": "bp-eridu-atrium-nexus-t5",
            "name": "Eridu Atrium Nexus",
            "tier": 5,
            "plan": "o_atrium",
            "baseWidth": 26,
            "baseDepth": 26,
            "sections": [
                _sec(1.0, 1.0, 15, "colonnade_arcade", "grand_arch_bays", "travertine", "cedar_lattice", "burnished_bronze", "#f5c266"),
                _sec(0.88, 0.88, 16, "recessed_lancet", "lapis_strips", "glazed_lapis", "travertine", "alabaster_gold", "#68caf6"),
                _sec(0.76, 0.76, 16, "hanging_terrace", "amber_lanterns", "travertine", "verdigris_copper", "cedar_lattice", "#f7c468"),
                _sec(0.65, 0.65, 16, "stepped_curtain", "grand_arch_bays", "smoked_obsidian_glass", "alabaster_gold", "glazed_lapis", "#ffd878", twist=8.0),
                _sec(0.54, 0.54, 15, "fluted_ribs", "amber_lanterns", "alabaster_gold", "burnished_bronze", "verdigris_copper", "#ffe08c"),
                _sec(0.42, 0.42, 14, "carved_relief", "observatory_oculus", "travertine", "burnished_bronze", "glazed_lapis", "#ffe79e", taper=0.88),
            ],
            "appendages": [
                {"kind": "hanging_garden", "atSection": 2, "scale": 1.1, "material": "verdigris_copper"},
                {"kind": "cantilever_balcony", "atSection": 4, "scale": 1.0, "material": "alabaster_gold"},
                {"kind": "wind_catcher", "atSection": 5, "scale": 1.0, "material": "travertine"},
            ],
            "paletteSummary": "Daylit O-atrium tower in glazed lapis, travertine & verdigris copper",
            "architectNote": "Hollow solar chimney courtyard delivering maximum daylight across 6 stacked guilds.",
        },
        {
            "id": "bp-shamash-triwing-foundry-t5",
            "name": "Shamash Tri-Wing Foundry",
            "tier": 5,
            "plan": "tri_wing",
            "baseWidth": 25,
            "baseDepth": 25,
            "sections": [
                _sec(1.0, 1.0, 15, "carved_relief", "furnace_slits", "kiln_basalt", "fired_terracotta", "burnished_bronze", "#ff9638"),
                _sec(0.88, 0.88, 16, "bronze_diagrid", "amber_lanterns", "fired_terracotta", "burnished_bronze", "kiln_basalt", "#f8b44c"),
                _sec(0.76, 0.76, 16, "vertical_fins", "amber_lanterns", "sandstone_ashlar", "burnished_bronze", "fired_terracotta", "#f6be5a", twist=10.0),
                _sec(0.65, 0.65, 15, "stepped_curtain", "lapis_strips", "smoked_obsidian_glass", "burnished_bronze", "glazed_lapis", "#62c6f4", twist=16.0),
                _sec(0.54, 0.54, 15, "fluted_ribs", "grand_arch_bays", "alabaster_gold", "kiln_basalt", "burnished_bronze", "#ffd472"),
                _sec(0.42, 0.42, 13, "carved_relief", "observatory_oculus", "burnished_bronze", "alabaster_gold", "kiln_basalt", "#ffe28a", taper=0.84),
            ],
            "appendages": [
                {"kind": "buttresses", "atSection": 0, "scale": 1.1, "material": "kiln_basalt"},
                {"kind": "cantilever_balcony", "atSection": 3, "scale": 1.0, "material": "burnished_bronze"},
                {"kind": "obelisk_spire", "atSection": 5, "scale": 1.05, "material": "alabaster_gold"},
            ],
            "paletteSummary": "Rotating tri-wing terracotta, kiln basalt & burnished bronze",
            "architectNote": "Three-fin solar tower rotating gracefully across upper manufacturing decks.",
        },
        # --- TIER 6 (125..210m MONUMENTAL SKYSCRAPERS) ---
        {
            "id": "bp-anu-celestial-ziggurat-t6",
            "name": "Anu Celestial Ziggurat",
            "tier": 6,
            "plan": "battered_ziggurat",
            "baseWidth": 34,
            "baseDepth": 34,
            "sections": [
                _sec(1.0, 1.0, 22, "colonnade_arcade", "grand_arch_bays", "travertine", "burnished_bronze", "glazed_lapis", "#f6c164", taper=0.94),
                _sec(0.89, 0.89, 22, "carved_relief", "amber_lanterns", "sandstone_ashlar", "glazed_lapis", "burnished_bronze", "#f5bc58", taper=0.93),
                _sec(0.79, 0.79, 21, "hanging_terrace", "grand_arch_bays", "travertine", "verdigris_copper", "alabaster_gold", "#f8c96c", taper=0.93),
                _sec(0.70, 0.70, 21, "fluted_ribs", "lapis_strips", "glazed_lapis", "alabaster_gold", "burnished_bronze", "#60c8f8", taper=0.92),
                _sec(0.61, 0.61, 20, "bronze_diagrid", "amber_lanterns", "smoked_obsidian_glass", "burnished_bronze", "alabaster_gold", "#ffd270", taper=0.92),
                _sec(0.52, 0.52, 19, "hanging_terrace", "grand_arch_bays", "alabaster_gold", "verdigris_copper", "glazed_lapis", "#ffdc80", taper=0.90),
                _sec(0.43, 0.43, 18, "recessed_lancet", "lapis_strips", "smoked_obsidian_glass", "alabaster_gold", "burnished_bronze", "#78d4ff", taper=0.88),
                _sec(0.34, 0.34, 17, "carved_relief", "observatory_oculus", "alabaster_gold", "burnished_bronze", "glazed_lapis", "#ffe89e", taper=0.82),
            ],
            "appendages": [
                {"kind": "buttresses", "atSection": 0, "scale": 1.2, "material": "travertine"},
                {"kind": "hanging_garden", "atSection": 2, "scale": 1.2, "material": "verdigris_copper"},
                {"kind": "water_cascade", "atSection": 5, "scale": 1.15, "material": "glazed_lapis"},
                {"kind": "astronomical_dome", "atSection": 7, "scale": 1.15, "material": "verdigris_copper"},
            ],
            "paletteSummary": "Monumental 160m travertine, glazed lapis & verdigris celestial observatory",
            "architectNote": "Flagship eight-tier Sovereign Ziggurat uniting hanging gardens, water cascades, and an astronomical dome.",
        },
        {
            "id": "bp-babylon-twin-skybridge-t6",
            "name": "Twin Gates of Babylon",
            "tier": 6,
            "plan": "twin_tower",
            "baseWidth": 36,
            "baseDepth": 26,
            "sections": [
                _sec(1.0, 1.0, 22, "colonnade_arcade", "grand_arch_bays", "kiln_basalt", "burnished_bronze", "glazed_lapis", "#f6be60"),
                _sec(0.89, 0.89, 22, "fluted_ribs", "amber_lanterns", "travertine", "burnished_bronze", "glazed_lapis", "#f5b855"),
                _sec(0.79, 0.79, 22, "bronze_diagrid", "lapis_strips", "smoked_obsidian_glass", "burnished_bronze", "alabaster_gold", "#66ccf8"),
                _sec(0.70, 0.70, 21, "stepped_curtain", "grand_arch_bays", "travertine", "alabaster_gold", "burnished_bronze", "#f8c96e"),
                _sec(0.61, 0.61, 20, "hanging_terrace", "amber_lanterns", "glazed_lapis", "verdigris_copper", "alabaster_gold", "#64caf5"),
                _sec(0.52, 0.52, 19, "vertical_fins", "lapis_strips", "smoked_obsidian_glass", "alabaster_gold", "burnished_bronze", "#ffd878"),
                _sec(0.43, 0.43, 18, "recessed_lancet", "grand_arch_bays", "alabaster_gold", "burnished_bronze", "glazed_lapis", "#ffe08c"),
                _sec(0.34, 0.34, 17, "carved_relief", "observatory_oculus", "alabaster_gold", "burnished_bronze", "verdigris_copper", "#ffea9e", taper=0.84),
            ],
            "appendages": [
                {"kind": "corner_turrets", "atSection": 0, "scale": 1.15, "material": "kiln_basalt"},
                {"kind": "skybridge", "atSection": 3, "scale": 1.2, "material": "burnished_bronze"},
                {"kind": "skybridge", "atSection": 6, "scale": 1.0, "material": "alabaster_gold"},
                {"kind": "bronze_beacon", "atSection": 7, "scale": 1.15, "material": "burnished_bronze"},
            ],
            "paletteSummary": "161m twin smoked-obsidian & alabaster spires linked by double bronze skybridges",
            "architectNote": "Double-bridged twin citadel housing high-altitude diplomatic councils and guild registries.",
        },
        {
            "id": "bp-euphrates-cruciform-crown-t6",
            "name": "Euphrates Cruciform Spire",
            "tier": 6,
            "plan": "cruciform",
            "baseWidth": 32,
            "baseDepth": 32,
            "sections": [
                _sec(1.0, 1.0, 20, "colonnade_arcade", "grand_arch_bays", "sandstone_ashlar", "burnished_bronze", "verdigris_copper", "#f6c164"),
                _sec(0.88, 0.88, 20, "vertical_fins", "amber_lanterns", "travertine", "cedar_lattice", "burnished_bronze", "#f5bc58"),
                _sec(0.78, 0.78, 20, "hanging_terrace", "grand_arch_bays", "travertine", "verdigris_copper", "glazed_lapis", "#f8c96c"),
                _sec(0.68, 0.68, 19, "bronze_diagrid", "lapis_strips", "smoked_obsidian_glass", "burnished_bronze", "glazed_lapis", "#62c6f6"),
                _sec(0.58, 0.58, 19, "fluted_ribs", "amber_lanterns", "fired_terracotta", "alabaster_gold", "burnished_bronze", "#ffbd59"),
                _sec(0.49, 0.49, 18, "stepped_curtain", "grand_arch_bays", "alabaster_gold", "glazed_lapis", "burnished_bronze", "#ffd878"),
                _sec(0.40, 0.40, 17, "recessed_lancet", "lapis_strips", "smoked_obsidian_glass", "alabaster_gold", "verdigris_copper", "#74d4ff"),
                _sec(0.31, 0.31, 16, "carved_relief", "observatory_oculus", "alabaster_gold", "burnished_bronze", "glazed_lapis", "#ffe89e", taper=0.80),
            ],
            "appendages": [
                {"kind": "buttresses", "atSection": 0, "scale": 1.15, "material": "sandstone_ashlar"},
                {"kind": "water_cascade", "atSection": 2, "scale": 1.1, "material": "glazed_lapis"},
                {"kind": "hanging_garden", "atSection": 4, "scale": 1.05, "material": "verdigris_copper"},
                {"kind": "obelisk_spire", "atSection": 7, "scale": 1.2, "material": "alabaster_gold"},
            ],
            "paletteSummary": "149m cruciform limestone, terracotta & lapis obelisk needle",
            "architectNote": "Four-winged cruciform plan maximizing river-breeze cross-ventilation and golden-hour facades.",
        },
        {
            "id": "bp-nanna-solar-atrium-t6",
            "name": "Nanna Solar Atrium",
            "tier": 6,
            "plan": "o_atrium",
            "baseWidth": 34,
            "baseDepth": 34,
            "sections": [
                _sec(1.0, 1.0, 21, "colonnade_arcade", "grand_arch_bays", "travertine", "glazed_lapis", "alabaster_gold", "#f6c164"),
                _sec(0.89, 0.89, 21, "recessed_lancet", "lapis_strips", "glazed_lapis", "alabaster_gold", "burnished_bronze", "#60c8f8"),
                _sec(0.79, 0.79, 20, "hanging_terrace", "amber_lanterns", "travertine", "verdigris_copper", "cedar_lattice", "#f7c468"),
                _sec(0.69, 0.69, 20, "stepped_curtain", "grand_arch_bays", "smoked_obsidian_glass", "alabaster_gold", "glazed_lapis", "#ffd878", twist=6.0),
                _sec(0.60, 0.60, 19, "bronze_diagrid", "lapis_strips", "smoked_obsidian_glass", "burnished_bronze", "verdigris_copper", "#66cef8", twist=12.0),
                _sec(0.51, 0.51, 18, "fluted_ribs", "amber_lanterns", "alabaster_gold", "burnished_bronze", "glazed_lapis", "#ffe08c", twist=12.0),
                _sec(0.42, 0.42, 17, "hanging_terrace", "grand_arch_bays", "travertine", "verdigris_copper", "alabaster_gold", "#ffe496"),
                _sec(0.33, 0.33, 16, "carved_relief", "observatory_oculus", "alabaster_gold", "glazed_lapis", "burnished_bronze", "#ffecaa", taper=0.85),
            ],
            "appendages": [
                {"kind": "hanging_garden", "atSection": 2, "scale": 1.15, "material": "verdigris_copper"},
                {"kind": "cantilever_balcony", "atSection": 4, "scale": 1.1, "material": "burnished_bronze"},
                {"kind": "wind_catcher", "atSection": 6, "scale": 1.0, "material": "travertine"},
                {"kind": "astronomical_dome", "atSection": 7, "scale": 1.1, "material": "alabaster_gold"},
            ],
            "paletteSummary": "152m twisting glazed-lapis & alabaster O-atrium observatory",
            "architectNote": "Gently twisting luminous solar atrium crowned with a gilded observatory dome.",
        },
    ]


def _crimson_basalt_catalog() -> list[dict[str, Any]]:
    """8 distinct crimson-basalt & verdigris Tier 4-6 arcologies for the Kiln Twilight custom-mod showcase city."""
    return [
        {
            "id": "bp-basalt-forge-keep-t4",
            "name": "Basalt Forge Keep",
            "tier": 4,
            "plan": "chamfered_oct",
            "baseWidth": 20,
            "baseDepth": 20,
            "sections": [
                _sec(1.0, 1.0, 14, "carved_relief", "furnace_slits", "kiln_basalt", "fired_terracotta", "burnished_bronze", "#ff7b36"),
                _sec(0.85, 0.85, 14, "bronze_diagrid", "amber_lanterns", "kiln_basalt", "burnished_bronze", "verdigris_copper", "#ffa24c"),
                _sec(0.71, 0.71, 13, "vertical_fins", "furnace_slits", "fired_terracotta", "kiln_basalt", "burnished_bronze", "#ff883e"),
                _sec(0.56, 0.56, 12, "recessed_lancet", "observatory_oculus", "smoked_obsidian_glass", "verdigris_copper", "burnished_bronze", "#ffb85c", taper=0.86),
            ],
            "appendages": [
                {"kind": "buttresses", "atSection": 0, "scale": 1.1, "material": "kiln_basalt"},
                {"kind": "bronze_beacon", "atSection": 3, "scale": 1.0, "material": "burnished_bronze"},
            ],
            "paletteSummary": "Kiln basalt, glowing ember slits & verdigris trim",
            "architectNote": "Octagonal smelting tower forged from volcanic basalt and oxidized bronze.",
        },
        {
            "id": "bp-verdigris-foundry-t4",
            "name": "Verdigris Foundry Hall",
            "tier": 4,
            "plan": "u_courtyard",
            "baseWidth": 21,
            "baseDepth": 18,
            "sections": [
                _sec(1.0, 1.0, 13, "colonnade_arcade", "grand_arch_bays", "kiln_basalt", "verdigris_copper", "burnished_bronze", "#ff8f44"),
                _sec(0.86, 0.86, 14, "stepped_curtain", "furnace_slits", "fired_terracotta", "burnished_bronze", "kiln_basalt", "#ff7d38"),
                _sec(0.72, 0.72, 13, "hanging_terrace", "amber_lanterns", "kiln_basalt", "verdigris_copper", "alabaster_gold", "#ffba5e"),
                _sec(0.56, 0.56, 11, "fluted_ribs", "observatory_oculus", "verdigris_copper", "burnished_bronze", "kiln_basalt", "#ffd074"),
            ],
            "appendages": [
                {"kind": "cantilever_balcony", "atSection": 2, "scale": 1.0, "material": "burnished_bronze"},
                {"kind": "wind_catcher", "atSection": 3, "scale": 0.95, "material": "verdigris_copper"},
            ],
            "paletteSummary": "Oxidized copper patina, fired crimson clay & dark basalt",
            "architectNote": "U-shaped foundry court cooling molten copper ingots under verdigris wind-catchers.",
        },
        {
            "id": "bp-cinder-citadel-t4",
            "name": "Cinder Terracotta Spire",
            "tier": 4,
            "plan": "hex_prism",
            "baseWidth": 19,
            "baseDepth": 19,
            "sections": [
                _sec(1.0, 1.0, 14, "carved_relief", "furnace_slits", "fired_terracotta", "kiln_basalt", "burnished_bronze", "#ff7e36"),
                _sec(0.84, 0.84, 15, "fluted_ribs", "amber_lanterns", "kiln_basalt", "fired_terracotta", "alabaster_gold", "#ffaa4d", twist=8.0),
                _sec(0.70, 0.70, 14, "bronze_diagrid", "lapis_strips", "smoked_obsidian_glass", "burnished_bronze", "verdigris_copper", "#55d2c8", twist=12.0),
                _sec(0.54, 0.54, 12, "hanging_terrace", "observatory_oculus", "fired_terracotta", "verdigris_copper", "burnished_bronze", "#ffc86b", taper=0.84),
            ],
            "appendages": [
                {"kind": "corner_turrets", "atSection": 0, "scale": 1.0, "material": "kiln_basalt"},
                {"kind": "hanging_garden", "atSection": 3, "scale": 0.95, "material": "verdigris_copper"},
            ],
            "paletteSummary": "Crimson terracotta, smoked obsidian & turquoise-verdigris glow",
            "architectNote": "Hexagonal kiln tower rotating gently into a verdigris sky-terrace.",
        },
        {
            "id": "bp-obsidian-triwing-t5",
            "name": "Obsidian Tri-Wing Arcology",
            "tier": 5,
            "plan": "tri_wing",
            "baseWidth": 26,
            "baseDepth": 26,
            "sections": [
                _sec(1.0, 1.0, 16, "colonnade_arcade", "grand_arch_bays", "kiln_basalt", "burnished_bronze", "fired_terracotta", "#ff843c"),
                _sec(0.88, 0.88, 17, "bronze_diagrid", "furnace_slits", "smoked_obsidian_glass", "burnished_bronze", "fired_terracotta", "#ff9644"),
                _sec(0.76, 0.76, 17, "vertical_fins", "amber_lanterns", "fired_terracotta", "kiln_basalt", "verdigris_copper", "#ffb154", twist=10.0),
                _sec(0.65, 0.65, 16, "hanging_terrace", "grand_arch_bays", "kiln_basalt", "verdigris_copper", "burnished_bronze", "#5ad4c6", twist=16.0),
                _sec(0.54, 0.54, 15, "stepped_curtain", "amber_lanterns", "smoked_obsidian_glass", "burnished_bronze", "alabaster_gold", "#ffc968"),
                _sec(0.42, 0.42, 14, "carved_relief", "observatory_oculus", "verdigris_copper", "burnished_bronze", "kiln_basalt", "#ffdc84", taper=0.82),
            ],
            "appendages": [
                {"kind": "buttresses", "atSection": 0, "scale": 1.15, "material": "kiln_basalt"},
                {"kind": "hanging_garden", "atSection": 3, "scale": 1.05, "material": "verdigris_copper"},
                {"kind": "obelisk_spire", "atSection": 5, "scale": 1.1, "material": "burnished_bronze"},
            ],
            "paletteSummary": "Tri-wing smoked obsidian, crimson clay & copper spire",
            "architectNote": "Three-wing basalt arcology engineered under the tall-spire setback curve.",
        },
        {
            "id": "bp-nergal-atrium-forge-t5",
            "name": "Nergal Ember Atrium",
            "tier": 5,
            "plan": "o_atrium",
            "baseWidth": 27,
            "baseDepth": 27,
            "sections": [
                _sec(1.0, 1.0, 16, "colonnade_arcade", "grand_arch_bays", "kiln_basalt", "fired_terracotta", "burnished_bronze", "#ff7c36"),
                _sec(0.88, 0.88, 16, "carved_relief", "furnace_slits", "fired_terracotta", "burnished_bronze", "kiln_basalt", "#ff9242"),
                _sec(0.76, 0.76, 16, "hanging_terrace", "amber_lanterns", "kiln_basalt", "verdigris_copper", "burnished_bronze", "#ffb658"),
                _sec(0.65, 0.65, 16, "bronze_diagrid", "lapis_strips", "smoked_obsidian_glass", "verdigris_copper", "burnished_bronze", "#5ad6cc"),
                _sec(0.54, 0.54, 15, "recessed_lancet", "grand_arch_bays", "fired_terracotta", "alabaster_gold", "kiln_basalt", "#ffc96a"),
                _sec(0.42, 0.42, 14, "fluted_ribs", "observatory_oculus", "verdigris_copper", "burnished_bronze", "alabaster_gold", "#ffe08e", taper=0.85),
            ],
            "appendages": [
                {"kind": "water_cascade", "atSection": 2, "scale": 1.05, "material": "verdigris_copper"},
                {"kind": "cantilever_balcony", "atSection": 4, "scale": 1.0, "material": "burnished_bronze"},
                {"kind": "astronomical_dome", "atSection": 5, "scale": 1.05, "material": "verdigris_copper"},
            ],
            "paletteSummary": "Hollow ember-lit basalt O-atrium with verdigris cooling cascades",
            "architectNote": "Central cooling atrium drawing twilight breezes through terraced kiln workshops.",
        },
        {
            "id": "bp-crimson-ziggurat-crown-t6",
            "name": "Crimson Basalt Arcology",
            "tier": 6,
            "plan": "battered_ziggurat",
            "baseWidth": 35,
            "baseDepth": 35,
            "sections": [
                _sec(1.0, 1.0, 23, "colonnade_arcade", "grand_arch_bays", "kiln_basalt", "fired_terracotta", "burnished_bronze", "#ff7a33", taper=0.94),
                _sec(0.89, 0.89, 23, "carved_relief", "furnace_slits", "fired_terracotta", "kiln_basalt", "burnished_bronze", "#ff8d3e", taper=0.93),
                _sec(0.79, 0.79, 22, "hanging_terrace", "amber_lanterns", "kiln_basalt", "verdigris_copper", "burnished_bronze", "#ffa64c", taper=0.92),
                _sec(0.69, 0.69, 21, "bronze_diagrid", "lapis_strips", "smoked_obsidian_glass", "burnished_bronze", "verdigris_copper", "#55d8cc", taper=0.92),
                _sec(0.60, 0.60, 20, "fluted_ribs", "grand_arch_bays", "fired_terracotta", "alabaster_gold", "kiln_basalt", "#ffbc58", taper=0.91),
                _sec(0.51, 0.51, 19, "hanging_terrace", "amber_lanterns", "kiln_basalt", "verdigris_copper", "alabaster_gold", "#ffce6c", taper=0.90),
                _sec(0.42, 0.42, 18, "recessed_lancet", "lapis_strips", "smoked_obsidian_glass", "verdigris_copper", "burnished_bronze", "#64e2d8", taper=0.88),
                _sec(0.32, 0.32, 17, "carved_relief", "observatory_oculus", "burnished_bronze", "verdigris_copper", "alabaster_gold", "#ffe494", taper=0.80),
            ],
            "appendages": [
                {"kind": "buttresses", "atSection": 0, "scale": 1.25, "material": "kiln_basalt"},
                {"kind": "hanging_garden", "atSection": 2, "scale": 1.2, "material": "verdigris_copper"},
                {"kind": "water_cascade", "atSection": 5, "scale": 1.15, "material": "verdigris_copper"},
                {"kind": "bronze_beacon", "atSection": 7, "scale": 1.2, "material": "burnished_bronze"},
            ],
            "paletteSummary": "163m volcanic basalt, crimson terracotta & verdigris-copper mega-ziggurat",
            "architectNote": "Sovereign arcology towering over the twilight valley with glowing furnace slits and copper cascades.",
        },
        {
            "id": "bp-obsidian-twin-arch-t6",
            "name": "Twin Obsidian Arches",
            "tier": 6,
            "plan": "twin_tower",
            "baseWidth": 36,
            "baseDepth": 26,
            "sections": [
                _sec(1.0, 1.0, 22, "colonnade_arcade", "grand_arch_bays", "kiln_basalt", "burnished_bronze", "fired_terracotta", "#ff8038"),
                _sec(0.89, 0.89, 22, "vertical_fins", "furnace_slits", "smoked_obsidian_glass", "fired_terracotta", "burnished_bronze", "#ff9644"),
                _sec(0.79, 0.79, 21, "bronze_diagrid", "amber_lanterns", "kiln_basalt", "burnished_bronze", "verdigris_copper", "#ffb054"),
                _sec(0.69, 0.69, 20, "stepped_curtain", "grand_arch_bays", "fired_terracotta", "burnished_bronze", "kiln_basalt", "#ffbe5e"),
                _sec(0.59, 0.59, 19, "hanging_terrace", "lapis_strips", "smoked_obsidian_glass", "verdigris_copper", "alabaster_gold", "#5cd8cc"),
                _sec(0.50, 0.50, 18, "fluted_ribs", "amber_lanterns", "kiln_basalt", "alabaster_gold", "burnished_bronze", "#ffd274"),
                _sec(0.41, 0.41, 17, "recessed_lancet", "grand_arch_bays", "verdigris_copper", "burnished_bronze", "smoked_obsidian_glass", "#ffe08c"),
                _sec(0.32, 0.32, 16, "carved_relief", "observatory_oculus", "burnished_bronze", "alabaster_gold", "verdigris_copper", "#ffea9e", taper=0.82),
            ],
            "appendages": [
                {"kind": "corner_turrets", "atSection": 0, "scale": 1.15, "material": "kiln_basalt"},
                {"kind": "skybridge", "atSection": 3, "scale": 1.2, "material": "burnished_bronze"},
                {"kind": "hanging_garden", "atSection": 4, "scale": 1.1, "material": "verdigris_copper"},
                {"kind": "obelisk_spire", "atSection": 7, "scale": 1.2, "material": "burnished_bronze"},
            ],
            "paletteSummary": "155m twin obsidian-glass & terracotta towers joined by a bronze skybridge",
            "architectNote": "Twin twilight citadels spanning the foundry avenue with a high-altitude skybridge.",
        },
        {
            "id": "bp-copper-cruciform-observatory-t6",
            "name": "Copper Cruciform Spire",
            "tier": 6,
            "plan": "cruciform",
            "baseWidth": 32,
            "baseDepth": 32,
            "sections": [
                _sec(1.0, 1.0, 21, "colonnade_arcade", "grand_arch_bays", "kiln_basalt", "verdigris_copper", "burnished_bronze", "#ff843c"),
                _sec(0.88, 0.88, 21, "fluted_ribs", "furnace_slits", "fired_terracotta", "kiln_basalt", "burnished_bronze", "#ff9644"),
                _sec(0.78, 0.78, 20, "hanging_terrace", "amber_lanterns", "kiln_basalt", "verdigris_copper", "alabaster_gold", "#ffb256"),
                _sec(0.68, 0.68, 19, "bronze_diagrid", "lapis_strips", "smoked_obsidian_glass", "verdigris_copper", "burnished_bronze", "#5ad8ce"),
                _sec(0.58, 0.58, 19, "stepped_curtain", "grand_arch_bays", "fired_terracotta", "burnished_bronze", "verdigris_copper", "#ffc464"),
                _sec(0.49, 0.49, 18, "vertical_fins", "amber_lanterns", "verdigris_copper", "alabaster_gold", "kiln_basalt", "#ffd67c"),
                _sec(0.40, 0.40, 17, "recessed_lancet", "lapis_strips", "smoked_obsidian_glass", "alabaster_gold", "verdigris_copper", "#6de2da"),
                _sec(0.31, 0.31, 16, "carved_relief", "observatory_oculus", "alabaster_gold", "verdigris_copper", "burnished_bronze", "#ffea9e", taper=0.82),
            ],
            "appendages": [
                {"kind": "buttresses", "atSection": 0, "scale": 1.15, "material": "kiln_basalt"},
                {"kind": "water_cascade", "atSection": 2, "scale": 1.1, "material": "verdigris_copper"},
                {"kind": "cantilever_balcony", "atSection": 5, "scale": 1.05, "material": "burnished_bronze"},
                {"kind": "astronomical_dome", "atSection": 7, "scale": 1.15, "material": "verdigris_copper"},
            ],
            "paletteSummary": "151m cruciform basalt, crimson clay & patinated copper observatory",
            "architectNote": "Four-wing twilight observatory rising to a patinated copper celestial dome.",
        },
    ]
