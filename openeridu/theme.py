"""Safe declarative city_theme.json validator (strict hex & enum whitelist — zero code execution)."""

from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Any

ALLOWED_THEME_KEYS: frozenset[str] = frozenset(
    {
        "id",
        "name",
        "skyTopHex",
        "skyHorizonHex",
        "fogHex",
        "sunHex",
        "ambientHex",
        "accentHex",
        "waterHex",
        "mood",
    }
)

HEX_COLOR_KEYS: frozenset[str] = frozenset(
    {
        "skyTopHex",
        "skyHorizonHex",
        "fogHex",
        "sunHex",
        "ambientHex",
        "accentHex",
        "waterHex",
    }
)

ALLOWED_MOODS: frozenset[str] = frozenset(
    {"golden_hour", "kiln_twilight", "lapis_dawn", "desert_noon"}
)

_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_THEME_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,47}$")
_SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9 _.,:&'()/-]{2,64}$")


@dataclass(frozen=True)
class ThemeValidationResult:
    valid: bool
    errors: list[str]
    theme: dict[str, str] | None


def validate_city_theme(raw: Any) -> ThemeValidationResult:
    """Strictly validate an OpenEridu city_theme.json payload against the declarative whitelist."""
    errors: list[str] = []
    if not isinstance(raw, dict):
        return ThemeValidationResult(valid=False, errors=["Theme payload must be a JSON object."], theme=None)

    unknown = sorted(set(raw.keys()) - ALLOWED_THEME_KEYS)
    if unknown:
        errors.append(f"Non-whitelisted theme keys rejected: {', '.join(unknown)}.")

    theme_id = raw.get("id")
    if not isinstance(theme_id, str) or not _THEME_ID_RE.match(theme_id):
        errors.append("Theme 'id' must match ^[a-z0-9][a-z0-9_-]{1,47}$.")

    name = raw.get("name")
    if not isinstance(name, str) or not _SAFE_NAME_RE.match(name.strip()):
        errors.append("Theme 'name' must be 2..64 safe printable characters.")

    mood = raw.get("mood")
    if mood is not None and (not isinstance(mood, str) or mood not in ALLOWED_MOODS):
        errors.append(f"Theme 'mood' must be one of {sorted(ALLOWED_MOODS)}.")

    cleaned: dict[str, str] = {}
    if isinstance(theme_id, str):
        cleaned["id"] = theme_id
    if isinstance(name, str):
        cleaned["name"] = name.strip()
    if isinstance(mood, str):
        cleaned["mood"] = mood

    for key in sorted(HEX_COLOR_KEYS):
        if key not in raw or raw[key] is None:
            continue
        val = raw[key]
        if not isinstance(val, str) or not _HEX_RE.match(val):
            errors.append(f"Theme '{key}' must be a strict #rrggbb hex string (got {val!r}).")
        else:
            cleaned[key] = val.lower()

    if errors:
        return ThemeValidationResult(valid=False, errors=errors, theme=None)
    return ThemeValidationResult(valid=True, errors=[], theme=cleaned)


GOLDEN_HOUR_THEME: dict[str, str] = {
    "id": "sumer-golden-hour",
    "name": "Sumerian Golden Hour",
    "skyTopHex": "#2e5280",
    "skyHorizonHex": "#e9bc84",
    "fogHex": "#d8b489",
    "sunHex": "#ffd896",
    "ambientHex": "#8a7a68",
    "accentHex": "#e6a944",
    "waterHex": "#286e75",
    "mood": "golden_hour",
}

KILN_TWILIGHT_THEME: dict[str, str] = {
    "id": "crimson-kiln-twilight",
    "name": "Crimson Kiln Twilight",
    "skyTopHex": "#251c2e",
    "skyHorizonHex": "#b55d42",
    "fogHex": "#422b2e",
    "sunHex": "#ff9e5e",
    "ambientHex": "#6e514a",
    "accentHex": "#d96b38",
    "waterHex": "#26555c",
    "mood": "kiln_twilight",
}

LAPIS_DAWN_THEME: dict[str, str] = {
    "id": "lapis-river-dawn",
    "name": "Lapis River Dawn",
    "skyTopHex": "#1e3a6e",
    "skyHorizonHex": "#d6b89c",
    "fogHex": "#b9b4be",
    "sunHex": "#ffe1b0",
    "ambientHex": "#788496",
    "accentHex": "#4c9ee0",
    "waterHex": "#235f78",
    "mood": "lapis_dawn",
}

DESERT_NOON_THEME: dict[str, str] = {
    "id": "euphrates-desert-noon",
    "name": "Euphrates Desert Noon",
    "skyTopHex": "#3b76b8",
    "skyHorizonHex": "#e3d6be",
    "fogHex": "#d9ccb4",
    "sunHex": "#fff2d6",
    "ambientHex": "#9c8f78",
    "accentHex": "#cf9438",
    "waterHex": "#2c7c85",
    "mood": "desert_noon",
}

THEME_PRESETS: dict[str, dict[str, str]] = {
    "golden_hour": GOLDEN_HOUR_THEME,
    "kiln_twilight": KILN_TWILIGHT_THEME,
    "lapis_dawn": LAPIS_DAWN_THEME,
    "desert_noon": DESERT_NOON_THEME,
}
