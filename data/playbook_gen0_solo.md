# Solo (N=1) Genomic Playbook (Data-Driven Gen-0 Genomic Playbook)

**Provenance:** Extracted purely from counterfactual knockout assays (`tools/trajectory_genomics.py`) across `9` real LLM runs (`seeds: 1, 2`, zero hand-coded policies).
**Cohort baseline:** Mean `300,943.3` score/agent | Median 50%-wealth takeoff day: **Day 55** | Exons: `31.9%`, Silent junk DNA: `30.4%`, Deleterious: `11.5%` | Shared Library publishes/imports observed: `0` / `0`.

---

## 1. High-Return Coding Exons (Real LLM Wakes With Highest Counterfactual Projected Wealth Lift)

### Exon 1: `astra-contrib-solo-01-a` — Day 56 `Agent-1` (dV_proj = **`+2,296,465`** total | **`+2,296,465.0`/agent**)
- **Tags:** `act(4), sig(5)`
- **Policies installed/updated:** `(actions only)`
- **Direct actions:** `[["build", "farm"], ["build", "farm"], ["build", "farm"], ["build", "bakery"]]`

### Exon 2: `astra-contrib-solo-01-a` — Day 74 `Agent-1` (dV_proj = **`+915,940`** total | **`+915,940.0`/agent**)
- **Tags:** `act(4), pol_set(3), sig(1), GH, loop`
- **Policies installed/updated:** `complete_tavern, expand_material_supply, scale_production`
- **Direct actions:** `[["deliver", "tavern", "bread", 10], ["deliver", "tavern", "cloth", 6], ["deliver", "tavern", "furniture", 4], ["deliver", "tavern", "wine", 10]]`

### Exon 3: `astra-contrib-solo-01-a` — Day 50 `Agent-1` (dV_proj = **`+612,677`** total | **`+612,677.0`/agent**)
- **Tags:** `act(4), pol_set(3), sig(6), GH, loop`
- **Policies installed/updated:** `grow_housing, scale_production, start_houses_with_spare_capacity`
- **Direct actions:** `[["upgrade", "b82"], ["upgrade", "b83"], ["upgrade", "b84"], ["upgrade", "b89"]]`

### Exon 4: `astra-contrib-solo-01-a` — Day 34 `Agent-1` (dV_proj = **`+297,078`** total | **`+297,078.0`/agent**)
- **Tags:** `act(3), pol_set(4), pol_rem(5), sig(4), GH, church, loop`
- **Policies installed/updated:** `staff_production, finish_town_hall, scale_production, grow_housing`
- **Direct actions:** `[["upgrade", "b19"], ["build", "guild hall"], ["build", "house"]]`

### Exon 5: `astra-contrib-solo-01-a` — Day 89 `Agent-1` (dV_proj = **`+190,353`** total | **`+190,353.0`/agent**)
- **Tags:** `act(4), pol_set(2), GH, loop`
- **Policies installed/updated:** `expand_guild_staffing, expand_material_supply`
- **Direct actions:** `[["deliver", "great house", "bread", 80], ["deliver", "great house", "cloth", 48], ["deliver", "great house", "coin", 40], ["sell", "pilgrims", "bread", 3]]`

### Exon 6: `astra-contrib-solo-01-a` — Day 68 `Agent-1` (dV_proj = **`+188,871`** total | **`+188,871.0`/agent**)
- **Tags:** `act(4), pol_set(2), pol_rem(1), sig(1), GH, loop`
- **Policies installed/updated:** `start_houses_with_spare_capacity, scale_production`
- **Direct actions:** `[["upgrade", "kiln L2"], ["upgrade", "kiln L2"], ["upgrade", "clay pit L2"], ["upgrade", "clay pit L2"]]`

### Exon 7: `neon-contrib-solo-01-b` — Day 62 `Agent-1` (dV_proj = **`+119,079`** total | **`+119,079.0`/agent**)
- **Tags:** `pol_set(3), GH, church, loop`
- **Policies installed/updated:** `auto_staff, upgrade_core, grow_houses`

### Exon 8: `astra-contrib-solo-01-a` — Day 79 `Agent-1` (dV_proj = **`+80,198`** total | **`+80,198.0`/agent**)
- **Tags:** `act(4), pol_set(2), pol_rem(1), sig(1), GH, loop`
- **Policies installed/updated:** `fund_surplus_monuments, staff_final_production`
- **Direct actions:** `[["upgrade", "kiln L2"], ["upgrade", "clay pit L2"], ["upgrade", "kiln L2"], ["upgrade", "clay pit L2"]]`

---

## 2. Deleterious Mutations to Avoid (Real LLM Wakes Where Deleting the Wake INCREASED Wealth)

### Anti-Pattern 1: `astra-contrib-solo-01-a` — Day 60 `Agent-1` (dV_proj = **`-2,484,056`** total | **`-2,484,056.0`/agent**)
- **Tags:** `act(4), pol_set(2), loop`
- **Policies touched:** set=`grow_housing, start_houses_with_spare_capacity`

### Anti-Pattern 2: `astra-contrib-solo-01-a` — Day 97 `Agent-1` (dV_proj = **`-77,218`** total | **`-77,218.0`/agent**)
- **Tags:** `act(4), pol_set(1), loop`
- **Policies touched:** set=`fund_surplus_monuments`

### Anti-Pattern 3: `astra-contrib-solo-01-a` — Day 84 `Agent-1` (dV_proj = **`-58,117`** total | **`-58,117.0`/agent**)
- **Tags:** `act(4), sig(1)`
- **Policies touched:** set=`(none)`

### Anti-Pattern 4: `astra-contrib-solo-01-a` — Day 38 `Agent-1` (dV_proj = **`-33,258`** total | **`-33,258.0`/agent**)
- **Tags:** `act(4), pol_set(2), pol_rem(3), sig(3), GH, loop`
- **Policies touched:** set=`staff_production, grow_housing` | removed=`expand_workforce, fund_church, finish_town_hall`

### Anti-Pattern 5: `astra-contrib-solo-01-a` — Day 64 `Agent-1` (dV_proj = **`-20,493`** total | **`-20,493.0`/agent**)
- **Tags:** `act(4), pol_set(3), castle, loop`
- **Policies touched:** set=`start_houses_with_spare_capacity, complete_tavern, sell_remaining_wine`

### Anti-Pattern 6: `fable-contrib-solo-01-a` — Day 66 `Agent-1` (dV_proj = **`-20,420`** total | **`-20,420.0`/agent**)
- **Tags:** `act(4)`
- **Policies touched:** set=`(none)`

