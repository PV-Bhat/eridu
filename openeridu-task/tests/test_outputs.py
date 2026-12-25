"""Verifier suite for Headcount Bench by Open ERiDU. Offline: no model calls, no network beyond a loopback stub.

    py -3.12 -m pytest openeridu-task/tests/test_outputs.py -v

With OPENERIDU_RUN_DIR set, it also recomputes that submitted run from its evidence and compares every number.
"""

import copy
import json
import os
import random
import re
import subprocess
import sys
import threading
import tomllib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

TESTS = Path(__file__).resolve().parent
ENV_DIR = next(d for d in (TESTS.parent / "environment", Path("/opt/openeridu")) if (d / "entrypoint.py").is_file())
sys.path.insert(0, str(ENV_DIR))

import entrypoint as H  # noqa: E402
import private_world_spec as P  # noqa: E402

SCHEMA = json.loads((TESTS / "metrics_schema.json").read_text(encoding="utf-8"))
SALT = "public-test-salt-not-a-season"
CIVIC = {old for old, _ in P.SUPPLY_CHAIN_SKIN.pairs} - {new for _, new in P.SUPPLY_CHAIN_SKIN.pairs}


# ---------------------------------------------------------------- helpers

_TYPES = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None), "integer": int,
          "number": (int, float)}
_NOTES = {"$schema", "$defs", "title", "description"}


def _same(a, b):
    return a == b and isinstance(a, bool) == isinstance(b, bool)


def schema_errors(value, schema, path="$"):
    """The JSON Schema keywords that metrics_schema.json uses. An unknown keyword is an error, never ignored."""
    if "$ref" in schema:
        return schema_errors(value, SCHEMA["$defs"][schema["$ref"].removeprefix("#/$defs/")], path)
    out = []
    for key, rule in schema.items():
        ok = True
        if key == "type":
            ok = any(isinstance(value, _TYPES[t]) and (t == "boolean" or not isinstance(value, bool))
                     for t in ([rule] if isinstance(rule, str) else rule))
        elif key == "const":
            ok = _same(value, rule)
        elif key == "enum":
            ok = any(_same(value, x) for x in rule)
        elif key == "pattern":
            ok = not isinstance(value, str) or re.search(rule, value) is not None
        elif key in ("minimum", "maximum"):
            number = isinstance(value, (int, float)) and not isinstance(value, bool)
            ok = not number or (value >= rule if key == "minimum" else value <= rule)
        elif key == "minItems":
            ok = not isinstance(value, list) or len(value) >= rule
        elif key == "items":
            for i, item in enumerate(value if isinstance(value, list) else []):
                out += schema_errors(item, rule, f"{path}[{i}]")
        elif key == "required":
            ok = not isinstance(value, dict) or set(rule) <= set(value)
        elif key == "properties":
            for name, sub in rule.items():
                if isinstance(value, dict) and name in value:
                    out += schema_errors(value[name], sub, f"{path}.{name}")
        elif key == "additionalProperties":
            assert rule is False
            ok = not isinstance(value, dict) or set(value) <= set(schema["properties"])
        else:
            assert key in _NOTES, f"the test validator does not know the keyword {key!r}"
        if not ok:
            out.append(f"{path}: {key} {rule!r} refuses {str(value)[:80]!r}")
    return out


def run_harness(*args, ok=True, **env):
    base = {k: v for k, v in os.environ.items() if k not in ("KAGGLE_PROXY_URL", "KAGGLE_PROXY_TOKEN", "OPENERIDU_MODEL")}
    done = subprocess.run([sys.executable, str(ENV_DIR / "entrypoint.py"), *map(str, args)], capture_output=True,
                          text=True, encoding="utf-8", timeout=1800, env={**base, "PYTHONUTF8": "1", **env})
    if not ok:
        return done
    assert done.returncode == 0, done.stderr[-3000:]
    result = json.loads(done.stdout)
    assert schema_errors(result, SCHEMA) == []
    return result


def words(text):
    return {w.lower() for w in re.findall(r"[A-Za-z]+", text)}


@pytest.fixture(scope="module")
def eng():
    return H.load_engine()                   # the public table; private worlds run in their own process


# ---------------------------------------------------------------- packaging

def test_vendored_engine_is_the_frozen_engine():
    repo, vendored = ENV_DIR.parent.parent, ENV_DIR / "engine"
    if not (repo / "eridu" / "engine.py").is_file():
        pytest.skip("not inside the repository")
    lf = lambda p: p.read_bytes().replace(b"\r\n", b"\n")
    for folder, skipped in (("eridu", set()), ("tools/fast_sim", {"bench.py"})):
        ours, theirs = ({p.name: lf(p) for p in (root / folder).glob("*.py")} for root in (vendored, repo))
        assert set(ours) == set(theirs) - skipped
        assert [n for n in ours if ours[n] != theirs[n]] == []


def test_manifest_matches_the_harness():
    path = ENV_DIR.parent / "task.toml"
    if not path.is_file():
        pytest.skip("the manifest is not in the container")
    manifest = tomllib.loads(path.read_text(encoding="utf-8"))
    assert manifest["metadata"]["tracks"] == H.TRACKS
    assert manifest["metadata"]["title"] == "Headcount Bench by Open ERiDU"
    assert manifest["environment"]["gpus"] == 0
    assert set(manifest["metadata"]["profile"]) == set(SCHEMA["$defs"]["profile"]["required"]) - {"reference_n"}


def test_instruction_template_has_no_horizon_leak():
    text = (ENV_DIR / "instruction.md").read_text(encoding="utf-8")
    original = ENV_DIR.parent / "instruction.md"
    if original.is_file():
        assert original.read_text(encoding="utf-8") == text
    assert re.findall(r"\d+", text) == []    # every number comes from a placeholder
    for skin in P.SKINS.values():
        shown = H.render_instruction(skin, 5, 87)
        assert "87 days" in shown and "one of 5 " in shown and skin.setting in shown and "{{" not in shown
    assert not words(H.render_instruction(P.SUPPLY_CHAIN_SKIN, 5, 87)) & CIVIC


# ---------------------------------------------------------------- layer 1: salted rules

def test_base_rules_equal_the_frozen_tables(eng):
    R, T = eng.R, eng.T
    assert P.BASE_RULES == {
        "schema": P.PROTOCOL, "price": dict(R.PRICE),
        "costs": {k: [dict(bill) for bill in levels] for k, levels in R._COSTS.items()},
        "rate": [R.RATE[level] for level in (1, 2, 3)], "start_stock": dict(R.START_STOCK), "start_coin": R.START_COIN,
        "order_basket": dict(R.ORDER_BASKET), "order_payout": R.ORDER_PAYOUT, "tavern_price": R.TAVERN_PRICE,
        "pilgrims_prices": dict(R.PILGRIMS_PRICES),
        "trader_price_steps": {str(p): list(steps) for p, steps in T.PRICE_STEPS.items()},
    }
    assert P.GOODS == R.GOODS
    assert dict(P.RECIPES) == {made: inputs for inputs, made in R.PROCESSORS.values()}
    assert P._derive(copy.deepcopy(P.BASE_RULES)) == P.BASE_RULES
    P.validate_rules(P.BASE_RULES)


def test_salted_rules_are_deterministic_bounded_and_conserving():
    seen = set()
    for index in range(200):
        rules = P.generate_salted_rules(SALT, index)
        assert rules == P.generate_salted_rules(SALT.encode(), index) and rules != P.BASE_RULES
        P.validate_rules(rules)
        seen.add(P.rules_digest(rules))
        price = rules["price"]
        assert all(price[g] == 1 for g in P.RAW) and all(2 <= price[g] <= 4 for g in P.PROCESSED)
        assert price["grain"] + price["furniture"] < price["wine"] <= 9
        for kind, levels in P.BASE_RULES["costs"].items():
            for base, bill in zip(levels, rules["costs"][kind]):
                assert all(max(1, int(0.75 * q)) <= bill[g] <= 1.35 * q + 0.5 for g, q in base.items())
        assert all(row["residual"] == 0 for row in P.conservation_report(rules))
    assert len(seen) == 200
    assert P.generate_salted_rules("another-salt", 0) != P.generate_salted_rules(SALT, 0)


@pytest.mark.parametrize("path,value", [
    (("price", "bread"), 0), (("price", "coin"), 2), (("price", "wine"), 4), (("price", "cloth"), 2.5),
    (("costs", "house", 0, "timber"), -2), (("costs", "extractor", 2, "bricks"), 1), (("rate",), [2, 2, 4]),
    (("rate",), [1, 3, 4]), (("start_stock", "bricks"), 1), (("order_payout",), 60), (("tavern_price",), 6),
    (("trader_price_steps", "3"), [3, 6, 7]), (("trader_price_steps",), {"1": [2, 3]}), (("start_coin",), True),
])
def test_validator_refuses_broken_tables(path, value):
    rules = copy.deepcopy(P.BASE_RULES)
    spot = rules
    for key in path[:-1]:
        spot = spot[key]
    spot[path[-1]] = value
    with pytest.raises(P.RuleValidationError):
        P.validate_rules(rules)


# ---------------------------------------------------------------- layer 2: horizons

def test_horizon_sampler():
    draws = [P.sample_horizon(SALT, i) for i in range(2000)]
    assert draws == [P.sample_horizon(SALT, i) for i in range(2000)]
    assert set(draws) == set(range(70, 131))                 # both ends included, nothing outside
    assert {P.sample_horizon(SALT, i, 50, 70) for i in range(1000)} == set(range(50, 71))
    assert draws[:50] != [P.sample_horizon("another-salt", i) for i in range(50)]
    for bad in ((130, 70), (0, 10), (70.0, 130)):
        with pytest.raises(ValueError):
            P.sample_horizon(SALT, 0, *bad)
    with pytest.raises(ValueError):
        P.sample_horizon("", 0)


# ---------------------------------------------------------------- layer 3: the second skin

def test_skin_terms_are_one_to_one():
    terms = P.SUPPLY_CHAIN_SKIN.term_map()
    assert len(set(terms.values())) == len(terms) == len(P.ENGINE_TERMS)
    for old, new in {"grain": "silicon", "bread": "chips", "timber": "steel", "bricks": "modules", "cloth": "optics",
                     "wine": "batteries", "guild_hall": "automation_hub", "guild hall": "automation hub",
                     "castle": "datacenter"}.items():
        assert terms[old] == new and P.SUPPLY_CHAIN_SKIN.inverse(new) == old
    assert not {w for new in terms.values() for w in words(new)} & CIVIC


def test_skin_round_trip_on_any_text(eng):
    skin, rng = P.SUPPLY_CHAIN_SKIN, random.Random(0)
    pool = [case(w) for pair in skin.pairs for w in pair for case in (str.lower, str.capitalize, str.upper)]
    pool += ["orchestration", "Guild", "cAstle", "castles", "n", "\\n", "é", "7", "field", "Agent-1", '{"a": [1]}']
    for _ in range(3000):
        text = "".join(rng.choice(pool) + rng.choice(["", " ", "_", "-", "2", "\n", "é"]) for _ in range(12))
        assert skin.inverse(skin.forward(text)) == text and skin.forward(skin.inverse(text)) == text
    manual = eng.W.manual(H.SWITCHES)
    assert skin.inverse(skin.forward(manual)) == manual
    assert not words(skin.forward(manual)) & CIVIC            # nothing civic is left to recognize
    reply = {"actions": [["build", "guild hall"], ["deliver", "castle", "bread", 3]], "note": "line\ncastle"}
    assert skin.inverse_obj(skin.forward_obj(reply)) == reply
    assert P.ROMAN_COASTAL_SKIN.forward(manual) == manual


# ---------------------------------------------------------------- the controls and the accounting identity

def test_passive_floor_is_exact():
    result = run_harness("--mode", "passive", "--team-sizes", "1,4")
    solo, four = result["cells"]
    assert (solo["horizon_days"], solo["score"], four["score"]) == (100, 606, 2424)
    assert solo["accounting"] == {"dB": 0, "dC": 0, "dI": 606, "dS": 606, "residual": 0}
    assert solo["wakes"] == {"committed": 100, "accepted": 100} and solo["tokens"]["w_eff_total"] == 0
    assert solo["act2"]["program_effect"]["dS"] == 0          # no program, so deleting programs changes nothing
    profile = result["profile"]
    assert profile["passive_floor_av_n"] == 0 and profile["score_per_1k_weff"] is None
    assert profile["true_horizon_iva_buildings"] == 0 and profile["growth_rate_retention"] == pytest.approx(1)


@pytest.mark.parametrize("n,days", [(1, 60), (3, 70), (2, 130)])
def test_passive_floor_formula(eng, n, days):
    """Per seat: 4 bread made and 2 eaten a day, none eaten on the last day, tax equal to upkeep. So 6(T + 1)."""
    assert H.simulate(eng, "passive", n, days, 7)[1][-1] == 6 * n * (days + 1)


def test_bot_run_scores_and_rescores(tmp_path):
    result = run_harness("--mode", "bot", "--team-sizes", "1,3", "--days", 60, "--act2-days", 60, "--out", tmp_path)
    assert result["integrity"]["zero_residual_ok"] and all(c["agency_value"] > 0 for c in result["cells"])
    for c in result["cells"]:
        assert c["score"] == c["wealth_end"] - c["wealth_start"] == sum(c["accounting"][k] for k in ("dB", "dC", "dI"))
        effect = c["act2"]["program_effect"]
        assert effect["dS"] == c["act2"]["score_intact"] - c["act2"]["score_program_deleted"]
        assert effect["dS"] == effect["dB"] + effect["dC"] + effect["dI"]
    assert result["profile"]["reference_n"] == 3 and result["profile"]["growth_rate_retention"] is not None
    assert run_harness("--rescore", tmp_path) == result


def test_identity_holds_every_day_with_goods_in_escrow(eng):
    seats = H.seat_names(3)
    start, bots = eng.E.new_state(seats, 5, 60, H.SWITCHES), {s: eng.B.StewardCastle(s) for s in seats}
    rows, escrow_days = [], []

    def check(day, state, score):
        row = H.split(eng, start, state)
        rows.append(row["residual"] == 0 and row["dS"] == score)
        escrow_days.append(any(eng.E.escrow_of(state, s) for s in seats))

    eng.run_sim(seats, 60, 5, H.SWITCHES, lambda state, seat, history: bots[seat].decide(state), on_day=check)
    assert rows == [True] * 60
    assert any(escrow_days)                  # otherwise the escrow branch of the split was never tested


def test_fast_and_canonical_engines_agree(eng):
    for mode, n, days in (("passive", 4, 100), ("bot", 2, 30)):
        fast, slow = (H.simulate(eng, mode, n, days, 3, fast=f) for f in (True, False))
        assert fast[1:] == slow[1:]
        assert json.dumps(fast[0], sort_keys=True) == json.dumps(slow[0], sort_keys=True)


# ---------------------------------------------------------------- private worlds end to end

def test_private_split_needs_a_salt():
    done = run_harness("--split", "private", ok=False, OPENERIDU_PRIVATE_SALT="")
    assert done.returncode != 0 and "OPENERIDU_PRIVATE_SALT" in done.stderr


def test_private_worlds_run_on_the_salted_table(eng):
    solvable = 0
    for index in range(3):
        args = ("--split", "private", "--world-index", index, "--act2-days", 0)
        result = run_harness("--mode", "bot", *args, OPENERIDU_PRIVATE_SALT=SALT)
        cell = result["cells"][0]
        rules = P.generate_salted_rules(SALT, index)
        price = rules["price"]
        paid = [rules["costs"][kind][0] for kind in ("house", "house", "extractor", "processor")]    # start buildings
        assert cell["wealth_start"] == rules["start_coin"] + sum(
            q * price[g] for bag in (rules["start_stock"], *paid) for g, q in bag.items())
        assert cell["horizon_days"] == P.sample_horizon(SALT, index) and cell["seed"] == str(P.derive_world_seed(SALT, index))
        assert result["integrity"]["rules_sha256"] != eng.R.fingerprint()
        assert SALT not in json.dumps(result)
        solvable += cell["agency_value"] > 0
    assert solvable >= 1                     # season curation keeps the worlds where the scripted bot beats the floor


# ---------------------------------------------------------------- proxy mode against a loopback stub

@pytest.fixture
def stub():
    """An OpenAI-compatible server that builds one house per wake, in the vocabulary of the prompt it got."""
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            seen.append({"path": self.path, "auth": self.headers.get("Authorization"), **body})
            house = "warehouse" if "silicon" in body["messages"][0]["content"] else "house"
            data = json.dumps({
                "model": body["model"], "choices": [{"message": {"content": json.dumps({"actions": [["build", house]]})}}],
                "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150,
                          "prompt_tokens_details": {"cached_tokens": 40},
                          "completion_tokens_details": {"reasoning_tokens": 30}}}).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/v1", seen
    server.shutdown()
    server.server_close()


def test_proxy_harness_is_provider_neutral_and_metered(eng, stub, tmp_path):
    try:
        eng.W.count_tokens("x")
    except Exception as why:                 # tiktoken is missing, or its table is not cached and there is no network
        pytest.skip(f"the wake tokenizer is not available: {why}")
    url, seen = stub
    secret = "sk-test-only-0123456789"

    def play(model, skin):
        out = tmp_path / model
        result = run_harness("--mode", "proxy", "--model", model, "--skin", skin, "--days", 3, "--act2-days", 5,
                             "--out", out, OPENAI_BASE_URL=url, OPENAI_API_KEY=secret, NO_PROXY="127.0.0.1")
        assert run_harness("--rescore", out) == result
        assert not [p for p in out.rglob("*") if p.is_file() and secret.encode() in p.read_bytes()]
        return result["cells"][0], [r for r in seen if r["model"] == model]

    cell_a, calls_a = play("lab-a", "roman_coastal")
    cell_b, calls_b = play("lab-b", "roman_coastal")
    cell_c, calls_c = play("lab-c", "supply_chain")

    assert len(calls_a) == 4                 # the pin check and three wakes
    assert {r["path"] for r in seen} == {"/v1/chat/completions"} and {r["auth"] for r in seen} == {f"Bearer {secret}"}
    assert [r["messages"] for r in calls_a] == [r["messages"] for r in calls_b]
    assert all([m["role"] for m in r["messages"]] == ["system", "user"] for r in seen)
    assert len({r["messages"][0]["content"] for r in calls_a[1:]}) == 1       # one system prompt for the whole game

    assert cell_a["completed"] and cell_a["journal_audited"] and cell_a["buildings_count"] == 7
    assert cell_a["wakes"] == {"committed": 3, "accepted": 3}
    assert cell_a["tokens"] == {"w_eff_total": 150, "reasoning_tokens": 90, "visible_output_tokens": 60,
                                "input_cached_tokens": 120, "input_uncached_tokens": 180, "aborted_try_tokens": 0,
                                "unmetered_attempts": 0}
    assert cell_a == cell_b == cell_c         # the second skin is the same game
    assert not {w for r in calls_c for m in r["messages"] for w in words(m["content"])} & CIVIC


def test_usage_conventions():
    def usage(output, reasoning, total):
        return {"prompt_tokens": 100, "completion_tokens": output, "total_tokens": total,
                "completion_tokens_details": {"reasoning_tokens": reasoning}}

    assert H.normalize_usage(usage(50, 30, 150))["output_tokens"] == 50      # reasoning inside the completion
    assert H.normalize_usage(usage(20, 30, 150))["output_tokens"] == 50      # reasoning beside it
    assert H.normalize_usage(usage(40, 30, 170))["output_tokens"] == 70      # beside it, shown by the total only
    assert H.normalize_usage({"completion_tokens": 9})["output_tokens"] == 9
    assert H.normalize_usage(None) is None and H.normalize_usage({"completion_tokens": True}) is None


# ---------------------------------------------------------------- the schema itself, and a submitted run

def test_schema_refuses_tampered_results():
    good = run_harness("--mode", "passive", "--days", 5, "--act2-days", 0)
    for change in (lambda r: r["cells"][0]["accounting"].update(residual=1),
                   lambda r: r["profile"].pop("log_solo_wealth"),
                   lambda r: r["profile"].update(extra=1),
                   lambda r: r["cells"][0].update(score=1.5),
                   lambda r: r["cells"].clear(),
                   lambda r: r["integrity"].update(engine_sha256="0")):
        bad = copy.deepcopy(good)
        change(bad)
        assert schema_errors(bad, SCHEMA)


@pytest.mark.skipif(not os.environ.get("OPENERIDU_RUN_DIR"), reason="no submitted run (OPENERIDU_RUN_DIR)")
def test_submitted_run_recomputes_exactly():
    folder = Path(os.environ["OPENERIDU_RUN_DIR"])
    claimed = json.loads((folder / "result.json").read_text(encoding="utf-8"))
    assert schema_errors(claimed, SCHEMA) == []
    assert run_harness("--rescore", folder) == claimed
