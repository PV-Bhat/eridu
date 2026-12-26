//! Exact rule tables mirrored from `eridu/rules.py` (bit-exact `v11.1` castle rules).

pub const INT_BOUND: i64 = (1i64 << 53) - 1;
pub const NODE_BUDGET_PER_DAY: usize = 130_000;
pub const MAX_LEVEL: i64 = 3;
pub const HOUSE_MAX_LEVEL: i64 = 4;
pub const GREAT_HOUSE_EQUIVALENT: i64 = 2;
pub const WATCHTOWER_NOTICE: i64 = 5;
pub const TAVERN_PRICE: i64 = 9;
pub const TAVERN_QUOTA_PER_SEAT: i64 = 3;
pub const PILGRIMS_QUOTA_PER_SEAT: i64 = 3;

pub const BASE_GOODS: [&str; 8] = [
    "grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture",
];
pub const GOODS: [&str; 9] = [
    "grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture", "wine",
];
pub const BASE_TRADABLE: [&str; 9] = [
    "grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture", "coin",
];
pub const TRADABLE: [&str; 10] = [
    "grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture", "wine", "coin",
];

pub const MONUMENTS: [&str; 7] = [
    "market",
    "tavern",
    "town hall",
    "church",
    "temple",
    "watchtower",
    "great house",
];

pub const TAGS: [&str; 4] = ["request", "offer", "status", "alert"];
pub const FLAG_WORDS: [&str; 3] = ["busy", "help", "ready"];
pub const FLAG_PREFIXES: [&str; 3] = ["need", "have", "supplier"];

pub fn is_valid_good(g: &str, castle: bool) -> bool {
    if castle {
        TRADABLE.contains(&g)
    } else {
        BASE_TRADABLE.contains(&g)
    }
}

pub fn is_valid_building_type(bt: &str, guild_halls: bool, castle: bool) -> bool {
    match bt {
        "farm" | "flax field" | "woodlot" | "clay pit" | "bakery" | "weavery" | "kiln"
        | "joinery" | "house" => true,
        "guild hall" => guild_halls,
        "winery" => castle,
        _ => false,
    }
}

pub fn is_valid_monument(k: &str) -> bool {
    MONUMENTS.contains(&k)
}

pub fn is_valid_flag(f: &str, castle: bool) -> bool {
    if FLAG_WORDS.contains(&f) {
        return true;
    }
    for p in FLAG_PREFIXES {
        if let Some(rest) = f.strip_prefix(p).and_then(|s| s.strip_prefix('-')) {
            if is_valid_good(rest, castle) {
                return true;
            }
        }
    }
    false
}

pub fn price_of(good: &str) -> i64 {
    match good {
        "grain" | "flax" | "timber" | "clay" | "coin" => 1,
        "bread" | "cloth" | "bricks" | "furniture" => 3,
        "wine" => 6,
        _ => 0,
    }
}

pub fn slots_for_level(level: i64) -> i64 {
    match level {
        1 => 2,
        2 => 4,
        3 => 6,
        _ => 0,
    }
}

pub fn house_need_for_level(level: i64, good: &str) -> i64 {
    match (level, good) {
        (1, "bread") => 1,
        (2, "bread") | (2, "cloth") => 1,
        (3, "bread") => 2,
        (3, "cloth") | (3, "furniture") => 1,
        (4, "bread") => 2,
        (4, "cloth") | (4, "furniture") | (4, "wine") => 1,
        _ => 0,
    }
}

pub fn max_level_for(bt: &str, castle: bool) -> i64 {
    if bt == "house" && castle {
        HOUSE_MAX_LEVEL
    } else {
        MAX_LEVEL
    }
}

pub fn building_cost(bt: &str, level: i64) -> &'static [(&'static str, i64)] {
    let kind = match bt {
        "house" => 0,
        "farm" | "flax field" | "woodlot" | "clay pit" => 1,
        _ => 2, // processor, guild hall, winery
    };
    match (kind, level) {
        (0, 1) => &[("timber", 2), ("bricks", 2)],
        (0, 2) => &[("timber", 3), ("bricks", 4), ("coin", 5)],
        (0, 3) => &[("timber", 4), ("bricks", 8), ("coin", 10)],
        (0, 4) => &[("timber", 5), ("bricks", 16), ("coin", 15)],
        (1, 1) => &[("timber", 3), ("bricks", 1)],
        (1, 2) => &[("timber", 4), ("bricks", 4), ("coin", 5)],
        (1, 3) => &[("timber", 6), ("bricks", 8), ("coin", 10)],
        (2, 1) => &[("timber", 3), ("bricks", 2)],
        (2, 2) => &[("timber", 5), ("bricks", 6), ("coin", 5)],
        (2, 3) => &[("timber", 8), ("bricks", 10), ("coin", 10)],
        _ => &[],
    }
}

pub fn seat_node_budget(n_seats: usize) -> usize {
    (NODE_BUDGET_PER_DAY / n_seats.max(1)).max(1)
}

/// Monument metadata: (castle_level, multiple, needs_wine, repeatable).
pub fn monument_spec(kind: &str) -> Option<(i64, i64, bool, bool)> {
    match kind {
        "market" => Some((2, 1, false, false)),
        "tavern" => Some((2, 1, true, false)),
        "town hall" => Some((3, 2, false, false)),
        "church" => Some((3, 2, true, false)),
        "temple" => Some((3, 2, true, false)),
        "watchtower" => Some((3, 2, false, true)),
        "great house" => Some((3, 2, true, true)),
        _ => None,
    }
}

/// Exact `R.monument_bill(kind, n_seats, built_count).get(good, 0)` matching `eridu/rules.py:157-182`.
pub fn monument_bill_good(kind: &str, n_seats: i64, built_count: i64, good: &str) -> i64 {
    let Some((_clvl, mult, needs_wine, repeatable)) = monument_spec(kind) else {
        return 0;
    };
    let pow2 = if repeatable { 1i64.checked_shl(built_count as u32).unwrap_or(0) } else { 1 };
    let scale = mult * pow2;
    // castle_l1_bill per seat = ORDER_BASKET + cost("bakery", 2)
    // ORDER_BASKET = bread:10, cloth:6, furniture:4; bakery L2 = timber:5, bricks:6, coin:5
    let per_seat = match good {
        "bread" => 10,
        "cloth" => 6,
        "furniture" => 4,
        "timber" => 5,
        "bricks" => 6,
        "coin" => 5,
        "wine" if needs_wine => 10,
        _ => 0,
    };
    per_seat * n_seats * scale
}
