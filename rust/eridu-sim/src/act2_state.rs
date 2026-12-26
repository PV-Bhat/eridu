//! Compact typed simulation state & O(1) maintained indices for Rust Act II (`eridu-sim`).
//!
//! Mirrors `eridu/engine.py` + `tools/fast_sim/index.py` with exact canonical JSON round-trip.

use crate::rules as R;
use crate::vm::Val;
use indexmap::IndexMap;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap};

pub const NUM_GOODS: usize = 10; // 0..9 goods + 9=coin
pub const NUM_STOCK_GOODS: usize = 9; // 0..9 (grain..wine)
pub const NUM_BTYPES: usize = 11;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Good {
    Grain = 0,
    Flax = 1,
    Timber = 2,
    Clay = 3,
    Bread = 4,
    Cloth = 5,
    Bricks = 6,
    Furniture = 7,
    Wine = 8,
    Coin = 9,
}

impl Good {
    pub const ALL: [Good; 10] = [
        Good::Grain,
        Good::Flax,
        Good::Timber,
        Good::Clay,
        Good::Bread,
        Good::Cloth,
        Good::Bricks,
        Good::Furniture,
        Good::Wine,
        Good::Coin,
    ];
    pub const STOCK_ALL: [Good; 9] = [
        Good::Grain,
        Good::Flax,
        Good::Timber,
        Good::Clay,
        Good::Bread,
        Good::Cloth,
        Good::Bricks,
        Good::Furniture,
        Good::Wine,
    ];
    pub const BASE_STOCK: [Good; 8] = [
        Good::Grain,
        Good::Flax,
        Good::Timber,
        Good::Clay,
        Good::Bread,
        Good::Cloth,
        Good::Bricks,
        Good::Furniture,
    ];

    #[inline]
    pub fn from_str(s: &str, castle_on: bool) -> Option<Good> {
        match s {
            "grain" => Some(Good::Grain),
            "flax" => Some(Good::Flax),
            "timber" => Some(Good::Timber),
            "clay" => Some(Good::Clay),
            "bread" => Some(Good::Bread),
            "cloth" => Some(Good::Cloth),
            "bricks" => Some(Good::Bricks),
            "furniture" => Some(Good::Furniture),
            "wine" if castle_on => Some(Good::Wine),
            "coin" => Some(Good::Coin),
            _ => None,
        }
    }

    #[inline]
    pub fn from_str_any(s: &str) -> Option<Good> {
        Self::from_str(s, true)
    }

    #[inline]
    pub fn as_str(self) -> &'static str {
        match self {
            Good::Grain => "grain",
            Good::Flax => "flax",
            Good::Timber => "timber",
            Good::Clay => "clay",
            Good::Bread => "bread",
            Good::Cloth => "cloth",
            Good::Bricks => "bricks",
            Good::Furniture => "furniture",
            Good::Wine => "wine",
            Good::Coin => "coin",
        }
    }

    #[inline]
    pub fn price(self) -> i64 {
        match self {
            Good::Grain | Good::Flax | Good::Timber | Good::Clay | Good::Coin => 1,
            Good::Bread | Good::Cloth | Good::Bricks | Good::Furniture => 3,
            Good::Wine => 6,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum BType {
    Farm = 0,
    FlaxField = 1,
    Woodlot = 2,
    ClayPit = 3,
    Bakery = 4,
    Weavery = 5,
    Kiln = 6,
    Joinery = 7,
    House = 8,
    GuildHall = 9,
    Winery = 10,
}

impl BType {
    #[inline]
    pub fn from_str(s: &str, guild_halls: bool, castle: bool) -> Option<BType> {
        match s {
            "farm" => Some(BType::Farm),
            "flax field" => Some(BType::FlaxField),
            "woodlot" => Some(BType::Woodlot),
            "clay pit" => Some(BType::ClayPit),
            "bakery" => Some(BType::Bakery),
            "weavery" => Some(BType::Weavery),
            "kiln" => Some(BType::Kiln),
            "joinery" => Some(BType::Joinery),
            "house" => Some(BType::House),
            "guild hall" if guild_halls => Some(BType::GuildHall),
            "winery" if castle => Some(BType::Winery),
            _ => None,
        }
    }

    #[inline]
    pub fn from_str_any(s: &str) -> Option<BType> {
        Self::from_str(s, true, true)
    }

    #[inline]
    pub fn as_str(self) -> &'static str {
        match self {
            BType::Farm => "farm",
            BType::FlaxField => "flax field",
            BType::Woodlot => "woodlot",
            BType::ClayPit => "clay pit",
            BType::Bakery => "bakery",
            BType::Weavery => "weavery",
            BType::Kiln => "kiln",
            BType::Joinery => "joinery",
            BType::House => "house",
            BType::GuildHall => "guild hall",
            BType::Winery => "winery",
        }
    }

    #[inline]
    pub fn extractor_good(self) -> Option<Good> {
        match self {
            BType::Farm => Some(Good::Grain),
            BType::FlaxField => Some(Good::Flax),
            BType::Woodlot => Some(Good::Timber),
            BType::ClayPit => Some(Good::Clay),
            _ => None,
        }
    }

    #[inline]
    pub fn processor_recipe(self) -> Option<(&'static [Good], Good)> {
        match self {
            BType::Bakery => Some((&[Good::Grain], Good::Bread)),
            BType::Weavery => Some((&[Good::Flax], Good::Cloth)),
            BType::Kiln => Some((&[Good::Clay], Good::Bricks)),
            BType::Joinery => Some((&[Good::Timber], Good::Furniture)),
            BType::Winery => Some((&[Good::Grain, Good::Furniture], Good::Wine)),
            _ => None,
        }
    }

    #[inline]
    pub fn cost(self, level: u8) -> &'static [(Good, i64)] {
        match (self, level) {
            (BType::House, 1) => &[(Good::Timber, 2), (Good::Bricks, 2)],
            (BType::House, 2) => &[(Good::Timber, 3), (Good::Bricks, 4), (Good::Coin, 5)],
            (BType::House, 3) => &[(Good::Timber, 4), (Good::Bricks, 8), (Good::Coin, 10)],
            (BType::House, 4) => &[(Good::Timber, 5), (Good::Bricks, 16), (Good::Coin, 15)],
            (BType::Farm | BType::FlaxField | BType::Woodlot | BType::ClayPit, 1) => {
                &[(Good::Timber, 3), (Good::Bricks, 1)]
            }
            (BType::Farm | BType::FlaxField | BType::Woodlot | BType::ClayPit, 2) => {
                &[(Good::Timber, 4), (Good::Bricks, 4), (Good::Coin, 5)]
            }
            (BType::Farm | BType::FlaxField | BType::Woodlot | BType::ClayPit, 3) => {
                &[(Good::Timber, 6), (Good::Bricks, 8), (Good::Coin, 10)]
            }
            (_, 1) => &[(Good::Timber, 3), (Good::Bricks, 2)],
            (_, 2) => &[(Good::Timber, 5), (Good::Bricks, 6), (Good::Coin, 5)],
            (_, 3) => &[(Good::Timber, 8), (Good::Bricks, 10), (Good::Coin, 10)],
            _ => &[],
        }
    }

    #[inline]
    pub fn max_level(self, castle: bool) -> u8 {
        if self == BType::House && castle {
            4
        } else {
            3
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pending {
    None,
    Build,
    Upgrade,
}

#[derive(Debug, Clone)]
pub struct Building {
    pub bnum: u32,
    pub owner: usize,
    pub btype: BType,
    pub level: u8,
    pub pending: Pending,
    pub active: Option<u8>,
    pub staffed: u8,
    pub paid: [i64; NUM_GOODS],
    pub alive: bool,
}

impl Building {
    #[inline]
    pub fn book_value(&self) -> i64 {
        let mut s = 0i64;
        for g in Good::ALL {
            let q = self.paid[g as usize];
            if q != 0 {
                s += q * g.price();
            }
        }
        s
    }
}

#[derive(Debug, Clone)]
pub struct Listing {
    pub remaining: i64,
    pub keep: i64,
}

#[derive(Debug, Clone)]
pub struct FlagState {
    pub raised: bool,
    pub version: i64,
}

#[derive(Debug, Clone)]
pub struct SignalData {
    pub sid: String,
    pub name: String,
    pub kind: String, // computed | latch | pulse | counter
    pub version: i64,
    pub expr_raw: Option<Value>,
    pub initial: Option<Value>,
    pub value: Option<Val>,
    pub prev_value: Option<Val>,
    pub live_value: Option<Val>,
    pub next_value: Option<Val>,
    pub start_value: Option<Val>,
    pub yesterday: Value,
    pub rose: bool,
    pub fresh: bool,
    pub broken: bool,
    pub error: String,
    pub cycle_fallback: bool,
    pub eval_eid: Option<String>,
    pub prev_eid: Option<String>,
    pub last_write_eid: Option<String>,
    pub last_write_day: Option<i64>,
    pub import_ref: Option<String>,
    pub import_author: Option<String>,
    pub import_broken: bool,
    pub import_error: String,
    pub extra: Map<String, Value>,
    // Pending writes during settle: (op, val, seat_idx, kind, ref, cause_eid, step_idx)
    pub staged_writes: Vec<(String, Option<Val>, usize, String, String, String, usize)>,
}

#[derive(Debug, Clone)]
pub struct PolicyData {
    pub pid: String,
    pub name: String,
    pub version: i64,
    pub when_raw: Value,
    pub do_raw: Vec<Value>,
    pub else_raw: Vec<Value>,
    pub writes_do: Vec<usize>,
    pub writes_else: Vec<usize>,
    pub do_is_program: bool,
    pub else_is_program: bool,
    pub import_ref: Option<String>,
    pub import_author: Option<String>,
    pub import_broken: bool,
    pub import_error: String,
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone)]
pub struct MachineData {
    pub signals: IndexMap<String, SignalData>,
    pub sig_name_to_id: HashMap<String, String>,
    pub policies: IndexMap<String, PolicyData>,
    pub pol_name_to_id: HashMap<String, String>,
    pub policy_order: Vec<String>,
    pub reserves: [i64; NUM_GOODS],
    pub nodes_used: usize,
    pub nodes_used_yesterday: usize,
    pub budget_hit: bool,
    pub budget_hit_yesterday: bool,
    pub paused: Vec<String>,
    pub history: IndexMap<String, Vec<Value>>,
    pub refused: IndexMap<String, Vec<i64>>,
    pub refused_by_reason: IndexMap<String, IndexMap<String, Vec<i64>>>,
    pub problems: Option<Value>,
    pub broke: Option<Vec<Value>>,
    pub wake_pending: Option<Value>,
    pub pending_patch: Option<Value>,
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone)]
pub struct AutoData {
    pub signals_legacy: Value,
    pub signals_v: i64,
    pub policies_legacy: Value,
    pub policies_v: i64,
    pub pending: Map<String, Value>,
    pub values: Value,
    pub rose: Value,
    pub fresh: bool,
    pub flags: IndexMap<String, FlagState>,
    pub flag_pending: BTreeMap<String, bool>,
    pub wake_policy: Option<Value>,
    pub sleep: Option<Value>,
    pub sleep_pending: Option<Value>,
    pub awake: bool,
    pub fired: Value,
    pub effort: String,
    pub effort_next: Option<String>,
    pub balance: i64,
    pub bonus: i64,
    pub give_pending: BTreeMap<String, i64>,
    pub plan: Option<Value>,
    pub ledger: Vec<Value>,
    pub flag_fired: Value,
    pub give_policy: BTreeMap<String, i64>,
    pub wake_effort: Option<String>,
    pub trigger: Option<String>,
    pub policy_wake_day: Option<i64>,
    pub free_wake: bool,
    pub machine: Option<MachineData>,
}

#[derive(Debug, Clone)]
pub struct SeatData {
    pub name: String,
    pub coin: i64,
    pub debt: i64,
    pub stock: [i64; NUM_STOCK_GOODS],
    pub priority: Vec<u32>, // bnums
    pub listings: IndexMap<Good, Listing>,
    pub note: String,
    pub subscribe: Vec<String>,
    pub post: Value,
    pub workers: i64,
    pub notices: Vec<Value>,
    pub auto: AutoData,
    pub log: Vec<Value>,
}

impl SeatData {
    /// Lightweight snapshot clone for fixed-list policy evaluation: omits `priority`, `log`,
    /// `policies`, `history`, `notices`, `post`, `note`, `ledger`, and `extra` JSON blobs.
    pub fn lightweight_clone(&self) -> Self {
        let machine = self.auto.machine.as_ref().map(|m| {
            let mut sigs = IndexMap::with_capacity(m.signals.len());
            for (k, s) in &m.signals {
                sigs.insert(
                    k.clone(),
                    SignalData {
                        sid: s.sid.clone(),
                        name: s.name.clone(),
                        kind: s.kind.clone(),
                        version: s.version,
                        expr_raw: None,
                        initial: None,
                        value: s.value.clone(),
                        prev_value: s.prev_value.clone(),
                        live_value: s.live_value.clone(),
                        next_value: s.next_value.clone(),
                        start_value: s.start_value.clone(),
                        yesterday: Value::Null,
                        rose: s.rose,
                        fresh: s.fresh,
                        broken: s.broken,
                        error: String::new(),
                        cycle_fallback: s.cycle_fallback,
                        eval_eid: None,
                        prev_eid: None,
                        last_write_eid: None,
                        last_write_day: s.last_write_day,
                        import_ref: None,
                        import_author: None,
                        import_broken: s.import_broken,
                        import_error: String::new(),
                        extra: Map::new(),
                        staged_writes: Vec::new(),
                    },
                );
            }
            MachineData {
                signals: sigs,
                sig_name_to_id: m.sig_name_to_id.clone(),
                policies: IndexMap::new(),
                pol_name_to_id: m.pol_name_to_id.clone(),
                policy_order: Vec::new(),
                reserves: m.reserves,
                nodes_used: m.nodes_used,
                nodes_used_yesterday: m.nodes_used_yesterday,
                budget_hit: m.budget_hit,
                budget_hit_yesterday: m.budget_hit_yesterday,
                paused: Vec::new(),
                history: IndexMap::new(),
                refused: m.refused.clone(),
                refused_by_reason: m.refused_by_reason.clone(),
                problems: None,
                broke: None,
                wake_pending: None,
                pending_patch: None,
                extra: Map::new(),
            }
        });
        SeatData {
            name: self.name.clone(),
            coin: self.coin,
            debt: self.debt,
            stock: self.stock,
            priority: Vec::new(),
            listings: self.listings.clone(),
            note: String::new(),
            subscribe: Vec::new(),
            post: Value::Null,
            workers: self.workers,
            notices: Vec::new(),
            auto: AutoData {
                signals_legacy: Value::Null,
                signals_v: 0,
                policies_legacy: Value::Null,
                policies_v: 0,
                pending: Map::new(),
                values: Value::Null,
                rose: Value::Null,
                fresh: false,
                flags: self.auto.flags.clone(),
                flag_pending: BTreeMap::new(),
                wake_policy: None,
                sleep: None,
                sleep_pending: None,
                awake: self.auto.awake,
                fired: Value::Null,
                effort: String::new(),
                effort_next: None,
                balance: self.auto.balance,
                bonus: self.auto.bonus,
                give_pending: BTreeMap::new(),
                plan: None,
                ledger: Vec::new(),
                flag_fired: Value::Null,
                give_policy: BTreeMap::new(),
                wake_effort: None,
                trigger: None,
                policy_wake_day: None,
                free_wake: false,
                machine,
            },
            log: Vec::new(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct OrderData {
    pub onum: u32,
    pub id: String,
    pub opened: i64,
    pub deadline: i64,
    pub basket: IndexMap<Good, i64>,
    pub delivered: IndexMap<Good, i64>,
    pub escrow: IndexMap<usize, IndexMap<Good, i64>>,
    pub first: IndexMap<usize, (i64, usize)>,
    pub status: String, // open | settled | expired
    pub payout: Option<IndexMap<usize, i64>>,
}

#[derive(Debug, Clone)]
pub struct TraderData {
    pub vnum: u32,
    pub id: String,
    pub announce: i64,
    pub min_announce: Option<i64>,
    pub open: i64,
    pub close: i64,
    pub price: IndexMap<Good, i64>,
    pub quota: IndexMap<Good, i64>,
    pub sold: IndexMap<Good, i64>,
    pub premium: IndexMap<Good, i64>,
    pub flat: bool,
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone)]
pub struct MessageData {
    pub mnum: u32,
    pub id: String,
    pub from: usize,
    pub day: i64,
    pub text: String,
    pub broadcast: bool,
    pub to: Vec<usize>,
    pub due: i64,
    pub source: String,
    pub policy: Option<String>,
    pub group: bool,
    pub delivery: IndexMap<usize, String>,
    pub waits: IndexMap<usize, i64>,
    pub shown_day: IndexMap<usize, i64>,
    pub tag: Option<(String, Good, i64)>,
    pub filled: bool,
    pub filled_day: Option<i64>,
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone)]
pub struct CastleData {
    pub level: i64,
    pub bill: IndexMap<Good, i64>,
    pub delivered: IndexMap<Good, i64>,
    pub escrow: IndexMap<usize, IndexMap<Good, i64>>,
    pub book_value: i64,
}

#[derive(Debug, Clone)]
pub struct MonumentProject {
    pub kind: String,
    pub opened_day: i64,
    pub opener: usize,
    pub bill: IndexMap<Good, i64>,
    pub delivered: IndexMap<Good, i64>,
    pub escrow: IndexMap<usize, IndexMap<Good, i64>>,
    pub contributors: Vec<usize>,
}

#[derive(Debug, Clone)]
pub struct BuiltMonument {
    pub kind: String,
    pub completed_day: i64,
    pub book_value: i64,
    pub contributors: Vec<usize>,
    pub owner: usize,
    pub active: Option<Vec<u8>>, // great house only
}

#[derive(Debug, Clone)]
pub struct MonumentsData {
    pub projects: IndexMap<String, MonumentProject>,
    pub built: Vec<BuiltMonument>,
    pub daily: IndexMap<String, IndexMap<Good, i64>>,
}

#[derive(Debug, Clone)]
pub struct Switches {
    pub raw: Map<String, Value>,
    pub policies: i64,
    pub policy_messages: bool,
    pub tags: bool,
    pub flags: bool,
    pub sleep: bool,
    pub compute: bool,
    pub transfers: bool,
    pub routing: bool,
    pub bank_bonus: i64,
    pub traders: String,
    pub groups: bool,
    pub thrift: bool,
    pub compute_price: i64,
    pub value_first: bool,
    pub machines: bool,
    pub guild_halls: bool,
    pub castle: bool,
    pub shared_actions: i64,
    pub policy_actions: i64,
}

/// Complete in-memory simulation state with O(1) maintained indices.
pub struct SimState {
    pub day: i64,
    pub days: i64,
    pub seed: String,
    pub switches: Switches,
    pub start_wealth: i64,
    pub compute_charged: i64,
    pub next_building: u32,
    pub next_order: u32,
    pub next_message: u32,

    pub seats: Vec<SeatData>,
    pub seat_casefold: HashMap<String, usize>,

    pub buildings: Vec<Building>,
    /// Direct lookup: `bnum_to_idx[bnum] = index in buildings` (u32::MAX if absent/demolished).
    pub bnum_to_idx: Vec<u32>,

    pub orders: IndexMap<u32, OrderData>,
    pub open_orders: Vec<u32>,

    pub traders: IndexMap<u32, TraderData>,
    pub today_open_traders: Vec<u32>,
    pub today_announced_traders: Vec<u32>,
    pub today_visible_traders: Vec<u32>,

    pub messages: IndexMap<u32, MessageData>,
    pub active_messages: Vec<u32>,
    pub tagged_messages: Vec<u32>,
    pub inbox_waiting: Vec<i64>,

    pub castle: Option<CastleData>,
    pub monuments: Option<MonumentsData>,
    pub library: Option<Value>,
    pub machine_plan: Value,
    pub extra_top: Map<String, Value>,

    // ---- O(1) maintained indices (exact mirror of BuildingIndex) ----
    pub by_stl: Vec<[[Vec<u32>; 5]; NUM_BTYPES]>,
    pub dirty_stl: Vec<[[bool; 5]; NUM_BTYPES]>,
    pub count_stl: Vec<[[i64; 5]; NUM_BTYPES]>,
    pub count_built: Vec<[i64; NUM_BTYPES]>,
    pub count_pending_build: Vec<[i64; NUM_BTYPES]>,
    pub count_pending_upg: Vec<[[i64; 5]; NUM_BTYPES]>,
    pub count_pending_total: Vec<[i64; NUM_BTYPES]>,
    pub seat_slots: Vec<i64>,
    pub seat_bld_bv: Vec<i64>,
    pub seat_house_active: Vec<[i64; 5]>,
    pub seat_house_need: Vec<[i64; NUM_STOCK_GOODS]>,
    pub shortage: i64,
    pub pending_bids: Vec<u32>,

    // ---- Per-day ephemeral state ----
    pub today_hall_actions: Vec<i64>,
    pub today_order: Vec<usize>,
    pub today_awake: Vec<usize>,
    pub next_eid: u64,
    pub last_contested: HashMap<(u8, String, Good), usize>, // 0=castle,1=monument,2=order,3=trader
}

pub fn parse_id_num(s: &str) -> u32 {
    s.bytes()
        .skip_while(|b| !b.is_ascii_digit())
        .take_while(|b| b.is_ascii_digit())
        .fold(0u32, |acc, b| acc * 10 + (b - b'0') as u32)
}

fn json_to_val_opt(v: Option<&Value>) -> Option<Val> {
    match v {
        None | Some(Value::Null) => None,
        Some(Value::Bool(b)) => Some(Val::Bool(*b)),
        Some(Value::Number(n)) => n.as_i64().map(Val::Int),
        Some(Value::String(s)) => Some(Val::Str(s.clone())),
        _ => None,
    }
}

pub fn val_opt_to_json(v: &Option<Val>) -> Value {
    match v {
        None => Value::Null,
        Some(Val::Bool(b)) => Value::Bool(*b),
        Some(Val::Int(n)) => Value::from(*n),
        Some(Val::Str(s)) => Value::String(s.clone()),
        Some(Val::Null) | Some(Val::Missing) => Value::Null,
    }
}

pub fn is_program_steps(steps: &[Value]) -> bool {
    for step in steps {
        if let Some(arr) = step.as_array() {
            if let Some(v) = arr.first().and_then(Value::as_str) {
                let low = v.trim().to_ascii_lowercase();
                if matches!(low.as_str(), "if" | "for" | "while" | "let" | "try" | "break" | "return") {
                    return true;
                }
            }
        }
    }
    false
}

pub fn write_indices(steps: &[Value]) -> Vec<usize> {
    let mut out = Vec::new();
    for (i, step) in steps.iter().enumerate() {
        if let Some(v) = step.as_array().and_then(|a| a.first()).and_then(Value::as_str) {
            let low = v.trim().to_ascii_lowercase();
            if matches!(low.as_str(), "set_signal" | "add_signal" | "pulse" | "clear_signal") {
                out.push(i);
            }
        }
    }
    out
}

impl SimState {
    pub fn from_json(mut raw: Value) -> Self {
        let obj = raw.as_object_mut().expect("state must be object");
        let day = obj.remove("day").and_then(|v| v.as_i64()).unwrap_or(0);
        let days = obj.remove("days").and_then(|v| v.as_i64()).unwrap_or(0);
        let seed = obj.remove("seed").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
        let start_wealth = obj.remove("start_wealth").and_then(|v| v.as_i64()).unwrap_or(0);
        let compute_charged = obj.remove("compute_charged").and_then(|v| v.as_i64()).unwrap_or(0);
        let next_building = obj.remove("next_building").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
        let next_order = obj.remove("next_order").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
        let next_message = obj.remove("next_message").and_then(|v| v.as_u64()).unwrap_or(1) as u32;

        let sw_raw = obj
            .remove("switches")
            .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
            .unwrap_or_default();
        let switches = Switches {
            policies: sw_raw.get("policies").and_then(Value::as_i64).unwrap_or(0),
            policy_messages: sw_raw.get("policy_messages").and_then(Value::as_bool).unwrap_or(false),
            tags: sw_raw.get("tags").and_then(Value::as_bool).unwrap_or(false),
            flags: sw_raw.get("flags").and_then(Value::as_bool).unwrap_or(false),
            sleep: sw_raw.get("sleep").and_then(Value::as_bool).unwrap_or(false),
            compute: sw_raw.get("compute").and_then(Value::as_bool).unwrap_or(false),
            transfers: sw_raw.get("transfers").and_then(Value::as_bool).unwrap_or(false),
            routing: sw_raw.get("routing").and_then(Value::as_bool).unwrap_or(false),
            bank_bonus: sw_raw.get("bank_bonus").and_then(Value::as_i64).unwrap_or(0),
            traders: sw_raw.get("traders").and_then(Value::as_str).unwrap_or("off").to_string(),
            groups: sw_raw.get("groups").and_then(Value::as_bool).unwrap_or(false),
            thrift: sw_raw.get("thrift").and_then(Value::as_bool).unwrap_or(false),
            compute_price: sw_raw.get("compute_price").and_then(Value::as_i64).unwrap_or(0),
            value_first: sw_raw.get("value_first").and_then(Value::as_bool).unwrap_or(false),
            machines: sw_raw.get("machines").and_then(Value::as_bool).unwrap_or(false),
            guild_halls: sw_raw.get("guild_halls").and_then(Value::as_bool).unwrap_or(false),
            castle: sw_raw.get("castle").and_then(Value::as_bool).unwrap_or(false),
            shared_actions: sw_raw.get("shared_actions").and_then(Value::as_i64).unwrap_or(4),
            policy_actions: sw_raw.get("policy_actions").and_then(Value::as_i64).unwrap_or(0),
            raw: sw_raw,
        };

        let seat_names: Vec<String> = obj
            .remove("seats")
            .and_then(|v| match v {
                Value::Array(a) => Some(a.into_iter().filter_map(|x| x.as_str().map(str::to_string)).collect()),
                _ => None,
            })
            .unwrap_or_default();
        let n_seats = seat_names.len();
        let mut seat_casefold = HashMap::with_capacity(n_seats);
        for (i, s) in seat_names.iter().enumerate() {
            seat_casefold.insert(s.to_lowercase(), i);
        }

        let mut seat_map_raw = obj
            .remove("seat")
            .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
            .unwrap_or_default();
        let mut log_map_raw = obj
            .remove("log")
            .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
            .unwrap_or_default();

        let mut seats = Vec::with_capacity(n_seats);
        for name in &seat_names {
            let mut so = seat_map_raw
                .shift_remove(name)
                .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
                .unwrap_or_default();
            let coin = so.get("coin").and_then(Value::as_i64).unwrap_or(0);
            let debt = so.get("debt").and_then(Value::as_i64).unwrap_or(0);
            let mut stock = [0i64; NUM_STOCK_GOODS];
            if let Some(st) = so.get("stock").and_then(Value::as_object) {
                for (gk, gv) in st {
                    if let Some(g) = Good::from_str_any(gk) {
                        if (g as usize) < NUM_STOCK_GOODS {
                            stock[g as usize] = gv.as_i64().unwrap_or(0);
                        }
                    }
                }
            }
            let priority: Vec<u32> = so
                .get("priority")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(|x| x.as_str().map(parse_id_num)).collect())
                .unwrap_or_default();
            let mut listings = IndexMap::new();
            if let Some(lm) = so.get("listings").and_then(Value::as_object) {
                for (gk, lv) in lm {
                    if let Some(g) = Good::from_str_any(gk) {
                        listings.insert(
                            g,
                            Listing {
                                remaining: lv.get("remaining").and_then(Value::as_i64).unwrap_or(0),
                                keep: lv.get("keep").and_then(Value::as_i64).unwrap_or(0),
                            },
                        );
                    }
                }
            }
            let note = so.get("note").and_then(Value::as_str).unwrap_or("").to_string();
            let subscribe: Vec<String> = so
                .get("subscribe")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
                .unwrap_or_default();
            let post = so.remove("post").unwrap_or_else(|| Value::Object(Map::new()));
            let workers = so.get("workers").and_then(Value::as_i64).unwrap_or(0);
            let notices = so
                .remove("notices")
                .and_then(|v| match v { Value::Array(a) => Some(a), _ => None })
                .unwrap_or_default();
            let auto_raw = so
                .remove("auto")
                .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
                .unwrap_or_default();
            let auto = parse_auto(auto_raw);
            let log = log_map_raw
                .shift_remove(name)
                .and_then(|v| match v { Value::Array(a) => Some(a), _ => None })
                .unwrap_or_default();

            seats.push(SeatData {
                name: name.clone(),
                coin,
                debt,
                stock,
                priority,
                listings,
                note,
                subscribe,
                post,
                workers,
                notices,
                auto,
                log,
            });
        }

        // Parse buildings
        let blds_raw = obj
            .remove("buildings")
            .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
            .unwrap_or_default();
        let mut buildings = Vec::with_capacity(blds_raw.len() + 4096);
        let mut bnum_to_idx = vec![u32::MAX; (next_building as usize).max(16) + 16];
        for (bid, bv) in blds_raw {
            let bnum = parse_id_num(&bid);
            if bnum as usize >= bnum_to_idx.len() {
                bnum_to_idx.resize(bnum as usize + 1024, u32::MAX);
            }
            let owner_name = bv.get("owner").and_then(Value::as_str).unwrap_or("");
            let owner = *seat_casefold.get(&owner_name.to_lowercase()).unwrap_or(&0);
            let btype = BType::from_str_any(bv.get("type").and_then(Value::as_str).unwrap_or("house"))
                .unwrap_or(BType::House);
            let level = bv.get("level").and_then(Value::as_u64).unwrap_or(0) as u8;
            let pending = match bv.get("pending").and_then(Value::as_str) {
                Some("build") => Pending::Build,
                Some("upgrade") => Pending::Upgrade,
                _ => Pending::None,
            };
            let active = bv.get("active").and_then(Value::as_u64).map(|x| x as u8);
            let staffed = bv.get("staffed").and_then(Value::as_u64).unwrap_or(0) as u8;
            let mut paid = [0i64; NUM_GOODS];
            if let Some(pm) = bv.get("paid").and_then(Value::as_object) {
                for (gk, qv) in pm {
                    if let Some(g) = Good::from_str_any(gk) {
                        paid[g as usize] = qv.as_i64().unwrap_or(0);
                    }
                }
            }
            let idx = buildings.len() as u32;
            bnum_to_idx[bnum as usize] = idx;
            buildings.push(Building {
                bnum,
                owner,
                btype,
                level,
                pending,
                active,
                staffed,
                paid,
                alive: true,
            });
        }

        // Parse orders
        let orders_raw = obj
            .remove("orders")
            .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
            .unwrap_or_default();
        let mut orders = IndexMap::new();
        let mut open_orders = Vec::new();
        for (oid, ov) in orders_raw {
            let onum = parse_id_num(&oid);
            let status = ov.get("status").and_then(Value::as_str).unwrap_or("open").to_string();
            if status == "open" {
                open_orders.push(onum);
            }
            let mut basket = IndexMap::new();
            if let Some(bm) = ov.get("basket").and_then(Value::as_object) {
                for (gk, qv) in bm {
                    if let Some(g) = Good::from_str_any(gk) {
                        basket.insert(g, qv.as_i64().unwrap_or(0));
                    }
                }
            }
            let mut delivered = IndexMap::new();
            if let Some(dm) = ov.get("delivered").and_then(Value::as_object) {
                for (gk, qv) in dm {
                    if let Some(g) = Good::from_str_any(gk) {
                        delivered.insert(g, qv.as_i64().unwrap_or(0));
                    }
                }
            }
            let mut escrow = IndexMap::new();
            if let Some(em) = ov.get("escrow").and_then(Value::as_object) {
                for (sn, bag) in em {
                    if let Some(&si) = seat_casefold.get(&sn.to_lowercase()) {
                        let mut gm = IndexMap::new();
                        if let Some(bo) = bag.as_object() {
                            for (gk, qv) in bo {
                                if let Some(g) = Good::from_str_any(gk) {
                                    gm.insert(g, qv.as_i64().unwrap_or(0));
                                }
                            }
                        }
                        escrow.insert(si, gm);
                    }
                }
            }
            let mut first = IndexMap::new();
            if let Some(fm) = ov.get("first").and_then(Value::as_object) {
                for (sn, arr) in fm {
                    if let Some(&si) = seat_casefold.get(&sn.to_lowercase()) {
                        if let Some(a) = arr.as_array() {
                            if a.len() >= 2 {
                                first.insert(si, (a[0].as_i64().unwrap_or(0), a[1].as_u64().unwrap_or(0) as usize));
                            }
                        }
                    }
                }
            }
            let payout = ov.get("payout").and_then(Value::as_object).map(|pm| {
                let mut m = IndexMap::new();
                for (sn, qv) in pm {
                    if let Some(&si) = seat_casefold.get(&sn.to_lowercase()) {
                        m.insert(si, qv.as_i64().unwrap_or(0));
                    }
                }
                m
            });
            orders.insert(
                onum,
                OrderData {
                    onum,
                    id: oid,
                    opened: ov.get("opened").and_then(Value::as_i64).unwrap_or(0),
                    deadline: ov.get("deadline").and_then(Value::as_i64).unwrap_or(0),
                    basket,
                    delivered,
                    escrow,
                    first,
                    status,
                    payout,
                },
            );
        }
        open_orders.sort_unstable();

        // Parse traders
        let traders_raw = obj
            .remove("traders")
            .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
            .unwrap_or_default();
        let mut traders = IndexMap::new();
        for (vid, mut tv) in traders_raw {
            let vnum = parse_id_num(&vid);
            let tobj = tv.as_object_mut().unwrap();
            let announce = tobj.remove("announce").and_then(|v| v.as_i64()).unwrap_or(0);
            let min_announce = tobj.remove("min_announce").and_then(|v| v.as_i64());
            let open = tobj.remove("open").and_then(|v| v.as_i64()).unwrap_or(0);
            let close = tobj.remove("close").and_then(|v| v.as_i64()).unwrap_or(0);
            let flat = tobj.remove("flat").and_then(|v| v.as_bool()).unwrap_or(false);
            let price = parse_good_map(tobj.remove("price"));
            let quota = parse_good_map(tobj.remove("quota"));
            let sold = parse_good_map(tobj.remove("sold"));
            let premium = parse_good_map(tobj.remove("premium"));
            tobj.remove("id");
            traders.insert(
                vnum,
                TraderData {
                    vnum,
                    id: vid,
                    announce,
                    min_announce,
                    open,
                    close,
                    price,
                    quota,
                    sold,
                    premium,
                    flat,
                    extra: std::mem::take(tobj),
                },
            );
        }

        // Parse messages
        let msgs_raw = obj
            .remove("messages")
            .and_then(|v| match v { Value::Object(m) => Some(m), _ => None })
            .unwrap_or_default();
        let mut messages = IndexMap::new();
        let mut active_messages = Vec::new();
        let mut tagged_messages = Vec::new();
        let mut inbox_waiting = vec![0i64; n_seats];
        for (mid, mut mv) in msgs_raw {
            let mnum = parse_id_num(&mid);
            let mo = mv.as_object_mut().unwrap();
            let from_s = mo.remove("from").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
            let from = *seat_casefold.get(&from_s.to_lowercase()).unwrap_or(&0);
            let mday = mo.remove("day").and_then(|v| v.as_i64()).unwrap_or(0);
            let text = mo.remove("text").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
            let broadcast = mo.remove("broadcast").and_then(|v| v.as_bool()).unwrap_or(false);
            let to: Vec<usize> = mo
                .remove("to")
                .and_then(|v| match v { Value::Array(a) => Some(a), _ => None })
                .unwrap_or_default()
                .into_iter()
                .filter_map(|x| x.as_str().and_then(|s| seat_casefold.get(&s.to_lowercase()).copied()))
                .collect();
            let due = mo.remove("due").and_then(|v| v.as_i64()).unwrap_or(0);
            let source = mo
                .remove("source")
                .and_then(|v| v.as_str().map(str::to_string))
                .unwrap_or_else(|| "manual".to_string());
            let policy = mo.remove("policy").and_then(|v| v.as_str().map(str::to_string));
            let group = mo.remove("group").and_then(|v| v.as_bool()).unwrap_or(false);
            let mut delivery = IndexMap::new();
            let mut has_queued = false;
            if let Some(dm) = mo.remove("delivery").and_then(|v| match v { Value::Object(m) => Some(m), _ => None }) {
                for (sn, st) in dm {
                    if let Some(&si) = seat_casefold.get(&sn.to_lowercase()) {
                        let st_s = st.as_str().unwrap_or("").to_string();
                        if st_s == "queued" {
                            has_queued = true;
                            if !broadcast {
                                inbox_waiting[si] += 1;
                            }
                        }
                        delivery.insert(si, st_s);
                    }
                }
            }
            let mut waits = IndexMap::new();
            if let Some(wm) = mo.remove("waits").and_then(|v| match v { Value::Object(m) => Some(m), _ => None }) {
                for (sn, wv) in wm {
                    if let Some(&si) = seat_casefold.get(&sn.to_lowercase()) {
                        waits.insert(si, wv.as_i64().unwrap_or(0));
                    }
                }
            }
            let mut shown_day = IndexMap::new();
            if let Some(sm) = mo.remove("shown_day").and_then(|v| match v { Value::Object(m) => Some(m), _ => None }) {
                for (sn, dv) in sm {
                    if let Some(&si) = seat_casefold.get(&sn.to_lowercase()) {
                        shown_day.insert(si, dv.as_i64().unwrap_or(0));
                    }
                }
            }
            let tag = mo.remove("tag").and_then(|tv| {
                let to = tv.as_object()?;
                let k = to.get("kind")?.as_str()?.to_string();
                let g = Good::from_str_any(to.get("good")?.as_str()?)?;
                let n = to.get("number")?.as_i64()?;
                Some((k, g, n))
            });
            let filled = mo.remove("filled").and_then(|v| v.as_bool()).unwrap_or(false);
            let filled_day = mo.remove("filled_day").and_then(|v| v.as_i64());
            mo.remove("id");

            if has_queued || (broadcast && due >= day) {
                active_messages.push(mnum);
            }
            if tag.is_some()
                && delivery.values().any(|st| !matches!(st.as_str(), "expired" | "not shown" | "game ended"))
            {
                tagged_messages.push(mnum);
            }
            messages.insert(
                mnum,
                MessageData {
                    mnum,
                    id: mid,
                    from,
                    day: mday,
                    text,
                    broadcast,
                    to,
                    due,
                    source,
                    policy,
                    group,
                    delivery,
                    waits,
                    shown_day,
                    tag,
                    filled,
                    filled_day,
                    extra: std::mem::take(mo),
                },
            );
        }
        active_messages.sort_unstable();
        tagged_messages.sort_unstable();

        // Parse castle
        let castle = obj.remove("castle").and_then(|cv| {
            let co = cv.as_object()?;
            Some(CastleData {
                level: co.get("level").and_then(Value::as_i64).unwrap_or(0),
                bill: parse_good_map(co.get("bill").cloned()),
                delivered: parse_good_map(co.get("delivered").cloned()),
                escrow: parse_seat_good_map(co.get("escrow"), &seat_casefold),
                book_value: co.get("book_value").and_then(Value::as_i64).unwrap_or(0),
            })
        });

        // Parse monuments
        let monuments = obj.remove("monuments").and_then(|mv| {
            let mo = mv.as_object()?;
            let mut projects = IndexMap::new();
            if let Some(pm) = mo.get("projects").and_then(Value::as_object) {
                for (kind, pv) in pm {
                    let po = pv.as_object()?;
                    let opener_s = po.get("opener").and_then(Value::as_str).unwrap_or("");
                    let opener = *seat_casefold.get(&opener_s.to_lowercase()).unwrap_or(&0);
                    let contributors = po
                        .get("contributors")
                        .and_then(Value::as_array)
                        .map(|a| {
                            a.iter()
                                .filter_map(|x| x.as_str().and_then(|s| seat_casefold.get(&s.to_lowercase()).copied()))
                                .collect()
                        })
                        .unwrap_or_default();
                    projects.insert(
                        kind.clone(),
                        MonumentProject {
                            kind: kind.clone(),
                            opened_day: po.get("opened_day").and_then(Value::as_i64).unwrap_or(0),
                            opener,
                            bill: parse_good_map(po.get("bill").cloned()),
                            delivered: parse_good_map(po.get("delivered").cloned()),
                            escrow: parse_seat_good_map(po.get("escrow"), &seat_casefold),
                            contributors,
                        },
                    );
                }
            }
            let mut built = Vec::new();
            if let Some(ba) = mo.get("built").and_then(Value::as_array) {
                for bv in ba {
                    if let Some(bo) = bv.as_object() {
                        let owner_s = bo.get("owner").and_then(Value::as_str).unwrap_or("");
                        let owner = *seat_casefold.get(&owner_s.to_lowercase()).unwrap_or(&0);
                        let contributors = bo
                            .get("contributors")
                            .and_then(Value::as_array)
                            .map(|a| {
                                a.iter()
                                    .filter_map(|x| x.as_str().and_then(|s| seat_casefold.get(&s.to_lowercase()).copied()))
                                    .collect()
                            })
                            .unwrap_or_default();
                        let active = bo.get("active").and_then(Value::as_array).map(|a| {
                            a.iter().map(|x| x.as_u64().unwrap_or(0) as u8).collect()
                        });
                        built.push(BuiltMonument {
                            kind: bo.get("kind").and_then(Value::as_str).unwrap_or("").to_string(),
                            completed_day: bo.get("completed_day").and_then(Value::as_i64).unwrap_or(0),
                            book_value: bo.get("book_value").and_then(Value::as_i64).unwrap_or(0),
                            contributors,
                            owner,
                            active,
                        });
                    }
                }
            }
            let mut daily = IndexMap::new();
            if let Some(dm) = mo.get("daily").and_then(Value::as_object) {
                for (k, v) in dm {
                    daily.insert(k.clone(), parse_good_map(Some(v.clone())));
                }
            }
            Some(MonumentsData { projects, built, daily })
        });

        let library = obj.remove("library");
        let machine_plan = obj.remove("machine_plan").unwrap_or_else(|| Value::Object(Map::new()));
        let extra_top = std::mem::take(obj);

        let mut st = SimState {
            day,
            days,
            seed,
            switches,
            start_wealth,
            compute_charged,
            next_building,
            next_order,
            next_message,
            seats,
            seat_casefold,
            buildings,
            bnum_to_idx,
            orders,
            open_orders,
            traders,
            today_open_traders: Vec::new(),
            today_announced_traders: Vec::new(),
            today_visible_traders: Vec::new(),
            messages,
            active_messages,
            tagged_messages,
            inbox_waiting,
            castle,
            monuments,
            library,
            machine_plan,
            extra_top,
            by_stl: vec![std::array::from_fn(|_| std::array::from_fn(|_| Vec::new())); n_seats],
            dirty_stl: vec![[[false; 5]; NUM_BTYPES]; n_seats],
            count_stl: vec![[[0i64; 5]; NUM_BTYPES]; n_seats],
            count_built: vec![[0i64; NUM_BTYPES]; n_seats],
            count_pending_build: vec![[0i64; NUM_BTYPES]; n_seats],
            count_pending_upg: vec![[[0i64; 5]; NUM_BTYPES]; n_seats],
            count_pending_total: vec![[0i64; NUM_BTYPES]; n_seats],
            seat_slots: vec![0i64; n_seats],
            seat_bld_bv: vec![0i64; n_seats],
            seat_house_active: vec![[0i64; 5]; n_seats],
            seat_house_need: vec![[0i64; NUM_STOCK_GOODS]; n_seats],
            shortage: 0,
            pending_bids: Vec::new(),
            today_hall_actions: vec![0i64; n_seats],
            today_order: Vec::new(),
            today_awake: Vec::new(),
            next_eid: 1,
            last_contested: HashMap::new(),
        };
        st.rebuild_building_indices();
        st
    }

    pub fn rebuild_building_indices(&mut self) {
        let goods: &[Good] = if self.switches.castle { &Good::STOCK_ALL } else { &Good::BASE_STOCK };
        for i in 0..self.buildings.len() {
            let b = &self.buildings[i];
            if !b.alive {
                continue;
            }
            let s = b.owner;
            let bt = b.btype as usize;
            let lvl = b.level as usize;
            self.by_stl[s][bt][lvl].push(b.bnum);
            self.count_stl[s][bt][lvl] += 1;
            if lvl >= 1 {
                self.count_built[s][bt] += 1;
            }
            match b.pending {
                Pending::Build => {
                    self.count_pending_build[s][bt] += 1;
                    self.count_pending_total[s][bt] += 1;
                    self.pending_bids.push(b.bnum);
                }
                Pending::Upgrade => {
                    self.count_pending_upg[s][bt][lvl] += 1;
                    self.count_pending_total[s][bt] += 1;
                    self.pending_bids.push(b.bnum);
                }
                Pending::None => {}
            }
            self.seat_bld_bv[s] += b.book_value();
            if b.btype == BType::House {
                if b.pending != Pending::Build {
                    let act = b.active.unwrap_or(0) as usize;
                    self.seat_house_active[s][act] += 1;
                }
                if lvl >= 1 {
                    if b.active.unwrap_or(0) < b.level {
                        self.shortage += 1;
                    }
                    for &g in goods {
                        let need = R::house_need_for_level(b.level as i64, g.as_str());
                        if need > 0 {
                            self.seat_house_need[s][g as usize] += need;
                        }
                    }
                }
            } else if lvl >= 1 {
                self.seat_slots[s] += R::slots_for_level(b.level as i64);
            }
        }
        // Sort initial buckets once so iteration is always in bnum ascending order
        for s in 0..self.seats.len() {
            for bt in 0..NUM_BTYPES {
                for lvl in 0..5 {
                    self.by_stl[s][bt][lvl].sort_unstable();
                }
            }
        }
        self.pending_bids.sort_unstable();
    }

    #[inline]
    pub fn ensure_stl_sorted(&mut self, seat: usize, bt: usize, lvl: usize) {
        if self.dirty_stl[seat][bt][lvl] {
            self.by_stl[seat][bt][lvl].sort_unstable();
            self.dirty_stl[seat][bt][lvl] = false;
        }
    }

    #[inline]
    pub fn get_building(&self, bnum: u32) -> Option<&Building> {
        let idx = *self.bnum_to_idx.get(bnum as usize)?;
        if idx == u32::MAX {
            None
        } else {
            let b = &self.buildings[idx as usize];
            if b.alive { Some(b) } else { None }
        }
    }

    #[inline]
    pub fn get_building_mut(&mut self, bnum: u32) -> Option<&mut Building> {
        let idx = *self.bnum_to_idx.get(bnum as usize)?;
        if idx == u32::MAX {
            None
        } else {
            let b = &mut self.buildings[idx as usize];
            if b.alive { Some(b) } else { None }
        }
    }

    /// Add a newly placed building (level=0, pending=Build).
    pub fn add_building(&mut self, owner: usize, btype: BType, cost: &[(Good, i64)]) -> u32 {
        let bnum = self.next_building;
        self.next_building += 1;
        if bnum as usize >= self.bnum_to_idx.len() {
            self.bnum_to_idx.resize(bnum as usize + 4096, u32::MAX);
        }
        let mut paid = [0i64; NUM_GOODS];
        let mut bv = 0i64;
        for &(g, q) in cost {
            paid[g as usize] = q;
            bv += q * g.price();
        }
        let idx = self.buildings.len() as u32;
        self.bnum_to_idx[bnum as usize] = idx;
        self.buildings.push(Building {
            bnum,
            owner,
            btype,
            level: 0,
            pending: Pending::Build,
            active: if btype == BType::House { Some(0) } else { None },
            staffed: 0,
            paid,
            alive: true,
        });
        let bt = btype as usize;
        self.by_stl[owner][bt][0].push(bnum);
        self.count_stl[owner][bt][0] += 1;
        self.count_pending_build[owner][bt] += 1;
        self.count_pending_total[owner][bt] += 1;
        self.seat_bld_bv[owner] += bv;
        self.pending_bids.push(bnum);
        bnum
    }

    pub fn start_upgrade(&mut self, bnum: u32, price: &[(Good, i64)]) {
        let idx = self.bnum_to_idx[bnum as usize] as usize;
        let b = &mut self.buildings[idx];
        let owner = b.owner;
        let bt = b.btype as usize;
        let lvl = b.level as usize;
        let mut bv_add = 0i64;
        for &(g, q) in price {
            b.paid[g as usize] += q;
            bv_add += q * g.price();
        }
        b.pending = Pending::Upgrade;
        self.count_pending_upg[owner][bt][lvl] += 1;
        self.count_pending_total[owner][bt] += 1;
        self.seat_bld_bv[owner] += bv_add;
        self.pending_bids.push(bnum);
    }

    pub fn demolish_building(&mut self, bnum: u32) -> (i64, [i64; NUM_STOCK_GOODS]) {
        let idx = self.bnum_to_idx[bnum as usize] as usize;
        let b = &mut self.buildings[idx];
        let owner = b.owner;
        let btype = b.btype;
        let bt = btype as usize;
        let lvl = b.level as usize;
        let act = b.active.unwrap_or(0) as usize;
        let bv = b.book_value();
        let mut refund = [0i64; NUM_STOCK_GOODS];
        let goods: &[Good] = if self.switches.castle { &Good::STOCK_ALL } else { &Good::BASE_STOCK };
        for &g in goods {
            refund[g as usize] = b.paid[g as usize] / 2;
        }
        b.alive = false;
        self.bnum_to_idx[bnum as usize] = u32::MAX;

        // Remove from by_stl[owner][bt][lvl]
        let vec = &mut self.by_stl[owner][bt][lvl];
        if let Some(pos) = vec.iter().position(|&x| x == bnum) {
            vec.swap_remove(pos);
            self.dirty_stl[owner][bt][lvl] = true;
        }
        self.count_stl[owner][bt][lvl] -= 1;
        if lvl >= 1 {
            self.count_built[owner][bt] -= 1;
        }
        self.seat_bld_bv[owner] -= bv;
        if btype == BType::House {
            self.seat_house_active[owner][act] -= 1;
            if lvl >= 1 {
                if act < lvl {
                    self.shortage -= 1;
                }
                for &g in goods {
                    let need = R::house_need_for_level(lvl as i64, g.as_str());
                    if need > 0 {
                        self.seat_house_need[owner][g as usize] -= need;
                    }
                }
            }
        } else if lvl >= 1 {
            self.seat_slots[owner] -= R::slots_for_level(lvl as i64);
        }
        if let Some(pos) = self.seats[owner].priority.iter().position(|&x| x == bnum) {
            self.seats[owner].priority.remove(pos);
        }
        (bv, refund)
    }

    pub fn complete_build(&mut self, bnum: u32) {
        let idx = self.bnum_to_idx[bnum as usize] as usize;
        let (owner, btype) = {
            let b = &mut self.buildings[idx];
            b.level = 1;
            b.pending = Pending::None;
            (b.owner, b.btype)
        };
        let bt = btype as usize;
        // Remove from lvl 0, add to lvl 1
        let v0 = &mut self.by_stl[owner][bt][0];
        if let Some(pos) = v0.iter().position(|&x| x == bnum) {
            v0.swap_remove(pos);
            self.dirty_stl[owner][bt][0] = true;
        }
        self.count_stl[owner][bt][0] -= 1;
        let v1 = &mut self.by_stl[owner][bt][1];
        if v1.last().map(|&last| bnum < last).unwrap_or(false) {
            self.dirty_stl[owner][bt][1] = true;
        }
        v1.push(bnum);
        self.count_stl[owner][bt][1] += 1;
        self.count_built[owner][bt] += 1;
        self.count_pending_build[owner][bt] -= 1;
        self.count_pending_total[owner][bt] -= 1;

        if btype == BType::House {
            self.seat_house_active[owner][0] += 1;
            self.shortage += 1; // active=0 < level=1
            self.seat_house_need[owner][Good::Bread as usize] += 1;
        } else {
            self.seat_slots[owner] += R::slots_for_level(1);
            self.seats[owner].priority.push(bnum);
        }
    }

    pub fn complete_upgrade(&mut self, bnum: u32) -> u8 {
        let idx = self.bnum_to_idx[bnum as usize] as usize;
        let (owner, btype, old_lvl, new_lvl, act) = {
            let b = &mut self.buildings[idx];
            let old = b.level;
            let nw = old + 1;
            b.level = nw;
            b.pending = Pending::None;
            (b.owner, b.btype, old as usize, nw as usize, b.active.unwrap_or(0) as usize)
        };
        let bt = btype as usize;
        let vo = &mut self.by_stl[owner][bt][old_lvl];
        if let Some(pos) = vo.iter().position(|&x| x == bnum) {
            vo.swap_remove(pos);
            self.dirty_stl[owner][bt][old_lvl] = true;
        }
        self.count_stl[owner][bt][old_lvl] -= 1;
        let vn = &mut self.by_stl[owner][bt][new_lvl];
        if vn.last().map(|&last| bnum < last).unwrap_or(false) {
            self.dirty_stl[owner][bt][new_lvl] = true;
        }
        vn.push(bnum);
        self.count_stl[owner][bt][new_lvl] += 1;
        self.count_pending_upg[owner][bt][old_lvl] -= 1;
        self.count_pending_total[owner][bt] -= 1;

        if btype == BType::House {
            let was_short = act < old_lvl;
            let now_short = act < new_lvl;
            if now_short && !was_short {
                self.shortage += 1;
            }
            let goods: &[Good] = if self.switches.castle { &Good::STOCK_ALL } else { &Good::BASE_STOCK };
            for &g in goods {
                let d = R::house_need_for_level(new_lvl as i64, g.as_str())
                    - R::house_need_for_level(old_lvl as i64, g.as_str());
                if d != 0 {
                    self.seat_house_need[owner][g as usize] += d;
                }
            }
        } else {
            self.seat_slots[owner] += R::slots_for_level(new_lvl as i64) - R::slots_for_level(old_lvl as i64);
        }
        new_lvl as u8
    }

    #[inline]
    pub fn on_house_active_change(&mut self, owner: usize, lvl: u8, old_a: u8, new_a: u8) {
        if old_a == new_a {
            return;
        }
        self.seat_house_active[owner][old_a as usize] -= 1;
        self.seat_house_active[owner][new_a as usize] += 1;
        let was_short = old_a < lvl;
        let now_short = new_a < lvl;
        if now_short && !was_short {
            self.shortage += 1;
        } else if !now_short && was_short {
            self.shortage -= 1;
        }
    }

    #[inline]
    pub fn count_ge(&self, seat: usize, bt: BType, lvl: i64) -> i64 {
        let b = bt as usize;
        if lvl <= 0 {
            return (0..=4).map(|l| self.count_stl[seat][b][l]).sum();
        }
        if lvl > 4 {
            return 0;
        }
        let l = lvl as usize;
        let mut tot: i64 = (l..=4).map(|k| self.count_stl[seat][b][k]).sum();
        if l == 1 {
            tot += self.count_pending_build[seat][b];
        } else {
            tot += self.count_pending_upg[seat][b][l - 1];
        }
        tot
    }

    #[inline]
    pub fn first_non_pending(&mut self, seat: usize, bt: BType, lvl: usize) -> Option<u32> {
        if lvl == 0 || lvl > 4 {
            return None;
        }
        let bti = bt as usize;
        self.ensure_stl_sorted(seat, bti, lvl);
        for &bnum in &self.by_stl[seat][bti][lvl] {
            let idx = self.bnum_to_idx[bnum as usize] as usize;
            let b = &self.buildings[idx];
            if b.alive && b.pending == Pending::None {
                return Some(bnum);
            }
        }
        None
    }

    #[inline]
    pub fn has_monument(&self, kind: &str) -> bool {
        self.monuments
            .as_ref()
            .map(|m| m.built.iter().any(|x| x.kind == kind))
            .unwrap_or(false)
    }

    #[inline]
    pub fn monument_count(&self, kind: &str) -> i64 {
        self.monuments
            .as_ref()
            .map(|m| m.built.iter().filter(|x| x.kind == kind).count() as i64)
            .unwrap_or(0)
    }

    #[inline]
    pub fn shared_actions(&self) -> i64 {
        let mut base = self.switches.shared_actions;
        if let Some(ref mons) = self.monuments {
            if mons.built.iter().any(|m| m.kind == "town hall" && m.completed_day < self.day) {
                base += 1;
            }
        }
        base
    }

    #[inline]
    pub fn resolve_seat(&self, raw: &str) -> Option<usize> {
        let k = raw.trim().trim_start_matches('@').to_lowercase();
        self.seat_casefold.get(&k).copied()
    }

    #[inline]
    pub fn receive_coin(&mut self, seat: usize, n: i64) -> i64 {
        let s = &mut self.seats[seat];
        let repay = s.debt.min(n);
        s.debt -= repay;
        s.coin += n - repay;
        repay
    }

    #[inline]
    pub fn listing_available(&self, other: usize, g: Good) -> i64 {
        let s = &self.seats[other];
        let Some(l) = s.listings.get(&g) else { return 0; };
        let held = if g == Good::Coin { s.coin } else { s.stock[g as usize] };
        l.remaining.min((held - l.keep).max(0))
    }

    pub fn wealth(&self) -> i64 {
        let mut total = 0i64;
        for (si, s) in self.seats.iter().enumerate() {
            total += s.coin - s.debt + self.seat_bld_bv[si];
            for g in Good::STOCK_ALL {
                let q = s.stock[g as usize];
                if q != 0 {
                    total += q * g.price();
                }
            }
        }
        for &onum in &self.open_orders {
            if let Some(o) = self.orders.get(&onum) {
                for bag in o.escrow.values() {
                    for (&g, &q) in bag {
                        total += q * g.price();
                    }
                }
            }
        }
        if let Some(ref c) = self.castle {
            total += c.book_value;
            for bag in c.escrow.values() {
                for (&g, &q) in bag {
                    total += q * g.price();
                }
            }
        }
        if let Some(ref mons) = self.monuments {
            for m in &mons.built {
                total += m.book_value;
            }
            for proj in mons.projects.values() {
                for bag in proj.escrow.values() {
                    for (&g, &q) in bag {
                        total += q * g.price();
                    }
                }
            }
        }
        total
    }

    #[inline]
    pub fn score(&self) -> i64 {
        let cc = if self.switches.thrift {
            self.switches.compute_price * self.compute_charged
        } else {
            0
        };
        self.wealth() - self.start_wealth - cc
    }

    pub fn shortage_total(&self) -> i64 {
        let mut sh = self.shortage;
        if let Some(ref mons) = self.monuments {
            for m in &mons.built {
                if m.kind == "great house" {
                    if let Some(ref act) = m.active {
                        for &a in act {
                            if (a as i64) < R::HOUSE_MAX_LEVEL {
                                sh += 1;
                            }
                        }
                    }
                }
            }
        }
        sh
    }

    pub fn house_need_of(&self, seat: usize, g: Good) -> i64 {
        if g == Good::Coin {
            return 0;
        }
        let mut need = self.seat_house_need[seat][g as usize];
        if let Some(ref mons) = self.monuments {
            let gh_need = R::GREAT_HOUSE_EQUIVALENT * R::house_need_for_level(R::HOUSE_MAX_LEVEL, g.as_str());
            if gh_need > 0 {
                for m in &mons.built {
                    if m.kind == "great house" && m.owner == seat {
                        need += gh_need;
                    }
                }
            }
        }
        need
    }

    pub fn refresh_today_traders(&mut self) {
        self.today_open_traders.clear();
        self.today_announced_traders.clear();
        self.today_visible_traders.clear();
        let day = self.day;
        let mut wt_days: Vec<i64> = Vec::new();
        if let Some(ref mons) = self.monuments {
            for m in &mons.built {
                if m.kind == "watchtower" && m.completed_day < day {
                    wt_days.push(m.completed_day);
                }
            }
            wt_days.sort_unstable();
        }
        for (&vnum, t) in &self.traders {
            if day > t.close {
                continue;
            }
            if day >= t.open {
                self.today_open_traders.push(vnum);
                self.today_visible_traders.push(vnum);
            } else {
                let earliest = t.min_announce.unwrap_or(1).max(1);
                let mut eff = t.announce.max(earliest);
                for (i, &cday) in wt_days.iter().enumerate() {
                    let cand = earliest.max(cday + 1).max(t.announce - ((i as i64) + 1) * R::WATCHTOWER_NOTICE);
                    if cand < eff {
                        eff = cand;
                    }
                }
                if eff <= day {
                    if t.open <= t.close {
                        self.today_announced_traders.push(vnum);
                    }
                    self.today_visible_traders.push(vnum);
                }
            }
        }
    }

    pub fn effective_announce(&self, t: &TraderData) -> i64 {
        let earliest = t.min_announce.unwrap_or(1).max(1);
        let mut best = t.announce.max(earliest);
        let Some(ref mons) = self.monuments else { return best; };
        let mut wt_days: Vec<i64> = mons
            .built
            .iter()
            .filter(|m| m.kind == "watchtower" && m.completed_day < self.day)
            .map(|m| m.completed_day)
            .collect();
        wt_days.sort_unstable();
        for (i, cday) in wt_days.into_iter().enumerate() {
            let cand = earliest.max(cday + 1).max(t.announce - ((i as i64) + 1) * R::WATCHTOWER_NOTICE);
            if cand < best {
                best = cand;
            }
        }
        best
    }

    pub fn trader_available(&self, t: &TraderData, g: Good) -> i64 {
        if self.day < t.open || self.day > t.close {
            return 0;
        }
        let Some(&q) = t.quota.get(&g) else { return 0; };
        let total = if t.flat {
            let days = t.close - t.open + 1;
            let elapsed = self.day - t.open + 1;
            (q * elapsed) / days
        } else {
            q
        };
        let sold = *t.sold.get(&g).unwrap_or(&0);
        (total - sold).max(0)
    }

    pub fn standing_trader_avail(&self, vid: &str, g: Good) -> Option<(i64, i64)> {
        let mons = self.monuments.as_ref()?;
        let n = self.seats.len() as i64;
        if vid == "tavern" {
            if g != Good::Wine || !mons.built.iter().any(|m| m.kind == "tavern" && m.completed_day < self.day) {
                return None;
            }
            let sold = mons.daily.get("tavern").and_then(|d| d.get(&g)).copied().unwrap_or(0);
            let avail = (R::TAVERN_QUOTA_PER_SEAT * n - sold).max(0);
            return Some((R::TAVERN_PRICE, avail));
        }
        if vid == "pilgrims" {
            if (g != Good::Bread && g != Good::Wine)
                || !mons.built.iter().any(|m| m.kind == "temple" && m.completed_day < self.day)
            {
                return None;
            }
            let price = if g == Good::Bread { 7 } else { 14 };
            let sold = mons.daily.get("pilgrims").and_then(|d| d.get(&g)).copied().unwrap_or(0);
            let avail = (R::PILGRIMS_QUOTA_PER_SEAT * n - sold).max(0);
            return Some((price, avail));
        }
        None
    }

    /// Serialize exact canonical JSON state matching Python `eridu/engine.py`.
    pub fn to_json(&self) -> Value {
        let goods_list: &[Good] = if self.switches.castle { &Good::STOCK_ALL } else { &Good::BASE_STOCK };
        let mut root = Map::new();
        root.insert("day".into(), Value::from(self.day));
        root.insert("seed".into(), Value::String(self.seed.clone()));
        root.insert("days".into(), Value::from(self.days));
        root.insert(
            "seats".into(),
            Value::Array(self.seats.iter().map(|s| Value::String(s.name.clone())).collect()),
        );

        let mut seat_obj = Map::new();
        let mut log_obj = Map::new();
        for s in &self.seats {
            let mut st_map = Map::new();
            for &g in goods_list {
                st_map.insert(g.as_str().into(), Value::from(s.stock[g as usize]));
            }
            let mut l_map = Map::new();
            for (&g, l) in &s.listings {
                let mut lo = Map::new();
                lo.insert("remaining".into(), Value::from(l.remaining));
                lo.insert("keep".into(), Value::from(l.keep));
                l_map.insert(g.as_str().into(), Value::Object(lo));
            }
            let mut so = Map::new();
            so.insert("coin".into(), Value::from(s.coin));
            so.insert("debt".into(), Value::from(s.debt));
            so.insert("stock".into(), Value::Object(st_map));
            so.insert(
                "priority".into(),
                Value::Array(s.priority.iter().map(|&b| Value::String(format!("b{b}"))).collect()),
            );
            so.insert("listings".into(), Value::Object(l_map));
            so.insert("note".into(), Value::String(s.note.clone()));
            so.insert(
                "subscribe".into(),
                Value::Array(s.subscribe.iter().cloned().map(Value::String).collect()),
            );
            so.insert("post".into(), s.post.clone());
            so.insert("workers".into(), Value::from(s.workers));
            so.insert("notices".into(), Value::Array(s.notices.clone()));
            so.insert("auto".into(), auto_to_json(&s.auto));
            seat_obj.insert(s.name.clone(), Value::Object(so));
            log_obj.insert(s.name.clone(), Value::Array(s.log.clone()));
        }
        root.insert("seat".into(), Value::Object(seat_obj));

        let mut blds_obj = Map::new();
        for b in &self.buildings {
            if !b.alive {
                continue;
            }
            let bid = format!("b{}", b.bnum);
            let mut paid_obj = Map::new();
            for g in Good::ALL {
                let q = b.paid[g as usize];
                if q != 0 {
                    paid_obj.insert(g.as_str().into(), Value::from(q));
                }
            }
            let mut bo = Map::new();
            bo.insert("id".into(), Value::String(bid.clone()));
            bo.insert("owner".into(), Value::String(self.seats[b.owner].name.clone()));
            bo.insert("type".into(), Value::String(b.btype.as_str().into()));
            bo.insert("level".into(), Value::from(b.level));
            bo.insert(
                "pending".into(),
                match b.pending {
                    Pending::None => Value::Null,
                    Pending::Build => Value::String("build".into()),
                    Pending::Upgrade => Value::String("upgrade".into()),
                },
            );
            bo.insert("paid".into(), Value::Object(paid_obj));
            bo.insert("active".into(), b.active.map(Value::from).unwrap_or(Value::Null));
            bo.insert("staffed".into(), Value::from(b.staffed));
            blds_obj.insert(bid, Value::Object(bo));
        }
        root.insert("buildings".into(), Value::Object(blds_obj));
        root.insert("switches".into(), Value::Object(self.switches.raw.clone()));
        root.insert("next_building".into(), Value::from(self.next_building));

        let mut ord_obj = Map::new();
        for o in self.orders.values() {
            let mut oo = Map::new();
            oo.insert("id".into(), Value::String(o.id.clone()));
            oo.insert("opened".into(), Value::from(o.opened));
            oo.insert("deadline".into(), Value::from(o.deadline));
            oo.insert("basket".into(), good_map_to_json(&o.basket));
            oo.insert("delivered".into(), good_map_to_json(&o.delivered));
            oo.insert("escrow".into(), seat_good_map_to_json(&o.escrow, &self.seats));
            let mut fm = Map::new();
            for (&si, &(d, t)) in &o.first {
                fm.insert(self.seats[si].name.clone(), Value::Array(vec![Value::from(d), Value::from(t)]));
            }
            oo.insert("first".into(), Value::Object(fm));
            oo.insert("status".into(), Value::String(o.status.clone()));
            if let Some(ref po) = o.payout {
                let mut pm = Map::new();
                for (&si, &c) in po {
                    pm.insert(self.seats[si].name.clone(), Value::from(c));
                }
                oo.insert("payout".into(), Value::Object(pm));
            }
            ord_obj.insert(o.id.clone(), Value::Object(oo));
        }
        root.insert("orders".into(), Value::Object(ord_obj));
        root.insert("next_order".into(), Value::from(self.next_order));

        let mut msg_obj = Map::new();
        for m in self.messages.values() {
            let mut mo = m.extra.clone();
            mo.insert("id".into(), Value::String(m.id.clone()));
            mo.insert("from".into(), Value::String(self.seats[m.from].name.clone()));
            mo.insert("day".into(), Value::from(m.day));
            mo.insert("text".into(), Value::String(m.text.clone()));
            mo.insert("broadcast".into(), Value::Bool(m.broadcast));
            mo.insert(
                "to".into(),
                Value::Array(m.to.iter().map(|&si| Value::String(self.seats[si].name.clone())).collect()),
            );
            mo.insert("due".into(), Value::from(m.due));
            mo.insert("source".into(), Value::String(m.source.clone()));
            if let Some(ref p) = m.policy {
                mo.insert("policy".into(), Value::String(p.clone()));
            }
            if m.group {
                mo.insert("group".into(), Value::Bool(true));
            }
            let mut dm = Map::new();
            for (&si, st) in &m.delivery {
                dm.insert(self.seats[si].name.clone(), Value::String(st.clone()));
            }
            mo.insert("delivery".into(), Value::Object(dm));
            if !m.waits.is_empty() {
                let mut wm = Map::new();
                for (&si, &w) in &m.waits {
                    wm.insert(self.seats[si].name.clone(), Value::from(w));
                }
                mo.insert("waits".into(), Value::Object(wm));
            }
            if !m.shown_day.is_empty() {
                let mut sm = Map::new();
                for (&si, &d) in &m.shown_day {
                    sm.insert(self.seats[si].name.clone(), Value::from(d));
                }
                mo.insert("shown_day".into(), Value::Object(sm));
            }
            if let Some((ref tk, tg, tn)) = m.tag {
                let mut to = Map::new();
                to.insert("kind".into(), Value::String(tk.clone()));
                to.insert("good".into(), Value::String(tg.as_str().into()));
                to.insert("number".into(), Value::from(tn));
                mo.insert("tag".into(), Value::Object(to));
            }
            if m.filled {
                mo.insert("filled".into(), Value::Bool(true));
            }
            if let Some(fd) = m.filled_day {
                mo.insert("filled_day".into(), Value::from(fd));
            }
            msg_obj.insert(m.id.clone(), Value::Object(mo));
        }
        root.insert("messages".into(), Value::Object(msg_obj));
        root.insert("next_message".into(), Value::from(self.next_message));
        root.insert("log".into(), Value::Object(log_obj));

        let mut tr_obj = Map::new();
        for t in self.traders.values() {
            let mut to = t.extra.clone();
            to.insert("id".into(), Value::String(t.id.clone()));
            to.insert("announce".into(), Value::from(t.announce));
            if let Some(ma) = t.min_announce {
                to.insert("min_announce".into(), Value::from(ma));
            }
            to.insert("open".into(), Value::from(t.open));
            to.insert("close".into(), Value::from(t.close));
            to.insert("price".into(), good_map_to_json(&t.price));
            to.insert("quota".into(), good_map_to_json(&t.quota));
            to.insert("sold".into(), good_map_to_json(&t.sold));
            if !t.premium.is_empty() {
                to.insert("premium".into(), good_map_to_json(&t.premium));
            }
            if t.flat {
                to.insert("flat".into(), Value::Bool(true));
            }
            tr_obj.insert(t.id.clone(), Value::Object(to));
        }
        root.insert("traders".into(), Value::Object(tr_obj));

        if let Some(ref c) = self.castle {
            let mut co = Map::new();
            co.insert("level".into(), Value::from(c.level));
            co.insert("bill".into(), good_map_to_json(&c.bill));
            co.insert("delivered".into(), good_map_to_json(&c.delivered));
            co.insert("escrow".into(), seat_good_map_to_json(&c.escrow, &self.seats));
            co.insert("book_value".into(), Value::from(c.book_value));
            root.insert("castle".into(), Value::Object(co));
        }
        if let Some(ref mons) = self.monuments {
            let mut mo = Map::new();
            let mut pm = Map::new();
            for (k, p) in &mons.projects {
                let mut po = Map::new();
                po.insert("kind".into(), Value::String(p.kind.clone()));
                po.insert("opened_day".into(), Value::from(p.opened_day));
                po.insert("opener".into(), Value::String(self.seats[p.opener].name.clone()));
                po.insert("bill".into(), good_map_to_json(&p.bill));
                po.insert("delivered".into(), good_map_to_json(&p.delivered));
                po.insert("escrow".into(), seat_good_map_to_json(&p.escrow, &self.seats));
                po.insert(
                    "contributors".into(),
                    Value::Array(p.contributors.iter().map(|&si| Value::String(self.seats[si].name.clone())).collect()),
                );
                pm.insert(k.clone(), Value::Object(po));
            }
            mo.insert("projects".into(), Value::Object(pm));
            let built_arr: Vec<Value> = mons
                .built
                .iter()
                .map(|m| {
                    let mut bo = Map::new();
                    bo.insert("kind".into(), Value::String(m.kind.clone()));
                    bo.insert("completed_day".into(), Value::from(m.completed_day));
                    bo.insert("book_value".into(), Value::from(m.book_value));
                    bo.insert(
                        "contributors".into(),
                        Value::Array(m.contributors.iter().map(|&si| Value::String(self.seats[si].name.clone())).collect()),
                    );
                    bo.insert("owner".into(), Value::String(self.seats[m.owner].name.clone()));
                    if let Some(ref a) = m.active {
                        bo.insert("active".into(), Value::Array(a.iter().map(|&x| Value::from(x)).collect()));
                    }
                    Value::Object(bo)
                })
                .collect();
            mo.insert("built".into(), Value::Array(built_arr));
            let mut dm = Map::new();
            for (k, gm) in &mons.daily {
                dm.insert(k.clone(), good_map_to_json(gm));
            }
            mo.insert("daily".into(), Value::Object(dm));
            root.insert("monuments".into(), Value::Object(mo));
        }
        if let Some(ref lib) = self.library {
            root.insert("library".into(), lib.clone());
        }
        if !self.machine_plan.as_object().map(|m| m.is_empty()).unwrap_or(true) {
            root.insert("machine_plan".into(), self.machine_plan.clone());
        }
        root.insert("start_wealth".into(), Value::from(self.start_wealth));
        root.insert("compute_charged".into(), Value::from(self.compute_charged));
        for (k, v) in &self.extra_top {
            root.insert(k.clone(), v.clone());
        }
        Value::Object(root)
    }
}

fn parse_good_map(v: Option<Value>) -> IndexMap<Good, i64> {
    let mut out = IndexMap::new();
    if let Some(Value::Object(m)) = v {
        for (k, val) in m {
            if let Some(g) = Good::from_str_any(&k) {
                out.insert(g, val.as_i64().unwrap_or(0));
            }
        }
    }
    out
}

fn parse_seat_good_map(v: Option<&Value>, seat_map: &HashMap<String, usize>) -> IndexMap<usize, IndexMap<Good, i64>> {
    let mut out = IndexMap::new();
    if let Some(m) = v.and_then(Value::as_object) {
        for (sn, bag) in m {
            if let Some(&si) = seat_map.get(&sn.to_lowercase()) {
                out.insert(si, parse_good_map(Some(bag.clone())));
            }
        }
    }
    out
}

fn good_map_to_json(m: &IndexMap<Good, i64>) -> Value {
    let mut out = Map::new();
    for (&g, &q) in m {
        out.insert(g.as_str().into(), Value::from(q));
    }
    Value::Object(out)
}

fn seat_good_map_to_json(m: &IndexMap<usize, IndexMap<Good, i64>>, seats: &[SeatData]) -> Value {
    let mut out = Map::new();
    for (&si, gm) in m {
        out.insert(seats[si].name.clone(), good_map_to_json(gm));
    }
    Value::Object(out)
}

fn parse_auto(mut a: Map<String, Value>) -> AutoData {
    let mut flags = IndexMap::new();
    if let Some(Value::Object(fm)) = a.remove("flags") {
        for (k, v) in fm {
            flags.insert(
                k,
                FlagState {
                    raised: v.get("raised").and_then(Value::as_bool).unwrap_or(false),
                    version: v.get("version").and_then(Value::as_i64).unwrap_or(0),
                },
            );
        }
    }
    let mut flag_pending = BTreeMap::new();
    if let Some(Value::Object(fp)) = a.remove("flag_pending") {
        for (k, v) in fp {
            flag_pending.insert(k, v.as_bool().unwrap_or(false));
        }
    }
    let mut give_pending = BTreeMap::new();
    if let Some(Value::Object(gp)) = a.remove("give_pending") {
        for (k, v) in gp {
            give_pending.insert(k, v.as_i64().unwrap_or(0));
        }
    }
    let mut give_policy = BTreeMap::new();
    if let Some(Value::Object(gp)) = a.remove("give_policy") {
        for (k, v) in gp {
            give_policy.insert(k, v.as_i64().unwrap_or(0));
        }
    }
    let machine = a
        .remove("machine")
        .and_then(|v| match v { Value::Object(m) => Some(parse_machine(m)), _ => None });

    AutoData {
        signals_legacy: a.remove("signals").unwrap_or_else(|| Value::Array(Vec::new())),
        signals_v: a.remove("signals_v").and_then(|v| v.as_i64()).unwrap_or(0),
        policies_legacy: a.remove("policies").unwrap_or_else(|| Value::Array(Vec::new())),
        policies_v: a.remove("policies_v").and_then(|v| v.as_i64()).unwrap_or(0),
        pending: a.remove("pending").and_then(|v| match v { Value::Object(m) => Some(m), _ => None }).unwrap_or_default(),
        values: a.remove("values").unwrap_or_else(|| Value::Object(Map::new())),
        rose: a.remove("rose").unwrap_or_else(|| Value::Array(Vec::new())),
        fresh: a.remove("fresh").and_then(|v| v.as_bool()).unwrap_or(false),
        flags,
        flag_pending,
        wake_policy: a.remove("wake_policy").and_then(|v| if v.is_null() { None } else { Some(v) }),
        sleep: a.remove("sleep").and_then(|v| if v.is_null() { None } else { Some(v) }),
        sleep_pending: a.remove("sleep_pending").and_then(|v| if v.is_null() { None } else { Some(v) }),
        awake: a.remove("awake").and_then(|v| v.as_bool()).unwrap_or(true),
        fired: a.remove("fired").unwrap_or_else(|| Value::Object(Map::new())),
        effort: a.remove("effort").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_else(|| "medium".into()),
        effort_next: a.remove("effort_next").and_then(|v| v.as_str().map(str::to_string)),
        balance: a.remove("balance").and_then(|v| v.as_i64()).unwrap_or(0),
        bonus: a.remove("bonus").and_then(|v| v.as_i64()).unwrap_or(0),
        give_pending,
        plan: a.remove("plan").and_then(|v| if v.is_null() { None } else { Some(v) }),
        ledger: a.remove("ledger").and_then(|v| match v { Value::Array(arr) => Some(arr), _ => None }).unwrap_or_default(),
        flag_fired: a.remove("flag_fired").unwrap_or_else(|| Value::Array(Vec::new())),
        give_policy,
        wake_effort: a.remove("wake_effort").and_then(|v| v.as_str().map(str::to_string)),
        trigger: a.remove("trigger").and_then(|v| v.as_str().map(str::to_string)),
        policy_wake_day: a.remove("policy_wake_day").and_then(|v| v.as_i64()),
        free_wake: a.remove("free_wake").and_then(|v| v.as_bool()).unwrap_or(false),
        machine,
    }
}

fn parse_machine(mut m: Map<String, Value>) -> MachineData {
    let mut signals = IndexMap::new();
    let mut sig_name_to_id = HashMap::new();
    if let Some(Value::Object(sm)) = m.remove("signals") {
        for (sid, mut sv) in sm {
            let so = sv.as_object_mut().unwrap();
            let name = so.remove("name").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
            sig_name_to_id.insert(name.clone(), sid.clone());
            let kind = so.remove("kind").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
            let version = so.remove("version").and_then(|v| v.as_i64()).unwrap_or(0);
            let expr_raw = so.remove("expr");
            let initial = so.remove("initial");
            let value = json_to_val_opt(so.remove("value").as_ref());
            let prev_value = json_to_val_opt(so.remove("prev_value").as_ref());
            let live_value = json_to_val_opt(so.remove("live_value").as_ref());
            let next_value = json_to_val_opt(so.remove("next_value").as_ref());
            let start_value = json_to_val_opt(so.remove("start_value").as_ref());
            let yesterday = so.remove("yesterday").unwrap_or(Value::Null);
            let rose = so.remove("rose").and_then(|v| v.as_bool()).unwrap_or(false);
            let fresh = so.remove("fresh").and_then(|v| v.as_bool()).unwrap_or(false);
            let broken = so.remove("broken").and_then(|v| v.as_bool()).unwrap_or(false);
            let error = so.remove("error").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
            let cycle_fallback = so.remove("cycle_fallback").and_then(|v| v.as_bool()).unwrap_or(false);
            let eval_eid = so.remove("eval_eid").and_then(|v| v.as_str().map(str::to_string));
            let prev_eid = so.remove("prev_eid").and_then(|v| v.as_str().map(str::to_string));
            let last_write_eid = so.remove("last_write_eid").and_then(|v| v.as_str().map(str::to_string));
            let last_write_day = so.remove("last_write_day").and_then(|v| v.as_i64());
            let import_ref = so.remove("import").and_then(|v| v.as_str().map(str::to_string));
            let import_author = so.remove("import_author").and_then(|v| v.as_str().map(str::to_string));
            let import_broken = so.remove("import_broken").and_then(|v| v.as_bool()).unwrap_or(false);
            let import_error = so.remove("import_error").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
            so.remove("id");
            signals.insert(
                sid.clone(),
                SignalData {
                    sid,
                    name,
                    kind,
                    version,
                    expr_raw,
                    initial,
                    value,
                    prev_value,
                    live_value,
                    next_value,
                    start_value,
                    yesterday,
                    rose,
                    fresh,
                    broken,
                    error,
                    cycle_fallback,
                    eval_eid,
                    prev_eid,
                    last_write_eid,
                    last_write_day,
                    import_ref,
                    import_author,
                    import_broken,
                    import_error,
                    extra: std::mem::take(so),
                    staged_writes: Vec::new(),
                },
            );
        }
    }

    let mut policies = IndexMap::new();
    let mut pol_name_to_id = HashMap::new();
    if let Some(Value::Object(pm)) = m.remove("policies") {
        for (pid, mut pv) in pm {
            let po = pv.as_object_mut().unwrap();
            let name = po.remove("name").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
            pol_name_to_id.insert(name.clone(), pid.clone());
            let version = po.remove("version").and_then(|v| v.as_i64()).unwrap_or(0);
            let when_raw = po.remove("when").unwrap_or(Value::Bool(false));
            let do_raw = po
                .remove("do")
                .and_then(|v| match v { Value::Array(a) => Some(a), _ => None })
                .unwrap_or_default();
            let else_raw = po
                .remove("else")
                .and_then(|v| match v { Value::Array(a) => Some(a), _ => None })
                .unwrap_or_default();
            let writes_do = write_indices(&do_raw);
            let writes_else = write_indices(&else_raw);
            let do_is_program = is_program_steps(&do_raw);
            let else_is_program = is_program_steps(&else_raw);
            let import_ref = po.remove("import").and_then(|v| v.as_str().map(str::to_string));
            let import_author = po.remove("import_author").and_then(|v| v.as_str().map(str::to_string));
            let import_broken = po.remove("import_broken").and_then(|v| v.as_bool()).unwrap_or(false);
            let import_error = po.remove("import_error").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
            po.remove("id");
            po.remove("writes");
            policies.insert(
                pid.clone(),
                PolicyData {
                    pid,
                    name,
                    version,
                    when_raw,
                    do_raw,
                    else_raw,
                    writes_do,
                    writes_else,
                    do_is_program,
                    else_is_program,
                    import_ref,
                    import_author,
                    import_broken,
                    import_error,
                    extra: std::mem::take(po),
                },
            );
        }
    }

    let policy_order: Vec<String> = m
        .remove("policy_order")
        .and_then(|v| match v { Value::Array(a) => Some(a.into_iter().filter_map(|x| x.as_str().map(str::to_string)).collect()), _ => None })
        .unwrap_or_default();
    let mut reserves = [0i64; NUM_GOODS];
    if let Some(Value::Object(rm)) = m.remove("reserves") {
        for (gk, qv) in rm {
            if let Some(g) = Good::from_str_any(&gk) {
                reserves[g as usize] = qv.as_i64().unwrap_or(0);
            }
        }
    }
    let nodes_used = m.remove("nodes_used").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let nodes_used_yesterday = m.remove("nodes_used_yesterday").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let budget_hit = m.remove("budget_hit").and_then(|v| v.as_bool()).unwrap_or(false);
    let budget_hit_yesterday = m.remove("budget_hit_yesterday").and_then(|v| v.as_bool()).unwrap_or(false);
    let paused: Vec<String> = m
        .remove("paused")
        .and_then(|v| match v { Value::Array(a) => Some(a.into_iter().filter_map(|x| x.as_str().map(str::to_string)).collect()), _ => None })
        .unwrap_or_default();
    let mut history = IndexMap::new();
    if let Some(Value::Object(hm)) = m.remove("history") {
        for (k, v) in hm {
            if let Value::Array(a) = v {
                history.insert(k, a);
            }
        }
    }
    let mut refused = IndexMap::new();
    if let Some(Value::Object(rm)) = m.remove("refused") {
        for (k, v) in rm {
            if let Value::Array(a) = v {
                refused.insert(k, a.into_iter().filter_map(|x| x.as_i64()).collect());
            }
        }
    }
    let mut refused_by_reason = IndexMap::new();
    if let Some(Value::Object(rb)) = m.remove("refused_by_reason") {
        for (pid, cats) in rb {
            let mut cm = IndexMap::new();
            if let Value::Object(co) = cats {
                for (rk, arr) in co {
                    if let Value::Array(a) = arr {
                        cm.insert(rk, a.into_iter().filter_map(|x| x.as_i64()).collect());
                    }
                }
            }
            refused_by_reason.insert(pid, cm);
        }
    }
    let problems = m.remove("problems");
    let broke = m
        .remove("broke")
        .and_then(|v| match v { Value::Array(a) => Some(a), _ => None });
    let wake_pending = m.remove("wake_pending").and_then(|v| if v.is_null() { None } else { Some(v) });
    let pending_patch = m.remove("pending_patch").and_then(|v| if v.is_null() { None } else { Some(v) });

    MachineData {
        signals,
        sig_name_to_id,
        policies,
        pol_name_to_id,
        policy_order,
        reserves,
        nodes_used,
        nodes_used_yesterday,
        budget_hit,
        budget_hit_yesterday,
        paused,
        history,
        refused,
        refused_by_reason,
        problems,
        broke,
        wake_pending,
        pending_patch,
        extra: m,
    }
}

fn auto_to_json(a: &AutoData) -> Value {
    let mut out = Map::new();
    out.insert("signals".into(), a.signals_legacy.clone());
    out.insert("signals_v".into(), Value::from(a.signals_v));
    out.insert("policies".into(), a.policies_legacy.clone());
    out.insert("policies_v".into(), Value::from(a.policies_v));
    out.insert("pending".into(), Value::Object(a.pending.clone()));
    out.insert("values".into(), a.values.clone());
    out.insert("rose".into(), a.rose.clone());
    out.insert("fresh".into(), Value::Bool(a.fresh));
    let mut fm = Map::new();
    for (k, f) in &a.flags {
        let mut fo = Map::new();
        fo.insert("raised".into(), Value::Bool(f.raised));
        fo.insert("version".into(), Value::from(f.version));
        fm.insert(k.clone(), Value::Object(fo));
    }
    out.insert("flags".into(), Value::Object(fm));
    let mut fp = Map::new();
    for (k, &v) in &a.flag_pending {
        fp.insert(k.clone(), Value::Bool(v));
    }
    out.insert("flag_pending".into(), Value::Object(fp));
    out.insert("wake_policy".into(), a.wake_policy.clone().unwrap_or(Value::Null));
    out.insert("sleep".into(), a.sleep.clone().unwrap_or(Value::Null));
    out.insert("sleep_pending".into(), a.sleep_pending.clone().unwrap_or(Value::Null));
    out.insert("awake".into(), Value::Bool(a.awake));
    out.insert("fired".into(), a.fired.clone());
    out.insert("effort".into(), Value::String(a.effort.clone()));
    out.insert("effort_next".into(), a.effort_next.clone().map(Value::String).unwrap_or(Value::Null));
    out.insert("balance".into(), Value::from(a.balance));
    out.insert("bonus".into(), Value::from(a.bonus));
    let mut gp = Map::new();
    for (k, &v) in &a.give_pending {
        gp.insert(k.clone(), Value::from(v));
    }
    out.insert("give_pending".into(), Value::Object(gp));
    out.insert("plan".into(), a.plan.clone().unwrap_or(Value::Null));
    out.insert("ledger".into(), Value::Array(a.ledger.clone()));
    out.insert("flag_fired".into(), a.flag_fired.clone());
    let mut gpol = Map::new();
    for (k, &v) in &a.give_policy {
        gpol.insert(k.clone(), Value::from(v));
    }
    out.insert("give_policy".into(), Value::Object(gpol));
    out.insert("wake_effort".into(), a.wake_effort.clone().map(Value::String).unwrap_or(Value::Null));
    out.insert("trigger".into(), a.trigger.clone().map(Value::String).unwrap_or(Value::Null));
    out.insert("policy_wake_day".into(), a.policy_wake_day.map(Value::from).unwrap_or(Value::Null));
    out.insert("free_wake".into(), Value::Bool(a.free_wake));
    if let Some(ref m) = a.machine {
        out.insert("machine".into(), machine_to_json(m));
    }
    Value::Object(out)
}

fn machine_to_json(m: &MachineData) -> Value {
    let mut out = m.extra.clone();
    let mut sm = Map::new();
    for (sid, s) in &m.signals {
        let mut so = s.extra.clone();
        so.insert("id".into(), Value::String(s.sid.clone()));
        so.insert("name".into(), Value::String(s.name.clone()));
        so.insert("kind".into(), Value::String(s.kind.clone()));
        so.insert("version".into(), Value::from(s.version));
        if let Some(ref ex) = s.expr_raw {
            so.insert("expr".into(), ex.clone());
        }
        if let Some(ref init) = s.initial {
            so.insert("initial".into(), init.clone());
        }
        so.insert("value".into(), val_opt_to_json(&s.value));
        so.insert("prev_value".into(), val_opt_to_json(&s.prev_value));
        so.insert("live_value".into(), val_opt_to_json(&s.live_value));
        so.insert("next_value".into(), val_opt_to_json(&s.next_value));
        so.insert("start_value".into(), val_opt_to_json(&s.start_value));
        if !s.yesterday.is_null() {
            so.insert("yesterday".into(), s.yesterday.clone());
        }
        so.insert("rose".into(), Value::Bool(s.rose));
        so.insert("fresh".into(), Value::Bool(s.fresh));
        so.insert("broken".into(), Value::Bool(s.broken));
        so.insert("error".into(), Value::String(s.error.clone()));
        so.insert("cycle_fallback".into(), Value::Bool(s.cycle_fallback));
        so.insert("eval_eid".into(), s.eval_eid.clone().map(Value::String).unwrap_or(Value::Null));
        so.insert("prev_eid".into(), s.prev_eid.clone().map(Value::String).unwrap_or(Value::Null));
        if let Some(ref lw) = s.last_write_eid {
            so.insert("last_write_eid".into(), Value::String(lw.clone()));
        }
        if let Some(ld) = s.last_write_day {
            so.insert("last_write_day".into(), Value::from(ld));
        }
        if let Some(ref ir) = s.import_ref {
            so.insert("import".into(), Value::String(ir.clone()));
        }
        if let Some(ref ia) = s.import_author {
            so.insert("import_author".into(), Value::String(ia.clone()));
        }
        if s.import_broken {
            so.insert("import_broken".into(), Value::Bool(true));
        }
        if !s.import_error.is_empty() {
            so.insert("import_error".into(), Value::String(s.import_error.clone()));
        }
        sm.insert(sid.clone(), Value::Object(so));
    }
    out.insert("signals".into(), Value::Object(sm));

    let mut pm = Map::new();
    for (pid, p) in &m.policies {
        let mut po = p.extra.clone();
        po.insert("id".into(), Value::String(p.pid.clone()));
        po.insert("name".into(), Value::String(p.name.clone()));
        po.insert("version".into(), Value::from(p.version));
        po.insert("when".into(), p.when_raw.clone());
        po.insert("do".into(), Value::Array(p.do_raw.clone()));
        po.insert("else".into(), Value::Array(p.else_raw.clone()));
        let mut wo = Map::new();
        wo.insert("do".into(), Value::Array(p.writes_do.iter().map(|&i| Value::from(i)).collect()));
        wo.insert("else".into(), Value::Array(p.writes_else.iter().map(|&i| Value::from(i)).collect()));
        po.insert("writes".into(), Value::Object(wo));
        if let Some(ref ir) = p.import_ref {
            po.insert("import".into(), Value::String(ir.clone()));
        }
        if let Some(ref ia) = p.import_author {
            po.insert("import_author".into(), Value::String(ia.clone()));
        }
        if p.import_broken {
            po.insert("import_broken".into(), Value::Bool(true));
        }
        if !p.import_error.is_empty() {
            po.insert("import_error".into(), Value::String(p.import_error.clone()));
        }
        pm.insert(pid.clone(), Value::Object(po));
    }
    out.insert("policies".into(), Value::Object(pm));
    out.insert(
        "policy_order".into(),
        Value::Array(m.policy_order.iter().cloned().map(Value::String).collect()),
    );
    let mut rm = Map::new();
    for g in Good::ALL {
        let q = m.reserves[g as usize];
        if q != 0 {
            rm.insert(g.as_str().into(), Value::from(q));
        }
    }
    out.insert("reserves".into(), Value::Object(rm));
    out.insert("nodes_used".into(), Value::from(m.nodes_used));
    out.insert("nodes_used_yesterday".into(), Value::from(m.nodes_used_yesterday));
    out.insert("budget_hit".into(), Value::Bool(m.budget_hit));
    out.insert("budget_hit_yesterday".into(), Value::Bool(m.budget_hit_yesterday));
    out.insert("paused".into(), Value::Array(m.paused.iter().cloned().map(Value::String).collect()));

    let mut hm = Map::new();
    for (k, v) in &m.history {
        hm.insert(k.clone(), Value::Array(v.clone()));
    }
    out.insert("history".into(), Value::Object(hm));

    if !m.refused.is_empty() {
        let mut refm = Map::new();
        for (k, v) in &m.refused {
            refm.insert(k.clone(), Value::Array(v.iter().map(|&d| Value::from(d)).collect()));
        }
        out.insert("refused".into(), Value::Object(refm));
    }

    if !m.refused_by_reason.is_empty() {
        let mut rbm = Map::new();
        for (pid, cats) in &m.refused_by_reason {
            let mut cm = Map::new();
            for (rk, arr) in cats {
                cm.insert(rk.clone(), Value::Array(arr.iter().map(|&d| Value::from(d)).collect()));
            }
            rbm.insert(pid.clone(), Value::Object(cm));
        }
        out.insert("refused_by_reason".into(), Value::Object(rbm));
    }
    if let Some(ref probs) = m.problems {
        out.insert("problems".into(), probs.clone());
    }
    if let Some(ref brk) = m.broke {
        out.insert("broke".into(), Value::Array(brk.clone()));
    }
    out.insert("wake_pending".into(), m.wake_pending.clone().unwrap_or(Value::Null));
    out.insert("pending_patch".into(), m.pending_patch.clone().unwrap_or(Value::Null));
    Value::Object(out)
}
