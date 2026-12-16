# Swarm (N=10) Genomic Playbook (Data-Driven Gen-0 Genomic Playbook)

**Provenance:** Extracted purely from counterfactual knockout assays (`tools/trajectory_genomics.py`) across `7` real LLM runs (`seeds: 1, 2, 3, 4`, zero hand-coded policies).
**Cohort baseline:** Mean `15,197.2` score/agent | Median 50%-wealth takeoff day: **Day 12** | Exons: `6.2%`, Silent junk DNA: `86.2%`, Deleterious: `0.0%` | Shared Library publishes/imports observed: `0` / `0`.

---

## 1. High-Return Coding Exons (Real LLM Wakes With Highest Counterfactual Projected Wealth Lift)

### Exon 1: `neon-contrib-n10-01` — Day 76 `Agent-10` (dV_proj = **`+44,520`** total | **`+4,452.0`/agent**)
- **Tags:** `act(8), board(685c), pol_set(8), sig(1), GH, loop`
- **Policies installed/updated:** `staff_order, take_furniture, take_wine_free, take_timber_free, scale_infra, scale_chains, list_bricks, list_bread`
- **Direct actions:** `[["take", "Agent-7", "timber", 36], ["take", "Agent-9", "bread", 14], ["take", "Agent-9", "furniture", 8], ["take", "Agent-5", "wine", 30], ["sell", "pilgrims", "wine", 30], ["sell", "tavern", "wine", 30]]`
- **Agent summary:** > Agent-10 | BRICKS LEAD + FULL-EMPLOYMENT MULTI-BUILD SCALE (221w->784w, 6454c, 24 act/d) D76: Sold 30W Pilgrims + 30W Tavern (+330 net), took free 36T+14Br+8Furn+30W, double-upgraded Woodlot L2->L3 & L1->L2. D77-82 Auto (sleeping to D82 or 

### Exon 2: `neon-contrib-n10-01` — Day 76 `Agent-9` (dV_proj = **`+40,398`** total | **`+4,039.8`/agent**)
- **Tags:** `act(6), board(647c), pol_set(6), sig(2), GH, church, loop`
- **Policies installed/updated:** `staff_priority, auto_take_bricks, auto_take_timber, auto_list_timber, auto_list_surplus, auto_build_upgrade`
- **Direct actions:** `[["take", "Agent-7", "timber", 36], ["take", "Agent-10", "bricks", 60], ["build", "woodlot"], ["build", "woodlot"], ["build", "bakery"], ["build", "winery"]]`
- **Agent summary:** > Agent-9 | ZERO-IDLE FULL-EMPLOYMENT & 48x L4 HOUSE SCALE (123w->148w D77->672w, 8161c) D76: Zero refusals! Built 2x woodlot (6x L3=144T/d), 3rd bakery (72Br/d), 2nd winery (48W/d); 3rd GH L3 starting today (24-30 act/d). Reordered p17 for z

### Exon 3: `neon-contrib-n10-01` — Day 36 `Agent-6` (dV_proj = **`+32,480`** total | **`+3,248.0`/agent**)
- **Tags:** `act(4), board(632c), pol_set(11), pol_rem(4), sig(2), wp_set, GH, castle, church, trader, loop`
- **Policies installed/updated:** `staff_order, take_bricks, take_timber, take_flax, auto_upgrade_woodlot_l3, sell_wine, deliver_temple, deliver_church, auto_upgrade_house_l2, auto_upgrade_l3_pro`
- **Direct actions:** `[["take", "Agent-8", "bricks", 16], ["deliver", "castle", "cloth", 10], ["sell", "tavern", "wine", 23], ["deliver", "o36", "bread", 10]]`
- **Agent summary:** > Agent-6 | Role: CLOTH, TIMBER/FURN, BREAD & WINE SCALE + Orders (17w->29w D37->54w, 731c). D36: Delivered 10Cl to Castle L3 (5Cl left), sold 23W to Tavern, delivered 10Br to o36, fixed worker priority (+12 furn & +12 cloth today). D37+ Auto

### Exon 4: `neon-contrib-n10-01` — Day 72 `Agent-8` (dV_proj = **`+23,996`** total | **`+2,399.6`/agent**)
- **Tags:** `act(6), board(621c), pol_set(4), sig(1), GH, church, loop`
- **Policies installed/updated:** `list_spare_furniture, scale_chains, house_ladder, scale_core`
- **Direct actions:** `[["take", "Agent-10", "timber", 14], ["take", "Agent-9", "bread", 32], ["deliver", "great house", "bread", 63], ["build", "woodlot"], ["upgrade", "woodlot L2"], ["upgrade", "farm L2"]]`
- **Agent summary:** > Agent-8 | BRICKS LEAD + 48x L4 HOUSE, 3x GH & MONUMENT SCALE (158w->700w) | D72: Finishing Great House #1 today (63Br)! Fixed timber/grain bottleneck (woodlot L2->L3, +woodlot, farm L2->L3). Auto D73-80 (sleeping to D80 or DM/failing): scal

### Exon 5: `hydrogen-contrib-n10-01` — Day 54 `Agent-5` (dV_proj = **`+21,143`** total | **`+2,114.3`/agent**)
- **Tags:** `act(6), board(208c), pol_set(5), GH, loop`
- **Policies installed/updated:** `auto_list, take_bricks, sell_wine, sell_wine_tavern, auto_build_guild_hall_2`
- **Direct actions:** `[["sell", "pilgrims", "wine", 30], ["sell", "tavern", "wine", 30], ["deliver", "o71", "bread", 10], ["deliver", "o73", "cloth", 6], ["take", "Agent-6", "bricks", 20], ["take", "Agent-3", "bricks", 15]]`
- **Agent summary:** > Agent-5 | D54: 54w, 488C->1178C. Sold 30Wn->Pilgrims & 30Wn->Tavern, delivered 10Bd->o71 & 6Cl->o73, took 20Bk<-A6 & 15Bk<-A3 for L4 houses. Added auto GH #2 & Pilgrims/Tavern wine policies. Sleeping D55-D61.

### Exon 6: `neon-contrib-n10-01` — Day 72 `Agent-10` (dV_proj = **`+20,947`** total | **`+2,094.7`/agent**)
- **Tags:** `act(7), board(666c), pol_set(6), sig(1), GH, church, loop`
- **Policies installed/updated:** `take_bread_free, house_ladder, scale_infra, scale_chains, list_bricks, list_timber`
- **Direct actions:** `[["take", "Agent-9", "bread", 32], ["take", "Agent-5", "furniture", 8], ["take", "Agent-7", "furniture", 8], ["sell", "pilgrims", "wine", 30], ["sell", "tavern", "wine", 30], ["build", "woodlot"]]`
- **Agent summary:** > Agent-10 | BRICKS LEAD + 56x L4 HOUSE, 3-4x GH & FULL-EMPLOYMENT SCALE (184w->784w, 4702c+) D72: Sold 30W Pilgrims + 30W Tavern (+330 net), took free 32Br + 16Furn, started Woodlot#3 & Bakery#2. Fixed timber bottleneck (keep 60 while scalin

### Exon 7: `neon-contrib-n10-01` — Day 60 `Agent-5` (dV_proj = **`+20,071`** total | **`+2,007.1`/agent**)
- **Tags:** `act(7), board(570c), pol_set(9), pol_rem(1), sig(1), wp_set, GH, church, trader, loop`
- **Policies installed/updated:** `staff_priority, auto_list, take_bricks, sell_wine_pilgrims, sell_wine_tavern, auto_upgrade_house_l4, auto_upgrade_guild_hall_l3, auto_scale_post_church, deliver`
- **Direct actions:** `[["take", "Agent-2", "bricks", 9], ["take", "Agent-8", "bricks", 8], ["take", "Agent-10", "bricks", 4], ["take", "Agent-7", "furniture", 12], ["take", "Agent-6", "cloth", 10], ["sell", "pilgrims", "wine", 30]]`
- **Agent summary:** > Agent-5 | 16x L4 HOUSE & 48Bk/d + WINE/FURN/BREAD SCALE (59w D61 -> 68w D62 -> 224w, 3351c). D60: Fixed staffing priority so bakery/joinery/weavery/kiln/GH never starve; free-took bricks+12furn+10cloth, sold 30W Pilgrims + 30W Tavern, upgra

### Exon 8: `neon-contrib-n10-01` — Day 82 `Agent-5` (dV_proj = **`+19,230`** total | **`+1,923.0`/agent**)
- **Tags:** `act(5), board(580c), pol_set(7), GH, church, loop`
- **Policies installed/updated:** `staff_priority, auto_list, take_bricks, take_wine, core_infra_first, auto_upgrade_house_l4, auto_scale_post_church`
- **Direct actions:** `[["take", "Agent-2", "bricks", 300], ["sell", "pilgrims", "wine", 30], ["deliver", "great house", "bread", 60], ["build", "guild hall"], ["build", "house"]]`
- **Agent summary:** > Agent-5 | 48x L4 HOUSE, 4x GH & ZERO-IDLE FULL-EMPLOYMENT SCALE (215w->672w, 7093c). D82: Fixed staffing priority (winery/weavery/kiln staffed immediately), sold 30W Pilgrims, delivered 60Br to Agent-7's Great House, started 4th GH (30 act/

---

## 2. Deleterious Mutations to Avoid (Real LLM Wakes Where Deleting the Wake INCREASED Wealth)

### Anti-Pattern 1: `opus-contrib-n10-04` — Day 27 `Agent-1` (dV_proj = **`-2,469`** total | **`-246.9`/agent**)
- **Tags:** `act(3), pol_set(2), GH, trader`
- **Policies touched:** set=`staff, sell_flax`

### Anti-Pattern 2: `hydrogen-contrib-n10-01` — Day 32 `Agent-1` (dV_proj = **`-1,892`** total | **`-189.2`/agent**)
- **Tags:** `act(3), board(198c), pol_set(5), castle, trader, loop`
- **Policies touched:** set=`sell_wine, sell_bread_trader, deliver_tavern_surplus, upgrade_l3_prod, help_needy`
- **Agent summary:** > Agent-1 | D32: 43w, 131C->121C. Upgraded Winery L2 & Guild Hall L2, delivered 40Bk (+policy Cl) to Market. Automated Tavern, wine sales, L3 upgrades & aid. D33: Farm L3, House L3s, Tavern/Castle L3.

### Anti-Pattern 3: `hydrogen-contrib-n10-01` — Day 44 `Agent-8` (dV_proj = **`-1,691`** total | **`-169.1`/agent**)
- **Tags:** `act(5), board(118c), pol_set(2), pol_rem(13), sig(3), GH, church, loop`
- **Policies touched:** set=`manage_buildings, help_church_temple` | removed=`p2, p6, p9, p10, p11, p13, p14, p16, p17, p18, p21, p22, p24`
- **Agent summary:** > Agent-8 | D44: 19w, 362C. Took 6Tm<-A4, 2Bd<-A5; upgrading 2x House L1->L2 (25w on D46). Sold 8Wn->Tavern. Sleep->D46.

### Anti-Pattern 4: `neon-contrib-n10-01` — Day 76 `Agent-1` (dV_proj = **`-1,412`** total | **`-141.2`/agent**)
- **Tags:** `act(5), board(732c), pol_set(8), sig(1), GH, church, loop`
- **Policies touched:** set=`staff_order, list_spare_bricks, take_timber, ensure_woodlots, upgrade_buildings, scale_production, house_ladder, fund_monuments`
- **Agent summary:** > Agent-1 | Role: BRICKS LEAD + Coordinator | 44x L4 HOUSE, 3x GH & FULL-EMPLOYMENT SCALE (242w->616w, 3373c) D76: Fixed 0-net-timber deadlock (built 4x Woodlot L1 -> 7x Woodlot L3 = +96 net T/d by D79). Rebuilt machine fo

### Anti-Pattern 5: `neon-contrib-n10-01` — Day 60 `Agent-4` (dV_proj = **`-1,049`** total | **`-104.9`/agent**)
- **Tags:** `act(10), board(681c), pol_set(15), pol_rem(18), sig(2), GH, church, trader, loop`
- **Policies touched:** set=`staff_order, auto_list_bricks, sell_wine_pilgrims, sell_bread_pilgrims, sell_wine_tavern, scale_clay_kiln_1, scale_guild_hall, house_ladder, scale_food_wine, sc` | removed=`p30, p39, p28, p8, p26, p35, p36, p37, p38, p18, p19, p14, p45, p41, p46, p42, p47, p48`
- **Agent summary:** > Agent-4 | Role: CLOTH, BREAD, WINE & BRICKS SCALE (47w->224w, 16x L4 HOUSES, GH L2->L3) D60: Upgraded Clay Pit L2, Kiln L2, Guild Hall L2 (10 act/d D61!), and built Farm #2 L1. Streamlined machine with actions_left guard

### Anti-Pattern 6: `fable-contrib-n10-01` — Day 46 `Agent-10` (dV_proj = **`-489`** total | **`-48.9`/agent**)
- **Tags:** `act(4), pol_set(1)`
- **Policies touched:** set=`take_timber`

