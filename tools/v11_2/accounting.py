"""Exact zero-residual three-level national-accounts engine for ERiDU v11.2 (Pillar A4 & C3).

Verifies on EVERY run (real LLM journal or deterministic bot control):
1. City-wide exact integer reconciliation: |sum(8 buckets) - engine.score(end_state)| == 0
2. Per-seat exact integer reconciliation: |seat_flows + seat_bldg_bv_delta + seat_end_escrow - (seat_wealth_end - seat_wealth_0)| == 0
3. Signed per-project escrow conservation: F_in(p) + F_out(p) - F_settled(p) + E_end(p) == 0
   (covering commissions, castle, and every completed/refunded/open monument instance!)
4. Exact inter-agent transfer conservation: sum(give + take) == 0
5. Exact trader sale reconciliation: sum(coin - qty * R.PRICE[good]) == net_trader_arbitrage
6. Exact commission increment sum: sum_d c_d == net_commission_surplus
7. Exact Great House private tax reconstruction from Day d in 1..99 `consumption` flows (`building == "great house"`)
   collected at Day d+1 open, verified 0 <= gh_tax <= seat_tax on every (seat, day)
8. Exact rational (`Fraction`) & Hamilton largest-remainder integer public-capital-attributed seat wealth summing to E.wealth(end_state)
"""

from __future__ import annotations

import math
from collections import defaultdict
from fractions import Fraction
from typing import Any, Iterable, Mapping

from eridu import engine as E
from eridu import rules as R

from . import KNOWN_RESOURCE_FLOW_CAUSES
from .stats_util import hamilton_apportion

# Map exact HOUSE_NEEDS frozenset of (good, qty) -> house level (1..4)
_HOUSE_NEEDS_TO_LEVEL: dict[frozenset[tuple[str, int]], int] = {
    frozenset(needs.items()): lvl
    for lvl, needs in R.HOUSE_NEEDS.items()
    if lvl >= 1
}

_MONUMENT_KINDS = frozenset(R.MONUMENTS.keys())


def _project_key(order_name: str) -> tuple[str, str]:
    if order_name == "castle":
        return ("castle", "castle")
    if order_name in _MONUMENT_KINDS:
        return ("monument", order_name)
    if order_name.startswith("o") and order_name[1:].isdigit():
        return ("order", order_name)
    raise ValueError(f"Unknown escrow order target: {order_name!r}")


def _parse_gh_slot_levels(flows: list[tuple[str, int]]) -> list[int]:
    """Decode contiguous Great House consumption flows on a single (day, seat) into exact active levels (1..4).

    In `eridu/engine.py:1303-1308`, each fed Great House slot emits goods in `R.HOUSE_NEEDS[lvl]`
    dict order, which ALWAYS begins with `'bread'`. Splitting on each `'bread'` entry recovers every
    fed slot's exact bundle and verifies it against `_HOUSE_NEEDS_TO_LEVEL`.
    """
    if not flows:
        return []
    slots: list[dict[str, int]] = []
    for item, neg_qty in flows:
        qty = -int(neg_qty)
        if qty <= 0:
            raise ValueError(f"Expected negative consumption flow for great house, got {(item, neg_qty)}")
        if item == "bread":
            slots.append({"bread": qty})
        else:
            if not slots:
                raise ValueError(f"Great house consumption started with non-bread item {item!r}")
            if item in slots[-1]:
                raise ValueError(f"Duplicate good {item!r} inside single great house slot")
            slots[-1][item] = qty
    levels = []
    for bundle in slots:
        key = frozenset(bundle.items())
        if key not in _HOUSE_NEEDS_TO_LEVEL:
            raise ValueError(f"Unrecognized great house consumption bundle: {bundle}")
        levels.append(_HOUSE_NEEDS_TO_LEVEL[key])
    return levels


class AccountingAccumulator:
    """Streaming exact three-level zero-residual accounting engine (constant memory over arbitrary event logs)."""

    def __init__(self, cfg: Mapping[str, Any], end_state: Mapping[str, Any]) -> None:
        self.cfg = cfg
        self.end_state = end_state
        self.seats: list[str] = list(end_state["seats"])
        self.start_state = E.new_state(
            cfg["seats"],
            seed=cfg["seed"],
            days=cfg["days"],
            switches=cfg["switches"],
        )

        # Track building types from start_state + building_placed to separate extraction vs processing output
        self.bldg_types: dict[str, str] = {bid: b["type"] for bid, b in self.start_state["buildings"].items()}

        # City-level flow totals
        self.by_cause: dict[str, int] = defaultdict(int)
        self.gross_extraction_val = 0
        self.gross_processing_output_val = 0
        self.processing_input_cost = 0
        self.gross_give_vol_2x = 0
        self.gross_take_vol_2x = 0
        self.gh_consumption_val = 0
        self.reg_consumption_val = 0

        # Per-seat liquid flow totals (excluding settled_escrow)
        self.seat_rf_net: dict[str, int] = {s: 0 for s in self.seats}
        self.seat_tax_by_day: dict[tuple[int, str], int] = defaultdict(int)
        self.gh_cons_flows_by_day_seat: dict[tuple[int, str], list[tuple[str, int]]] = defaultdict(list)

        # Per-project escrow tracking across commissions, castle, and repeatable monument instances
        self.mon_instance_idx: dict[str, int] = defaultdict(int)
        self.proj_in: dict[tuple[str, str, int], int] = defaultdict(int)
        self.proj_out: dict[tuple[str, str, int], int] = defaultdict(int)
        self.proj_settled: dict[tuple[str, str, int], int] = defaultdict(int)
        self.castle_settled_by_seat: dict[str, int] = defaultdict(int)
        self.mon_inst_settled_by_seat: dict[tuple[str, int], dict[str, int]] = defaultdict(lambda: defaultdict(int))
        self.mon_inst_completed_day: dict[tuple[str, int], int] = {}

        # Daily series for Ex-Order scenarios & takeoff/CAGR
        self.daily_payout: dict[int, int] = defaultdict(int)
        self.daily_order_settled: dict[int, int] = defaultdict(int)
        self.daily_score: dict[int, int] = {}
        self.daily_wealth: dict[int, int] = {}

        # Trader arbitrage split via trader_sale events
        self.trader_net_by_channel: dict[str, int] = {"sea_traders": 0, "tavern": 0, "pilgrims": 0}
        self.trader_gross_coin_by_channel: dict[str, int] = {"sea_traders": 0, "tavern": 0, "pilgrims": 0}
        self.trader_sale_net_sum = 0

        # Escrow aggregates by project category (order, castle, monument)
        self.escrow_in_by_cat: dict[str, int] = defaultdict(int)
        self.escrow_out_by_cat: dict[str, int] = defaultdict(int)
        self.gh_escrow_in = 0
        self.gh_escrow_out = 0
        self.pub_mon_escrow_in = 0
        self.pub_mon_escrow_out = 0

    def feed(self, ev: Mapping[str, Any]) -> None:
        etype = ev.get("type")
        day = int(ev.get("day", 0))
        seat = ev.get("seat")
        data = ev.get("data") or {}

        if etype == "building_placed":
            bid = data.get("building")
            btype = data.get("building_type")
            if bid and btype:
                self.bldg_types[bid] = btype

        elif etype == "day_committed":
            if "score" in data:
                self.daily_score[day] = int(data["score"])
            if "wealth" in data:
                self.daily_wealth[day] = int(data["wealth"])

        elif etype == "trader_sale":
            visit = str(data.get("visit", ""))
            good = data["good"]
            qty = int(data["qty"])
            coin = int(data["coin"])
            net = coin - qty * R.PRICE[good]
            self.trader_sale_net_sum += net
            if visit == "tavern":
                ch = "tavern"
            elif visit == "pilgrims":
                ch = "pilgrims"
            else:
                ch = "sea_traders"
            self.trader_net_by_channel[ch] += net
            self.trader_gross_coin_by_channel[ch] += coin

        elif etype == "monument_completed":
            kind = str(data.get("kind"))
            idx = self.mon_instance_idx[kind]
            self.mon_inst_completed_day[(kind, idx)] = day
            self.mon_instance_idx[kind] = idx + 1

        elif etype == "monument_refunded":
            kind = str(data.get("kind"))
            self.mon_instance_idx[kind] += 1

        elif etype == "resource_flow":
            cause = str(data.get("cause"))
            if cause not in KNOWN_RESOURCE_FLOW_CAUSES:
                raise ValueError(f"Unknown resource_flow cause {cause!r} on day {day}")
            item = str(data.get("item"))
            qty = int(data.get("qty", 0))
            val = qty * R.PRICE[item]
            self.by_cause[cause] += val

            if cause != "settled_escrow" and seat in self.seat_rf_net:
                self.seat_rf_net[seat] += val

            if cause == "production":
                btype = self.bldg_types.get(str(data.get("building", "")), "")
                if btype in R.EXTRACTORS:
                    self.gross_extraction_val += val
                else:
                    self.gross_processing_output_val += val
            elif cause == "processing":
                self.processing_input_cost += val
            elif cause == "tax" and seat is not None:
                self.seat_tax_by_day[(day, seat)] += val
            elif cause == "consumption":
                b_tag = str(data.get("building", ""))
                if b_tag == "great house":
                    self.gh_consumption_val += val
                    if seat is not None:
                        self.gh_cons_flows_by_day_seat[(day, seat)].append((item, qty))
                else:
                    self.reg_consumption_val += val
            elif cause == "give":
                self.gross_give_vol_2x += abs(val)
            elif cause == "take":
                self.gross_take_vol_2x += abs(val)
            elif cause == "payout":
                self.daily_payout[day] += val
            elif cause in ("escrow_in", "escrow_out", "settled_escrow"):
                order_name = str(data.get("order"))
                ptype, pname = _project_key(order_name)
                inst = self.mon_instance_idx[pname] if ptype == "monument" else 0
                pkey = (ptype, pname, inst)
                if cause == "escrow_in":
                    self.proj_in[pkey] += val
                    self.escrow_in_by_cat[ptype] += val
                    if ptype == "monument":
                        if pname == "great house":
                            self.gh_escrow_in += val
                        else:
                            self.pub_mon_escrow_in += val
                elif cause == "escrow_out":
                    self.proj_out[pkey] += val
                    self.escrow_out_by_cat[ptype] += val
                    if ptype == "monument":
                        if pname == "great house":
                            self.gh_escrow_out += val
                        else:
                            self.pub_mon_escrow_out += val
                else:  # settled_escrow (signed negative!)
                    self.proj_settled[pkey] += val
                    if ptype == "order":
                        self.daily_order_settled[day] += val
                    elif ptype == "castle" and seat is not None:
                        self.castle_settled_by_seat[seat] += -val
                    elif ptype == "monument" and seat is not None:
                        self.mon_inst_settled_by_seat[(pname, inst)][seat] += -val

    def finalize(self) -> dict[str, Any]:
        seats = self.seats
        start_state = self.start_state
        end_state = self.end_state
        by_cause = self.by_cause
        gross_extraction_val = self.gross_extraction_val
        gross_processing_output_val = self.gross_processing_output_val
        processing_input_cost = self.processing_input_cost
        gross_give_vol_2x = self.gross_give_vol_2x
        gross_take_vol_2x = self.gross_take_vol_2x
        gh_consumption_val = self.gh_consumption_val
        reg_consumption_val = self.reg_consumption_val
        seat_rf_net = self.seat_rf_net
        seat_tax_by_day = self.seat_tax_by_day
        gh_cons_flows_by_day_seat = self.gh_cons_flows_by_day_seat
        mon_instance_idx = self.mon_instance_idx
        proj_in = self.proj_in
        proj_out = self.proj_out
        proj_settled = self.proj_settled
        castle_settled_by_seat = self.castle_settled_by_seat
        mon_inst_settled_by_seat = self.mon_inst_settled_by_seat
        mon_inst_completed_day = self.mon_inst_completed_day
        daily_payout = self.daily_payout
        daily_order_settled = self.daily_order_settled
        daily_score = self.daily_score
        daily_wealth = self.daily_wealth
        trader_net_by_channel = self.trader_net_by_channel
        trader_gross_coin_by_channel = self.trader_gross_coin_by_channel
        trader_sale_net_sum = self.trader_sale_net_sum
        escrow_in_by_cat = self.escrow_in_by_cat
        escrow_out_by_cat = self.escrow_out_by_cat
        gh_escrow_in = self.gh_escrow_in
        gh_escrow_out = self.gh_escrow_out
        pub_mon_escrow_in = self.pub_mon_escrow_in
        pub_mon_escrow_out = self.pub_mon_escrow_out

        # --- 1. Great House Private Tax Reconstruction (Day d in 1..days-1 -> collected Day d+1 open) ---
        horizon = int(end_state["day"])
        gh_private_tax = 0
        for (day, seat), flow_list in sorted(gh_cons_flows_by_day_seat.items()):
            levels = _parse_gh_slot_levels(flow_list)
            if day < horizon:
                day_gh_tax = sum(R.HOUSE_TAX[lvl] for lvl in levels)
                seat_next_tax = seat_tax_by_day.get((day + 1, seat), 0)
                if not (0 <= day_gh_tax <= seat_next_tax):
                    raise AssertionError(
                        f"Great house tax violation on day {day + 1} seat {seat}: "
                        f"gh_tax={day_gh_tax} > seat_tax={seat_next_tax}"
                    )
                gh_private_tax += day_gh_tax
        regular_house_tax = by_cause["tax"] - gh_private_tax

        # --- 2. Ending Asset Book Values & Open Escrow (single pass over buildings!) ---
        start_bldg_bv_by_seat = {s: 0 for s in seats}
        for b in start_state["buildings"].values():
            if b["owner"] in start_bldg_bv_by_seat:
                start_bldg_bv_by_seat[b["owner"]] += E.book_value(b)
        end_bldg_bv_by_seat = {s: 0 for s in seats}
        for b in end_state["buildings"].values():
            if b["owner"] in end_bldg_bv_by_seat:
                end_bldg_bv_by_seat[b["owner"]] += E.book_value(b)
        start_bldg_bv = sum(start_bldg_bv_by_seat.values())
        end_bldg_bv = sum(end_bldg_bv_by_seat.values())

        castle = end_state.get("castle") or {}
        castle_bv = int(castle.get("book_value", 0))
        mons = end_state.get("monuments") or {}
        built_mons = list(mons.get("built") or ())
        pub_mon_bv = sum(int(m.get("book_value", 0)) for m in built_mons if m.get("kind") != "great house")
        gh_mon_bv = sum(int(m.get("book_value", 0)) for m in built_mons if m.get("kind") == "great house")

        # Ending open escrow by project and by seat (0 at Day 100 close; general for mid-run snapshots!)
        end_escrow_by_proj: dict[tuple[str, str, int], int] = defaultdict(int)
        end_escrow_by_cat: dict[str, int] = defaultdict(int)
        end_gh_escrow = 0
        end_pub_mon_escrow = 0
        for oid, order in (end_state.get("orders") or {}).items():
            if order.get("status") == "open":
                val = sum(q * R.PRICE[g] for bag in (order.get("escrow") or {}).values() for g, q in bag.items())
                if val:
                    end_escrow_by_proj[("order", oid, 0)] += val
                    end_escrow_by_cat["order"] += val
        if castle:
            val = sum(q * R.PRICE[g] for bag in (castle.get("escrow") or {}).values() for g, q in bag.items())
            if val:
                end_escrow_by_proj[("castle", "castle", 0)] += val
                end_escrow_by_cat["castle"] += val
        for kind, proj in (mons.get("projects") or {}).items():
            val = sum(q * R.PRICE[g] for bag in (proj.get("escrow") or {}).values() for g, q in bag.items())
            if val:
                inst = mon_instance_idx[kind]
                end_escrow_by_proj[("monument", kind, inst)] += val
                end_escrow_by_cat["monument"] += val
                if kind == "great house":
                    end_gh_escrow += val
                else:
                    end_pub_mon_escrow += val

        end_escrow_by_seat = {
            s: sum(q * R.PRICE[g] for g, q in E.escrow_of(end_state, s).items())
            for s in seats
        }
        end_escrow_total = sum(end_escrow_by_seat.values())

        # --- 3. Signed Per-Project Escrow Conservation Assertion (Sol P0.1 / Opus P1-1) ---
        all_proj_keys = set(proj_in) | set(proj_out) | set(proj_settled) | set(end_escrow_by_proj)
        max_proj_escrow_residual = 0
        for pkey in all_proj_keys:
            f_in = proj_in[pkey]
            f_out = proj_out[pkey]
            f_set = proj_settled[pkey]
            e_end = end_escrow_by_proj[pkey]
            res = f_in + f_out - f_set + e_end
            if res != 0:
                raise AssertionError(
                    f"Per-project escrow conservation failed for {pkey}: "
                    f"F_in={f_in}, F_out={f_out}, F_settled={f_set}, E_end={e_end}, residual={res}"
                )
            max_proj_escrow_residual = max(max_proj_escrow_residual, abs(res))

        # --- 4. Per-Seat Exact Integer Reconciliation ---
        max_seat_residual = 0
        for s in seats:
            sw0 = E.seat_wealth(start_state, s)
            sw_end = E.seat_wealth(end_state, s)
            lhs = seat_rf_net[s] + (end_bldg_bv_by_seat[s] - start_bldg_bv_by_seat[s]) + end_escrow_by_seat[s]
            seat_res = (sw_end - sw0) - lhs
            if seat_res != 0:
                raise AssertionError(
                    f"Per-seat accounting residual != 0 for {s}: expected delta={sw_end - sw0}, got {lhs} (res={seat_res})"
                )
            max_seat_residual = max(max_seat_residual, abs(seat_res))

        # --- 5. Construct the 8 Mutually Exclusive, Collectively Exhaustive Integer Buckets ---
        compute_cost = E.compute_cost(end_state)
        net_production_va = by_cause["production"] + by_cause["processing"]
        house_tax_rev = by_cause["tax"]
        house_cons_cost = by_cause["consumption"]
        building_upkeep_cost = by_cause["upkeep"]
        net_trader_arb = by_cause["sale"]
        net_commission_surplus = by_cause["payout"] + escrow_in_by_cat["order"] + escrow_out_by_cat["order"] + end_escrow_by_cat["order"]
        building_valuation_delta = (end_bldg_bv - start_bldg_bv) + by_cause["cost"] + by_cause["refund"]
        castle_valuation_delta = castle_bv + escrow_in_by_cat["castle"] + escrow_out_by_cat["castle"] + end_escrow_by_cat["castle"]
        pub_mon_civic_premium = pub_mon_bv + pub_mon_escrow_in + pub_mon_escrow_out + end_pub_mon_escrow
        gh_bv_premium = gh_mon_bv + gh_escrow_in + gh_escrow_out + end_gh_escrow
        monument_civic_premium = pub_mon_civic_premium + gh_bv_premium
        net_capital_and_civic = building_valuation_delta + castle_valuation_delta + monument_civic_premium
        inter_agent_transfers_net = by_cause["give"] + by_cause["take"]

        buckets = {
            "net_production_value_added": net_production_va,
            "house_tax_revenue": house_tax_rev,
            "house_consumption_cost": house_cons_cost,
            "building_upkeep_cost": building_upkeep_cost,
            "net_trader_arbitrage": net_trader_arb,
            "net_commission_surplus": net_commission_surplus,
            "net_capital_and_civic_valuation": net_capital_and_civic,
            "inter_agent_transfers_net": inter_agent_transfers_net,
        }
        end_score = E.score(end_state)
        city_residual = end_score - (sum(buckets.values()) - compute_cost)

        if city_residual != 0:
            raise RuntimeError(f"City-wide accounting residual != 0: {city_residual}")
        if inter_agent_transfers_net != 0:
            raise RuntimeError(f"Transfer conservation violated: {inter_agent_transfers_net}")
        if castle_valuation_delta != 0:
            raise RuntimeError(f"Castle valuation delta != 0: {castle_valuation_delta}")
        if trader_sale_net_sum != net_trader_arb:
            raise RuntimeError(
                f"trader_sale net ({trader_sale_net_sum}) != resource_flow sale ({net_trader_arb})"
            )

        # --- 6. Daily Commission Increment c_d & Ex-Order / Ex-Great-House Scenarios ---
        all_comm_days = sorted(set(daily_payout) | set(daily_order_settled))
        daily_c_d = {d: daily_payout[d] + daily_order_settled[d] for d in all_comm_days}
        if end_escrow_by_cat["order"] == 0:
            if sum(daily_c_d.values()) != net_commission_surplus:
                raise RuntimeError(
                    f"sum(c_d)={sum(daily_c_d.values())} != net_commission_surplus={net_commission_surplus}"
                )

        ex_order_uncompounded = end_score - net_commission_surplus
        w_end = daily_wealth.get(horizon, E.wealth(end_state))
        # Spec §3.1: wealth-scaled Ex-Order is undefined whenever ANY daily wealth W_{i,d} <= 0 or nonfinite!
        all_daily_w_valid = (
            isinstance(w_end, (int, float)) and not isinstance(w_end, bool) and math.isfinite(float(w_end)) and float(w_end) > 0.0
            and all(
                (d in daily_wealth)
                and isinstance(daily_wealth[d], (int, float))
                and not isinstance(daily_wealth[d], bool)
                and math.isfinite(float(daily_wealth[d]))
                and float(daily_wealth[d]) > 0.0
                for d in range(1, horizon + 1)
            )
        )
        ex_order_wealth_scaled: float | None
        if not all_daily_w_valid:
            ex_order_wealth_scaled = None
        else:
            scaled_sub = 0.0
            for d, cd in daily_c_d.items():
                if cd == 0:
                    continue
                wd = daily_wealth[d]
                scaled_sub += float(cd) * (float(w_end) / float(wd))
            ex_order_wealth_scaled = float(end_score) - scaled_sub

        gh_private_net = gh_private_tax + gh_consumption_val
        gh_direct_attributable_total = gh_private_net + gh_bv_premium
        ex_great_house_score = end_score - gh_direct_attributable_total

        # --- 7. Exact Rational & Hamilton Public-Capital-Attributed Seat Wealth ---
        priv_wealth_by_seat = {s: E.seat_wealth(end_state, s) for s in seats}
        attr_exact: dict[str, Fraction] = {s: Fraction(priv_wealth_by_seat[s]) for s in seats}

        if castle_bv > 0:
            tot_cs = sum(castle_settled_by_seat.values())
            if tot_cs <= 0:
                raise AssertionError("Castle BV > 0 with zero settled castle escrow")
            for s in seats:
                if castle_settled_by_seat[s]:
                    attr_exact[s] += Fraction(castle_bv * castle_settled_by_seat[s], tot_cs)

        seen_completed_per_kind: dict[str, int] = defaultdict(int)
        gh_records = []
        wt_records = []
        for m in built_mons:
            kind = str(m["kind"])
            bv = int(m["book_value"])
            cday = int(m.get("completed_day", 0))
            if kind == "great house":
                owner = str(m["owner"])
                attr_exact[owner] += Fraction(bv)
                gh_records.append({"owner": owner, "completed_day": cday, "book_value": bv})
            else:
                if kind == "watchtower":
                    wt_records.append({"completed_day": cday, "book_value": bv})
                matching_idx = None
                for idx_cand in range(mon_instance_idx[kind]):
                    if mon_inst_completed_day.get((kind, idx_cand)) == cday:
                        if idx_cand >= seen_completed_per_kind[kind]:
                            matching_idx = idx_cand
                            seen_completed_per_kind[kind] = idx_cand + 1
                            break
                if matching_idx is None:
                    raise AssertionError(f"Could not match completed monument {(kind, cday)} to settled escrow instance")
                contribs = mon_inst_settled_by_seat[(kind, matching_idx)]
                tot_c = sum(contribs.values())
                if tot_c <= 0:
                    raise AssertionError(f"Completed monument {(kind, cday, matching_idx)} has zero settled escrow")
                for s in seats:
                    if contribs[s]:
                        attr_exact[s] += Fraction(bv * contribs[s], tot_c)

        end_wealth_total = E.wealth(end_state)
        if sum(attr_exact.values()) != Fraction(end_wealth_total):
            raise RuntimeError(
                f"Exact rational attributed wealth sum {sum(attr_exact.values())} != E.wealth {end_wealth_total}"
            )
        attr_int = hamilton_apportion(attr_exact, seats, end_wealth_total)
        if sum(attr_int.values()) != end_wealth_total:
            raise RuntimeError(
                f"Hamilton integer attributed wealth sum {sum(attr_int.values())} != E.wealth {end_wealth_total}"
            )

        liquid_coin_minus_debt = sum(end_state["seat"][s]["coin"] - end_state["seat"][s]["debt"] for s in seats)
        goods_inventory_val = sum(
            q * R.PRICE[g] for s in seats for g, q in end_state["seat"][s]["stock"].items()
        )
        balance_sheet = {
            "liquid_coin_minus_debt": liquid_coin_minus_debt,
            "goods_inventory_value": goods_inventory_val,
            "end_escrow_value": end_escrow_total,
            "buildings_book_value": end_bldg_bv,
            "castle_book_value": castle_bv,
            "public_monuments_book_value": pub_mon_bv,
            "great_houses_book_value": gh_mon_bv,
            "total_wealth": end_wealth_total,
            "start_wealth": int(end_state["start_wealth"]),
            "score": end_score,
        }
        if (
            liquid_coin_minus_debt + goods_inventory_val + end_escrow_total
            + end_bldg_bv + castle_bv + pub_mon_bv + gh_mon_bv != end_wealth_total
        ):
            raise RuntimeError("Balance sheet components do not reconcile to E.wealth(end_state)")

        gross_give_vol = gross_give_vol_2x // 2
        gross_take_vol = gross_take_vol_2x // 2
        gross_peer_trade_vol = gross_give_vol + gross_take_vol
        trade_to_va = (gross_peer_trade_vol / net_production_va) if net_production_va > 0 else None

        return {
            "buckets": buckets,
            "sub_components": {
                "gross_extraction_value": gross_extraction_val,
                "gross_processing_output_value": gross_processing_output_val,
                "processing_input_cost": processing_input_cost,
                "regular_house_tax": regular_house_tax,
                "great_house_private_tax": gh_private_tax,
                "regular_house_consumption": reg_consumption_val,
                "great_house_consumption": gh_consumption_val,
                "sea_trader_arbitrage": trader_net_by_channel["sea_traders"],
                "tavern_arbitrage": trader_net_by_channel["tavern"],
                "pilgrims_arbitrage": trader_net_by_channel["pilgrims"],
                "sea_trader_gross_coin": trader_gross_coin_by_channel["sea_traders"],
                "tavern_gross_coin": trader_gross_coin_by_channel["tavern"],
                "pilgrims_gross_coin": trader_gross_coin_by_channel["pilgrims"],
                "gross_building_investment": -by_cause["cost"],
                "demolition_refunds": by_cause["refund"],
                "building_valuation_delta": building_valuation_delta,
                "castle_valuation_delta": castle_valuation_delta,
                "public_monument_civic_premium": pub_mon_civic_premium,
                "great_house_bv_premium": gh_bv_premium,
                "monument_civic_premium": monument_civic_premium,
            },
            "trade_flows": {
                "gross_give_volume": gross_give_vol,
                "gross_take_volume": gross_take_vol,
                "gross_peer_trade_volume": gross_peer_trade_vol,
                "trade_to_value_added_ratio": trade_to_va,
            },
            "scenarios": {
                "ex_order_uncompounded_score": ex_order_uncompounded,
                "ex_order_wealth_scaled_score": ex_order_wealth_scaled,
                "great_house_private_net": gh_private_net,
                "great_house_direct_attributable_total": gh_direct_attributable_total,
                "ex_great_house_score": ex_great_house_score,
            },
            "monuments_detail": {
                "castle_level": int(castle.get("level", 0)),
                "monuments_built_total": len(built_mons),
                "public_monuments_built": len(built_mons) - len(gh_records),
                "great_house_count": len(gh_records),
                "great_houses": gh_records,
                "watchtower_count": len(wt_records),
                "watchtowers": wt_records,
                "first_monument_day": min((int(m["completed_day"]) for m in built_mons), default=None),
                "first_public_monument_day": min(
                    (int(m["completed_day"]) for m in built_mons if m["kind"] != "great house"), default=None
                ),
                "first_great_house_day": min((g["completed_day"] for g in gh_records), default=None),
            },
            "balance_sheet": balance_sheet,
            "seat_wealth_private": priv_wealth_by_seat,
            "seat_wealth_attributed_int": attr_int,
            "seat_wealth_attributed_float": {s: float(attr_exact[s]) for s in seats},
            "start_seat_wealth": {s: E.seat_wealth(start_state, s) for s in seats},
            "daily_score": daily_score,
            "daily_wealth": daily_wealth,
            "daily_commission_increment": daily_c_d,
            "invariants": {
                "city_residual": city_residual,
                "max_seat_residual": max_seat_residual,
                "max_project_escrow_residual": max_proj_escrow_residual,
                "inter_agent_transfers_net": inter_agent_transfers_net,
                "castle_valuation_delta": castle_valuation_delta,
                "trader_reconciliation_diff": trader_sale_net_sum - net_trader_arb,
                "end_escrow_total": end_escrow_total,
                "compute_cost": compute_cost,
            },
        }


def compute_accounting(
    cfg: Mapping[str, Any],
    end_state: Mapping[str, Any],
    events: Iterable[Mapping[str, Any]],
) -> dict[str, Any]:
    """Run exact three-level zero-residual accounting over normalized engine event dicts."""
    acc = AccountingAccumulator(cfg, end_state)
    for ev in events:
        acc.feed(ev)
    return acc.finalize()
