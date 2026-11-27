"""Traders (decision E3; docs/mechanics-stage3-4.md, section 9, draft 2): a stable economy whose demand changes in
preset waves.

- The visit schedule is generated from the seed alone, so it is the same for every N and every model family on a seed:
  VISITS visits per run (when the run has at least NOTICE + VISITS x WINDOW days; a shorter run gets as many as fit),
  opening on evenly spaced days, each announced NOTICE days before it opens and open for WINDOW days, never
  overlapping. The last visit closes on the last day.
- Each visit buys 1 or 2 goods (never coin), each with a quota of QUOTA_PER_SEAT x N units and a whole-coin price
  above the reference price.
- `traders = "flat"` is the matched baseline: one standing visit from the first opening to the last close, buying the
  same goods and the same total quantity per good for the same total coin. Whole coins cannot always give one price,
  so the first `premium` units of a good pay `price + 1` and the rest `price`. The quota is released evenly over the
  span (unused quota carries over).
- A sale (`["sell", visit, good, qty]`, one action) fills min(qty, stock, remaining quota); `revenue` prices it.
"""

import random

from . import rules as R

VISITS, NOTICE, WINDOW, QUOTA_PER_SEAT = 5, 5, 3, 3
TRADER_GOODS = R.BASE_GOODS                      # original eight goods: every seed's trader schedule is unchanged
PRICE_STEPS = {1: (2, 3), 3: (5, 6, 7)}          # whole-coin prices by reference price: always above it


def table():
    return {"visits": VISITS, "notice": NOTICE, "window": WINDOW, "quota_per_seat": QUOTA_PER_SEAT,
            "goods": list(TRADER_GOODS),
            "price_steps": {str(k): list(v) for k, v in PRICE_STEPS.items()}}


def _waves(seed, days):
    first, last = NOTICE + 1, days - WINDOW + 1
    if last < first:
        return []
    span = last - first
    count = min(VISITS, span // WINDOW + 1)              # floor spacing of at least WINDOW days: never an overlap
    opens = [first + i * span // (count - 1) for i in range(count)] if count > 1 else [last]
    out = []
    for i, opens_on in enumerate(opens):
        rng = random.Random(f"{seed}:trader:{i}")
        goods = rng.sample(list(TRADER_GOODS), rng.choice((1, 2)))
        want = {g: rng.choice(PRICE_STEPS[R.PRICE[g]]) for g in sorted(goods, key=TRADER_GOODS.index)}
        out.append({"id": f"t{i + 1}", "announce": opens_on - NOTICE, "open": opens_on,
                    "close": opens_on + WINDOW - 1, "price": want})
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
    goods = sorted(totals, key=TRADER_GOODS.index)
    flat = {"id": "t0", "announce": waves[0]["announce"], "open": waves[0]["open"], "close": waves[-1]["close"],
            "price": {g: weighted[g] // totals[g] for g in goods},
            "premium": {g: weighted[g] % totals[g] for g in goods},           # units that pay one coin more
            "quota": {g: totals[g] for g in goods}, "sold": {g: 0 for g in goods}, "flat": True}
    return {"t0": flat}


def standing_visits(state):
    """Active standing monument buyers for today (tavern, pilgrims), in visit-dict shape."""
    mons = state.get("monuments")
    if not mons:
        return {}
    day = state["day"]
    n = len(state["seats"])
    daily = mons.get("daily") or {}
    built = mons.get("built", ())
    out = {}
    if any(m["kind"] == "tavern" and m["completed_day"] < day for m in built):
        sold = (daily.get("tavern") or {}).get("wine", 0)
        out["tavern"] = {
            "id": "tavern", "announce": day, "open": day, "close": day,
            "price": {"wine": R.TAVERN_PRICE},
            "quota": {"wine": R.TAVERN_QUOTA_PER_SEAT * n},
            "sold": {"wine": sold},
            "standing": True,
            **({"reopens": day + 1} if day < state["days"] else {}),
        }
    if any(m["kind"] == "temple" and m["completed_day"] < day for m in built):
        psold = daily.get("pilgrims") or {}
        out["pilgrims"] = {
            "id": "pilgrims", "announce": day, "open": day, "close": day,
            "price": dict(R.PILGRIMS_PRICES),
            "quota": {g: R.PILGRIMS_QUOTA_PER_SEAT * n for g in R.PILGRIMS_PRICES},
            "sold": {g: psold.get(g, 0) for g in R.PILGRIMS_PRICES},
            "standing": True,
            **({"reopens": day + 1} if day < state["days"] else {}),
        }
    return out


def all_visits(state):
    """Scheduled traders plus active standing monument buyers."""
    traders = state.get("traders") or {}
    standing = standing_visits(state)
    return {**traders, **standing} if standing else traders


def watchtower_count(state):
    """Number of watchtowers completed before today (standing from the day after completion)."""
    if not state:
        return 0
    mons = state.get("monuments")
    if not mons:
        return 0
    day = state.get("day", 0)
    return sum(1 for m in mons.get("built", ()) if m["kind"] == "watchtower" and m.get("completed_day", 0) < day)


def effective_announce(visit, state=None):
    """Actual first-visible day for `visit`, given standing watchtowers and any extension seam (`min_announce`)."""
    earliest = max(1, visit.get("min_announce", 1))
    ann = max(earliest, visit["announce"])
    if state is None or visit.get("standing"):
        return ann
    mons = state.get("monuments")
    if not mons:
        return ann
    day = state.get("day", 0)
    wt_days = sorted(m.get("completed_day", 0) for m in mons.get("built", ())
                     if m["kind"] == "watchtower" and m.get("completed_day", 0) < day)
    best = ann
    for i, cday in enumerate(wt_days, 1):
        cand = max(earliest, cday + 1, visit["announce"] - i * NOTICE)
        if cand < best:
            best = cand
    return best


def revenue(visit, good, qty):
    """The coin for the next `qty` units of a good. Only a flat visit has premium units (they sell first)."""
    sold, premium = visit["sold"][good], visit.get("premium", {}).get(good, 0)
    return qty * visit["price"][good] + max(0, min(premium, sold + qty) - min(premium, sold))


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


def visible(visit, day, state=None):
    return effective_announce(visit, state) <= day <= visit["close"]
