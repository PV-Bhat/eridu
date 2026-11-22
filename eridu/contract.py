"""Check observer events against schemas/events.schema.json (docs/viewer-design.md, section E).

A small validator for the subset of JSON Schema the contract uses: type, enum, required, properties (with no extra
properties allowed), items and minimum. The viewer runs the same checks in TypeScript (viewer/src/contract.ts).
"""

import json
from functools import lru_cache
from pathlib import Path

SCHEMA = Path(__file__).resolve().parent.parent / "schemas" / "events.schema.json"
_TYPES = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None)}


@lru_cache(maxsize=1)
def schema():
    return json.loads(SCHEMA.read_text(encoding="utf-8"))


def _is(value, kind):
    if kind == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if kind == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    return isinstance(value, _TYPES[kind])


def check(value, rule, where, closed=False):
    errors = []
    kinds = rule.get("type")
    if kinds is not None and not any(_is(value, k) for k in ([kinds] if isinstance(kinds, str) else kinds)):
        return [f"{where}: expected {kinds}, got {type(value).__name__}"]
    if "enum" in rule and value not in rule["enum"]:
        errors.append(f"{where}: {value!r} is not one of {rule['enum']}")
    if "minimum" in rule and _is(value, "number") and value < rule["minimum"]:
        errors.append(f"{where}: {value} is below {rule['minimum']}")
    if isinstance(value, dict) and ("properties" in rule or "required" in rule):
        props = rule.get("properties", {})
        errors += [f"{where}: missing {k}" for k in rule.get("required", []) if k not in value]
        if closed or rule.get("additionalProperties") is False:
            errors += [f"{where}: unexpected field {k}" for k in value if k not in props]
        for k, sub in props.items():
            if k in value:
                errors += check(value[k], sub, f"{where}.{k}")
    if isinstance(value, list) and "items" in rule:
        for i, item in enumerate(value):
            errors += check(item, rule["items"], f"{where}[{i}]")
    return errors


def validate(event):
    """A list of problems with one observer event; empty when it conforms."""
    s = schema()
    errors = check(event, s["envelope"], "event")
    if errors:
        return errors
    data_rule = s["types"].get(event["type"])
    if data_rule is None:
        return [f"event: unknown type {event['type']!r}"]
    return check(event["data"], data_rule, f"{event['type']}.data", closed=True)
