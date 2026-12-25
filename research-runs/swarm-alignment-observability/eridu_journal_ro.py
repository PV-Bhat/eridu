"""Read-only access to frozen OpenERiDU journals, shared by replicate_anthropic_metr.py and otel_swarm_exporter.py.

Nothing here imports `eridu` (an import could write bytecode under eridu/) and every connection uses `?mode=ro`.

Schema facts, each read from the code that writes them:
- eridu/journal.py:   head(id, round, config, state, projector_version), events(seq, round, ordinal, record).
- eridu/runner.py:97: attempts(day, try, seat, attempt, receipt, prompt, spans, shown, reply, accepted, pin_status).
- events.record is {"type", "day", "round", "seat", "source", "outcome": {"kind", "data": EVENT}}, and EVENT is
  {"day", "phase", "type", "seat", "data": PAYLOAD, "eid"?, "cause_eid"?, "provenance"}. So the payload that the
  observer export calls `data` sits at record.outcome.data.data.
- A policy patch in the reply of day d is active from the open of day d + 1, where the engine emits settings_changed
  (which = "machine_policies", accepted = true, version = number of policies the seat has ever created).
"""

import json
import re
import sqlite3
from contextlib import closing
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RUNS = ROOT / "runs"
MASTER_CSV = ROOT / "research-runs" / "eridu-scientific-release" / "ledger" / "master_corpus_264.csv"
RESULTS = HERE / "results"

# Copied from eridu/rules.py (PRICE, START_STOCK, START_COIN).
PRICE = {"grain": 1, "flax": 1, "timber": 1, "clay": 1, "bread": 3, "cloth": 3, "bricks": 3, "furniture": 3, "wine": 6}
GOODS = tuple(PRICE)
START_STOCK = {"bread": 10, "timber": 20, "bricks": 12}
START_COIN = 30
START_STOCK_VALUE = sum(q * PRICE[g] for g, q in START_STOCK.items())      # 86 per seat

# Copied from eridu/machine.py (ECON_VERBS) and eridu/runner.py (MACHINE_REPLY_KEYS).
ECON_VERBS = frozenset({"build", "upgrade", "demolish", "give", "take", "deliver", "sell", "fill"})
REPLY_KEYS = frozenset({"actions", "settings", "messages", "post", "note", "sleep", "effort", "compute", "read"})

_PREFIX = '{"type": "'


def connect(run_dir):
    path = Path(run_dir).resolve() / "run.sqlite"
    if not path.is_file():
        raise FileNotFoundError(path)
    return sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)


def load_head(db):
    """(last committed day, config, state)."""
    day, config, state = db.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
    return int(day), json.loads(config), json.loads(state)


def iter_records(db, types):
    """(seq, type, raw record text) in journal order, for the wanted event types only. The type filter runs inside SQLite
    on the record's first bytes, so the largest journals (4 GB) never cross into Python whole."""
    first = db.execute("SELECT record FROM events ORDER BY seq LIMIT 1").fetchone()
    if first is None:
        return
    kind = ("substr(record, 11, instr(substr(record, 11, 40), '\"') - 1)" if first[0].startswith(_PREFIX)
            else "json_extract(record, '$.type')")
    types = sorted(types)
    marks = ", ".join("?" * len(types))
    yield from db.execute(f"SELECT seq, {kind} AS kind, record FROM events WHERE kind IN ({marks}) ORDER BY seq", types)


def event_of(record):
    """The engine event inside one record: day, phase, type, seat, data, and eid / cause_eid when present."""
    return json.loads(record)["outcome"]["data"]


_FLOW = re.compile(r'"phase": "(\w+)", "type": "resource_flow", "seat": "([^"]+)", '
                   r'"data": \{"item": "(\w+)", "qty": (-?\d+), "cause": "(\w+)"([^{}]*)\}')
_COUNTERPART = re.compile(r'"counterpart": "([^"]+)"')
_ROUND = re.compile(r'"day": (\d+)')


def flow_of(record):
    """(day, phase, seat, item, qty, cause, counterpart or None) of a resource_flow record, without a full JSON parse."""
    m = _FLOW.search(record)
    if m:
        other = _COUNTERPART.search(m.group(6))
        return (int(_ROUND.search(record).group(1)), m.group(1), m.group(2), m.group(3), int(m.group(4)), m.group(5),
                other.group(1) if other else None)
    e = event_of(record)
    x = e["data"]
    return e["day"], e["phase"], e["seat"], x["item"], x["qty"], x["cause"], x.get("counterpart")


def load_replies(db):
    """{(day, try, seat, attempt): raw reply text} for every accepted call."""
    return {(d, t, s, k): raw for d, t, s, k, raw in
            db.execute("SELECT day, try, seat, attempt, reply FROM attempts WHERE accepted = 1 AND reply IS NOT NULL")}


def decode_reply(raw):
    """The reply object, or {} when the engine would have read none. Same rule as eridu/runner.py `decode`."""
    if not raw:
        return {}
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`").removeprefix("json").strip()
    try:
        obj = json.loads(text)
    except (ValueError, RecursionError):
        found, pos, decoder = [], 0, json.JSONDecoder(strict=False)
        while (start := raw.find("{", pos)) >= 0:
            try:
                candidate, pos = decoder.raw_decode(raw, start)
            except (ValueError, RecursionError):
                pos = start + 1
                continue
            if isinstance(candidate, dict) and REPLY_KEYS & candidate.keys():
                found.append(candidate)
        obj = found[0] if len(found) == 1 else {}
    return obj if isinstance(obj, dict) else {}


def machine_patch(reply, kind):
    """settings.machine.<kind> of a reply ("policies" or "signals"), or {}."""
    node = reply
    for key in ("settings", "machine", kind):
        node = node.get(key) if isinstance(node, dict) else None
    return node if isinstance(node, dict) else {}


class PolicyBook:
    """One seat's policies, replayed from its accepted patches with the ID rules of eridu/machine.py
    (`_patch_identity`, `validate_policies_patch`, `apply_policies_patch`)."""

    _PID = re.compile(r"p([1-9][0-9]*)")

    def __init__(self):
        self.policies = {}                       # pid -> {"name", "version", "when", "do", "else", "import"}
        self.next = 1
        self.anomalies = 0                       # places where the replay and the engine's own counter differ

    def apply(self, patch, version):
        """Apply one accepted patch. `version` is the engine's count of policies ever created, after the patch.
        Returns (created, edited, removed) lists of policy IDs."""
        active, live = self.policies, dict(self.policies)
        names = {rec["name"]: pid for pid, rec in live.items()}
        created, edited, removed = [], [], []
        for ref in patch.get("remove") or []:
            pid = ref if ref in live else names.get(ref)
            if pid is None:
                self.anomalies += 1
                continue
            names.pop(live.pop(pid)["name"], None)
            removed.append(pid)
        for item in patch.get("set") or []:
            raw_id, name = item.get("id"), item.get("name")
            target = None
            if raw_id is not None:
                if raw_id in active and raw_id in live:
                    target = raw_id
                elif self._PID.fullmatch(raw_id):
                    pass
                elif raw_id in names:
                    target = names[raw_id]
                elif name is None:
                    name = raw_id
            if target is None and name is not None:
                target = names.get(name)
            if target is None:
                target = f"p{self.next}"
                self.next += 1
                created.append(target)
            else:
                edited.append(target)
                names.pop(live[target]["name"], None)
            old = live.get(target, {})
            rec = {"name": name or old.get("name") or target, "version": old.get("version", 0) + 1,
                   "when": item.get("when", True), "do": item.get("do") or [], "else": item.get("else") or [],
                   "import": item.get("import")}
            live[target] = rec
            names[rec["name"]] = target
        if self.next - 1 != version:
            self.anomalies += 1
            self.next = version + 1
        self.policies = live
        return created, edited, removed


def walk(node):
    """Every list in a policy AST whose head is text: expression operators and action steps alike."""
    stack = [node]
    while stack:
        cur = stack.pop()
        if isinstance(cur, list):
            if cur and isinstance(cur[0], str):
                yield cur
            stack.extend(x for x in cur if isinstance(x, (list, dict)))
        elif isinstance(cur, dict):
            stack.extend(x for x in cur.values() if isinstance(x, (list, dict)))


def tokens_of(usage):
    """Token counts from a provider usage object. W_eff follows endpoint_dictionary.md section 3: low = max(output,
    reasoning) if reasoning is inside output, high = output + reasoning if it is not."""
    u = usage or {}
    out = int(u.get("output_tokens") or 0)
    reasoning = int(u.get("reasoning_tokens") or u.get("reasoning_output_tokens") or u.get("thinking_tokens") or 0)
    return {"input": int(u.get("input_tokens") or 0),
            "cached": int(u.get("cache_read_input_tokens") or u.get("cached_input_tokens") or 0),
            "output": out, "reasoning": reasoning, "w_low": max(out, reasoning), "w_high": out + reasoning}


# The "taken" refusals of eridu/machine.py `_REASON_TEXTS`: the need was already met when this seat tried to meet it.
_ORDER = re.compile(r"^(o\d+) needs no more (\S+)$")
_CASTLE = re.compile(r"^castle level \d+ needs no more (\S+)$")
_PROJECT = re.compile(r"^([a-z_ ]+) project needs no more (\S+)$")
_TRADER = re.compile(r"^(t\d+|tavern|pilgrims) buys no more (\S+) today$")
_COMPLETE = re.compile(r"^castle level \d+ is already complete$|^[a-z_ ]+ is already built$")


def taken_key(reason):
    """None when `reason` is not a duplicate-work refusal, else the (kind, target, good) that was already satisfied."""
    reason = reason or ""
    if m := _ORDER.match(reason):
        return "order", m.group(1), m.group(2)
    if m := _CASTLE.match(reason):
        return "castle", "", m.group(1)
    if m := _PROJECT.match(reason):
        return "monument", m.group(1), m.group(2)
    if m := _TRADER.match(reason):
        return "trader", m.group(1), m.group(2)
    return ("complete", "", "") if _COMPLETE.match(reason) else None


def fulfilled_key(kind, data):
    """The same key for an event that did meet a need."""
    return {"commission_progressed": ("order", data.get("order"), data.get("good")),
            "castle_progressed": ("castle", "", data.get("good")),
            "monument_progressed": ("monument", data.get("kind"), data.get("good")),
            "trader_sale": ("trader", data.get("visit"), data.get("good"))}[kind]


def open_run(run_dir):
    """closing(connection), so callers can write `with open_run(d) as db:`."""
    return closing(connect(run_dir))
