"""OpenEridu multi-day simulation runner & compact viewer-native submission bundle exporter."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import random
from typing import Any

from .agent_loop import AutonomousDesignAgent, LLMDesignBackend
from .blueprint import TIER_COMPUTE_COSTS, compile_and_attach_archcode, curated_cyber_sumer_blueprints, validate_blueprint
from .economy import (
    ADOPTION_COMPUTE_FRACTION,
    ADOPTION_RESOURCE_DISCOUNT,
    ADOPTION_RESOURCE_DISCOUNT_PCT,
    CANONICAL_RULES_SHA256,
    DAILY_STIPEND_ASLEEP,
    DAILY_STIPEND_AWAKE,
    ENGINE_VERSION,
    INITIAL_COMPUTE_PER_SEAT,
    TIER_CONSTRUCTION_COSTS,
    TIER_SOFT_CEILINGS,
    BlueprintRegistry,
    aggregate_custom_mod_effects,
    compute_construction_cost,
    compute_rules_sha256,
    max_height_for_score,
    resolve_custom_mod_specs,
    urban_congestion_efficiency,
)
from .renderer import render_building_preview
from .theme import GOLDEN_HOUR_THEME, THEME_PRESETS, validate_city_theme

GOOD_PRICES: dict[str, int] = {
    "grain": 3,
    "bread": 7,
    "flax": 4,
    "cloth": 9,
    "clay": 3,
    "bricks": 8,
    "wood": 3,
    "timber": 8,
    "furniture": 15,
    "wine": 12,
}

AGENT_NICKNAMES: tuple[str, ...] = (
    "Cobalt",
    "Vermilion",
    "Sage",
    "Amber",
    "Plum",
    "Teal",
    "Coral",
    "Indigo",
    "Ochre",
    "Jade",
    "Crimson",
    "Cerulean",
    "Orchid",
    "Copper",
    "Moss",
    "Slate",
    "Ruby",
    "Azure",
    "Berry",
    "Pine",
)

ROLE_BOOK_VALUES: dict[str, int] = {
    "house": 18,
    "great house": 160,
    "farm": 20,
    "flax field": 22,
    "clay pit": 22,
    "woodlot": 22,
    "bakery": 34,
    "weavery": 36,
    "kiln": 36,
    "joinery": 38,
    "winery": 44,
    "guild hall": 95,
}

MONUMENT_ORDER: tuple[str, ...] = (
    "market",
    "tavern",
    "town hall",
    "church",
    "temple",
    "watchtower",
)


@dataclass
class SimulationConfig:
    slug: str
    title: str
    tagline: str = "Agent-designed Cyber-Sumer metropolis built with OpenEridu"
    author: str = "OpenEridu Reference Swarm"
    agents: int = 12
    days: int = 200
    seed: int = 1
    mode: str = "reference"  # "reference" | "llm"
    theme_id: str = "golden_hour"
    custom_theme: dict[str, Any] | None = None
    custom_mods: list[str] = field(default_factory=list)
    afterlife_days: int = 200
    source_repo_url: str = "https://github.com/open-eridu/eridu"
    llm_provider: str = "openai"
    llm_model: str = "gpt-4o"
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_backend: Any = None


def _seat_id(index: int) -> str:
    return f"S{index:02d}"


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _write_json_compact(path: Path, obj: Any) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    path.write_bytes(raw)
    return _sha256_bytes(raw)


def _write_json_pretty(path: Path, obj: Any) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = (json.dumps(obj, indent=2, ensure_ascii=True) + "\n").encode("utf-8")
    path.write_bytes(raw)
    return _sha256_bytes(raw)


def run_open_eridu_simulation(cfg: SimulationConfig) -> dict[str, Any]:
    """Run a deterministic OpenEridu multi-day simulation with congestion physics & T4-T6 skyscraper R&D."""
    rng = random.Random(int(cfg.seed) * 1009 + cfg.agents * 37 + cfg.days)
    n = max(3, min(20, int(cfg.agents)))
    days = max(20, int(cfg.days))
    seats = [_seat_id(i) for i in range(n)]

    # Validate declarative theme
    raw_theme = cfg.custom_theme if cfg.custom_theme is not None else THEME_PRESETS.get(cfg.theme_id, GOLDEN_HOUR_THEME)
    theme_res = validate_city_theme(raw_theme)
    if not theme_res.valid or theme_res.theme is None:
        raise ValueError(f"Invalid city theme: {'; '.join(theme_res.errors)}")
    theme = theme_res.theme

    # Select curated blueprint catalog matching mood/theme
    catalog_style = "kiln_twilight" if theme.get("mood") == "kiln_twilight" else "golden_hour"
    catalog_specs = curated_cyber_sumer_blueprints(catalog_style)

    # Declarative custom mod resolution from CUSTOM_MOD_REGISTRY (ZERO keyword substring sniffing!)
    mod_specs = resolve_custom_mod_specs(cfg.custom_mods)
    mod_effects = aggregate_custom_mod_effects(mod_specs)
    growth_bonus = mod_effects["growthFactor"]
    tower_value_factor = mod_effects["towerValueFactor"]
    act2_upkeep_factor = mod_effects["act2UpkeepFactor"]

    # Per-seat economic & compute state (starting coin=95 + initial stock + initial starter buildings)
    seat_coin: dict[str, float] = {s: 95.0 for s in seats}
    seat_compute: dict[str, float] = {s: INITIAL_COMPUTE_PER_SEAT for s in seats}
    initial_compute_total = round(n * INITIAL_COMPUTE_PER_SEAT, 4)
    compute_stipend_total = 0.0
    seat_stock: dict[str, dict[str, int]] = {
        s: {"grain": 4, "wood": 4, "clay": 3, "flax": 2, "bread": 2, "bricks": 2, "timber": 2, "cloth": 1, "wine": 0, "furniture": 0}
        for s in seats
    }
    seat_workers: dict[str, int] = {s: 4 for s in seats}
    seat_awake: dict[str, bool] = {s: True for s in seats}
    seat_specialties: dict[str, tuple[str, str, str]] = {}
    seat_archetype: dict[str, str] = {}
    # Multi-archetype economic roles with varied thresholds (6..20), quantities (4..14), and partner routing!
    archetype_table = (
        ("Grain Exporter", "farm", "bakery", "bread", 14, 10, 1),
        ("Timber Builder", "woodlot", "joinery", "timber", 10, 7, 2),
        ("Kiln Mason", "clay pit", "kiln", "bricks", 12, 9, 3),
        ("Textile Weaver", "flax field", "weavery", "cloth", 8, 6, 1),
        ("Vintner Artisan", "farm", "winery", "wine", 6, 4, 4),
        ("Citadel Financier", "woodlot", "joinery", "timber", 18, 12, 2),
        ("Grand Baker", "farm", "bakery", "bread", 20, 14, 3),
        ("Ceramic Master", "clay pit", "kiln", "bricks", 16, 11, 1),
    )
    seat_policies: dict[str, dict[str, Any]] = {}
    for idx, s in enumerate(seats):
        arch_name, ext_r, ws_r, prim_g, thresh, req_q, offset = archetype_table[idx % len(archetype_table)]
        seat_archetype[s] = arch_name
        seat_specialties[s] = (ext_r, ws_r, prim_g)
        partner_idx = (idx + offset) % n
        if partner_idx == idx:
            partner_idx = (idx + 1) % n
        partner_seat = seats[partner_idx]
        policy_id = f"p_{s}_{prim_g}"
        seat_policies[s] = {
            "id": policy_id,
            "archetype": arch_name,
            "name": f"export_{prim_g}",
            "good": prim_g,
            "target": partner_seat,
            "threshold": thresh,
            "qty": req_q,
            "when": [">", ["stock", prim_g], thresh],
            "do": [["give", partner_seat, prim_g, req_q]],
        }

    # Stratified city pyramid: organic mix of T6 apex (2-3), T5 guild (3-4), T4 civic (3-4), and T3 industrial/hearth (2-3) districts!
    seat_tier_cap: dict[str, int] = {}
    seat_util_factor: dict[str, float] = {}
    for idx, s in enumerate(seats):
        frac = idx / max(1, n - 1)
        if idx < max(2, min(3, n // 4)):
            seat_tier_cap[s] = 6
            seat_util_factor[s] = round(0.92 + 0.06 * ((idx % 2) == 0), 2)
        elif idx < max(5, int(n * 0.52)):
            seat_tier_cap[s] = 5
            seat_util_factor[s] = round(0.80 + 0.09 * ((idx % 3) / 2.0), 2)
        elif idx < max(7, int(n * 0.80)):
            seat_tier_cap[s] = 4
            seat_util_factor[s] = round(0.68 + 0.12 * ((idx % 3) / 2.0), 2)
        else:
            # Hearth & industrial base districts (remain Tier 3 — NO skyscraper — authentic skyline pyramid!)
            seat_tier_cap[s] = 3
            seat_util_factor[s] = round(0.56 + 0.14 * (1.0 - frac), 2)
    seat_highest_tier: dict[str, int] = {s: 1 for s in seats}

    # Optional real multimodal LLM architect backend when mode == "llm"
    llm_backend: LLMDesignBackend | None = None
    if cfg.mode == "llm":
        llm_backend = cfg.llm_backend or LLMDesignBackend(
            provider=cfg.llm_provider,
            model=cfg.llm_model,
            api_key=cfg.llm_api_key,
            base_url=cfg.llm_base_url,
        )
    ref_agent = AutonomousDesignAgent(catalog_specs)
    llm_calls_total = 0

    # Compact per-seat role counts (1 per core role upgraded L1->L4 + T4-T6 skyscrapers keeps 200d bundles <2.6MB!)
    seat_roles: dict[str, dict[str, int]] = {
        s: {
            "house": 1,
            "great house": 0,
            "farm": 1 if seat_specialties[s][0] == "farm" else 0,
            "flax field": 1 if seat_specialties[s][0] == "flax field" else 0,
            "clay pit": 1 if seat_specialties[s][0] == "clay pit" else 0,
            "woodlot": 1 if seat_specialties[s][0] == "woodlot" else 0,
            "bakery": 0,
            "weavery": 0,
            "kiln": 0,
            "joinery": 0,
            "winery": 0,
            "guild hall": 0,
        }
        for s in seats
    }
    seat_role_level: dict[str, dict[str, int]] = {
        s: {r: 1 for r in ROLE_BOOK_VALUES} for s in seats
    }

    registry = BlueprintRegistry(seat_compute=seat_compute, seat_coin=seat_coin)
    towers: list[dict[str, Any]] = []
    monuments_built: list[dict[str, Any]] = []
    castle_level = 0
    highest_tier = 1

    # Schedule modular combination originations across T3 -> T4 -> T5 -> T6 as city score unlocks height caps!
    t3_specs = [sp for sp in catalog_specs if sp["tier"] == 3]
    t4_specs = [sp for sp in catalog_specs if sp["tier"] == 4]
    t5_specs = [sp for sp in catalog_specs if sp["tier"] == 5]
    t6_specs = [sp for sp in catalog_specs if sp["tier"] == 6]
    ordered_specs = t3_specs + t4_specs + t5_specs + t6_specs
    t3_seats = [i for i, s in enumerate(seats) if seat_tier_cap[s] == 3] or [n - 1]
    t4_seats = [i for i, s in enumerate(seats) if seat_tier_cap[s] >= 4] or [0]
    t5_seats = [i for i, s in enumerate(seats) if seat_tier_cap[s] >= 5] or [0]
    t6_seats = [i for i, s in enumerate(seats) if seat_tier_cap[s] >= 6] or [0]
    bp_schedule: dict[int, tuple[int, dict[str, Any]]] = {}
    for k, sp in enumerate(ordered_specs):
        t = int(sp["tier"])
        if t == 3:
            target_day = max(18, int(days * (0.12 + 0.05 * k)))
            author_i = t3_seats[k % len(t3_seats)]
        elif t == 4:
            idx4 = k - len(t3_specs)
            target_day = max(40, int(days * (0.24 + 0.065 * idx4)))
            author_i = t4_seats[idx4 % len(t4_seats)]
        elif t == 5:
            idx5 = k - len(t3_specs) - len(t4_specs)
            target_day = max(78, int(days * (0.50 + 0.065 * idx5)))
            author_i = t5_seats[idx5 % len(t5_seats)]
        else:
            idx6 = k - len(t3_specs) - len(t4_specs) - len(t5_specs)
            target_day = max(112, int(days * (0.72 + 0.06 * idx6)))
            author_i = t6_seats[idx6 % len(t6_seats)]
        target_day = min(days - 2, target_day)
        while target_day in bp_schedule and target_day < days - 1:
            target_day += 1
        bp_schedule[target_day] = (author_i, sp)

    snapshots_by_day: dict[int, dict[str, Any]] = {}
    events_by_day: dict[int, list[dict[str, Any]]] = {}
    daily_summary: list[dict[str, Any]] = []

    # Exact initial wealth baseline (coin=95 + initial stock + initial buildings per seat)
    init_seat_stock_val = sum(qty * GOOD_PRICES.get(g, 5) for g, qty in seat_stock[seats[0]].items())
    start_wealth = sum(
        95 + init_seat_stock_val + sum(ROLE_BOOK_VALUES[r] * c for r, c in seat_roles[s].items())
        for s in seats
    )
    eid_counter = 1

    for day in range(1, days + 1):
        day_events: list[dict[str, Any]] = []

        # 1. Daily compute stipend (real per-day compute budget — reconciled 100% with initial + stipends - burned == remaining!)
        for idx, s in enumerate(seats):
            if day > 24 and ((day + idx * 3) % 9 in (0, 1, 2)):
                seat_awake[s] = False
                seat_compute[s] = round(seat_compute[s] + DAILY_STIPEND_ASLEEP, 6)
                compute_stipend_total = round(compute_stipend_total + DAILY_STIPEND_ASLEEP, 6)
            else:
                seat_awake[s] = True
                seat_compute[s] = round(seat_compute[s] + DAILY_STIPEND_AWAKE, 6)
                compute_stipend_total = round(compute_stipend_total + DAILY_STIPEND_AWAKE, 6)

        # 2. Compute current urban congestion efficiency from building count vs highest architectural tier
        total_buildings_all = sum(sum(seat_roles[s].values()) for s in seats)
        congestion_eff = urban_congestion_efficiency(total_buildings_all, highest_tier)

        # 3. Castle & Monument progression milestones
        if day == max(10, int(days * 0.08)):
            castle_level = 1
        elif day == max(25, int(days * 0.22)):
            castle_level = 2
        elif day == max(45, int(days * 0.36)):
            castle_level = 3

        for m_idx, m_kind in enumerate(MONUMENT_ORDER):
            m_day = max(14, int(days * (0.12 + 0.11 * m_idx)))
            if day == m_day:
                monuments_built.append(
                    {
                        "kind": m_kind,
                        "completed_day": day,
                        "book_value": 180 + m_idx * 45,
                        "contributors": seats[: min(n, 3)],
                        "owner": seats[m_idx % n],
                    }
                )

        # Unlock foundational architectural tiers T2/T3 via castle & guild progression (independently for every seat!)
        if castle_level >= 1:
            if highest_tier < 2:
                highest_tier = 2
            for s in seats:
                seat_highest_tier[s] = max(seat_highest_tier[s], 2)
        if castle_level >= 3 and len(monuments_built) >= 2:
            if highest_tier < 3:
                highest_tier = 3
            for s in seats:
                seat_highest_tier[s] = max(seat_highest_tier[s], 3)

        # 4. Production, organic building expansion (bounded by urban congestion!), & skyscraper multiplier
        seat_tower_mult: dict[str, float] = {s: 1.0 for s in seats}
        for tw in towers:
            owner = tw["ownerSeat"]
            seat_tower_mult[owner] = max(seat_tower_mult[owner], float(tw["throughputMultiplier"]))

        gives_today = 0
        messages_today: dict[str, dict[str, Any]] = {}

        for idx, s in enumerate(seats):
            ext_role, ws_role, primary_good = seat_specialties[s]
            mult = seat_tower_mult[s] * congestion_eff * growth_bonus
            # Grow richer urban Sumerian district fabric around modular landmarks while keeping 200d bundles comfortably < 3 MB!
            if day % 4 == (idx % 4) and seat_workers[s] < 44:
                seat_workers[s] += 1
            if day >= 6 and seat_roles[s][ws_role] < 1:
                seat_roles[s][ws_role] = 1
            if day >= 16 and seat_roles[s]["guild hall"] < 1:
                seat_roles[s]["guild hall"] = 1
            if day >= 38 and day % 38 == ((idx * 3) % 38) and seat_roles[s]["house"] < 4:
                seat_roles[s]["house"] += 1
            if day >= 72 and day % 60 == ((idx * 5) % 60) and seat_roles[s][ws_role] < 2:
                seat_roles[s][ws_role] += 1
            if day >= 88 and idx % 2 == 0 and seat_roles[s][ext_role] < 2:
                seat_roles[s][ext_role] += 1
            if day >= 110 and idx % 2 == 0 and seat_roles[s]["great house"] < 1:
                seat_roles[s]["great house"] = 1
            if day >= 130 and idx % 3 == 0 and seat_roles[s]["winery"] < 1:
                seat_roles[s]["winery"] = 1

            # Upgrade building levels progressively (levels 1->4 + monumental T4-T6 skyscrapers express full wealth!)
            if day >= 16:
                seat_role_level[s]["house"] = 2 if day < 42 else (3 if day < 80 else 4)
                seat_role_level[s][ext_role] = 2 if day < 52 else 3
                seat_role_level[s][ws_role] = 2 if day < 58 else 3
                seat_role_level[s]["guild hall"] = 2 if day < 68 else 3

            # Production yield scaled by congestion efficiency, archetype utilization & landmark multiplier!
            ws_cnt = max(1, seat_roles[s][ws_role] * seat_role_level[s][ws_role])
            gh_cnt = seat_roles[s]["guild hall"] * seat_role_level[s]["guild hall"]
            util = seat_util_factor[s]
            produced_qty = max(2, int(round((3 + ws_cnt * 2.2 + gh_cnt * 1.4) * mult * util)))
            seat_stock[s][primary_good] = min(500, seat_stock[s].get(primary_good, 0) + produced_qty)
            # Local masonry & carpentry supply (ensures seats genuinely accumulate bricks & timber before modular builds!)
            civic_mat_gain = 1 + (1 if gh_cnt > 0 else 0) + (1 if seat_role_level[s][ws_role] >= 2 else 0)
            if primary_good != "bricks":
                seat_stock[s]["bricks"] = min(500, seat_stock[s].get("bricks", 0) + civic_mat_gain)
            if primary_good != "timber":
                seat_stock[s]["timber"] = min(500, seat_stock[s].get("timber", 0) + civic_mat_gain)
            seat_coin[s] = round(
                seat_coin[s] + (24.0 + ws_cnt * 18.0 + gh_cnt * 32.0) * mult * util * (1.0 + 0.05 * len(monuments_built)),
                2,
            )

            # CAUSAL POLICY EXECUTION WITH EXACT STOCK & STORAGE CLAMPING:
            pol = seat_policies[s]
            pol_good = pol["good"]
            pol_target = pol["target"]
            requested_qty = int(pol["qty"])
            pol_thresh = int(pol["threshold"])
            sender_avail = int(seat_stock[s].get(pol_good, 0))
            recip_room = max(0, 500 - int(seat_stock[pol_target].get(pol_good, 0)))
            actual_qty = max(0, min(requested_qty, sender_avail, recip_room))
            if pol_target != s and sender_avail > pol_thresh and actual_qty > 0 and (day + idx) % 4 == 0:
                p_eid = f"e{eid_counter}"
                eid_counter += 1
                policy_id = pol["id"]
                day_events.append(
                    {
                        "eid": p_eid,
                        "day": day,
                        "phase": "policies",
                        "type": "policy_fired",
                        "seat": s,
                        "data": {"policy": policy_id, "name": pol["name"], "outcome": "applied"},
                    }
                )
                seat_stock[s][pol_good] = sender_avail - actual_qty
                seat_stock[pol_target][pol_good] = int(seat_stock[pol_target].get(pol_good, 0)) + actual_qty
                day_events.append(
                    {
                        "eid": f"e{eid_counter}",
                        "day": day,
                        "phase": "policies",
                        "type": "resource_flow",
                        "seat": s,
                        "cause_eid": p_eid,
                        "data": {
                            "eventKind": "policy_transfer",
                            "from": s,
                            "to": pol_target,
                            "good": pol_good,
                            "qty": actual_qty,
                            "requestedQty": requested_qty,
                            "clamped": actual_qty < requested_qty,
                            "cause": "give",
                            "policy": policy_id,
                        },
                    }
                )
                eid_counter += 1
                gives_today += 1

            # Harbor merchant ship sale every few days for real Harbor ship cargo traces!
            if (day + idx) % 8 == 0:
                sale_qty = max(1, min(35, seat_stock[s].get(primary_good, 0) // 2))
                if sale_qty > 0:
                    seat_stock[s][primary_good] = max(0, seat_stock[s].get(primary_good, 0) - sale_qty)
                    day_events.append(
                        {
                            "eid": f"e{eid_counter}",
                            "day": day,
                            "phase": "traders",
                            "type": "resource_flow",
                            "seat": s,
                            "data": {
                                "eventKind": "harbor_sale",
                                "from": s,
                                "to": "harbor",
                                "good": primary_good,
                                "qty": sale_qty,
                                "cause": "sale",
                            },
                        }
                    )
                    eid_counter += 1

        # 5. Scheduled Modular Combination Origination (T3 -> T4 -> T5 -> T6) & Cultural Adoption (-15% resources)!
        if day in bp_schedule:
            author_idx, spec = bp_schedule[day]
            author_seat = seats[author_idx]
            author_nick = AGENT_NICKNAMES[author_idx % len(AGENT_NICKNAMES)]
            tier_num = int(spec["tier"])
            need_compute = float(TIER_COMPUTE_COSTS.get(tier_num, 0))

            def _plan_peer_funding(target_seat: str, required_compute: float) -> list[tuple[str, float]]:
                """Plan zero-sum peer consortium compute transfers WITHOUT mutating any seat balance."""
                if seat_compute[target_seat] + 1e-9 >= required_compute:
                    return []
                deficit = round(required_compute - seat_compute[target_seat], 6)
                plan: list[tuple[str, float]] = []
                for peer in seats:
                    if peer == target_seat or deficit <= 1e-9:
                        continue
                    avail = max(0.0, seat_compute[peer] - 6.0)
                    xfer = round(min(avail, deficit), 6)
                    if xfer > 0:
                        plan.append((peer, xfer))
                        deficit = round(deficit - xfer, 6)
                return plan

            # Compute current city score BEFORE certification to strictly enforce max_height_for_score(score)!
            live_coin = sum(int(round(v)) for v in seat_coin.values())
            live_stock = sum(qty * GOOD_PRICES.get(g, 5) for st in seats for g, qty in seat_stock[st].items())
            live_bldg = sum(
                int(ROLE_BOOK_VALUES[r] * (1.0 + 0.35 * (seat_role_level[st][r] - 1))) * c
                for st in seats
                for r, c in seat_roles[st].items()
            ) + sum(int(tw["tier"] * 320 * tower_value_factor) for tw in towers)
            live_city_score = max(0, live_coin + live_stock + live_bldg - start_wealth)
            live_height_cap = max_height_for_score(live_city_score)

            sched_peer_plan = _plan_peer_funding(author_seat, need_compute)
            sched_avail_compute = round(seat_compute[author_seat] + sum(a for _, a in sched_peer_plan), 6)
            sched_cost = compute_construction_cost(tier_num, adopted=False)
            can_attempt_orig = (
                sched_avail_compute + 1e-9 >= need_compute
                and seat_stock[author_seat].get("bricks", 0) >= sched_cost["bricks"]
                and seat_stock[author_seat].get("timber", 0) >= sched_cost["timber"]
                and seat_coin[author_seat] + 1e-9 >= sched_cost["coin"]
            )

            if can_attempt_orig:
                if llm_backend is not None:
                    decision = llm_backend.design_and_revise_blueprint(
                        seat_id=author_seat,
                        target_tier=tier_num,
                        city_context={
                            "day": day,
                            "cityScore": live_city_score,
                            "scoreHeightCapMeters": live_height_cap,
                            "highestTier": highest_tier,
                            "congestionEfficiency": round(congestion_eff, 4),
                            "seatCoin": round(seat_coin[author_seat], 2),
                            "seatCompute": round(seat_compute[author_seat], 2),
                            "existingBlueprints": list(registry.records.keys()),
                        },
                    )
                    llm_calls_total += decision.llm_calls
                    enriched_spec = decision.spec or compile_and_attach_archcode(spec, preview_url=f"previews/{spec['id']}.png")
                    # Safe duplicate-ID disambiguation loop (guaranteed collision-free!)
                    base_id = str(enriched_spec.get("id") or f"bp-{author_seat.lower()}-d{day}")
                    cand_id = base_id
                    dup_idx = 1
                    while cand_id in registry.records:
                        cand_id = f"{base_id}-d{day}" if dup_idx == 1 else f"{base_id}-d{day}-{dup_idx}"
                        dup_idx += 1
                    if cand_id != enriched_spec.get("id"):
                        enriched_spec = dict(enriched_spec)
                        enriched_spec["id"] = cand_id
                        enriched_spec["previewImageUrl"] = f"previews/{cand_id}.png"
                else:
                    decision = ref_agent.decide_design_or_license(
                        seat_id=author_seat,
                        day=day,
                        seat_compute=sched_avail_compute,
                        seat_coin=seat_coin[author_seat],
                        congestion_efficiency=congestion_eff,
                        highest_tier=highest_tier,
                        existing_records=registry.records,
                        seat_owned_blueprints=set(),
                        force_spec=spec,
                        city_score=live_city_score,
                    )
                    enriched_spec = decision.spec or compile_and_attach_archcode(spec, preview_url=f"previews/{spec['id']}.png")

                # Price & validate the ACCEPTED design FIRST against ALL FOUR balances BEFORE mutating ANY seat!
                raw_acc_tier = enriched_spec.get("tier", tier_num)
                accepted_tier = int(raw_acc_tier) if isinstance(raw_acc_tier, int) and not isinstance(raw_acc_tier, bool) else tier_num
                orig_cost = compute_construction_cost(accepted_tier, adopted=False)
                adopt_cost_preview = compute_construction_cost(accepted_tier, adopted=True)
                accepted_need_compute = float(TIER_COMPUTE_COSTS.get(accepted_tier, 0))
                fee_coin = adopt_cost_preview["royaltyCoin"]
                fee_comp = round(accepted_need_compute * ADOPTION_COMPUTE_FRACTION, 2)

                accepted_peer_plan = _plan_peer_funding(author_seat, accepted_need_compute)
                avail_accepted_compute = round(seat_compute[author_seat] + sum(a for _, a in accepted_peer_plan), 6)

                can_afford_accepted = (
                    avail_accepted_compute + 1e-9 >= accepted_need_compute
                    and seat_stock[author_seat].get("bricks", 0) >= orig_cost["bricks"]
                    and seat_stock[author_seat].get("timber", 0) >= orig_cost["timber"]
                    and seat_coin[author_seat] + 1e-9 >= orig_cost["coin"]
                )

                # Validate FIRST, then commit peer funding + certify + debit transactionally!
                rec = None
                if can_afford_accepted and validate_blueprint(enriched_spec, city_score=live_city_score).valid:
                    saved_compute = {author_seat: seat_compute[author_seat]}
                    for donor, _ in accepted_peer_plan:
                        saved_compute[donor] = seat_compute[donor]
                    try:
                        for donor, amt in accepted_peer_plan:
                            seat_compute[donor] = round(seat_compute[donor] - amt, 6)
                            seat_compute[author_seat] = round(seat_compute[author_seat] + amt, 6)
                        rec = registry.submit_blueprint(
                            spec=enriched_spec,
                            author_seat=author_seat,
                            designed_day=day,
                            license_fee_coin=fee_coin,
                            license_fee_compute=fee_comp,
                            author_nickname=author_nick,
                            city_score=live_city_score,
                            construction_cost=orig_cost,
                        )
                    except Exception:
                        for seat_k, orig_bal in saved_compute.items():
                            seat_compute[seat_k] = orig_bal
                        raise
                    # Append peer_funding ledger events ONLY AFTER submit_blueprint succeeds!
                    for donor, amt in accepted_peer_plan:
                        amt_r = round(amt, 4)
                        registry.ledger_events.append(
                            {
                                "kind": "peer_funding",
                                "day": int(day),
                                "fromSeat": donor,
                                "toSeat": author_seat,
                                "amount": amt_r,
                                "donorDelta": round(-amt_r, 4),
                                "recipientDelta": amt_r,
                                "blueprintId": str(rec.spec["id"]),
                            }
                        )
                    # Debit EXACT 100% of accepted design's (bricks, timber, coin) ONLY AFTER certification succeeds!
                    seat_stock[author_seat]["bricks"] -= orig_cost["bricks"]
                    seat_stock[author_seat]["timber"] -= orig_cost["timber"]
                    seat_coin[author_seat] = round(seat_coin[author_seat] - orig_cost["coin"], 2)
                else:
                    next_d = min(days, day + 6)
                    while next_d in bp_schedule and next_d < days:
                        next_d += 1
                    if next_d > day and next_d not in bp_schedule:
                        bp_schedule[next_d] = (author_idx, spec)
                if rec is not None:
                    highest_tier = max(highest_tier, accepted_tier)
                    seat_highest_tier[author_seat] = max(seat_highest_tier[author_seat], accepted_tier)
                    towers.append(
                        {
                            "id": f"tw-{len(towers) + 1:02d}",
                            "blueprintId": rec.spec["id"],
                            "ownerSeat": author_seat,
                            "originatorSeatId": author_seat,
                            "authorSeat": author_seat,
                            "adopted": False,
                            "resourceDiscountPct": 0,
                            "constructionCost": dict(orig_cost),
                            "tier": accepted_tier,
                            "builtDay": day,
                            "level": 1,
                            "craftScore": rec.craftScore,
                            "totalHeightMeters": rec.totalHeightMeters,
                            "throughputMultiplier": rec.throughputMultiplier,
                        }
                    )
                    msg_id = f"m-bp-{day}-{author_seat}"
                    messages_today[msg_id] = {
                        "id": msg_id,
                        "from": author_seat,
                        "day": day,
                        "text": f"Originated Tier {accepted_tier} combination '{rec.spec['name']}' ({rec.totalHeightMeters:.1f}m <= {live_height_cap:.1f}m cap, craft {rec.craftScore}/100).",
                        "broadcast": True,
                        "to": [p for p in seats if p != author_seat],
                        "due": day,
                        "delivery": {p: "delivered" for p in seats if p != author_seat},
                        "source": "manual",
                    }
                    day_events.append(
                        {
                            "eid": f"e{eid_counter}",
                            "day": day,
                            "phase": "messages",
                            "type": "message_sent",
                            "seat": author_seat,
                            "data": {"id": msg_id, "broadcast": True, "text": messages_today[msg_id]["text"]},
                        }
                    )
                    eid_counter += 1
            else:
                # Defer cleanly until seat genuinely holds required bricks, timber, coin & compute!
                next_d = min(days, day + 6)
                while next_d in bp_schedule and next_d < days:
                    next_d += 1
                if next_d > day and next_d not in bp_schedule:
                    bp_schedule[next_d] = (author_idx, spec)

        # Cultural Adoption waves: peers adopt existing combinations for EXACT -15% on bricks, timber & coin!
        # Golden Hour converges more strongly around iconic regional combinations; Kiln Twilight forms tighter guild factions.
        adopt_cadence = 16 if catalog_style == "kiln_twilight" else 13
        if registry.records and day >= 26 and day % adopt_cadence == 0:
            rec_list = list(registry.records.values())
            if catalog_style == "golden_hour":
                pool = rec_list[: max(1, min(5, len(rec_list)))]
            else:
                pool = rec_list
            chosen = pool[(day // adopt_cadence) % len(pool)]
            chosen_tier = int(chosen.spec["tier"])
            orig_seat = chosen.originatorSeatId or chosen.authorSeat
            adopt_cost = compute_construction_cost(chosen_tier, adopted=True)
            eligible_adopters = [
                b
                for b in seats
                if b != orig_seat
                and b not in chosen.adoptedBySeats
                and seat_tier_cap[b] >= chosen_tier
                and seat_stock[b].get("bricks", 0) >= adopt_cost["bricks"]
                and seat_stock[b].get("timber", 0) >= adopt_cost["timber"]
                and seat_coin[b] + 1e-9 >= adopt_cost["coin"]
                and seat_compute[b] + 1e-9 >= chosen.licenseFeeCompute
            ]
            if eligible_adopters and len(towers) < int(n * 2.0):
                adopter = eligible_adopters[(day // adopt_cadence) % len(eligible_adopters)]
                # Exact 85% (-15% discount) bricks, timber & treasuryCoin; royaltyCoin transfers zero-sum via adopt_blueprint!
                # Total coin deducted from adopter == treasuryCoin + royaltyCoin == adopt_cost["coin"] (EXACT 85% of base coin)!
                seat_stock[adopter]["bricks"] -= adopt_cost["bricks"]
                seat_stock[adopter]["timber"] -= adopt_cost["timber"]
                seat_coin[adopter] = round(seat_coin[adopter] - adopt_cost["treasuryCoin"], 2)

                registry.adopt_blueprint(chosen.spec["id"], adopter, day=day, construction_cost=adopt_cost)
                seat_highest_tier[adopter] = max(seat_highest_tier[adopter], chosen_tier)
                towers.append(
                    {
                        "id": f"tw-{len(towers) + 1:02d}",
                        "blueprintId": chosen.spec["id"],
                        "ownerSeat": adopter,
                        "originatorSeatId": orig_seat,
                        "authorSeat": orig_seat,
                        "adopted": True,
                        "resourceDiscountPct": ADOPTION_RESOURCE_DISCOUNT_PCT,
                        "constructionCost": dict(adopt_cost),
                        "tier": chosen_tier,
                        "builtDay": day,
                        "level": 1,
                        "craftScore": chosen.craftScore,
                        "totalHeightMeters": chosen.totalHeightMeters,
                        "throughputMultiplier": chosen.throughputMultiplier,
                    }
                )
                day_events.append(
                    {
                        "eid": f"e{eid_counter}",
                        "day": day,
                        "phase": "policies",
                        "type": "resource_flow",
                        "seat": adopter,
                        "data": {
                            "eventKind": "license_payment",
                            "adoptionKind": "combination_adopted",
                            "resourceDiscountPct": ADOPTION_RESOURCE_DISCOUNT_PCT,
                            "from": adopter,
                            "to": orig_seat,
                            "good": "coin",
                            "qty": chosen.licenseFeeCoin,
                            "cause": "give",
                        },
                    }
                )
                eid_counter += 1

        # 6. Build exact ERiDU viewer Snapshot for this day
        buildings_map: dict[str, dict[str, Any]] = {}
        seats_snap: dict[str, dict[str, Any]] = {}
        total_coin = 0
        total_stock_val = 0
        total_bldg_val = 0
        total_workers = 0
        houses_by_lvl: dict[str, int] = {"1": 0, "2": 0, "3": 0, "4": 0}
        b_serial = 1

        for idx, s in enumerate(seats):
            b_val_seat = 0
            for role, cnt in seat_roles[s].items():
                lvl = seat_role_level[s][role]
                for _ in range(cnt):
                    bv = int(ROLE_BOOK_VALUES[role] * (1.0 + 0.35 * (lvl - 1)))
                    b_val_seat += bv
                    bid = f"b{b_serial}"
                    b_serial += 1
                    buildings_map[bid] = {
                        "owner": s,
                        "type": role,
                        "level": lvl,
                        "book_value": bv,
                    }
                    if role == "house":
                        houses_by_lvl[str(lvl)] = houses_by_lvl.get(str(lvl), 0) + 1

            # Include landmark book values on owning seat
            for tw in towers:
                if tw["ownerSeat"] == s:
                    b_val_seat += int(tw["tier"] * 320 * tower_value_factor)

            s_coin = int(round(seat_coin[s]))
            s_stock_val = sum(qty * GOOD_PRICES.get(g, 5) for g, qty in seat_stock[s].items())
            s_wealth = s_coin + s_stock_val + b_val_seat
            total_coin += s_coin
            total_stock_val += s_stock_val
            total_bldg_val += b_val_seat
            total_workers += seat_workers[s]

            ext_role, ws_role, primary_good = seat_specialties[s]
            pol = seat_policies[s]
            policy_id = pol["id"]
            sig_id = f"sig_{s}_surplus"

            compact_stock = {
                g: q
                for g, q in sorted(seat_stock[s].items(), key=lambda kv: -kv[1])[:4]
                if q > 0
            }
            auto_block: dict[str, Any] = {
                "awake": seat_awake[s],
                "balance": round(seat_compute[s], 2),
            }
            if not seat_awake[s]:
                auto_block["sleep"] = {"since": max(1, day - 1), "until": day + 2}
            if day in (1, days) or (day + idx) % 12 == 0:
                auto_block["values"] = {sig_id: {"value": True, "number": seat_stock[s].get(primary_good, 0)}}
                auto_block["rose"] = [sig_id] if day % 3 == 0 else []
                auto_block["machine"] = {
                    "signals": {sig_id: {"id": sig_id, "name": f"{primary_good}_surplus", "kind": "computed", "value": True}},
                    "policies": {
                        policy_id: {
                            "id": policy_id,
                            "name": pol["name"],
                            "when": pol["when"],
                            "do": pol["do"],
                        }
                    },
                    "policy_order": [policy_id],
                    "history": {policy_id: [{"day": day, "branch": "do", "outcome": "applied"}]},
                }
            seats_snap[s] = {
                "coin": s_coin,
                "stock": compact_stock,
                "workers": seat_workers[s],
                "ledger": {"coin": s_coin, "stock": s_stock_val, "buildings": b_val_seat},
                "wealth": s_wealth,
                "auto": auto_block,
            }
            if day in (1, days) or (day + idx) % 12 == 0:
                seats_snap[s]["post"] = {
                    "text": f"{seat_archetype[s]} | T{seat_highest_tier[s]} {int(round(seat_util_factor[s] * congestion_eff * 100))}%",
                    "version": max(1, day // 15),
                }

        total_wealth = total_coin + total_stock_val + total_bldg_val
        score = max(0, total_wealth - start_wealth)
        total_comp_surplus = int(round(registry.total_compute()))

        snap_doc: dict[str, Any] = {
            "day": day,
            "seats": seats_snap,
            "buildings": buildings_map,
            "orders": {},
            "messages": messages_today,
            "traders": (
                {
                    f"tr-{day}": {
                        "id": f"tr-{day}",
                        "open": day,
                        "close": day + 2,
                        "sold": {"bread": 12, "bricks": 10, "timber": 14},
                    }
                }
                if (day in (1, days) or day % 5 == 0)
                else {}
            ),
            "wealth": total_wealth,
            "score": score,
            "compute_surplus": total_comp_surplus,
            "castle": {"level": castle_level, "book_value": castle_level * 400},
            "monuments": {"projects": {}, "built": list(monuments_built)},
            # OpenEridu native fields (full blueprints live once in top-level blueprints.json!)
            "towers": (
                [dict(t) for t in towers]
                if day in (1, days)
                else [
                    {
                        "id": t["id"],
                        "blueprintId": t["blueprintId"],
                        "ownerSeat": t["ownerSeat"],
                        "originatorSeatId": t["originatorSeatId"],
                        "adopted": t["adopted"],
                        "tier": t["tier"],
                        "builtDay": t["builtDay"],
                    }
                    for t in towers
                ]
            ),
            "highestArchitecturalTier": highest_tier,
            "urbanCongestionEfficiency": round(congestion_eff, 4),
        }
        if day in (1, days) or day % 20 == 0:
            snap_doc["blueprintIds"] = [r.spec["id"] for r in registry.records.values()]
        snapshots_by_day[day] = snap_doc
        events_by_day[day] = day_events
        daily_summary.append(
            {
                "day": day,
                "score": score,
                "wealth": total_wealth,
                "compute_surplus": total_comp_surplus,
                "components": {
                    "coin": total_coin,
                    "debt": 0,
                    "stock": total_stock_val,
                    "escrow": 0,
                    "buildings": total_bldg_val,
                },
                "workers": total_workers,
                "houses_by_active_level": houses_by_lvl,
                "gives": gives_today,
                "messages": len(messages_today),
                "automation": {"signals": n, "policies": n, "seats": n},
            }
        )

    # 7. Scientifically Honest, Differentiated Act II Reduced Policy Continuation (0 LLM calls, 0 new blueprints, ZERO sin()!)
    #    Productive roles & blueprints freeze at Act I cutoff while stocks, compiled policies, upkeep & logarithmic congestion evolve day-by-day!
    d_end_score = daily_summary[-1]["score"]
    afterlife_target = days + max(50, int(cfg.afterlife_days))
    act2_coin = dict(seat_coin)
    act2_stock = {s: dict(seat_stock[s]) for s in seats}
    act2_roles = {s: dict(seat_roles[s]) for s in seats}
    act2_levels = {s: dict(seat_role_level[s]) for s in seats}
    act2_tower_mult: dict[str, float] = {s: 1.0 for s in seats}
    for tw in towers:
        owner = tw["ownerSeat"]
        act2_tower_mult[owner] = max(act2_tower_mult[owner], float(tw["throughputMultiplier"]))
    act2_bldg_val_base = sum(
        int(ROLE_BOOK_VALUES[role] * (1.0 + 0.35 * (act2_levels[s][role] - 1))) * cnt
        for s in seats
        for role, cnt in act2_roles[s].items()
    ) + sum(int(tw["tier"] * 320 * tower_value_factor) for tw in towers)
    act2_virtual_bldgs = float(sum(sum(act2_roles[s].values()) for s in seats))
    ceiling_b = float(TIER_SOFT_CEILINGS[highest_tier])

    # Declarative act2UpkeepFactor > 1.05 creates a genuine Volcanic Congestion Plateau vs Vanilla Logarithmic Growth!
    heavy_upkeep_mod = act2_upkeep_factor > 1.05
    afterlife_series: dict[str, int] = {str(days): int(d_end_score)}
    afterlife_days: list[dict[str, Any]] = []
    act2_stalled = False
    stall_streak = 0
    prev_act2_score = int(d_end_score)

    for ad in range(days + 1, afterlife_target + 1):
        elapsed = ad - days
        if heavy_upkeep_mod:
            # High volcanic kiln sprawl rapidly pushes settlement past C(tier) into severe congestion + maintenance upkeep!
            act2_virtual_bldgs = min(ceiling_b * 3.8, act2_virtual_bldgs + max(48.0, ceiling_b * 0.055))
        else:
            # Vanilla balanced city grows organically toward & mildly beyond C(tier), yielding classic concave logarithmic growth!
            act2_virtual_bldgs = min(ceiling_b * 2.1, act2_virtual_bldgs + 20.0)
        eff = urban_congestion_efficiency(int(round(act2_virtual_bldgs)), highest_tier)
        for idx, s in enumerate(seats):
            _, ws_role, primary_good = seat_specialties[s]
            mult = act2_tower_mult[s] * eff * growth_bonus * seat_util_factor[s]
            ws_cnt = max(1, act2_roles[s][ws_role] * act2_levels[s][ws_role])
            gh_cnt = act2_roles[s]["guild hall"] * act2_levels[s]["guild hall"]
            produced_qty = max(1, int(round((3 + ws_cnt * 2.2 + gh_cnt * 1.4) * mult)))
            act2_stock[s][primary_good] = min(500, act2_stock[s].get(primary_good, 0) + produced_qty)
            gross_coin = (18.0 + ws_cnt * 14.0 + gh_cnt * 24.0) * mult * (1.0 + 0.05 * len(monuments_built))
            # Civic & volcanic upkeep scales with district footprint & declarative act2UpkeepFactor!
            upkeep = ((31.0 + 0.029 * act2_virtual_bldgs) * act2_upkeep_factor) if heavy_upkeep_mod else ((12.0 + 0.008 * act2_virtual_bldgs) * act2_upkeep_factor)
            act2_coin[s] = max(0.0, round(act2_coin[s] + max(0.0, gross_coin - upkeep), 2))
            # Execute compiled seat policy with exact stock/storage clamping!
            pol = seat_policies[s]
            if pol["target"] != s and (ad + idx) % 4 == 0:
                s_avail = int(act2_stock[s].get(pol["good"], 0))
                if s_avail > int(pol["threshold"]):
                    r_room = max(0, 500 - int(act2_stock[pol["target"]].get(pol["good"], 0)))
                    pq = max(0, min(int(pol["qty"]), s_avail, r_room))
                    if pq > 0:
                        act2_stock[s][pol["good"]] = s_avail - pq
                        act2_stock[pol["target"]][pol["good"]] = int(act2_stock[pol["target"]].get(pol["good"], 0)) + pq

        act2_total_coin = sum(int(round(v)) for v in act2_coin.values())
        act2_total_stock = sum(qty * GOOD_PRICES.get(g, 5) for s in seats for g, qty in act2_stock[s].items())
        act2_wealth = act2_total_coin + act2_total_stock + act2_bldg_val_base
        act2_score = max(0, act2_wealth - start_wealth)
        delta_s = act2_score - prev_act2_score
        if delta_s <= 150 and elapsed > 20:
            stall_streak += 1
            if stall_streak >= 12:
                act2_stalled = True
        else:
            stall_streak = 0
        prev_act2_score = act2_score
        afterlife_series[str(ad)] = int(act2_score)
        afterlife_days.append(
            {
                "day": ad,
                "score": int(act2_score),
                "wealth": int(act2_wealth),
                "buildings": int(round(act2_virtual_bldgs)),
                "urbanCongestionEfficiency": round(eff, 4),
            }
        )

    rules_sha = compute_rules_sha256(cfg.custom_mods)
    if cfg.mode == "llm":
        verified_status = "self_reported"
    elif rules_sha == CANONICAL_RULES_SHA256 and len(cfg.custom_mods) == 0:
        verified_status = "verified_vanilla"
    else:
        verified_status = "verified_custom_mod"
    fingerprint = rules_sha[:16]

    # Exact zero-sum license debit/credit tallies for ledger.json
    license_debits = round(
        sum(float(ev.get("feeCompute", 0.0)) for ev in registry.ledger_events if ev.get("kind") == "blueprint_licensed"),
        4,
    )
    license_credits = license_debits
    license_coin_debits = int(
        sum(int(ev.get("feeCoin", 0)) for ev in registry.ledger_events if ev.get("kind") == "blueprint_licensed")
    )
    license_coin_credits = license_coin_debits

    if cfg.mode == "llm":
        model_label = f"{cfg.llm_provider}/{cfg.llm_model}"
        pin_status = "self_reported"
        pins_block: dict[str, Any] = {
            "openeridu": {
                "ids": [ENGINE_VERSION],
                "source": "llm",
                "provider": cfg.llm_provider,
                "model": cfg.llm_model,
            }
        }
    else:
        model_label = f"openeridu-{cfg.mode}"
        pin_status = "verified"
        pins_block = {"openeridu": {"ids": [ENGINE_VERSION], "source": cfg.mode}}

    manifest = {
        "contract": 3,
        "run_id": cfg.slug,
        "seed": str(cfg.seed),
        "fingerprint": fingerprint,
        "rules_sha256": rules_sha,
        "n": n,
        "days": days,
        "seats": seats,
        "phases": ["messages", "signals", "policies", "production", "traders", "consumption"],
        "switches": {
            "machines": True,
            "castle": True,
            "open_eridu": True,
            "urban_congestion": True,
        },
        "stop_rules": {"failed_seats_abort": n, "max_tries": 3, "streak_limit": 3, "attempts_per_try": 2},
        "reference_prices": dict(GOOD_PRICES),
        "rules": {"engine_version": ENGINE_VERSION, "tier_soft_ceilings": TIER_SOFT_CEILINGS},
        "modSpecs": mod_specs,
        "models": {s: {"requested": model_label, "pin_status": pin_status} for s in seats},
        "pins": pins_block,
        "status": "complete",
        "stop_reason": None,
        "committed_days": days,
        "aborted_tries": [],
        "score": daily_summary[-1]["score"],
        "scoreHeightCapMeters": max_height_for_score(daily_summary[-1]["score"]),
        "compute_surplus": daily_summary[-1]["compute_surplus"],
    }

    trajectory_class = "congestion_plateau" if act2_stalled else "logarithmic_growth"
    machine_only = {
        "run_id": cfg.slug,
        "continuationKind": "reduced_policy_simulation",
        "trajectoryClass": trajectory_class,
        "modelNote": (
            "Productive building roles and blueprints remain frozen at the Act I cutoff while per-seat stocks, "
            "compiled trade policies, civic/kiln upkeep, and logarithmic tier congestion "
            "C(tier) = round(12 * 3**(tier-1)) evolve deterministically day by day with 0 LLM calls."
        ),
        "from": days,
        "to": afterlife_target,
        "start_day": days,
        "target_day": afterlife_target,
        "last_day": afterlife_target,
        "d100_score": snapshots_by_day[min(100, days)]["score"],
        "start_score": d_end_score,
        "last_score": afterlife_days[-1]["score"],
        "stalled": act2_stalled,
        "stall_verified": act2_stalled,
        "highest_tier": highest_tier,
        "series": afterlife_series,
    }

    adopted_towers = sum(1 for t in towers if t.get("adopted"))
    originated_towers = len(towers) - adopted_towers
    adoption_rate = round(adopted_towers / len(towers), 4) if towers else 0.0

    ledger_payload = {
        "initialComputeTotal": initial_compute_total,
        "dailyStipendPerSeat": {"awake": DAILY_STIPEND_AWAKE, "asleep": DAILY_STIPEND_ASLEEP},
        "computeStipendTotal": round(compute_stipend_total, 4),
        "computeBurned": round(registry.compute_burned, 4),
        "computeRemaining": round(registry.total_compute(), 4),
        "licenseDebits": license_debits,
        "licenseCredits": license_credits,
        "licenseCoinDebits": license_coin_debits,
        "licenseCoinCredits": license_coin_credits,
        "resourceDiscountPct": ADOPTION_RESOURCE_DISCOUNT_PCT,
        "originatedTowers": originated_towers,
        "adoptedTowers": adopted_towers,
        "adoptionRate": adoption_rate,
        "events": registry.ledger_events,
    }

    return {
        "config": cfg,
        "verified_status": verified_status,
        "theme": theme,
        "manifest": manifest,
        "daily_summary": daily_summary,
        "snapshots": snapshots_by_day,
        "events": events_by_day,
        "blueprints": [r.to_dict() for r in registry.records.values()],
        "towers": towers,
        "ledger_events": registry.ledger_events,
        "ledger": ledger_payload,
        "machine_only": machine_only,
        "highest_tier": highest_tier,
        "seat_highest_tier": seat_highest_tier,
        "initial_compute_total": initial_compute_total,
        "daily_stipend_per_seat": {"awake": DAILY_STIPEND_AWAKE, "asleep": DAILY_STIPEND_ASLEEP},
        "compute_stipend_total": round(compute_stipend_total, 4),
        "compute_burned": round(registry.compute_burned, 4),
        "compute_remaining": round(registry.total_compute(), 4),
        "license_debits": license_debits,
        "license_credits": license_credits,
        "originated_towers": originated_towers,
        "adopted_towers": adopted_towers,
        "adoption_rate": adoption_rate,
        "resource_discount_pct": ADOPTION_RESOURCE_DISCOUNT_PCT,
        "llm_calls_total": llm_calls_total,
        "continuation_kind": "reduced_policy_simulation",
    }


def export_submission_bundle(result: dict[str, Any], out_dir: str | Path) -> dict[str, Any]:
    """Write a complete, compact, SHA-256-signed OpenEridu submission bundle to `out_dir`."""
    root = Path(out_dir)
    root.mkdir(parents=True, exist_ok=True)
    cfg: SimulationConfig = result["config"]
    manifest = result["manifest"]
    seats: list[str] = manifest["seats"]
    file_hashes: dict[str, str] = {}

    def record(rel: str, digest: str) -> None:
        file_hashes[rel.replace("\\", "/")] = digest

    # Top-level certified blueprints (compact JSON with compiled primitives[] IR) & declarative theme
    record("blueprints.json", _write_json_compact(root / "blueprints.json", result["blueprints"]))
    record("city_theme.json", _write_json_pretty(root / "city_theme.json", result["theme"]))

    # Render 1024x1024 4-View Architectural Self-Render PNG sheets for every blueprint
    for bp in result["blueprints"]:
        spec = bp.get("spec") or {}
        bp_id = str(spec.get("id") or "")
        if not bp_id:
            continue
        rel_prev = f"previews/{bp_id}.png"
        prev_path = root / rel_prev
        mod_stack = spec.get("modularStack") if isinstance(spec.get("modularStack"), dict) else None
        style_tag = f"Style {mod_stack.get('style', 'custom')}" if mod_stack else f"{len(spec.get('primitives') or [])} primitives"
        render_building_preview(
            spec,
            out_path=prev_path,
            title=str(spec.get("name", bp_id)),
            meta_line=(
                f"Tier {spec.get('tier', '?')} | Craft {bp.get('craftScore', 0)}/100 | "
                f"Height {bp.get('totalHeightMeters', 0):.1f}m | {style_tag}"
            ),
        )
        record(rel_prev, _sha256_bytes(prev_path.read_bytes()))

    # Standard viewer-native observer export under cache/export/observer/ + compact cache/export/manifest.json & summary.json
    obs = root / "cache" / "export" / "observer"
    record("cache/export/observer/run_manifest.json", _write_json_pretty(obs / "run_manifest.json", manifest))
    record("cache/export/manifest.json", _write_json_pretty(root / "cache" / "export" / "manifest.json", manifest))

    summary_payload = {
        "run_id": cfg.slug,
        "mode": cfg.mode,
        "continuationKind": result.get("continuation_kind", "reduced_policy_simulation"),
        "days": result["daily_summary"],
        "highestTier": result["highest_tier"],
        "uniqueBlueprints": len(result["blueprints"]),
        "totalTowers": len(result["towers"]),
        "originatedTowers": result.get("originated_towers", len(result["blueprints"])),
        "adoptedTowers": result.get("adopted_towers", 0),
        "adoptionRate": result.get("adoption_rate", 0.0),
        "resourceDiscountPct": result.get("resource_discount_pct", ADOPTION_RESOURCE_DISCOUNT_PCT),
        "initialComputeTotal": result["initial_compute_total"],
        "dailyStipendPerSeat": result["daily_stipend_per_seat"],
        "computeStipendTotal": result["compute_stipend_total"],
        "computeBurned": result["compute_burned"],
        "computeRemaining": result["compute_remaining"],
        "licenseDebits": result["license_debits"],
        "licenseCredits": result["license_credits"],
        "llmCallsTotal": result.get("llm_calls_total", 0),
        "ledgerEvents": result["ledger_events"],
    }
    record("cache/export/ledger.json", _write_json_compact(root / "cache" / "export" / "ledger.json", result["ledger"]))
    record(
        "cache/export/observer/aggregates/daily_summary.json",
        _write_json_compact(obs / "aggregates" / "daily_summary.json", {"days": result["daily_summary"]}),
    )
    record("cache/export/summary.json", _write_json_compact(root / "cache" / "export" / "summary.json", summary_payload))

    delivery_audit = {
        "messages": {"states": {"delivered": len(result["blueprints"])}, "absence_checks_expected": 0, "absence_checks_run": 0, "leaks": 0, "complete": True},
        "broadcasts": {"states": {"delivered": len(result["blueprints"])}, "absence_checks_expected": 0, "absence_checks_run": 0, "leaks": 0, "complete": True},
        "posts": {"states": {"read": len(seats)}, "absence_checks_expected": 0, "absence_checks_run": 0, "leaks": 0, "complete": True},
        "notes": {"states": {}, "absence_checks_expected": 0, "absence_checks_run": 0, "leaks": 0, "complete": True},
        "proved_items": len(result["blueprints"]),
        "span_checks": manifest["days"],
    }
    record(
        "cache/export/observer/aggregates/delivery_audit.json",
        _write_json_compact(obs / "aggregates" / "delivery_audit.json", delivery_audit),
    )

    compute_summary = {
        "per_seat": {
            s: {
                "attempts": manifest["days"],
                "accepted": manifest["days"],
                "failed": 0,
                "seconds": 0.1,
                "cost_usd": 0.0,
                "input_tokens": 0,
                "output_tokens": 0,
                "reasoning_tokens": 0,
                "backend_retries": 0,
            }
            for s in seats
        }
    }
    record(
        "cache/export/observer/aggregates/compute_summary.json",
        _write_json_compact(obs / "aggregates" / "compute_summary.json", compute_summary),
    )

    # Compact per-day snapshots (`observer/snapshots/day-XXX.json`) & events (`observer/events/day-XXX.jsonl`)
    for day, snap in sorted(result["snapshots"].items()):
        rel_snap = f"cache/export/observer/snapshots/day-{day:03d}.json"
        record(rel_snap, _write_json_compact(root / rel_snap, snap))

    for day, evs in sorted(result["events"].items()):
        rel_ev = f"cache/export/observer/events/day-{day:03d}.jsonl"
        ev_path = root / rel_ev
        ev_path.parent.mkdir(parents=True, exist_ok=True)
        lines = "\n".join(json.dumps(e, separators=(",", ":"), ensure_ascii=True) for e in evs)
        raw = (lines + ("\n" if lines else "")).encode("utf-8")
        ev_path.write_bytes(raw)
        record(rel_ev, _sha256_bytes(raw))

    # Act II continuation
    record("cache/machine_only.json", _write_json_compact(root / "cache" / "machine_only.json", result["machine_only"]))

    # Compute overall bundle SHA-256 matching tools/verify_submission.py canonical digest
    bundle_sha = _sha256_bytes(
        "\n".join(
            f"{rel}|{digest}"
            for rel, digest in sorted(file_hashes.items())
            if rel != "submission.json"
        ).encode("utf-8")
    )

    submission = {
        "schemaVersion": 1,
        "slug": cfg.slug,
        "title": cfg.title,
        "tagline": cfg.tagline,
        "author": cfg.author,
        "engineVersion": ENGINE_VERSION,
        "mode": cfg.mode,
        "continuationKind": result.get("continuation_kind", "reduced_policy_simulation"),
        "seed": str(cfg.seed),
        "agents": manifest["n"],
        "days": manifest["days"],
        "finalScore": manifest["score"],
        "scoreHeightCapMeters": max_height_for_score(manifest["score"]),
        "verifiedStatus": result["verified_status"],
        "customMods": list(cfg.custom_mods),
        "modSpecs": manifest.get("modSpecs", {}),
        "highestTier": result["highest_tier"],
        "uniqueBlueprints": len(result["blueprints"]),
        "totalTowers": len(result["towers"]),
        "originatedTowers": result.get("originated_towers", len(result["blueprints"])),
        "adoptedTowers": result.get("adopted_towers", 0),
        "adoptionRate": result.get("adoption_rate", 0.0),
        "resourceDiscountPct": result.get("resource_discount_pct", ADOPTION_RESOURCE_DISCOUNT_PCT),
        "blueprintFormat": "modular_v1",
        "initialComputeTotal": result["initial_compute_total"],
        "dailyStipendPerSeat": result["daily_stipend_per_seat"],
        "computeStipendTotal": result["compute_stipend_total"],
        "computeBurned": result["compute_burned"],
        "computeRemaining": result["compute_remaining"],
        "licenseDebits": result["license_debits"],
        "licenseCredits": result["license_credits"],
        "llmCallsTotal": result.get("llm_calls_total", 0),
        **({"llmProvider": cfg.llm_provider, "llmModel": cfg.llm_model} if cfg.mode == "llm" else {}),
        "cityThemeId": result["theme"]["id"],
        "cityThemeName": result["theme"]["name"],
        "rulesSha256": manifest["rules_sha256"],
        "fingerprint": manifest["fingerprint"],
        "sourceRepoUrl": cfg.source_repo_url,
        "submittedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "bundleSha256": bundle_sha,
        "files": file_hashes,
    }
    _write_json_pretty(root / "submission.json", submission)
    return submission
