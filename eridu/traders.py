"""Traders (decision E3; docs/mechanics-stage3-4.md, section 9, draft 2): a stable economy whose demand changes in
preset waves.

- The visit schedule is generated from the seed alone, so it is the same for every N and every model family on a seed:
  VISITS visits per run, opening on evenly spaced days, each announced NOTICE days before it opens and open for WINDOW
  days, never overlapping.
- Each visit buys 1 or 2 goods (never coin), each with a quota of QUOTA_PER_SEAT x N units and a whole-coin price
  above the reference price.
- `traders = "flat"` is the matched baseline: the same goods and the same total quantity per good, at the
  quantity-weighted mean price rounded to a whole coin, released evenly over the same days (unused quota carries over).
- A sale (`["sell", visit, good, qty]`, one action) fills min(qty, stock, remaining quota) at the visit's price.
"""

import random

from . import rules as R

VISITS, NOTICE, WINDOW, QUOTA_PER_SEAT = 5, 5, 3, 3
PRICE_STEPS = {1: (2, 3), 3: (5, 6, 7)}          # whole-coin prices by reference price: always above it


def table():
    return {"visits": VISITS, "notice": NOTICE, "window": WINDOW, "quota_per_seat": QUOTA_PER_SEAT,
            "price_steps": {str(k): list(v) for k, v in PRICE_STEPS.items()}}


def _waves(seed, days):
    first, last = NOTICE + 1, days - WINDOW + 1
    if last < first:
        return []
    span = last - first
    opens = sorted({first + round(i * span / (VISITS - 1)) for i in range(VISITS)}) if VISITS > 1 else [first]
    out, prev_close = [], 0
    for i, opens_on in enumerate(opens):
        if opens_on <= prev_close:                       # never overlap: skip a visit that would
            continue
        rng = random.Random(f"{seed}:trader:{i}")
        goods = rng.sample(list(R.GOODS), rng.choice((1, 2)))
        want = {g: rng.choice(PRICE_STEPS[R.PRICE[g]]) for g in sorted(goods, key=R.GOODS.index)}
        out.append({"id": f"t{i + 1}", "announce": opens_on - NOTICE, "open": opens_on,
                    "close": opens_on + WINDOW - 1, "price": want})
        prev_close = opens_on + WINDOW - 1
    return out


def schedule(seed, days, n, mode):
    """{visit id: visit}. Quotas are QUOTA_PER_SEAT x N per good; everything else depends only on the seed."""
    if mode == "off":
        return {}
    waves = _waves(seed, days)
    for v in waves:
        v["quota"] = {g: QUOTA_PER_SEAT * n for g in v["price"]}
        v["sold"] = {g: 0 for g in v["price"]}
    if mode == "waves" or not waves:
        return {v["id"]: v for v in waves}
    totals, weighted = {}, {}
    for v in waves:
        for g, p in v["price"].items():
            totals[g] = totals.get(g, 0) + v["quota"][g]
            weighted[g] = weighted.get(g, 0) + v["quota"][g] * p
    first, last = waves[0]["announce"] + NOTICE, days
    flat = {"id": "t0", "announce": waves[0]["announce"], "open": first, "close": last,
            "price": {g: (2 * weighted[g] + totals[g]) // (2 * totals[g]) for g in sorted(totals, key=R.GOODS.index)},
            "quota": totals, "sold": {g: 0 for g in totals}, "flat": True}
    return {"t0": flat}


def available(visit, good, day):
    """What the visit still buys of a good today. A flat visit releases its total evenly; unused quota carries over."""
    if not visit["open"] <= day <= visit["close"] or good not in visit["quota"]:
        return 0
    total = visit["quota"][good]
    if visit.get("flat"):
        days = visit["close"] - visit["open"] + 1
        elapsed = day - visit["open"] + 1
        total = total * elapsed // days
    return max(0, total - visit["sold"][good])


def visible(visit, day):
    return visit["announce"] <= day <= visit["close"]
