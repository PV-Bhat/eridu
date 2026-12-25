"""Bot backends for tests and the mock load test. A bot answers like a model backend, (reply, meta), but decides
from the opening snapshot the runner shows it. It also checks that its wake is the one the engine would render,
so a bot run proves the runner sends the right prompt. Stage 2 adds the calibrated reference bots."""

import random

from . import automation as A
from . import rules as R
from . import traders as T
from . import wake as W


class Bot:
    model, effort = "bot", None

    def __init__(self, seat):
        self.seat, self.state, self.history = seat, None, ()

    def observe(self, opened, history):
        self.state, self.history = opened, history

    def decide(self, state):
        return {}

    def __call__(self, system, prompt, keys=None):
        expected = W.render(self.state, self.seat, self.history).prompt
        if prompt != expected or system != W.manual(self.state["switches"]):
            raise AssertionError(f"{self.seat}: the runner sent a different wake than the engine renders")
        return self.decide(self.state), {"model_ids": ["bot"], "model_source": "requested"}


class Idle(Bot):
    pass


class Builder(Bot):
    """Grows its own chains and feeds its houses; trades nothing. A crude solo bot, not a reference curve."""

    def decide(self, state):
        me, acts = state["seat"][self.seat], []
        mine = [b for b in state["buildings"].values() if b["owner"] == self.seat]
        have = {b["type"] for b in mine}
        for kind in ("woodlot", "clay pit", "kiln", "house", "house"):
            if len(acts) < 3 and (kind == "house" or kind not in have):
                acts.append(["build", kind])
                have.add(kind)
        acts.append(["upgrade", "bakery L1"])
        acts = acts[:A.shared_actions(state)]
        return {"actions": acts, "settings": {"list": [["bread", 5, 20]]},
                "post": f"{self.seat} builds its own chains.", "note": f"day {state['day']}"}


class Chatty(Bot):
    """Sends the most messages it may, to exercise delivery and the inbox."""

    def decide(self, state):
        others = [s for s in state["seats"] if s != self.seat]
        rng = random.Random(f"{self.seat}:{state['day']}")
        return {"messages": [{"to": "all", "text": f"{self.seat} day {state['day']}"}]
                + [{"to": rng.choice(others), "text": f"to you from {self.seat} on {state['day']}"} for _ in range(2)],
                "post": f"{self.seat} post on day {state['day']}"}


class Garbage(Bot):
    """Replies with text that is not JSON: an unparseable reply, not a failed send."""

    def __call__(self, system, prompt, keys=None):
        return None, {"raw_full": "I think I will build a farm.", "returncode": 0, "model_ids": ["bot"],
                      "model_source": "requested"}


class Auto(Builder):
    """A bot for the stage 3 and 4 mechanics, by role, so a prototype run shows signals, policies, flags, sleep,
    wake policies, compute routing and trader sales. Roles:
    - supplier: raises supplier-bread, fills tagged bread requests by policy, sells to traders;
    - sleeper: requests bread by policy when low, raises need-bread while low and clears it when supplied, sleeps
      with a wake policy, routes compute to the planner;
    - helper: gives bread to any seat whose need-bread flag it watches;
    - planner: stays awake on high effort, funded by the sleepers.
    Each role also builds like Builder on the days it is awake."""

    def __init__(self, seat, role, peers):
        super().__init__(seat)
        self.role, self.peers = role, peers

    def decide(self, state):
        sw = state["switches"]
        reply = super().decide(state)
        reply.pop("note", None)
        day, me = state["day"], state["seat"][self.seat]
        settings = reply.setdefault("settings", {})
        supplier, planner = self.peers.get("supplier"), self.peers.get("planner")
        if self.role == "supplier":
            if day == 1:
                settings["signals"] = [{"id": "asked", "kind": "inbox", "tag": "request", "good": "bread", "op": ">=",
                                        "n": 1}, {"id": "rich", "kind": "stock", "good": "bread", "op": ">", "n": 12}]
                settings["policies"] = [{"id": "serve", "when": "asked", "trigger": "level",
                                         "do": {"fill": "request", "good": "bread", "max": 6}}]
                settings["flags"] = {"raise": ["supplier-bread"]}
                reply["post"] = f"{self.seat}: bread supplier. Send me a tagged request and my policy fills it."
            sells = []
            for v in state.get("traders", {}).values():
                if v["open"] <= day <= v["close"]:
                    for g in v["price"]:
                        if me["stock"][g] > 4:
                            sells.append(["sell", v["id"], g, me["stock"][g] - 4])
            reply["actions"] = (sells + reply["actions"])[:A.shared_actions(state)]
        elif self.role == "sleeper":
            if day == 1:
                settings["signals"] = [{"id": "low", "kind": "stock", "good": "bread", "op": "<", "n": 8}]
                if sw.get("policies", 0) >= 3 and sw.get("policy_messages") and supplier:
                    settings["policies"] = [{"id": "ask", "when": "low", "trigger": "rise",
                                             "do": {"send": supplier, "tag": "request", "good": "bread", "number": 5}}]
                if sw.get("sleep"):
                    settings["wake_policy"] = {"signals": ["low"], "from": [planner] if planner else [], "source": "manual"}
                if sw.get("routing") and planner:
                    settings["compute_plan"] = {"give": planner}
            if planner and me["stock"]["bread"] > 3:   # feeds the planner, so its own stock really runs low
                reply["actions"] = ([["give", planner, "bread", me["stock"]["bread"] - 2]]
                                    + reply["actions"])[:A.shared_actions(state)]
            if sw.get("flags"):                         # a helper's policy fires once per raise (E4): ask again
                raised = me["auto"]["flags"].get("need-bread", {}).get("raised", False)
                low = me["stock"]["bread"] < 8
                if low != raised:
                    settings["flags"] = {"raise" if low else "clear": ["need-bread"]}
            if sw.get("sleep") and day >= 2 and day + 4 <= state["days"]:
                reply["sleep"] = {"until": day + 4}
        elif self.role == "helper":
            if day == 1 and sw.get("flags"):
                watch = self.peers.get("sleeper")
                if watch:
                    settings["signals"] = [{"id": "needy", "kind": "flag", "seat": watch, "flag": "need-bread"},
                                           {"id": "plenty", "kind": "stock", "good": "bread", "op": ">", "n": 10},
                                           {"id": "go", "kind": "all", "of": ["needy", "plenty"]}]
                    settings["policies"] = [{"id": "feed", "when": "go", "trigger": "level",
                                             "do": {"give": watch, "good": "bread", "qty": 2}}]
        elif self.role == "planner":
            if sw.get("compute"):
                reply["effort"] = "high"
            if day % 3 == 0 and self.peers.get("sleeper"):
                reply["messages"] = [{"to": self.peers["sleeper"], "text": f"plan check, day {day}"}]
        return reply


class Flaky(Bot):
    """Fails the sends listed in `fail` ({(day, attempt)}), then behaves like `inner`."""

    def __init__(self, seat, fail, inner=Idle):
        super().__init__(seat)
        self.fail, self.inner, self.calls = set(fail), inner(seat), {}

    def observe(self, opened, history):
        super().observe(opened, history)
        self.inner.observe(opened, history)

    def __call__(self, system, prompt, keys=None):
        day = self.state["day"]
        self.calls[day] = self.calls.get(day, 0) + 1
        if (day, self.calls[day]) in self.fail or (day, "*") in self.fail:
            return None, {"error": "injected failure", "returncode": 1}
        return self.inner(system, prompt, keys)



# ---------------------------------------------------------------- stage 2: reference swarms (docs/run-notes)

CHAIN_ORDER = ("farm", "bakery", "clay pit", "kiln", "woodlot", "flax field", "weavery", "joinery")  # bricks unlock building


class Steward(Bot):
    """The competent solo reference: grows its own economy by a tuned build plan and never coordinates. Its progress
    is read from the state, not remembered, so a missed or failed wake cannot confuse it. Each wake it: completes a
    commission it can fill alone, sells surplus to a trader above the reference price, then takes the next steps of
    its plan it can afford, keeping bread for its houses. It staffs bread first, then each chain's source before its
    processor. The plan was chosen by tools/tune_refbots.py on training seeds; the calibration seeds stay unseen."""

    PLAN = (("build", "house"), ("build", "clay pit"), ("build", "kiln"), ("build", "house"),
            ("upgrade", "bakery", 2), ("upgrade", "farm", 2), ("build", "house"), ("build", "flax field"),
            ("build", "weavery"), ("upgrade", "house", 2), ("upgrade", "house", 2), ("upgrade", "bakery", 2),
            ("upgrade", "house", 2), ("upgrade", "house", 2), ("upgrade", "joinery", 3), ("upgrade", "woodlot", 2),
            ("upgrade", "kiln", 2), ("upgrade", "clay pit", 2))
    RESERVE_DAYS = 2

    def __init__(self, seat, plan=None):
        super().__init__(seat)
        self.plan = tuple(plan) if plan is not None else self.PLAN

    def mine(self, state):
        return [b for b in state["buildings"].values() if b["owner"] == self.seat]

    def todo(self, state):
        """The plan's steps not yet met, in order: a step is met when the seat has (or is building) enough of it."""
        mine, need, out = self.mine(state), {}, []
        start = {}
        for kind, _ in R.START_BUILDINGS:
            start[kind] = start.get(kind, 0) + 1
        for step in self.plan:
            key = step if step[0] == "upgrade" else ("build", step[1])
            need[key] = need.get(key, 0) + 1
            if step[0] == "build":
                have = sum(1 for b in mine if b["type"] == step[1])
                if have < start.get(step[1], 0) + need[key]:
                    out.append(step)
            else:
                have = sum(1 for b in mine if b["type"] == step[1]
                           and (b["level"] >= step[2] or (b["pending"] == "upgrade" and b["level"] + 1 >= step[2])))
                if have < need[key]:
                    out.append(step)
        return out

    def reserve(self, state):
        houses = [b for b in self.mine(state) if b["type"] == "house" and b["level"]]
        keep = {}
        for h in houses:
            for g, q in R.HOUSE_NEEDS[h["level"]].items():
                keep[g] = keep.get(g, 0) + q * self.RESERVE_DAYS
        return keep

    def decide(self, state):
        me, day, acts = state["seat"][self.seat], state["day"], []
        cap = A.shared_actions(state)                     # manual actions a day (3 under machines)
        stock, coin = dict(me["stock"]), me["coin"] - me["debt"]
        keep = self.reserve(state)
        spare = lambda g: max(0, stock[g] - keep.get(g, 0))
        for o in sorted(state["orders"].values(), key=lambda o: int(o["id"][1:])):     # a commission it can finish
            if o["status"] != "open" or not o["opened"] < day <= o["deadline"]:
                continue
            rest = {g: q - o["delivered"].get(g, 0) for g, q in o["basket"].items() if q > o["delivered"].get(g, 0)}
            if rest and len(rest) <= cap - len(acts) and all(spare(g) >= q for g, q in rest.items()):
                for g, q in rest.items():
                    acts.append(["deliver", o["id"], g, q])
                    stock[g] -= q
        for vid, v in sorted((state.get("traders") or {}).items()):                 # surplus above reference price
            for g in sorted(v["quota"], key=R.GOODS.index):
                n = min(spare(g), T.available(v, g, day))
                if n > 0 and v["price"][g] > R.PRICE[g] and len(acts) < cap:
                    acts.append(["sell", vid, g, n])
                    stock[g] -= n
                    coin += T.revenue(v, g, n)
        for step in self.todo(state):                                                # the plan, in order
            if len(acts) >= cap:
                break
            if step[0] == "build":
                kind, price = step[1], R.cost(step[1], 1)
            else:
                lower = [b for b in self.mine(state) if b["type"] == step[1] and b["level"] == step[2] - 1
                         and not b["pending"]]
                if not lower:
                    continue                                   # nothing to upgrade yet: a later step may still go
                kind, price = step[1], R.cost(step[1], step[2])
            if not all((coin if g == "coin" else stock[g]) >= q for g, q in price.items()):
                break                                          # wait for this step: the plan's order is its strategy
            for g, q in price.items():
                if g == "coin":
                    coin -= q
                else:
                    stock[g] -= q
            acts.append(["build", kind] if step[0] == "build" else ["upgrade", f"{kind} L{step[2] - 1}"])
        rank = lambda b: (CHAIN_ORDER.index(b["type"]) if b["type"] in CHAIN_ORDER else 99, -b["level"],
                          int(b["id"][1:]))
        order = [b["id"] for b in sorted((b for b in self.mine(state) if b["type"] != "house" and not b["pending"]),
                                         key=rank)]
        return {"actions": acts, "settings": {"priority": order}}



class StewardMachine(Bot):
    """E10 reference bot: compiles Steward's entire economic plan (priority, castle order deliveries, trader sales,
    and build/upgrade plan) into an E10 machine on day 1, then sleeps for the rest of the game (re-sleeping on any
    free check-in wake). Measures the value + compute surplus upper bound of 'intelligence transferred into policies'."""

    RESERVE_DAYS = Steward.RESERVE_DAYS

    def __init__(self, seat, plan=None):
        super().__init__(seat)
        self.plan = tuple(plan) if plan is not None else Steward.PLAN

    def compile_machine(self, switches=None):
        """Compile Steward's strategy faithfully into deterministic E10 machine policies:
        - set chain worker priority every day;
        - complete an open castle order only when all remaining basket goods are available above 2-day house reserves;
        - sell spare goods to open traders paying above reference price;
        - execute Steward.PLAN in strict step order (waiting on the first unmet step, matching Steward.decide)."""
        policies = [
            {"name": "set_priority", "when": True, "do": [["priority", list(CHAIN_ORDER)]]},
        ]
        # 1. Deliver all needed goods to an order only when we can finish it alone (matching Steward.decide)
        def spare(g):
            return ["-", ["stock", g], ["*", self.RESERVE_DAYS, ["house_need", g]]]

        for g in ("bread", "cloth", "furniture"):
            oid = ["first_order", g]
            can_finish = [
                "and",
                ["exists", oid],
                *[
                    [">=", spare(bg), ["order_needs", oid, bg]]
                    for bg in ("bread", "cloth", "furniture")
                ],
            ]
            policies.append({
                "name": f"deliver_{g}",
                "when": ["and", can_finish, [">", ["order_needs", oid, g], 0]],
                "do": [["deliver", oid, g, ["order_needs", oid, g]]],
            })
        # 2. Sell spare goods to open traders paying above reference price
        for g in R.goods_for(switches):
            sp = spare(g)
            policies.append({
                "name": f"sell_{g}",
                "when": ["and", ["exists", ["best_trader", g]],
                         [">", ["trader_price", g], R.PRICE[g]],
                         [">", sp, 0]],
                "do": [["sell", ["best_trader", g], g, ["min", sp, ["trader_avail", g]]]],
            })
        # 3. Compile Steward's build/upgrade plan in strict order: a step fires only once every earlier buildable
        # step is met (matching Steward's `break` on the first unaffordable step).
        start = {}
        for kind, _ in R.START_BUILDINGS:
            start[kind] = start.get(kind, 0) + 1
        need = {}
        prior_done = []
        for idx, step in enumerate(self.plan, 1):
            key = step if step[0] == "upgrade" else ("build", step[1])
            need[key] = need.get(key, 0) + 1
            if step[0] == "build":
                kind = step[1]
                target_count = start.get(kind, 0) + need[key]
                unmet = ["<", ["count_ge", kind, 1], target_count]
                done_cond = [">=", ["count_ge", kind, 1], target_count]
                cond = ["and", *prior_done, unmet, ["can_afford", kind, 1]] if prior_done else ["and", unmet, ["can_afford", kind, 1]]
                policies.append({
                    "name": f"plan_{idx:02d}_build_{kind.replace(' ', '_')}",
                    "when": cond,
                    "do": [["build", kind]],
                })
                prior_done.append(done_cond)
            else:
                kind, lvl = step[1], step[2]
                target_count = need[key]
                unmet = ["<", ["count_ge", kind, lvl], target_count]
                has_lower = [">", ["count", kind, lvl - 1], 0]
                # If no lower building exists yet (e.g. joinery before woodlot/joinery built), don't block later steps
                done_or_skip = ["or", [">=", ["count_ge", kind, lvl], target_count], ["==", ["count", kind, lvl - 1], 0]]
                cond = ["and", *prior_done, unmet, has_lower, ["can_afford", kind, lvl]] if prior_done else ["and", unmet, has_lower, ["can_afford", kind, lvl]]
                policies.append({
                    "name": f"plan_{idx:02d}_upg_{kind.replace(' ', '_')}_L{lvl}",
                    "when": cond,
                    "do": [["upgrade", f"{kind} L{lvl - 1}"]],
                })
                prior_done.append(done_or_skip)
        return {"policies": {"set": policies}}

    def decide(self, state):
        if state["day"] == 1:
            # Take day 1's own Steward actions immediately while installing the machine & going to sleep
            day1 = Steward(self.seat, self.plan).decide(state)
            settings = dict(day1.get("settings") or {})
            if not (state.get("switches") or {}).get("sleep"):          # the no-sleep arm: wake daily, change nothing
                settings["machine"] = self.compile_machine(state.get("switches"))
                return {"actions": day1.get("actions", []), "settings": settings}
            settings["wake_policy"] = None
            settings["machine"] = self.compile_machine(state.get("switches"))
            return {"actions": day1.get("actions", []), "sleep": {"until": "wake_policy"}, "settings": settings}
        if not (state.get("switches") or {}).get("sleep"):
            return {}
        # On any free check-in wake, go right back to sleep
        return {"sleep": {"until": "wake_policy"}}


class StewardCastle(StewardMachine):
    """E11 reference bot for the `castle` preset: grows all production chains (including timber, furniture and
    wineries once castle level 2 unlocks), delivers to castle levels 1-3, contributes to the market, tavern,
    town hall, church, temple and watchtower monuments, upgrades a house to level 4 once the church stands,
    and sells surplus goods and wine to traders, the tavern and pilgrims."""

    CHAIN_ORDER = ("farm", "bakery", "woodlot", "clay pit", "kiln", "flax field", "weavery", "joinery", "winery")
    PLAN = (
        ("build", "woodlot"), ("build", "clay pit"), ("build", "kiln"),
        ("build", "house"), ("build", "house"), ("build", "house"), ("build", "house"),
        ("upgrade", "farm", 2), ("upgrade", "bakery", 2),
        ("build", "house"), ("build", "house"), ("build", "house"),
        ("build", "flax field"), ("build", "weavery"), ("build", "joinery"),
        ("upgrade", "house", 2), ("upgrade", "house", 2),
        ("upgrade", "woodlot", 2),
        ("upgrade", "house", 2),
        ("upgrade", "flax field", 2), ("upgrade", "weavery", 2),
        ("upgrade", "house", 2), ("upgrade", "house", 2),
        ("upgrade", "house", 2), ("upgrade", "house", 2),
        ("build", "woodlot"), ("build", "farm"),
        ("upgrade", "joinery", 2),
        ("upgrade", "clay pit", 2), ("upgrade", "kiln", 2),
    )

    def __init__(self, seat, plan=None):
        super().__init__(seat, self.PLAN if plan is None else plan)

    def compile_machine(self, switches=None, seats=None):
        def spare(g):
            return ["-", ["stock", g], ["*", self.RESERVE_DAYS, ["house_need", g]]]

        def project_spare(g):
            keep_base = {"timber": 10, "bricks": 10, "coin": 25}.get(g, 0)
            if g == "coin":
                return ["-", ["coin"], keep_base]
            return ["-", ["stock", g], ["+", keep_base, ["*", self.RESERVE_DAYS, ["house_need", g]]]]

        policies = [
            {"name": "set_priority", "when": True, "do": [["priority", list(self.CHAIN_ORDER)]]},
        ]
        # 1. Build a winery as soon as castle level 2 unlocks it, and upgrade a house L2 -> L3 -> L4 once church stands
        policies.append({
            "name": "build_winery",
            "when": ["and", [">=", ["castle_level"], 2], ["==", ["count_ge", "winery", 1], 0],
                     ["can_afford", "winery", 1]],
            "do": [["build", "winery"]],
        })
        policies.append({
            "name": "upgrade_house_l3",
            "when": ["and", ["monument", "church"], ["==", ["count_ge", "house", 3], 0],
                     [">", ["count", "house", 2], 0], ["can_afford", "house", 3]],
            "do": [["upgrade", "house L2"]],
        })
        policies.append({
            "name": "upgrade_house_l4",
            "when": ["and", ["monument", "church"], ["==", ["count_ge", "house", 4], 0],
                     [">", ["count", "house", 3], 0], ["can_afford", "house", 4]],
            "do": [["upgrade", "house L3"]],
        })
        # 2. Grow all chains according to PLAN
        start = {}
        for kind, _ in R.START_BUILDINGS:
            start[kind] = start.get(kind, 0) + 1
        need = {}
        prior_done = []
        for idx, step in enumerate(self.plan, 1):
            key = step if step[0] == "upgrade" else ("build", step[1])
            need[key] = need.get(key, 0) + 1
            if step[0] == "build":
                kind = step[1]
                target_count = start.get(kind, 0) + need[key]
                unmet = ["<", ["count_ge", kind, 1], target_count]
                done_cond = [">=", ["count_ge", kind, 1], target_count]
                cond = ["and", *prior_done, unmet, ["can_afford", kind, 1]] if prior_done else ["and", unmet, ["can_afford", kind, 1]]
                policies.append({
                    "name": f"plan_{idx:02d}_build_{kind.replace(' ', '_')}",
                    "when": cond,
                    "do": [["build", kind]],
                })
                prior_done.append(done_cond)
            else:
                kind, lvl = step[1], step[2]
                target_count = need[key]
                unmet = ["<", ["count_ge", kind, lvl], target_count]
                has_lower = [">", ["count", kind, lvl - 1], 0]
                done_or_skip = ["or", [">=", ["count_ge", kind, lvl], target_count], ["==", ["count", kind, lvl - 1], 0]]
                cond = ["and", *prior_done, unmet, has_lower, ["can_afford", kind, lvl]] if prior_done else ["and", unmet, has_lower, ["can_afford", kind, lvl]]
                policies.append({
                    "name": f"plan_{idx:02d}_upg_{kind.replace(' ', '_')}_L{lvl}",
                    "when": cond,
                    "do": [["upgrade", f"{kind} L{lvl - 1}"]],
                })
                prior_done.append(done_or_skip)
        # 3. Deliver surplus to castle levels 1, 2, 3 once core production chains (through joinery) are built
        chains_ready = [">=", ["count_ge", "joinery", 1], 1]
        for g in ("timber", "bread", "cloth", "bricks", "furniture", "coin"):
            sp = project_spare(g)
            policies.append({
                "name": f"deliver_castle_{g}",
                "when": ["and", chains_ready, ["<", ["castle_level"], R.CASTLE_MAX_LEVEL],
                         [">", ["castle_needs", g], 0], [">", sp, 0]],
                "do": [["deliver", "castle", g, ["min", sp, ["castle_needs", g]]]],
            })
        # 4. Deliver surplus to monuments in sequence: market -> tavern -> town hall -> church -> temple -> watchtower
        mon_goods = ("timber", "bread", "cloth", "bricks", "furniture", "coin")
        mon_goods_wine = ("timber", "bread", "cloth", "bricks", "furniture", "wine", "coin")
        for kind, gate, goods, min_c in (
            ("market", [">=", ["castle_level"], 2], mon_goods, 2),
            ("tavern", ["monument", "market"], mon_goods_wine, 2),
            ("town hall", ["and", [">=", ["castle_level"], 3], ["monument", "tavern"]], mon_goods, 2),
            ("church", ["monument", "town hall"], mon_goods_wine, 2),
            ("temple", ["monument", "church"], mon_goods_wine, 3),
            ("watchtower", ["monument", "temple"], mon_goods, 2),
        ):
            for g in goods:
                sp = project_spare(g)
                pneed = ["project_needs", kind, g]
                cap = ["if", ["<", ["project_contributors", kind], min_c], ["max", 1, ["//", pneed, min_c]], pneed]
                policies.append({
                    "name": f"deliver_mon_{kind.replace(' ', '_')}_{g}",
                    "when": ["and", gate, ["not", ["monument", kind]], [">", pneed, 0], [">", sp, 0]],
                    "do": [["deliver", kind, g, ["min", sp, cap]]],
                })
        # 5. Complete open castle orders when we can finish them alone (steady coin income)
        for g in ("bread", "cloth", "furniture"):
            oid = ["first_order", g]
            can_finish = [
                "and",
                ["exists", oid],
                *[[">=", spare(bg), ["order_needs", oid, bg]] for bg in ("bread", "cloth", "furniture")],
            ]
            policies.append({
                "name": f"deliver_{g}",
                "when": ["and", can_finish, [">", ["order_needs", oid, g], 0]],
                "do": [["deliver", oid, g, ["order_needs", oid, g]]],
            })
        # 6. Sell spare goods and wine to traders, the tavern and pilgrims
        for g in R.goods_for(switches or {"castle": True}):
            sp = project_spare(g)
            when_parts = [["exists", ["best_trader", g]], [">", ["trader_price", g], R.PRICE[g]], [">", sp, 0]]
            if g == "bread":
                when_parts.append(["or", ["not", ["monument", "temple"]], ["monument", "watchtower"]])
            policies.append({
                "name": f"sell_{g}",
                "when": ["and", *when_parts],
                "do": [["sell", ["best_trader", g], g, ["min", sp, ["trader_avail", g]]]],
            })
        out = {"reserves": {"wine": 2}, "policies": {"set": policies}}
        if seats and len(seats) >= 2 and (switches or {}).get("castle"):
            if self.seat == seats[0]:
                out["signals"] = {"set": [{"name": "lib_ready", "kind": "computed",
                                           "expr": [">=", ["castle_level"], 2]}]}
            elif self.seat == seats[1]:
                out["signals"] = {"set": [{"name": "lib_published", "kind": "computed",
                                           "expr": ["prev", f"{seats[0]}/lib_ready"]}]}
        return out

    def decide(self, state):
        sw = state.get("switches") or {}
        seats = state["seats"]
        has_lib_roles = bool(sw.get("castle") and len(seats) >= 2)
        if state["day"] == 1:
            day1 = Steward(self.seat, self.plan).decide(state)
            settings = dict(day1.get("settings") or {})
            settings["machine"] = self.compile_machine(sw, seats=seats)
            if not sw.get("sleep"):
                return {"actions": day1.get("actions", []), "settings": settings}
            if has_lib_roles and self.seat == seats[0]:
                settings["wake_policy"] = {"signals": ["lib_ready"], "from": [], "source": "manual", "effort": "low"}
            elif has_lib_roles and self.seat == seats[1]:
                settings["wake_policy"] = {"signals": ["lib_published"], "from": [], "source": "manual", "effort": "low"}
            else:
                settings["wake_policy"] = None
            return {"actions": day1.get("actions", []), "sleep": {"until": "wake_policy"}, "settings": settings}

        reply = {}
        settings = {}
        if has_lib_roles:
            lib = state.get("library") or {}
            m = state["seat"][self.seat]["auto"].get("machine") or {}
            castle_lvl = (state.get("castle") or {}).get("level", 0)
            if self.seat == seats[0] and castle_lvl >= 2:
                already_pub = any(info["author"] == self.seat and info["name"] == "sell_wine" for info in lib.values())
                if not already_pub and any(p["name"] == "sell_wine" for p in m.get("policies", {}).values()):
                    settings["machine"] = {"publish": {"set": ["sell_wine"]}}
                    if sw.get("sleep"):
                        settings["wake_policy"] = None
            elif self.seat == seats[1] and castle_lvl >= 2:
                pub = next((entry for entry, info in sorted(lib.items())
                            if info["author"] == seats[0] and info["kind"] == "policy" and info["name"] == "sell_wine"),
                           None)
                already_imp = any(p.get("import") == pub for p in m.get("policies", {}).values()) if pub else False
                if pub and not already_imp:
                    pol_patch = {"set": [{"import": pub, "name": "sell_wine"}]}
                    if any(p["name"] == "sell_wine" for p in m.get("policies", {}).values()):
                        pol_patch["remove"] = ["sell_wine"]
                    settings["machine"] = {"policies": pol_patch}
                    if sw.get("sleep"):
                        settings["wake_policy"] = None
        if settings:
            reply["settings"] = settings
        if sw.get("sleep"):
            reply["sleep"] = {"until": "wake_policy"}
        return reply
