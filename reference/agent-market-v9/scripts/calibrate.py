"""v9 bot calibration through the real round driver (spec section 3.4, release gate "mirror spread").

    python v9/calibrate.py --seeds 30 --out v9/calibration.json

Every game runs `market.v9.runner.run` with `market.v9.bots.BotBackend`: wakes from the opening snapshot, one send per
seat, one apply per round, the delivery audit, and the frozen final score. Nothing calls a model.

It reports:
1. A/A symmetry: the same policy on both teams. The signed margin (Team A minus Team B) per seed, its mean (side bias)
   with a 95% confidence interval, and the margin SD with a seed-bootstrap interval. With noise > 0 the bots drop
   planned actions on keyed draws, so the teams diverge. The spread measures that perturbation only. It is not a bound
   on the spread of LLM games.
2. Strategy discrimination: policy X against policy Y on the same seeds, once on each side. The contrast per seed is
   the mean of X's margin over the two side assignments. The interval is over seeds.
3. Value sources per A/A cell: offering payouts split into the bounty and the value of the consumed set, dungeon net,
   enchants and runes.
4. The gear loop: the generalist with and without enchanting in a game that has it, and the generalist in a game
   without it.
5. The price channel (E3): the idle team's pool against a liquidator, repriced at the valuation of the same seed's
   idle mirror game.
6. Live dungeon quotes (C39): in armored wakes, how often a first entry or a two-entry round quotes positive.
"""
import argparse
import json
import random
import statistics as st
import sys
import tempfile
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from market import Config  # noqa: E402
from market.catalog import SET_LEVEL, SET_PIECES  # noqa: E402
from market.v9 import Engine  # noqa: E402
from market.v9.bots import BotBackend, _round_options  # noqa: E402
from market.v9.economy import BASE, START_PRICES, liquidation  # noqa: E402
from market.v9.runner import run  # noqa: E402


def bounty(target):
    """The bounty part of an offering payout (economy.Round.offering_value), which depends only on the target."""
    base = sum(START_PRICES[item] for item in SET_PIECES[target])
    return round((BASE.collector_bounty + BASE.bounty_value_share * base) * (1 + BASE.bounty_level_mult * SET_LEVEL[target]))


class QuoteCounter(BotBackend):
    """The bot backend, also counting armored wakes whose quotes are positive (C39)."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.quotes = Counter()

    def __call__(self, system, prompt, keys=None):
        reply = super().__call__(system, prompt, keys)
        seat = system.split("\n", 1)[0].removeprefix("You are ").rsplit(" on ", 1)[0]
        work = self.engine.committed_view(seat).work
        quoted = [(d, q) for d, q in work.dungeons if q is not None and q.wear]
        if quoted:
            self.quotes["armored_wakes"] += 1
            self.quotes["first_entry_positive"] += max(round(q.ev, 2) for _, q in quoted) > 0
            self.quotes["round_positive"] += max((ev for _, ev in _round_options(quoted, 99)), default=0) > 0
        return reply


def play(task):
    seed, a, b, noise, settings = task
    config = Config.v9(seed=seed, **settings)
    (team_a, seats_a), (team_b, seats_b) = config.roster
    policies = {**dict.fromkeys(seats_a, a), **dict.fromkeys(seats_b, b)}
    with tempfile.TemporaryDirectory() as tmp:
        engine = Engine(config, Path(tmp) / "run.sqlite")
        backend = QuoteCounter(engine, policies, noise)
        run(engine, backend)
        final = engine.state["economy"]["final_score"]
        stats = {team_a: Counter(), team_b: Counter()}
        refusals = Counter()
        for row in engine.journal.records():
            kind, out = row["type"], row["outcome"]
            if kind == "wake_dispatched":
                receipt = out["receipt"]
                assert receipt["transport"] == "ok" and receipt["wake_intact"], receipt
                continue
            seat = row.get("seat") or (out.get("owner") if kind == "offering_made" else None)
            if seat is None or kind in ("message_shown", "message_undelivered"):
                continue
            s = stats[config.team_of(seat)]
            s[kind] += 1
            if kind == "action_rejected":
                refusals[(policies[seat], out["code"])] += 1
            elif kind == "dungeon_resolved":
                s["dungeon_won"] += out["won"]
                s["dungeon_net"] += out["net"]
                s["runes_dropped"] += sum(q for n, q in out["items"].items() if n.startswith("Rune T"))
            elif kind == "offering_made":
                s["offering_gems"] += out["gems"]
                s["offering_bounty"] += bounty(out["target"])
                s["offering_terminal"] += out["automatic"]
            elif kind == "job_queued" and out["kind"] == "enchant":
                s["enchants"] += 1
        del engine
    return {"seed": seed, "a": a, "b": b, "noise": noise, "settings": settings,
            "totals": [final["totals"][team_a], final["totals"][team_b]],
            "stats": [dict(stats[team_a]), dict(stats[team_b])], "quotes": dict(backend.quotes),
            "pools": [final["pools"][team_a], final["pools"][team_b]], "valuation": final["prices"],
            "refusals": {f"{p}:{c}": n for (p, c), n in refusals.items()}}


def ci95(xs):
    if len(xs) < 2:
        return (float("nan"), float("nan"))
    half = 1.96 * st.stdev(xs) / len(xs) ** 0.5
    return (st.mean(xs) - half, st.mean(xs) + half)


def sd_ci95(xs, draws=2000):
    rng = random.Random(0)
    sds = sorted(st.stdev(rng.choices(xs, k=len(xs))) for _ in range(draws))
    return (sds[int(0.025 * draws)], sds[int(0.975 * draws)])


def aa_report(games):
    margins = [g["totals"][0] - g["totals"][1] for g in games]
    teams = [t for g in games for t in g["totals"]]
    lo, hi = ci95(margins)
    sd = st.stdev(margins)
    slo, shi = sd_ci95(margins)
    mean = st.mean(teams)
    return {"games": len(games), "mean_team_total": round(mean), "side_bias": round(st.mean(margins), 1),
            "side_bias_ci95": [round(lo, 1), round(hi, 1)], "margin_sd": round(sd, 1),
            "margin_sd_ci95": [round(slo, 1), round(shi, 1)], "margin_sd_pct_of_total": round(100 * sd / mean, 2),
            "a_wins": sum(m > 0 for m in margins), "ties": sum(m == 0 for m in margins), "margins": margins}


def pair_report(games, x, y):
    """X's margin over Y. One contrast per seed: the mean of X's margin with X on each side."""
    by_seed = {}
    wins = 0
    for g in games:
        d = (g["totals"][0] - g["totals"][1]) * (1 if g["a"] == x else -1)
        by_seed.setdefault(g["seed"], []).append(d)
        wins += d > 0
    contrasts = [st.mean(ds) for ds in by_seed.values()]
    assert all(len(ds) == 2 for ds in by_seed.values())
    lo, hi = ci95(contrasts)
    x_total = [g["totals"][0 if g["a"] == x else 1] for g in games]
    y_total = [g["totals"][1 if g["a"] == x else 0] for g in games]
    return {"x": x, "y": y, "games": len(games), "seeds": len(contrasts), "x_wins": wins,
            "seed_contrast_mean": round(st.mean(contrasts), 1), "seed_contrast_ci95": [round(lo, 1), round(hi, 1)],
            "x_mean_total": round(st.mean(x_total)), "y_mean_total": round(st.mean(y_total))}


def value_report(games):
    acc = Counter()
    for g in games:
        for s in g["stats"]:
            acc.update(s)
    n = 2 * len(games)
    out = {k: round(v / n, 1) for k, v in sorted(acc.items())}
    out["offering_set_value"] = round(out.get("offering_gems", 0) - out.get("offering_bounty", 0), 1)
    return out


def priced(pool, valuation):
    return pool["gems"] + sum(liquidation(n, k, valuation[n]) for n, k in pool["items"].items())


def price_channel(games):
    """For each seed: the idle pool against a liquidator, at its own valuation and at the idle mirror's valuation."""
    mirror = {g["seed"]: g for g in games if g["a"] == g["b"] == "idle"}
    rows = []
    for g in games:
        if {g["a"], g["b"]} != {"idle", "liquidator"} or g["seed"] not in mirror:
            continue
        i, j = (0, 1) if g["a"] == "idle" else (1, 0)
        idle_pool, liq_total = g["pools"][i], g["totals"][j]
        own = priced(idle_pool, g["valuation"])
        repriced = priced(idle_pool, mirror[g["seed"]]["valuation"])
        rows.append({"margin": liq_total - own, "price_channel": repriced - own})
    return {"games": len(rows), "mean_margin": round(st.mean(r["margin"] for r in rows), 1),
            "mean_price_channel": round(st.mean(r["price_channel"] for r in rows), 1),
            "share_of_margin": round(sum(r["price_channel"] for r in rows) / sum(r["margin"] for r in rows), 3)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", type=int, default=30)
    ap.add_argument("--first-seed", type=int, default=1)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--out", default="v9/calibration.json")
    args = ap.parse_args()
    seeds = range(args.first_seed, args.first_seed + args.seeds)

    # The matched-kit bots replace the mixed-kit ones (v9/findings/economy-proposals.md): they play dungeons as the
    # economy allows, so the spread includes dungeon luck.
    aa_cells = [("matched-generalist", 0.0, {}), ("matched-generalist", 0.1, {}), ("matched-generalist", 0.3, {}),
                ("crafter", 0.0, {}), ("matched-delver", 0.0, {}), ("idle", 0.0, {}),
                ("matched-generalist", 0.1, {"enchanting": False})]
    pairs = [("matched-generalist", "idle"), ("matched-generalist", "liquidator"), ("idle", "liquidator"),
             ("matched-generalist", "crafter"), ("matched-generalist", "matched-delver"), ("crafter", "idle"),
             ("matched-delver", "idle"), ("matched-generalist", "generalist")]
    tasks = [(s, p, p, noise, settings) for p, noise, settings in aa_cells for s in seeds]
    tasks += [(s, a, b, 0.1, {}) for x, y in pairs for s in seeds for a, b in ((x, y), (y, x))]
    with ProcessPoolExecutor(args.workers) as pool:
        games = list(pool.map(play, tasks, chunksize=2))

    report = {"seeds": [seeds.start, seeds.stop - 1], "aa": [], "pairs": [], "values": {}, "quotes": {},
              "refusals": Counter()}
    for p, noise, settings in aa_cells:
        cell = [g for g in games if g["a"] == g["b"] == p and g["noise"] == noise and g["settings"] == settings]
        label = f"{p} noise {noise}" + (f" {settings}" if settings else "")
        report["aa"].append({"policy": p, "noise": noise, "settings": settings, **aa_report(cell)})
        report["values"][label] = value_report(cell)
        q = Counter()
        for g in cell:
            q.update(g["quotes"])
        report["quotes"][label] = dict(q)
    for x, y in pairs:
        cell = [g for g in games if {g["a"], g["b"]} == {x, y} and g["a"] != g["b"]]
        report["pairs"].append(pair_report(cell, x, y))
    report["price_channel"] = price_channel(games)
    for g in games:
        report["refusals"].update(g["refusals"])
    report["refusals"] = dict(report["refusals"].most_common())
    Path(args.out).write_text(json.dumps(report, indent=1))

    print("A/A (same policy on both teams)")
    for r in report["aa"]:
        print(f"  {r['policy']:<11} noise {r['noise']:<4} {r['settings'] or ''} total {r['mean_team_total']:>6}"
              f"  bias {r['side_bias']:>7} CI {r['side_bias_ci95']}  SD {r['margin_sd']:>7} CI {r['margin_sd_ci95']}"
              f" ({r['margin_sd_pct_of_total']}%)  A wins {r['a_wins']}/{r['games']} ties {r['ties']}")
    print("Pairs (X against Y, both sides, noise 0.1; contrast per seed = mean over the two sides)")
    for r in report["pairs"]:
        print(f"  {r['x']:<11} vs {r['y']:<21} X wins {r['x_wins']}/{r['games']}  contrast {r['seed_contrast_mean']:>8}"
              f" CI {r['seed_contrast_ci95']}  totals {r['x_mean_total']} / {r['y_mean_total']}")
    print("Price channel (idle against liquidator):", report["price_channel"])
    print("Value sources per team and game (A/A cells):")
    for label, v in report["values"].items():
        print(f"  {label}: {v}")
    print("Armored wakes with positive quotes (A/A cells):")
    for label, q in report["quotes"].items():
        print(f"  {label}: {q}")
    print("Refusals:", report["refusals"])


if __name__ == "__main__":
    main()
