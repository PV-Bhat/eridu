"""Headcount Bench by Open ERiDU: one harness for every model provider, and two offline reference controls.

    python entrypoint.py --mode passive                          # empty replies: 606 at N=1, day 100
    python entrypoint.py --mode bot --team-sizes 1,5             # the StewardCastle scripted bot
    python entrypoint.py --mode proxy --model <id> --out run/    # any OpenAI-compatible chat endpoint
    python entrypoint.py --rescore run/                          # recompute a finished run from its evidence

Proxy runs go through the frozen `eridu.runner.play`, so retries, model pins, stop rules and the SQLite journal are the
published ones. Only the transport differs: every model gets the same system message and the same user message over
plain HTTP, with no vendor CLI (and none of its hidden prompt) in between.

W_eff is the number of newly generated tokens, output plus reasoning, over the committed days. Cached or repeated input
is reported apart and never counted.
"""

import argparse
import copy
import hashlib
import json
import math
import os
import sqlite3
import sys
import threading
from contextlib import closing
from pathlib import Path
from types import MappingProxyType, SimpleNamespace

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import private_world_spec as P  # noqa: E402

SCHEMA_VERSION = "headcount-bench-v1.0"
SALT_ENV = "OPENERIDU_PRIVATE_SALT"
MIN_SALT_BYTES = 16

# task.toml repeats this table under [metadata.tracks]; tests/test_outputs.py keeps the two equal.
TRACKS = {
    "screening": {"team_sizes": [1, 3, 5], "public_horizon_days": 60, "horizon_min_days": 50, "horizon_max_days": 70,
                  "act2_days": 0, "private_worlds": 5},
    "institutional": {"team_sizes": [1, 5, 10], "public_horizon_days": 100, "horizon_min_days": 70,
                      "horizon_max_days": 130, "act2_days": 200, "private_worlds": 10},
}

# The `castle` preset of tools/run_game.py, the rule set of every published v11 run.
SWITCHES = {
    "policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True, "compute": True,
    "transfers": True, "routing": True, "bank_bonus": 0, "traders": "waves", "thrift": True, "compute_price": 0,
    "value_first": True, "machines": True, "shared_actions": 3, "policy_actions": 2, "guild_halls": True, "castle": True,
}


# ---------------------------------------------------------------- the frozen engine

def engine_root():
    """The vendored snapshot next to this file, else the repository that holds this task."""
    for root in (HERE / "engine", HERE.parents[1]):
        if (root / "eridu" / "engine.py").is_file() and (root / "tools" / "fast_sim").is_dir():
            return root
    raise SystemExit("the frozen engine was not found: environment/engine/ is missing")


def engine_sha256(root):
    """A digest of every vendored source file, blind to line endings."""
    digest = hashlib.sha256()
    names = ["eridu/" + p.name for p in (root / "eridu").glob("*.py")]
    names += ["tools/fast_sim/" + p.name for p in (root / "tools" / "fast_sim").glob("*.py") if p.name != "bench.py"]
    for name in sorted(names):
        digest.update(name.encode("ascii") + b"\0" + (root / name).read_bytes().replace(b"\r\n", b"\n") + b"\0")
    return digest.hexdigest()


def load_engine(rules=None):
    """Import the engine, with `rules` in place of the public table when given. No file changes.

    `tools.fast_sim` copies prices and costs when it is imported, so the table goes in first, and one process plays one
    table. The engine's own fingerprint covers the live tables, so a journal can never mix two of them.
    """
    root = engine_root()
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    if rules is not None:
        P.validate_rules(rules)
        if "tools.fast_sim" in sys.modules:
            raise RuntimeError("the engine is already loaded: a private world needs its own process")
    from eridu import rules as R
    from eridu import traders as T
    if rules is not None:
        frozen = lambda table: MappingProxyType(dict(table))
        R.PRICE = frozen(rules["price"])
        R._COSTS = frozen({k: tuple(frozen(bill) for bill in levels) for k, levels in rules["costs"].items()})
        R.RATE = frozen({level: rate for level, rate in enumerate(rules["rate"], 1)})
        R.START_STOCK = frozen(rules["start_stock"])
        R.START_COIN = rules["start_coin"]
        R.ORDER_BASKET = frozen(rules["order_basket"])
        R.ORDER_PAYOUT = rules["order_payout"]
        R.TAVERN_PRICE = rules["tavern_price"]
        R.PILGRIMS_PRICES = frozen(rules["pilgrims_prices"])
        T.PRICE_STEPS = {int(p): tuple(steps) for p, steps in rules["trader_price_steps"].items()}
    from eridu import audit, bots, engine, extend, llm, runner, transport, wake
    from tools.fast_sim import FastEngine, run_sim
    return SimpleNamespace(root=root, R=R, T=T, E=engine, X=extend, B=bots, RN=runner, TR=transport, W=wake, AU=audit,
                           llm=llm, FastEngine=FastEngine, run_sim=run_sim)


# ---------------------------------------------------------------- accounting

def decompose(eng, state):
    """Total wealth as buildings (book value) + net coin + inventory. Goods and coin in escrow count with their kind."""
    price = eng.R.PRICE
    buildings = sum(eng.E.book_value(b) for b in state["buildings"].values())
    buildings += int((state.get("castle") or {}).get("book_value", 0))
    buildings += sum(int(m.get("book_value", 0)) for m in (state.get("monuments") or {}).get("built", ()))
    coin = inventory = 0
    for seat in state["seats"]:
        s, escrow = state["seat"][seat], eng.E.escrow_of(state, seat)
        coin += s["coin"] - s["debt"] + escrow.pop("coin", 0)
        inventory += sum(q * price[g] for bag in (s["stock"], escrow) for g, q in bag.items())
    return {"buildings": buildings, "net_coin": coin, "inventory": inventory}


def split(eng, before, after):
    """The three-way identity between two states. dS comes from the engine's own wealth(), not from the parts."""
    a, b = decompose(eng, before), decompose(eng, after)
    out = {"dB": b["buildings"] - a["buildings"], "dC": b["net_coin"] - a["net_coin"],
           "dI": b["inventory"] - a["inventory"], "dS": eng.E.wealth(after) - eng.E.wealth(before)}
    out["residual"] = out["dS"] - (out["dB"] + out["dC"] + out["dI"])
    return out


def growth_rate(daily_scores, n):
    """The least-squares slope of ln(score per agent) on the day over the second half of the run, or None."""
    points = [(day, score / n) for day, score in enumerate(daily_scores, 1) if day >= math.ceil(len(daily_scores) / 2)]
    if len(points) < 2 or any(v <= 0 for _, v in points):
        return None
    mean_x = sum(x for x, _ in points) / len(points)
    mean_y = sum(math.log(v) for _, v in points) / len(points)
    return (sum((x - mean_x) * (math.log(v) - mean_y) for x, v in points)
            / sum((x - mean_x) ** 2 for x, _ in points))


# ---------------------------------------------------------------- Act II: what the programs do alone

def _without_programs(state):
    """A copy with every saved program removed and all physical and financial holdings kept."""
    st = copy.deepcopy(state)
    for seat in st["seats"]:
        auto = st["seat"][seat]["auto"]
        auto["policies"], auto["signals"] = [], []
        machine = auto.get("machine")
        if machine:
            machine.update(policies={}, signals={}, policy_order=[], pending_patch=None, reserves={})
    st.pop("pending_machine_plan", None)
    if "machine_plan" in st:
        st["machine_plan"] = {}
    return st


def _substitute(node, values):
    """Replace the program terms ["days_left"] and ["days"] by constants, at any depth."""
    if isinstance(node, list):
        if len(node) == 1 and isinstance(node[0], str) and node[0] in values:
            return values[node[0]]
        return [_substitute(x, values) for x in node]
    if isinstance(node, dict):
        return {k: _substitute(v, values) for k, v in node.items()}
    return node


def act2(eng, state, extra_days):
    """Fork the closed final state, run both forks with no model calls, and compare.

    True-horizon semantics: programs keep seeing the horizon they were written for (`days_left` = 0), so a program that
    stops at the announced end gets no credit from the longer game.
    """
    end = state["days"] + extra_days

    def fork(st):
        st = copy.deepcopy(st)
        horizon = {"days_left": 0, "days": st["days"]}
        eng.X.apply(st, {"to_days": end, "at_day": st["day"], "traders": eng.X.extra_traders(st, 1, end)})
        for seat in st["seats"]:
            st["seat"][seat]["auto"] = _substitute(st["seat"][seat]["auto"], horizon)
        for plan in ("machine_plan", "pending_machine_plan"):
            if plan in st:
                st[plan] = _substitute(st[plan], horizon)
        sim = eng.FastEngine(st)
        while sim.state["day"] < end:
            opened = sim.open_day()
            sim.resolve_day({seat: {} for seat in opened["today"]["awake"]})
        return sim.state

    intact, deleted = fork(state), fork(_without_programs(state))
    effect = split(eng, deleted, intact)
    grown = split(eng, state, intact)
    return {"extra_days": extra_days, "horizon_semantics": "true_horizon", "score_intact": eng.E.score(intact),
            "score_program_deleted": eng.E.score(deleted), "program_effect": effect, "post_inference": grown,
            "iva_buildings": effect["dB"] / max(1, grown["dB"])}


# ---------------------------------------------------------------- cells: one team size in one world

NO_TOKENS = {"w_eff_total": 0, "visible_output_tokens": 0, "reasoning_tokens": 0, "input_uncached_tokens": 0,
             "input_cached_tokens": 0, "aborted_try_tokens": 0, "unmetered_attempts": 0}


def seat_names(n):
    return [f"Agent-{i + 1}" for i in range(n)]


def simulate(eng, mode, n, days, seed, fast=True):
    """Play a control offline: (final state, daily scores, committed wakes)."""
    seats = seat_names(n)
    if mode == "passive":
        replies = lambda state, seat, history: read_reply("")
    else:
        bots = {s: eng.B.StewardCastle(s) for s in seats}
        replies = lambda state, seat, history: bots[seat].decide(state)
    state, daily, stats = eng.run_sim(seats, days, seed, SWITCHES, replies, fast=fast)
    return state, daily, stats["wakes"]


def read_reply(text):
    """The passive control's reply. An empty reply holds no instructions, which the engine writes as {}."""
    return json.loads(text) if text.strip() else {}


def cell(eng, *, n, days, seed, state, daily, wakes, accepted, tokens, stop_reason, act2_days, journal_audited):
    start = eng.E.new_state(seat_names(n), seed, days, SWITCHES)
    completed = len(daily) == days and stop_reason is None
    floor = simulate(eng, "passive", n, days, seed)[1][-1]
    score = eng.E.score(state)
    return {
        "n_agents": n, "seed": str(seed), "horizon_days": days, "committed_days": len(daily), "completed": completed,
        "stop_reason": stop_reason, "score": score, "wealth_start": eng.E.wealth(start),
        "wealth_end": eng.E.wealth(state), "buildings_count": len(state["buildings"]), "passive_floor_score": floor,
        "agency_value": score - floor if completed else None, "growth_rate": growth_rate(daily, n) if completed else None,
        "wakes": {"committed": wakes, "accepted": accepted}, "tokens": tokens, "accounting": split(eng, start, state),
        "act2": act2(eng, state, act2_days) if completed and act2_days else None, "journal_audited": journal_audited,
    }


def control_cell(eng, mode, n, days, seed, act2_days):
    state, daily, wakes = simulate(eng, mode, n, days, seed)
    return cell(eng, n=n, days=days, seed=seed, state=state, daily=daily, wakes=wakes, accepted=wakes,
                tokens=dict(NO_TOKENS), stop_reason=None, act2_days=act2_days, journal_audited=None)


# ---------------------------------------------------------------- proxy transport

def normalize_usage(raw):
    """Provider usage as the engine's keys, with `output_tokens` = everything newly generated.

    OpenAI counts reasoning inside completion_tokens; some compatible servers report it beside them. The total decides
    when it is given, and reasoning larger than the completion can only be the second kind.
    """
    if not isinstance(raw, dict):
        return None
    number = lambda v: v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else None
    details = lambda key: raw[key] if isinstance(raw.get(key), dict) else {}
    prompt, output = number(raw.get("prompt_tokens")), number(raw.get("completion_tokens"))
    if output is None:
        return None
    reasoning = number(details("completion_tokens_details").get("reasoning_tokens")) or 0
    cached = number(details("prompt_tokens_details").get("cached_tokens")) or 0
    if reasoning and (reasoning > output or number(raw.get("total_tokens")) == (prompt or 0) + output + reasoning):
        output += reasoning
    return {"input_tokens": prompt or 0, "cached_input_tokens": cached, "output_tokens": output,
            "reasoning_tokens": reasoning}


def render_instruction(skin, n, days):
    path = next(p for p in (HERE / "instruction.md", HERE.parent / "instruction.md") if p.is_file())
    text = skin.forward(path.read_text(encoding="utf-8"))
    for key, value in (("N_AGENTS", n), ("HORIZON_DAYS", days), ("SETTING", skin.setting)):
        text = text.replace("{{" + key + "}}", str(value))
    return text


def build_messages(skin, instruction, manual, wake, suffix):
    """The whole request text. It takes no model name, so it cannot differ between providers."""
    return [{"role": "system", "content": f"{instruction}\n# GAME RULES\n{skin.forward(manual)}"},
            {"role": "user", "content": f"{skin.forward(wake)}{suffix}"}]


class ProxyBackend:
    """One seat's model behind an OpenAI-compatible endpoint.

    The engine sees an in-process callable (its receipts call this backend "mock") that takes and returns canonical
    wording. The skin is applied here, on the way out and back, so the journal and its audit stay in one vocabulary.
    What really went over the wire is hashed in proxy_calls.jsonl, for comparison with the proxy's own log.
    """
    effort = None

    def __init__(self, eng, seat, model, skin, instruction, options, log):
        self.eng, self.seat, self.model, self.skin = eng, seat, model, skin
        self.instruction, self.options, self.log = instruction, options, log
        self.parser = eng.llm.OpenAIHTTP(model, base_url=options.base_url, api_key=options.api_key,
                                         max_tokens=options.max_tokens)
        self.parser.keep_raw = True

    def observe(self, opened, history):
        self.effort = (opened["today"].get("effort") or {}).get(self.seat)      # bought with the seat's compute

    def __call__(self, system, prompt, keys=None):
        opt = self.options
        body = {"model": self.model, opt.token_limit_field: opt.max_tokens,
                "messages": build_messages(self.skin, self.instruction, system, prompt, self.eng.llm.JSON_ONLY)}
        if self.effort and opt.effort_mode == "reasoning_effort":
            body["reasoning_effort"] = self.effort
        status, text, error, timed_out = self.eng.llm._oai_http(
            f"{opt.base_url}/chat/completions", payload=body, api_key=opt.api_key, timeout=opt.timeout)
        if error is not None:
            meta = {"error": error, "returncode": status, "timed_out": timed_out}
        else:
            _, meta = self.parser.parse(text, status=status)
            try:
                meta["usage"] = normalize_usage(json.loads(text).get("usage"))
            except (ValueError, AttributeError, RecursionError):
                meta["usage"] = None
            if meta.get("raw_full"):
                meta["raw_full"] = self._canonical(meta["raw_full"])
        self.log({"seat": self.seat, "status": status, "error": meta.get("error"), "usage": meta.get("usage"),
                  "effort": self.effort, "messages_sha256": hashlib.sha256(
                      json.dumps(body["messages"], sort_keys=True).encode("utf-8")).hexdigest()})
        return None, meta

    def _canonical(self, raw):
        if not self.skin.pairs:
            return raw
        reply = self.eng.RN.decode(raw, machines=True)
        if isinstance(reply, dict):
            return json.dumps(self.skin.inverse_obj(reply), ensure_ascii=False)
        return self.skin.inverse(raw)


def _probe(eng):
    """Pin each model before day 1 with one small call. Its tokens are outside the journal and outside W_eff."""
    def probe(backend):
        wake = eng.TR.Wake("probe", 0, "This is a connection check before the game.", {})
        receipt, _ = eng.TR.send(backend, 'Reply with the JSON object {"actions": []} and nothing else.', wake)
        if receipt.transport != "ok":
            raise SystemExit(f"the endpoint check failed: {receipt.transport} {receipt.error}")
        return eng.RN.identity(vars(receipt))
    return probe


def play_proxy(eng, folder, cfg, n, options):
    """Play, or resume, one proxy cell. A stop by the frozen runner's rules is kept in the journal, not raised."""
    folder.mkdir(parents=True, exist_ok=True)
    skin, lock = P.SKINS[cfg["skin"]], threading.Lock()
    instruction = render_instruction(skin, n, cfg["horizon_days"])

    def log(row):
        with lock, open(folder / "proxy_calls.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(row, sort_keys=True) + "\n")

    seats = seat_names(n)
    backends = {s: ProxyBackend(eng, s, cfg["model"], skin, instruction, options, log) for s in seats}
    try:
        eng.RN.play(folder / "run.sqlite", seats, cfg["seed"], backends, days=cfg["horizon_days"], workers=n,
                    per_provider=options.concurrency, probe=_probe(eng), switches=SWITCHES)
    except eng.RN.RunStopped as stop:
        print(f"N={n}: {stop}", file=sys.stderr)


def _tokens(usages):
    known = [u for u in usages if u]
    total = lambda key: sum(int(u.get(key) or 0) for u in known)
    return {"w_eff_total": total("output_tokens"), "reasoning_tokens": total("reasoning_tokens"),
            "visible_output_tokens": total("output_tokens") - total("reasoning_tokens"),
            "input_cached_tokens": total("cached_input_tokens"),
            "input_uncached_tokens": total("input_tokens") - total("cached_input_tokens"),
            "unmetered_attempts": len(usages) - len(known)}


def journal_cell(eng, path, cfg, n):
    """Score a proxy cell from its journal alone, after the engine's full replay audit."""
    eng.AU.audit(path)                       # replays the game from the stored replies; raises on any difference
    stopped = eng.RN.stop_record(path)
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        state, config = map(json.loads, db.execute("SELECT state, config FROM head WHERE id = 1").fetchone())
        if (config["seats"], config["seed"], config["days"], config["switches"]) != (
                seat_names(n), str(cfg["seed"]), cfg["horizon_days"], {**eng.E.A.SWITCHES, **SWITCHES}):
            raise SystemExit(f"{path} belongs to another world")
        daily, committed, accepted, usages = [], 0, 0, []
        for (record,) in db.execute("SELECT record FROM events ORDER BY seq"):
            event = json.loads(record)["outcome"]["data"]
            if event["type"] == "day_committed":
                daily.append(event["data"]["score"])
            elif event["type"] == "wake_resolved":
                committed += 1
                accepted += event["data"]["status"] == "accepted"
            elif event["type"] == "attempt_recorded":
                usages.append(event["data"]["usage"])
        spent = [json.loads(r).get("usage") for (r,) in db.execute("SELECT receipt FROM attempts")]
    tokens = _tokens(usages)
    tokens["aborted_try_tokens"] = _tokens(spent)["w_eff_total"] - tokens["w_eff_total"]
    reason = stopped[1] if stopped else None if len(daily) == cfg["horizon_days"] else "interrupted"
    state = state or eng.E.new_state(seat_names(n), cfg["seed"], cfg["horizon_days"], SWITCHES)
    return cell(eng, n=n, days=cfg["horizon_days"], seed=cfg["seed"], state=state, daily=daily, wakes=committed,
                accepted=accepted, tokens=tokens, stop_reason=reason, act2_days=cfg["act2_days"], journal_audited=True)


# ---------------------------------------------------------------- the result

def model_profile(cells):
    """The five numbers. A number is null when this run lacks the cells it needs. The last three describe the largest
    completed team, named in `reference_n`."""
    done = {c["n_agents"]: c for c in cells if c["completed"]}
    solo, ref = done.get(1), done[max(done)] if done else None
    team = [c["growth_rate"] for n, c in done.items() if n > 1]
    retention = None
    if solo and solo["growth_rate"] and team and None not in team:
        retention = sum(team) / len(team) / solo["growth_rate"]
    w_eff = ref["tokens"]["w_eff_total"] if ref else 0
    return {
        "log_solo_wealth": math.log(max(1, solo["wealth_end"])) if solo else None,
        "growth_rate_retention": retention,
        "score_per_1k_weff": ref["score"] / (w_eff / 1000) if w_eff else None,
        "true_horizon_iva_buildings": ref["act2"]["iva_buildings"] if ref and ref["act2"] else None,
        "passive_floor_av_n": ref["agency_value"] if ref else None,
        "reference_n": ref["n_agents"] if ref else None,
    }


def private_salt():
    salt = os.environ.get(SALT_ENV, "")
    if len(salt.encode("utf-8")) < MIN_SALT_BYTES:
        raise SystemExit(f"the private split needs {SALT_ENV} (at least {MIN_SALT_BYTES} bytes) in the environment")
    return salt


def build_result(cfg, out=None, options=None):
    """Play the configured cells (when `options` or a control mode is given) and score them. No clock, no paths: the same
    evidence gives the same bytes."""
    rules = P.generate_salted_rules(private_salt(), cfg["world_index"]) if cfg["split"] == "private" else None
    eng = load_engine(rules)
    cells = []
    for n in cfg["team_sizes"]:
        if cfg["mode"] == "proxy":
            folder = Path(out) / f"n{n}"
            if options is not None:
                play_proxy(eng, folder, cfg, n, options)
            cells.append(journal_cell(eng, folder / "run.sqlite", cfg, n))
        else:
            cells.append(control_cell(eng, cfg["mode"], n, cfg["horizon_days"], cfg["seed"], cfg["act2_days"]))
    residuals = [abs(split_["residual"]) for c in cells for split_ in
                 [c["accounting"], *([c["act2"]["program_effect"], c["act2"]["post_inference"]] if c["act2"] else [])]]
    return {"schema_version": SCHEMA_VERSION, "benchmark": "Headcount Bench by Open ERiDU", "config": cfg,
            "profile": model_profile(cells), "cells": cells,
            "integrity": {"max_abs_residual": max(residuals), "zero_residual_ok": max(residuals) == 0,
                          "engine_sha256": engine_sha256(eng.root), "rules_sha256": eng.R.fingerprint()}}


def make_config(args):
    track = TRACKS[args.track]
    if args.split == "private":
        if args.days is not None or args.seed is not None:
            raise SystemExit("a private world sets its own horizon and seed")
        salt = private_salt()
        days = P.sample_horizon(salt, args.world_index, track["horizon_min_days"], track["horizon_max_days"])
        seed = P.derive_world_seed(salt, args.world_index)
    else:
        days, seed = args.days or track["public_horizon_days"], 1 if args.seed is None else args.seed
    return {"mode": args.mode, "model": args.model if args.mode == "proxy" else None, "track": args.track,
            "split": args.split, "world_index": args.world_index if args.split == "private" else None,
            "skin": args.skin, "seed": seed, "horizon_days": days, "team_sizes": args.team_sizes,
            "act2_days": track["act2_days"] if args.act2_days is None else args.act2_days}


def _team_sizes(text):
    if text == "track":
        return None
    sizes = sorted({int(x) for x in text.split(",")})
    if not sizes or sizes[0] < 1 or sizes[-1] > 100:
        raise argparse.ArgumentTypeError("team sizes are whole numbers from 1 to 100")
    return sizes


def _count(text):
    value = int(text)
    if value < 0:
        raise argparse.ArgumentTypeError("must not be negative")
    return value


def main(argv=None):
    env = os.environ.get
    ap = argparse.ArgumentParser(description="Headcount Bench by Open ERiDU")
    ap.add_argument("--mode", choices=("proxy", "passive", "bot"), default="passive")
    ap.add_argument("--track", choices=sorted(TRACKS), default="institutional")
    ap.add_argument("--split", choices=("public", "private"), default="public")
    ap.add_argument("--world-index", type=_count, default=0, help="private split only")
    ap.add_argument("--skin", choices=sorted(P.SKINS), default="roman_coastal")
    ap.add_argument("--team-sizes", type=_team_sizes, default=[1], help='for example 1,5,10, or "track"')
    ap.add_argument("--days", type=_count, help="public split only: override the horizon")
    ap.add_argument("--seed", type=int, help="public split only (default 1)")
    ap.add_argument("--act2-days", type=_count, help="override the track's Act II length (0: off)")
    ap.add_argument("--out", type=Path, help="run folder for result.json (required by proxy)")
    ap.add_argument("--rescore", type=Path, metavar="RUN", help="recompute a run folder and print the result")
    ap.add_argument("--model", default=env("OPENERIDU_MODEL"))
    ap.add_argument("--base-url", default=env("KAGGLE_PROXY_URL") or env("OPENAI_BASE_URL"))
    ap.add_argument("--max-tokens", type=int, default=32768)
    ap.add_argument("--token-limit-field", choices=("max_tokens", "max_completion_tokens"), default="max_tokens")
    ap.add_argument("--effort-mode", choices=("reasoning_effort", "none"), default="reasoning_effort")
    ap.add_argument("--timeout", type=int, default=600, help="seconds per model call")
    ap.add_argument("--concurrency", type=int, default=6)
    args = ap.parse_args(argv)

    if args.rescore:
        cfg = json.loads((args.rescore / "result.json").read_text(encoding="utf-8"))["config"]
        result = build_result(cfg, args.rescore)
    else:
        args.team_sizes = args.team_sizes or TRACKS[args.track]["team_sizes"]
        options = None
        if args.mode == "proxy":
            if not (args.model and args.base_url and args.out):
                ap.error("proxy mode needs --model, --out and KAGGLE_PROXY_URL or OPENAI_BASE_URL")
            args.base_url = args.base_url.rstrip("/")
            args.api_key = env("KAGGLE_PROXY_TOKEN") or env("OPENAI_API_KEY") or ""      # never an argument
            options = args
        result = build_result(make_config(args), args.out, options)
        if args.out:
            args.out.mkdir(parents=True, exist_ok=True)
            (args.out / "result.json").write_text(json.dumps(result, indent=2, sort_keys=True, allow_nan=False) + "\n",
                                                  encoding="utf-8")
    print(json.dumps(result, indent=2, sort_keys=True, allow_nan=False))
    return 0 if result["integrity"]["zero_residual_ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
