Review of [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md) against [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md) and [lessons.md](file:///C:/Users/astro/Desktop/Eridu/docs/lessons.md).

---

### 1. Build-Plan Compliance (B1–B11, C2–C4, E1–E3)

E2 (no space), E3 (no eras; waves deferred to stage 2), B2 (no plot limits), B5 (stage 2), and B7 (empty stage-1 hooks, shared 4-action allowance) are satisfied. Conflicts and gaps:

- **B1 (Score & conservation):** [economy-spec.md#L150-L154](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L150-L154) defines `wealth = coin + goods + book value`, omitting **goods escrowed in incomplete commissions**. Either they vanish from wealth on delivery (violating daily conservation in [economy-spec.md#L216](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L216) and penalizing open Day-20 orders) or must be explicitly included in wealth and the conservation equation.
- **B3 (Missed wakes, submissions, deliveries, deadlines):**
  - No rules for **missed wakes / failed seats** (e.g., how a single failed seat commits under C2) or **malformed/over-cap replies** (extra actions > 4, messages > 3, over-length text, bad JSON).
  - **Deadline arithmetic:** "5 days after it opens" ([economy-spec.md#L133](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L133)) is off-by-one ambiguous and only allows **2** complete next-day round trips (Day 2 msg → Day 3 reply → Day 4 msg → Day 5 reply → Day 6 action), not "two to three" (3 round trips need 7 active days).
- **B4 (No unrecoverable shortage spirals & housing spam):** **Conflict.** As shown in §2, the economy has a **permanent coin deadlock** (breaking [economy-spec.md#L15](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L15) and [economy-spec.md#L218](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L218)) and **unsupplied housing spam is profitable** (contradicting [economy-spec.md#L219](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L219)).
- **B6 (Commissions):** Missing explicit rules for same-day completion cutoffs (Phase 3 tracking vs Phase 7 payout), settlement vs expiry on the exact deadline day, and which day's seeded order resolves multi-day payout remainders. Also note `ceil(N/3)` ([economy-spec.md#L140](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L140)) gives `0.350` open orders/seat at `N = 20` vs `0.333` at `N = 3, 6, 12` (+5% step for E1 flatness, to watch in stage 2).
- **B9 (Coordination channels & overflow):**
  - Posts are "versioned", but neither the wake ([economy-spec.md#L189](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L189)) nor tests record **who saw each post version** ([build-plan.md#L80](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L80)).
  - At `N = 20` or `50`, `to: "all"` (3 msgs/seat/day = up to 57–147 msgs/day/seat) floods the 12-message oldest-first inbox, starving direct messages until they expire after 3 days; expiry notices to senders have no specified destination or aggregation bound.
- **B10 (Constant-size prompts & bounded discovery):**
  - **No numeric byte/token ceiling** or tokenizer is stated, and **reserved space for unread messages** is missing.
  - **Unbounded sections:** Seat state ([economy-spec.md#L174](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L174)) lists every building/house individually despite no plot limits (B2), and the 3-day log ([economy-spec.md#L194](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L194)) has no line cap or omission marker (if incoming `take`/`give`/expiry events log there, it scales as `O(N)`).
  - **Bounded post discovery missing:** Roster lines ([economy-spec.md#L181-L187](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L181-L187)) don't specify what fields are shown, leaving seats outside the 12-line roster with no way to discover posts to subscribe to.
  - **Lesson 2 gap:** Section 9 does not explicitly require the manual/wake to include the shared-wealth objective, reference price table, book-value rule, or current settlement score.
- **B8, C2, C3.1, C4 (Runner, telemetry, stop rules, proofs):** Properly out of scope if a companion stage-1 runner spec exists, **except** Section 11 ([economy-spec.md#L214-L222](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L214-L222)) omits C4's **delivery/absence byte-span tests** (messages, posts, private notes — Lessons 1 & 3), the **natural recipient-name matching** rules/tests (Lesson 10), and C4's mutant-per-rule requirement.

---

### 2. Do the Mechanics Match Section 1? (With Arithmetic)

#### A. Does coordination pay without being required?
- **Not required:** Every seat starts with `20 timber, 12 bricks, 30 coin, 10 bread`, 2 L1 houses, L1 farm, L1 bakery. All 6 missing L1 buildings (3 extractors + 3 processors) cost `18 timber, 9 bricks, 0 coin`, fitting inside start stock.
- **Pays via increasing returns + action economy:**
  - Balanced 1:1 chain (extractor + processor):
    - **L1** (4 workers, 2 upkeep): `4 processed (12) - 2 = +10 net/day` (`2.50/worker`).
    - **L2** (8 workers, 4 upkeep): `12 processed (36) - 4 = +32 net/day` (`4.00/worker`).
    - **L3** (12 workers, 6 upkeep): `24 processed (72) - 6 = +66 net/day` (`5.50/worker`, **2.2×** L1).
  - To feed 4 L3 houses (36 workers), a **solo seat** must hold 16 workers in lower-tier domestic chains (`L2 farm+bakery` = 8w, `L1 flax+weavery` = 4w, `L1 woodlot+joinery` = 4w → `+52 net/day`) and only 20w in L3 (`+110/day`) = **`+162 net/day`**, spending ~8+ extra actions (2+ days) building duplicate chains. A **coordinated specialist** puts all 36w into L3 = **`+198 net/day` (+22%)** and imports 15 days of bread/cloth/furniture in 2–3 bulk `take` actions.
  - **Note on Bread-Only solo loop:** Because all processed goods have frozen price 3 and upgrading the starting farm + bakery to L3 costs `5+5+10+10 = 30 coin` (exact starting coin), a solo seat running `6 L1 houses + L3 farm + L3 bakery` (12 workers) is coin-neutral (`6 tax - 6 upkeep = 0`) and earns `24*3 - 6*3 - 6 + 6 = +54 net/day` (`4.50/worker`), vs `+59.33/day` for `1.33 L3 houses + L3 chain`. Coordination still wins over 20 days because L1 houses yield `0` net coin (blocking a 2nd L3 chain without L2/L3 houses or commissions), whereas L3 houses yield `+2.5 net coin/day` (`7 tax - 4.5 upkeep`) and commissions mint coin.

#### B. Dominant or degenerate strategies
1. **Unsupplied L1 housing spam IS profitable (falsifies Section 11 #4):**
   - Section 11 #4 claims: *"Houses that are not supplied add only one worker each, and their cost is neutral, so spam gains nothing."*
   - **Arithmetic:** An unsupplied L1 house (active level 0) costs `2 timber + 2 bricks` (book value 8 → **0 score cost**), has **0 upkeep**, **0 goods consumption**, and gives **+1 worker/day forever** starting on `d+1`.
   - Staffed in an L3 chain, 1 worker generates **`+5.5 net wealth/day`** (requiring `0.5 coin/day` upkeep).
   - **Dominates supplied L1 houses:** 1 supplied L1 house gives 2 workers at `-1 bread + 1 coin = -2 net wealth/day`. Two unsupplied L1 houses give 2 workers at **`0 net wealth/day`**, saving `+2 wealth/day` and needing zero bread.
   - **Commission coin minting removes the tax constraint:** 1 commission (`10 bread, 6 cloth, 4 furniture` = 20 units) takes `10` L3 worker-days (`5 coin` upkeep) and pays **`90 coin`** (**`+85 net coin`** + `+30 bonus score`). Those `85 net coin` fund upkeep for **`170` extra workers** (`170 * 0.5 = 85`). At `ceil(N/3)` continuously refilling orders, a swarm can mint `~30 coin/seat/day` (funding ~60 workers/seat) with zero house tax.
   - **Action comparison:** Early/mid-game, L3 houses still beat unsupplied L1 houses **per action** (`3 workers/action` vs `1 worker/action`: 2 L3 houses + 3 L3 factories = 15 actions → `+89/day = 5.93/day/action`, vs 18 L0 houses + 3 L3 factories = 27 actions → `+99/day = 3.67/day/action`). **However**, whenever a seat has spare actions, lacks coin/chains, or is in **Days 16–19** (when a new L3 house's 4-day ramp cannot complete in time), spamming unsupplied L1 houses is strictly profitable right up to Day 19 (yielding `+5.5` to `+8` net wealth on Day 20 for 0 score cost).
2. **Day-20 starvation / vaulting exploit (end-of-horizon):**
   - On Day 20 Phase 6 (Consumption), every L3 house consumes `2 bread + 1 cloth + 1 furniture` (**-12 wealth**) to produce workers/tax for Day 21, which does not exist.
   - On Day 20 Phase 3, all seats can `give` their bread, cloth, and furniture to one seat holding minimal houses (or to a seat that demolishes its 2 L1 houses for `-8` wealth), capping swarm-wide Day-20 consumption at `0–6` wealth and gaining `~+12 wealth` per L3 house (`+120` to `+144` free score for 10–12 L3 houses).
3. **Last-day builds:** Neutral as intended (`book value = cost`, builds complete in Phase 7 before scoring), **provided** unfinished commissions don't leak wealth and building a Day-20 house can't be exploited.
4. **Listing abuse:** Because `list` is free, unreserved, and uncapped, a seat with `0` stock can post `list bread 999999`. If Section 9 #4 ranks the "8 largest listings" by raw `<qty>` rather than available `min(qty, max(0, stock - keep))`, phantom listings push real offers out of the digest and cause `take` refusals. Also, if `list` edits apply before Phase 3, a seller can cancel a listing seen in the opening snapshot and waste buyers' actions.

#### C. Can a swarm deadlock or stall?
**YES — permanent, unrecoverable coin deadlock (breaks Section 1 #4, Section 11 #3, and B4):**
- Consider a seat (or the entire swarm) with **`0 coin` and `0 bread`** (and all houses at active level 0), holding any number of houses, farms, and bakeries — or even `100 grain` in stock:
  - Phase 1 (Open): active level 0 houses yield `1 worker` each and **`0 coin tax`**.
  - Phase 5 (Production): every production building (even L1) requires **`≥ 1 coin` upkeep** ([economy-spec.md#L39](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L39)); unpaid buildings are idle ([economy-spec.md#L44](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L44)). So **0 grain and 0 bread are produced**.
  - Phase 6 (Consumption): `0 bread` → houses stay at active level 0.
  - `demolish` returns **0 coin** ([economy-spec.md#L70](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L70)).
- Result: Catch-22 — you need `1 coin` to bake bread, and `1 bread` to earn `1 coin` of tax. Even the exact test scenario in Section 11 #3 ("a seat with one house and one farm") **cannot recover** at `0 coin` (and also lacks a bakery/timber/bricks).

---

### 3. Determinism & Precision Ambiguities

1. **Phase order & free-setting timing:**
   - Section 5 says free settings (`priority`, `list`, `subscribe`, `note`) "take effect at once", but Section 4 has no phase for them. Must specify exact phase for each (e.g., `priority` before Phase 5; `list` at Phase 7 Close so same-day `take`s match the opening snapshot, or explicitly before Phase 3; `subscribe`/`note` before next wake).
   - Confirm construction costs are deducted at the action's turn in Phase 3 (cannot fund Phase 5 upkeep), while buildings/upgrades activate at Phase 7 Close.
   - Confirm whether `demolish` of a house in Phase 3 preserves today's already-issued Phase-1 workers (removing the house only from Phase 6 onward).
2. **Production & consumption ordering:**
   - **House consumption order (Phase 6):** Completely unspecified. With `2 bread, 1 cloth, 1 furniture`, an L1 house (`h1`) and an L3 house (`h2`) yield **7 workers / 4 tax** if consumed in build order (`h1` then `h2`), vs **10 workers / 7 tax** if highest-built-level-first (`h2` then `h1`). Must define exact order (and whether `priority` covers houses).
   - **Upkeep skipping vs stopping (Phase 5):** With `1 coin` left and priority `[L2 building (upkeep 2), L1 building (upkeep 1)]`, does upkeep skip the L2 and pay the L1, or stop? Also clarify whether upkeep is paid on buildings that end up with 0 workers (unintuitive coin sink if true).
   - **Processor input sharing & staffing (Phase 5):** Confirm workers are assigned purely by priority order regardless of input, partial staffing produces `staffed * output_per_worker`, and multiple processors sharing an input consume stock in priority order up to `min(capacity, stock)`.
3. **New and upgraded buildings:**
   - **Same-day compound ops:** Explicitly refuse `upgrade` or `demolish` on a building that already has a pending build/upgrade today (preventing L1→L3 in one day or ambiguous demolish refunds).
   - **New house Day `d+1` workers:** [economy-spec.md#L50](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L50) + [economy-spec.md#L57](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L57) imply a house built on Day `d` gives `1` worker on Day `d+1` (active level 0) and `2` ("full") workers on Day `d+2`; state explicitly so implementers don't return `0` on `d+1`.
   - **`priority` defaults & updates:** Specify what happens to omitted existing buildings, newly completed buildings (append at end?), houses (rejected/ignored?), and upgraded buildings (keep slot).
4. **Refusals & partial fills:**
   - **`list` semantics:** Does `take` decrement the listing's `<qty>` permanently, or is `<qty>` a per-day cap? Can `coin` be listed/taken ([economy-spec.md#L108-L109](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L108-L109) and [#L126](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L126) conflict on whether coin is a listable good)?
   - **All-or-nothing vs partial:** Confirm `give` is all-or-nothing; state whether `deliver` with `stock < qty` is refused or partial-filled up to `min(qty, stock, remaining_need)`; state that `deliver` with `remaining_need == 0` (including after same-day completion by an earlier seat) is refused and consumes an action.
   - **Validation & reply caps:** Define refusal vs reply-rejection rules for `qty <= 0`, non-integers, self-`give`/`take`, actions > 4, messages > 3, over-length strings, subscriptions > 4, and natural recipient name normalization/ambiguity (Lesson 10).
5. **Rounding:**
   - **`demolish` rounding & Section 11 #2 conflict:** Clarify `floor(total_cumulative_good / 2)` (not summed per-stage floors: for an L3 processor's `3+5+8 = 16` timber, `floor(16/2) = 8` vs `1+2+4 = 7`). Fix Section 11 #2 ("loses exactly the unreturned half") because `demolish` returns **0 coin** and rounds down odd goods, losing `book_value - ref_value(returned_goods) > book_value / 2`.
   - **Commission payout remainder:** Because every basket good has ref price `3` (`90 * 3u / 60 = 4.5u`), any even number of odd-unit contributors leaves a remainder of `1, 2, 3...` coin (e.g., 4 seats delivering 5 units each → `4 * 22 = 88`, remainder `2`). Specify **which day's** seeded order picks the recipient (settlement day's seeded order) and confirm whether the full remainder goes to that single seat or 1 coin each to the first `R` seats.
   - **Commission lifecycle:** Specify Day-1 initial commission `open_day = 0` (deadline Close of Day 5), deterministic ID ordering when multiple commissions settle/expire on one day, and that completing on the deadline day settles rather than expires.
6. **Wake bounds & messaging:**
   - Set concrete **byte and token ceilings** (and tokenizer) plus reserved inbox space.
   - Define **"each good the seat lacks"** ([economy-spec.md#L179](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L179)) — `stock == 0` blinds any seat holding `1` bread or `2` timber; better to show top-K available listings for **all 8 goods** (still constant size) ranked by **available** `min(qty, max(0, stock - keep))`.
   - Define **"shortages"** ([economy-spec.md#L180](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L180)), **roster line fields/tie-breaks/time window** ([economy-spec.md#L181-L187](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L181-L187)), **commission same-deadline tie-break** ([economy-spec.md#L188](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L188)), **building-list grouping/cap** (for unbounded builds under B2), and **3-day log caps + omission marker**.
   - Define **same-day inbox ordering**, whether `to: "all"` echoes to sender, exact 3-day expiry day, where expiry notices appear (aggregated, not `O(N)`), post-version increment rules, and protection of direct messages from `to: "all"` floods.

---

FINAL: AGREE WITH CHANGES
1. Eliminate the 0-coin/0-bread deadlock (e.g., set L1 extractor/processor upkeep to 0, or give active-level-0 houses 1 coin tax, or provide a 0-upkeep recovery rule) and make the Section 11 #3 test start from `0 coin, 0 bread`.
2. Fix the unsupplied-housing-spam mechanic and Section 11 #4 so unsupplied houses cannot yield unbounded free score-neutral workers (e.g., cap free active-level-0 workers at 1–2 per seat, or charge house upkeep/depreciation, or remove the active-level-0 worker past the first house).
3. Fix the Day-20 starvation/vaulting exploit (e.g., skip Phase 6 Consumption on the final day, or score wealth before final-day Consumption).
4. Define accounting for goods escrowed in open commissions in both the Section 8 score formula and the Section 11 #1 daily conservation invariant.
5. Assign explicit phases in Section 4 for every free setting (`priority`, `list`, `subscribe`, `note`), construction cost deduction, and house demolition effects on same-day workers.
6. Specify deterministic ordering rules for Phase 6 house consumption, Phase 5 upkeep skipping/unpaid handling and processor input sharing, and same-day compound build/upgrade/demolish refusals.
7. Clarify `list`/`take`/`give`/`deliver` semantics: whether `take` decrements `<qty>` or is a daily cap, whether `coin` is listable, all-or-nothing vs partial fills for `give`/`deliver`, zero-remainder `deliver` refusal, and exact handling of malformed/over-cap replies and missed wakes (B3/C2).
8. Specify exact rounding and tie-breakers: cumulative-goods rounding on `demolish` (and fix Section 11 #2's wording), settlement-day seeded order and multi-coin remainder rule for commission payouts, exact commission deadline day (adjusting to allow 2–3 round trips per B3), and completion-over-expiry on deadline day.
9. Lock down Section 9 wake bounds and B9/B10 compliance: concrete byte/token ceilings, grouped/bounded building and 3-day log views with omission markers, top-K listings for all 8 goods ranked by available stock, defined "shortages" and roster fields (for bounded post discovery), post-version read tracking, direct-vs-broadcast inbox flood rules, and objective/prices/score in the wake (Lesson 2).
10. Add deterministic recipient-name normalization (Lesson 10) and add C4 delivery/absence byte-span proofs (messages, posts, private notes) to Section 11.
