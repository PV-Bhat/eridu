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
    stack = [(value, rule, where, closed)]
    while stack:
        val, r, w, cl = stack.pop()
        kinds = r.get("type")
        if kinds is not None and not any(_is(val, k) for k in ([kinds] if isinstance(kinds, str) else kinds)):
            errors.append(f"{w}: expected {kinds}, got {type(val).__name__}")
            continue
        if "enum" in r and val not in r["enum"]:
            errors.append(f"{w}: {val!r} is not one of {r['enum']}")
        if "minimum" in r and _is(val, "number") and val < r["minimum"]:
            errors.append(f"{w}: {val} is below {r['minimum']}")
        children = []
        if isinstance(val, dict) and ("properties" in r or "required" in r):
            props = r.get("properties", {})
            errors += [f"{w}: missing {k}" for k in r.get("required", []) if k not in val]
            if cl or r.get("additionalProperties") is False:
                errors += [f"{w}: unexpected field {k}" for k in val if k not in props]
            for k, sub in props.items():
                if k in val:
                    children.append((val[k], sub, f"{w}.{k}", False))
        if isinstance(val, list) and "items" in r:
            for i, item in enumerate(val):
                children.append((item, r["items"], f"{w}[{i}]", False))
        stack.extend(reversed(children))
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
