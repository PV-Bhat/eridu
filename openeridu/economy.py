"""OpenEridu urban congestion physics & strictly zero-sum compute/coin cultural adoption economy."""

from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import json
from typing import Any

from .blueprint import TIER_COMPUTE_COSTS, BlueprintRecord, validate_blueprint
from .modules import max_height_for_score

ENGINE_VERSION = "openeridu-1.0.0"

# Explicit logarithmic soft building-count ceilings per highest unlocked architectural tier (T1..T6):
# C(tier) = round(12 * 3^(tier - 1)) -> {1: 12, 2: 36, 3: 108, 4: 324, 5: 972, 6: 2916}
# Above C(tier), steep urban congestion drag 1 / (1 + ((b - C) / C) ** 1.65) caps horizontal sprawl,
# eliminating infinite Guild Hall acceleration and rewarding vertical modular R&D!
TIER_SOFT_CEILINGS: dict[int, int] = {
    tier: round(12 * (3 ** (tier - 1))) for tier in range(1, 7)
}
CONGESTION_EXPONENT: float = 1.65
INITIAL_COMPUTE_PER_SEAT: float = 30.0
DAILY_STIPEND_AWAKE: float = 2.4
DAILY_STIPEND_ASLEEP: float = 4.8

# Cultural Adoption Discount Mechanic:
# Adopting an existing peer-originated modular combination grants a 15% resource discount
# on ALL THREE construction resources (bricks, timber, AND coin), where the 5% peer royalty coin
# share comes strictly INSIDE the discounted 85% coin spend (never extra on top!) + 25% tier compute
# transfers zero-sum to the originator!
ADOPTION_RESOURCE_DISCOUNT: float = 0.15
ADOPTION_RESOURCE_DISCOUNT_PCT: int = 15
ADOPTION_COMPUTE_FRACTION: float = 0.25
ADOPTION_ROYALTY_COIN_FRACTION: float = 0.05

TIER_CONSTRUCTION_COSTS: dict[int, dict[str, int]] = {
    1: {"bricks": 20, "timber": 20, "coin": 20},
    2: {"bricks": 20, "timber": 20, "coin": 20},
    3: {"bricks": 20, "timber": 20, "coin": 20},
    4: {"bricks": 20, "timber": 20, "coin": 40},
    5: {"bricks": 40, "timber": 40, "coin": 80},
    6: {"bricks": 60, "timber": 60, "coin": 120},
}


def compute_construction_cost(tier: int, *, adopted: bool = False) -> dict[str, int]:
    """Return exact zero-rounding (bricks, timber, coin, royaltyCoin, treasuryCoin, discountPct) for originating or adopting a tier."""
    t_clamped = max(1, min(6, int(tier)))
    base = TIER_CONSTRUCTION_COSTS[t_clamped]
    if not adopted:
        return {
            "bricks": int(base["bricks"]),
            "timber": int(base["timber"]),
            "coin": int(base["coin"]),
            "royaltyCoin": 0,
            "treasuryCoin": int(base["coin"]),
            "discountPct": 0,
        }
    # Every tier base value is an exact multiple of 20 -> 85% and 5% are 100% exact integers with zero rounding error!
    disc_bricks = (int(base["bricks"]) * 85) // 100
    disc_timber = (int(base["timber"]) * 85) // 100
    disc_coin = (int(base["coin"]) * 85) // 100
    royalty_coin = (int(base["coin"]) * 5) // 100
    treasury_coin = disc_coin - royalty_coin
    return {
        "bricks": disc_bricks,
        "timber": disc_timber,
        "coin": disc_coin,
        "royaltyCoin": royalty_coin,
        "treasuryCoin": treasury_coin,
        "discountPct": ADOPTION_RESOURCE_DISCOUNT_PCT,
    }


NEUTRAL_CUSTOM_MOD_SPEC: dict[str, Any] = {
    "growthFactor": 1.0,
    "towerValueFactor": 1.0,
    "act2UpkeepFactor": 1.0,
    "summary": "Declared custom modifier (neutral default parameters)",
}

CUSTOM_MOD_REGISTRY: dict[str, dict[str, Any]] = {
    "obsidian-guild-tax-0.8x": {
        "growthFactor": 1.08,
        "towerValueFactor": 1.0,
        "act2UpkeepFactor": 1.45,
        "summary": "+8% Act I guild tax throughput, +45% Act II volcanic kiln upkeep",
    },
    "tall-spire-setback-curve": {
        "growthFactor": 1.0,
        "towerValueFactor": 1.15,
        "act2UpkeepFactor": 1.0,
        "summary": "+15% modular landmark score multiplier",
    },
    "volcanic-kiln-surge": {
        "growthFactor": 1.12,
        "towerValueFactor": 1.0,
        "act2UpkeepFactor": 1.65,
        "summary": "+12% Act I kiln output, +65% Act II volcanic kiln upkeep",
    },
    "low-compute-sandbox": {
        "growthFactor": 1.0,
        "towerValueFactor": 1.0,
        "act2UpkeepFactor": 0.85,
        "summary": "-15% Act II civic upkeep (sandbox pacing)",
    },
}


def resolve_custom_mod_specs(
    custom_mods: list[str] | tuple[str, ...] = (),
    *,
    strict: bool = True,
) -> dict[str, dict[str, Any]]:
    """Resolve declared custom mod IDs strictly against CUSTOM_MOD_REGISTRY (zero substring sniffing)."""
    resolved: dict[str, dict[str, Any]] = {}
    for raw_id in custom_mods:
        mod_id = str(raw_id).strip()
        if not mod_id:
            continue
        if mod_id not in CUSTOM_MOD_REGISTRY:
            if strict:
                allowed = ", ".join(sorted(CUSTOM_MOD_REGISTRY.keys()))
                raise ValueError(f"Unknown custom mod '{mod_id}'. Allowed registry mods: {allowed}.")
            resolved[mod_id] = dict(NEUTRAL_CUSTOM_MOD_SPEC)
        else:
            resolved[mod_id] = dict(CUSTOM_MOD_REGISTRY[mod_id])
    return resolved


def aggregate_custom_mod_effects(mod_specs: dict[str, dict[str, Any]]) -> dict[str, float]:
    """Multiply resolved declarative mod parameters cleanly into effective simulation factors."""
    growth = 1.0
    tower_val = 1.0
    act2_upkeep = 1.0
    for spec in mod_specs.values():
        growth *= float(spec.get("growthFactor", 1.0))
        tower_val *= float(spec.get("towerValueFactor", 1.0))
        act2_upkeep *= float(spec.get("act2UpkeepFactor", 1.0))
    return {
        "growthFactor": round(growth, 6),
        "towerValueFactor": round(tower_val, 6),
        "act2UpkeepFactor": round(act2_upkeep, 6),
    }


CANONICAL_RULES_PAYLOAD: dict[str, Any] = {
    "engine": ENGINE_VERSION,
    "ceilings": {str(k): v for k, v in TIER_SOFT_CEILINGS.items()},
    "tier_compute_costs": {str(k): v for k, v in TIER_COMPUTE_COSTS.items()},
    "tier_construction_costs": {str(k): v for k, v in TIER_CONSTRUCTION_COSTS.items()},
    "congestion_exponent": CONGESTION_EXPONENT,
    "initial_compute_per_seat": INITIAL_COMPUTE_PER_SEAT,
    "daily_stipend_awake": DAILY_STIPEND_AWAKE,
    "daily_stipend_asleep": DAILY_STIPEND_ASLEEP,
    "adoption_resource_discount": ADOPTION_RESOURCE_DISCOUNT,
    "adoption_compute_fraction": ADOPTION_COMPUTE_FRACTION,
    "adoption_royalty_coin_fraction": ADOPTION_ROYALTY_COIN_FRACTION,
    "custom_mods": [],
    "mod_specs": {},
}

CANONICAL_RULES_SHA256: str = hashlib.sha256(
    json.dumps(CANONICAL_RULES_PAYLOAD, sort_keys=True, separators=(",", ":")).encode("utf-8")
).hexdigest()


def compute_rules_sha256(custom_mods: list[str] | tuple[str, ...] = ()) -> str:
    """Compute canonical rules SHA-256 including resolved mod_specs; equals CANONICAL_RULES_SHA256 iff custom_mods is empty."""
    payload = dict(CANONICAL_RULES_PAYLOAD)
    mods_list = list(custom_mods)
    payload["custom_mods"] = mods_list
    payload["mod_specs"] = resolve_custom_mod_specs(mods_list)
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()


def urban_congestion_efficiency(building_count: int, max_tier: int) -> float:
    """Return congestion efficiency in (0, 1] for a settlement with `building_count` buildings at `max_tier`."""
    tier_clamped = max(1, min(6, int(max_tier)))
    ceiling = float(TIER_SOFT_CEILINGS[tier_clamped])
    b = max(0.0, float(building_count))
    if b <= ceiling:
        return 1.0
    excess = (b - ceiling) / ceiling
    return 1.0 / (1.0 + excess ** CONGESTION_EXPONENT)


@dataclass
class BlueprintRegistry:
    """Authoritative ledger of originated building combinations, compute R&D burn, and zero-sum peer adoption."""

    seat_compute: dict[str, float]
    seat_coin: dict[str, float]
    records: dict[str, BlueprintRecord] = field(default_factory=dict)
    compute_burned: float = 0.0
    ledger_events: list[dict[str, Any]] = field(default_factory=list)

    def total_compute(self) -> float:
        """Total compute across all seats (strictly conserved on peer adoption; drops only on real R&D burn)."""
        return sum(self.seat_compute.values())

    def total_compute_with_burned(self) -> float:
        """Total compute including real burned R&D spend (invariant — ZERO compute minting!)."""
        return self.total_compute() + self.compute_burned

    def total_coin(self) -> float:
        """Total coin across all seats (strictly conserved on peer adoption)."""
        return sum(self.seat_coin.values())

    def submit_blueprint(
        self,
        spec: dict[str, Any],
        author_seat: str,
        designed_day: int,
        license_fee_coin: int | None = None,
        license_fee_compute: float | None = None,
        author_nickname: str | None = None,
        city_score: float | None = None,
        construction_cost: dict[str, int] | None = None,
    ) -> BlueprintRecord:
        """Validate a building combination (including score-gated height cap), burn compute, and register."""
        if author_seat not in self.seat_compute:
            raise ValueError(f"Unknown originator seat '{author_seat}'.")

        res = validate_blueprint(spec, city_score=city_score)
        if not res.valid:
            raise ValueError(f"Invalid blueprint '{spec.get('id')}': {'; '.join(res.errors)}")

        tier_num = int(spec["tier"])
        default_adopt_cost = compute_construction_cost(tier_num, adopted=True)
        fee_coin_val = default_adopt_cost["royaltyCoin"] if license_fee_coin is None else int(license_fee_coin)
        if fee_coin_val < 0:
            raise ValueError("Adoption coin fee must be non-negative.")

        bp_id = str(spec["id"])
        if bp_id in self.records:
            raise ValueError(f"Duplicate blueprint id '{bp_id}'.")

        cost = float(res.compute_cost)
        if self.seat_compute[author_seat] + 1e-9 < cost:
            raise ValueError(
                f"Insufficient compute for {author_seat}: need {cost:.1f}, have {self.seat_compute[author_seat]:.1f}."
            )

        # Default adoption compute fee = 25% of original design compute (zero-sum credit to originator!)
        fee_comp = (
            round(cost * ADOPTION_COMPUTE_FRACTION, 2)
            if license_fee_compute is None
            else float(license_fee_compute)
        )
        if fee_comp < 0:
            raise ValueError("Adoption compute fee must be non-negative.")

        # Real compute burn (NEVER mints compute!)
        self.seat_compute[author_seat] = round(self.seat_compute[author_seat] - cost, 6)
        self.compute_burned = round(self.compute_burned + cost, 6)

        is_modular = isinstance(spec.get("modularStack"), dict)
        orig_cost = construction_cost or compute_construction_cost(tier_num, adopted=False)
        rec = BlueprintRecord(
            spec=spec,
            authorSeat=author_seat,
            originatorSeatId=author_seat,
            authorNickname=author_nickname,
            originatorNickname=author_nickname,
            designedDay=int(designed_day),
            computeSpent=int(res.compute_cost),
            licenseFeeCoin=fee_coin_val,
            licenseFeeCompute=fee_comp,
            licensees=[],
            adoptedBySeats=[],
            adoptionCount=0,
            resourceDiscountPct=ADOPTION_RESOURCE_DISCOUNT_PCT,
            builtCount=1,
            craftScore=res.craft_score,
            daylightScore=res.daylight_score,
            throughputMultiplier=res.throughput_multiplier,
            totalHeightMeters=res.total_height_meters,
            blueprintHash=res.blueprint_hash,
            canonicalModularHash=res.blueprint_hash if is_modular else None,
            format="modular_v1" if is_modular else "archcode_v1",
            structuralNotes=list(res.structural_notes),
            scoreHeightCapMeters=max_height_for_score(city_score) if city_score is not None else None,
        )
        self.records[bp_id] = rec
        self.ledger_events.append(
            {
                "kind": "blueprint_submitted",
                "day": int(designed_day),
                "blueprintId": bp_id,
                "originatorSeatId": author_seat,
                "authorSeat": author_seat,
                "tier": tier_num,
                "computeBurned": int(res.compute_cost),
                "constructionCost": dict(orig_cost),
                "blueprintHash": res.blueprint_hash,
            }
        )
        return rec

    def adopt_blueprint(
        self,
        blueprint_id: str,
        adopter_seat: str,
        day: int = 1,
        construction_cost: dict[str, int] | None = None,
    ) -> dict[str, Any]:
        """Adopt a peer-originated combination: 15% resource discount + strictly zero-sum adoption fee to originator."""
        if blueprint_id not in self.records:
            raise ValueError(f"Unknown blueprint '{blueprint_id}'.")
        if adopter_seat not in self.seat_compute or adopter_seat not in self.seat_coin:
            raise ValueError(f"Unknown adopter seat '{adopter_seat}'.")

        rec = self.records[blueprint_id]
        orig_seat = rec.originatorSeatId or rec.authorSeat
        if adopter_seat == orig_seat:
            return {"blueprintId": blueprint_id, "buyerSeat": adopter_seat, "adopterSeat": adopter_seat, "alreadyOwned": True}
        if adopter_seat in rec.adoptedBySeats or adopter_seat in rec.licensees:
            return {"blueprintId": blueprint_id, "buyerSeat": adopter_seat, "adopterSeat": adopter_seat, "alreadyLicensed": True}

        fee_coin = float(rec.licenseFeeCoin)
        fee_compute = float(rec.licenseFeeCompute)

        if self.seat_coin[adopter_seat] + 1e-9 < fee_coin:
            raise ValueError(
                f"Insufficient coin for {adopter_seat}: need {fee_coin:.1f}, have {self.seat_coin[adopter_seat]:.1f}."
            )
        if self.seat_compute[adopter_seat] + 1e-9 < fee_compute:
            raise ValueError(
                f"Insufficient compute for {adopter_seat}: need {fee_compute:.1f}, have {self.seat_compute[adopter_seat]:.1f}."
            )

        # Strictly zero-sum peer transfers (total_coin and total_compute invariant!)
        self.seat_coin[adopter_seat] = round(self.seat_coin[adopter_seat] - fee_coin, 6)
        self.seat_coin[orig_seat] = round(self.seat_coin[orig_seat] + fee_coin, 6)

        self.seat_compute[adopter_seat] = round(self.seat_compute[adopter_seat] - fee_compute, 6)
        self.seat_compute[orig_seat] = round(self.seat_compute[orig_seat] + fee_compute, 6)

        rec.licensees.append(adopter_seat)
        rec.adoptedBySeats.append(adopter_seat)
        rec.adoptionCount = len(rec.adoptedBySeats)
        rec.builtCount += 1

        adopt_cost = construction_cost or compute_construction_cost(int(rec.spec["tier"]), adopted=True)
        event = {
            "kind": "blueprint_licensed",
            "adoptionKind": "combination_adopted",
            "day": int(day),
            "blueprintId": blueprint_id,
            "buyerSeat": adopter_seat,
            "adopterSeat": adopter_seat,
            "authorSeat": orig_seat,
            "originatorSeatId": orig_seat,
            "feeCoin": rec.licenseFeeCoin,
            "feeCompute": rec.licenseFeeCompute,
            "resourceDiscountPct": ADOPTION_RESOURCE_DISCOUNT_PCT,
            "constructionCost": dict(adopt_cost),
        }
        self.ledger_events.append(event)
        return event

    def license_blueprint(
        self,
        blueprint_id: str,
        buyer_seat: str,
        day: int = 1,
    ) -> dict[str, Any]:
        """Backward-compatible alias for `adopt_blueprint`."""
        return self.adopt_blueprint(blueprint_id, buyer_seat, day=day)
