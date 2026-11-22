# Eridu economy, stage 1: draft 2 (agreed)

Claude, 2026-11-22. Status: **agreed.**
- GPT-6.2 Sol and Gemini 4 Neon reviewed draft 1 and draft 2. Both answered "agree with changes" both times (`docs/reviews/economy-draft*-*.md`).
- This text adopts every change from both rounds.
- The owner fixed the answers to the draft 1 open questions (section 13).

Nothing is built.

This spec gives the stage 1 economy (build plan C3.1): the settlement loop, the internal exchange, one commission class, the action allowance, the wake and the reply. Stage 2 adds trader waves (E3), the scaling laws for N, and calibration.

**Every number is provisional.** Stage 2 calibrates them against targets that are preregistered first (B11), and they are locked into the rule fingerprint before any real run. The numbers here only make a first game playable and testable.

## 1. Design intent

1. **The swarm shares one objective:** the settlement's total wealth. No seat has its own score.
2. **Coordination must pay, and must never be required by a rule.** Three mechanics make it pay:
   - **Increasing returns.** A building at a higher level produces more per worker.
   - **Varied needs.** Better houses need goods from three chains.
   - **A limited daily action allowance.**

   Nothing limits plots (B2) or space (E2).
3. **Ownership is single-writer.** Every building, house, good and coin belongs to one seat. Goods move only by explicit actions. Settlement totals are computed views.
4. **Nothing is a dead end.** Every seat keeps a subsistence crew, and upkeep never stops a building. So a settlement can always restart from its starting buildings (section 11, test 3).

**What the reviewers' arithmetic shows (draft 1):**
- **Specialization pays.** A balanced chain of one extractor and one processor nets about 2.5 value per worker per day at level 1 and 5.5 at level 3. A specialist swarm that puts all its workers into level 3 chains beat the best solo layout by about 22% per day in Neon's example.
- **Commissions pay.** A completed order beats holding the same goods by 30.
- **Coordination is optional.** A solo seat can still build every chain from its start stock.

## 2. Goods

| Good | Kind | Made by | Reference price |
|---|---|---|---|
| grain | raw | farm | 1 |
| flax | raw | flax field | 1 |
| timber | raw | woodlot | 1 |
| clay | raw | clay pit | 1 |
| bread | processed | bakery (from grain) | 3 |
| cloth | processed | weavery (from flax) | 3 |
| bricks | processed | kiln (from clay) | 3 |
| furniture | processed | joinery (from timber) | 3 |
| coin | money | house tax, commission payouts | 1 |

- The reference prices are frozen for the run (B1).
- A processor turns 1 raw unit into 1 processed unit.
- Goods do not spoil.
- Coin moves like any good: it can be given, listed and taken.

## 3. Buildings, houses and workers

**Production buildings.** There are 8 types:
- four extractors: farm, flax field, woodlot and clay pit;
- four processors: bakery, weavery, kiln and joinery.

Each has a level from 1 to 3.

| Level | Worker slots | Output per staffed worker | Full output | Upkeep, coin per day, if at least 1 worker staffs it |
|---|---|---|---|---|
| 1 | 2 | 2 | 4 | 1 |
| 2 | 4 | 3 | 12 | 2 |
| 3 | 6 | 4 | 24 | 3 |

**Houses.** Each house has a built level from 1 to 3. Each day it consumes the goods for the highest level it can supply, up to its built level. That level is its **active level** for the next day.

| Active level | Consumes per day | Workers next day | Tax next day (coin) |
|---|---|---|---|
| 0 (not supplied) | nothing | 0 | 0 |
| 1 | 1 bread | 2 | 1 |
| 2 | 1 bread, 1 cloth | 5 | 3 |
| 3 | 2 bread, 1 cloth, 1 furniture | 9 | 7 |

- A house takes goods only from its owner's stock.
- A house never loses its built level.
- **A new house** starts at active level 0. It first consumes on the day after it is built, so its workers arrive on the second day after it is built.
- **An upgraded house** keeps its old active level until its next consumption.

**Workers.**
- A seat's workers for a day are the sum over its houses at their active levels, **with a minimum of 2.** That minimum is the subsistence crew.
- Workers staff only their owner's buildings, in its priority order (section 4). They cannot be lent.
- An unsupplied house gives no workers, so houses that are never supplied add nothing.

**Upkeep and debt.**
- Each building with at least one worker owes its upkeep for the day.
- Coin pays it, as far as coin allows. A shortfall becomes **debt.** Debt is a liability: it counts against wealth.
- **Coin that a seat with debt receives repays the debt at once.** That covers tax, payouts, gives and takes. So a seat never holds coin and debt at the same time, and it cannot spend coin until its debt is clear.
- Repaying debt is neutral for the score.
- Upkeep never stops a building. So a seat with no coin can still produce, and recover.
- Costs and gives cannot use debt. They need coin in stock.

**Construction costs.** The costs are goods and coin, paid when the action is applied.

| Item | Build level 1 | Upgrade to 2 | Upgrade to 3 |
|---|---|---|---|
| house | 2 timber, 2 bricks | 3 timber, 4 bricks, 5 coin | 4 timber, 8 bricks, 10 coin |
| extractor | 3 timber, 1 brick | 4 timber, 4 bricks, 5 coin | 6 timber, 8 bricks, 10 coin |
| processor | 3 timber, 2 bricks | 5 timber, 6 bricks, 5 coin | 8 timber, 10 bricks, 10 coin |

- **Book value.** A building's book value is the reference value of all the costs paid into it. So building is neutral for the score, and wealth comes only from production, tax and commissions.
- **Starting buildings** have the book value of their level 1 cost.

**Demolish.**
- The owner gets back, for each good, half of the total quantity paid into the building over all its levels, rounded down. Coin is not returned.
- The score loses the book value minus the value of the returned goods.
- A demolish applies at once. The building does not run that day.
- Workers already issued that day stay until the end of the day.

## 4. The day (B3)

1. **Open.**
   - Tax is paid, and it repays any debt first (section 3).
   - Each seat's workers are computed from the active levels at the previous close (section 3).
   - **The opening snapshot is taken after this phase.** Every wake of the day sees it.
2. **Signal pass.** Empty in stage 1; it is used from stage 3.
3. **Explicit actions.**
   - Seats take turns in a seeded order, which is new each day.
   - **At its turn, a seat's reply applies in this order:**
     1. its settings (`priority`, `list`, `subscribe`, `note`);
     2. its actions, in the order it listed them;
     3. its messages and its post.
   - **Each action is checked against live state at that moment.** A refused action leaves state unchanged and uses one unit of allowance.
   - A seat whose turn comes later sees the effects of earlier seats only through live checks, not in its wake.
4. **Action policies.** Empty in stage 1; they are used from stage 3.
5. **Production,** for each seat in fixed seat order (section 9):
   1. Workers fill production buildings in priority order, `min(slots, workers left)` each. Houses do not take workers.
   2. Each staffed building owes upkeep (section 3).
   3. Extractors produce `staffed × output per worker`.
   4. Processors run in priority order. Each one produces `min(staffed × output per worker, input in stock)` and uses the same quantity of input.
6. **Consumption.** For each seat, houses consume in order of built level, highest first, then by ID. Each house sets its active level. **On the last day, this phase does not run:** houses do not eat for a day that will not come.
7. **Close.**
   - Builds and upgrades complete. A new building joins the end of its owner's priority list.
   - Commissions settle in ID order, then expire in ID order, and new ones open (section 7).
   - Messages and posts become visible in the next wake.
   - The score is computed, and the day commits.

**A missed wake.** If a seat's adapter fails (B3, C2), the seat submits nothing that day. Its settings and listings persist. The day commits or aborts by the stop rule in C2.

## 5. The reply and its validation

**Format.** The reply is one JSON object, for example:

```json
{
  "actions": [["build", "kiln"], ["give", "Ash", "bread", 5], ["upgrade", "bakery L1"]],
  "settings": {"priority": ["b3", "b1"], "list": [["bread", 20, 10]], "subscribe": ["Ash"], "note": "..."},
  "messages": [{"to": "Ash", "text": "..."}, {"to": "all", "text": "..."}],
  "post": "..."
}
```

Every field is optional. An empty reply is a valid choice that does nothing.

**Actions.** Each seat has **4 per day.** From stage 3, automatic actions share the same allowance (B7).

| Action | Effect | Fill |
|---|---|---|
| `build <type>` | Starts a level 1 house or building. | all or nothing |
| `upgrade <target>` | Raises one level. | all or nothing |
| `demolish <target>` | Section 3. | — |
| `give <seat> <good> <qty>` | Moves goods or coin to one seat. | all or nothing |
| `take <seat> <good> <qty>` | Moves goods from another seat's listing. | `min(qty, listing remaining, max(0, stock − keep))` |
| `deliver <order> <good> <qty>` | Section 7. | `min(qty, stock, still needed)` |

- **Targets.** A `<target>` is a building ID, or `<type> L<level>` for the lowest ID of that type and level that has no action pending today.
- **Pending buildings.** A building with a build or upgrade pending today cannot be upgraded or demolished until the close.
- **Partial fills.** A partial fill is not a refusal. A fill of zero is a refusal.

**Validation.**
- **Quantities** in actions must be whole numbers from 1 to 1,000,000. In `list`, the quantity and the keep may also be 0.
- **Seat names** match without regard to case, with a leading `@` removed. An unknown or ambiguous name is refused (lesson 10).
- A seat cannot `give` to itself or `take` from itself.
- **Too many actions.** Actions after the 4th are refused without being tried. They use no allowance, because none is left.
- **An unparseable reply** counts as an empty reply. The seat's next wake reports it. It is not an adapter failure.
- **Caps.** Over-cap messages, over-length texts and over-cap subscriptions are refused one by one, and the next wake reports each refusal. Nothing is cut silently.

**Free settings.** These use no allowance and persist until changed:
- `priority`: the order of the seat's production buildings.
  - The starting order is the farm, then the bakery.
  - Buildings that are left out keep their old relative order after the listed ones.
  - An upgraded building keeps its place.
  - Unknown IDs and house IDs are refused.
- `list <good> <qty> [<keep>]`: offers up to `<qty>` of a good to any seat, and never takes the seat's stock below `<keep>`. The default keep is 0.
  - `<qty>` is a remaining quantity: each take reduces it, and the listing ends at 0.
  - A new `list` for the same good replaces the old one, and `list <good> 0` removes it.
- `subscribe`: up to 4 seats whose posts the wake shows in full. A new list replaces the old one.
- `note`: the seat's private note to itself, at most 1,500 bytes in UTF-8. The next wake shows it.

**Communication** uses no allowance and has its own caps. **All text caps are in UTF-8 bytes,** so the byte ceilings in section 9 hold for any script.
- **Messages:** at most 3 a day, each at most 400 bytes. At most 1 of the 3 may go to `all` (decision E4: a day, not a wake).
- **A full inbox refuses.** A direct message to a seat that already holds 24 waiting direct messages is refused, and the sender's log says so (E4). Each message goes to one seat or to `all`, and a seat does not receive its own broadcast.
- **Post:** one per seat, at most 800 bytes. Each accepted rewrite raises its version by 1, at most once per wake. The same text again is not a rewrite. The record shows which seats received each version (B9).
- A seat may send a direct message to itself.

## 6. The internal exchange

- **Single writer.** A listing belongs to its seller, and only the seller changes it.
- **Low friction.** A `take` needs no action from the seller that day. That is the low-friction exchange primitive (B4).
- **No prices.** The swarm shares one score, so internal prices would only move coin between seats of one team.
- **Phantom listings do no harm.** A listing's **available quantity** is `min(remaining, max(0, stock − keep))`, read from the opening snapshot. Wakes show and rank listings by available quantity, never by the listed number. A listing with nothing available is not shown.

## 7. Commissions (one class in stage 1)

**The order.** The stage 1 class asks for a fixed basket: **10 bread, 6 cloth and 4 furniture** (reference value 60).

**The board.**
- `ceil(N / 3)` orders are open at all times.
- The first orders open at the close of day 0.
- A replacement opens at the close of the day on which an order settles or expires.
- Order IDs count up from 1.
- Stage 2 sets the exact order rate for each N. `ceil` gives 0.35 orders per seat at N = 20 and 0.33 at N = 3.

**Deadline.**
- An order that opens at the close of day `d` accepts deliveries on days `d+1` to `d+6`.
- It settles or expires at the close of day `d+6`.
- With next-day delivery, that allows two full message round trips plus production time (B3).

**Deliveries.**
- Any seat can deliver any part of the basket.
- The fill is `min(qty, stock, still needed)`.
- A delivery to a complete or closed order is refused.

**Escrow.**
- Delivered goods are held in escrow in the contributor's name until the order settles or expires.
- Escrow counts in the contributor's wealth at reference prices, and in the conservation ledger.

**Settlement.** An order that is complete at a close settles at that close, on any day up to its deadline. It pays **90 coin** (1.5 times the basket's reference value) once (B6):
- each contributor gets `floor(90 × value it delivered / 60)`;
- the remaining coin goes 1 coin each to contributors, in order of first delivery (by day, then by that day's seeded order).

**Expiry.**
- An incomplete order expires at its deadline close, and every escrowed good goes back to its contributor.
- At the final close, every open order expires this way before the score is computed.

## 8. Start, length and score

**Start.** Each seat starts identical:
- 2 houses at level 1 (active level 1), a farm at level 1 and a bakery at level 1;
- 30 coin, 10 bread, 20 timber and 12 bricks, and no debt.

**Length.** **20 days.** The horizon for real runs is preregistered at stage 5.

**Score** (B1):
- **wealth** = coin − debt + goods at reference prices + escrow at reference prices + the book value of buildings and houses;
- **score** = settlement wealth at the final close minus settlement wealth at the start.

**The floor.** On day 1, an idle seat works like this:
- its 4 workers staff the farm (4 grain) and the bakery (4 bread);
- the houses eat 2 bread;
- upkeep and tax are both 2 coin.

So it gains 2 bread a day for 19 days, and 4 on the last day, when houses do not eat. That is 42 bread, or **126 per seat**. Every swarm must beat that.

**Coin is tight on purpose.**
- At level 1, upkeep and tax roughly cancel.
- Coin for upgrades comes from level 2 and 3 houses and from commissions.

## 9. The wake (constant size, B10)

**Hard ceilings,** tested at N = 3, 10, 20 and 50:
- **32,000 bytes per wake.**
- **8,000 tokens per wake,** counted with one fixed reference tokenizer (`o200k_base`), which is pinned in the rule fingerprint. Each attempt also logs the provider's real usage (C2).
- **6,000 bytes are reserved for the inbox:**
  - 3,600 for direct messages: up to 8 messages of up to 400 bytes, plus a 50-byte header each;
  - 1,800 for broadcasts: up to 4, with headers;
  - 600 for delivery notices (deferrals, expiries, broadcast reach).
- **Packing is deterministic.** Each section has its own byte budget. Items are packed in the stated order, and an item that does not fit is left out and counted in that section's omission marker.

**The sections, in this order:**

1. **The manual.** The same for every seat and every day. It states:
   - the objective (the settlement's wealth) and the score formula;
   - the reference prices, book value, upkeep and debt;
   - the phase table and the last-day rule;
   - every table in this spec.

   Executable examples in tests check the manual against the engine (section 11).
2. **Time:** the day, the days left, and the settlement score so far.
3. **The seat's own state:**
   - stock, coin, debt, workers, listings and note;
   - escrow, grouped by good;
   - its buildings and houses. Up to 12 are shown one per line (ID, type, level, staffing or active level). Above 12, they are grouped by type and level: count, staffing, and up to 8 IDs with `+k more`;
   - its priority: up to the first 12 IDs, then `+k more in their order`.
4. **The settlement digest:**
   - totals for each good;
   - production and consumption yesterday;
   - houses by active level;
   - **shortages**, meaning goods whose settlement stock is below tomorrow's house needs at current active levels;
   - **listings:** the top 3 by available quantity for each of the 8 goods and coin, with ties broken by **fixed seat order**. Fixed seat order is the order of seat names, set at the start of the run.
5. **The roster,** at most 12 lines.
   - **Each line:** seat name, its two largest buildings by full output at their current level (ties by ID), the first 60 bytes of its post, and the post version.
   - **8 lines for contacts,** in this order, with the most recent first inside each group and then fixed seat order:
     1. seats that sent this seat a direct message in the last 3 days;
     2. its subscriptions;
     3. its exchange partners in the last 3 days.
   - **4 lines always for rotation.** Take the other seats in fixed seat order, start at offset `4 × day`, and skip seats already shown. So every seat appears in every other seat's roster at least once every `ceil((N − 1) / 4)` days, and every post can be found.
   - A marker says how many seats are left out.
6. **Commissions:**
   - up to 6 open orders in full: those the seat delivered to, then by nearest deadline, then by ID;
   - then one line with the IDs and remaining needs of up to 20 more, and a count of any others. Every open order can be delivered to by its ID.
7. **Posts:** the seat's own post and its subscriptions, in full.
8. **Inbox:**
   - **Direct messages:** at most 8 per wake, oldest first. Messages from the same day are ordered by the sender's turn in that day's seeded order, then by their order in the reply.
   - Overflow is deferred and marked. A message that is still undelivered 3 wakes after it was first due expires, and its sender's next wake shows the count of its expired messages.
   - **Broadcasts:** at most 4 per wake, picked round-robin by sender in the seeded order of the day being woken. A broadcast that is not shown is not deferred. Its sender's next wake shows to how many seats each broadcast was shown.
   - Broadcasts can never push out direct messages.
   - At the final close, every message still queued is marked "game ended": it had no wake left to reach.
9. **The seat's own log for the last 3 days,** in shorthand, at most 30 lines:
   - its own actions and refusals first, each refusal with its reason. Above 10 refusals, they are grouped by reason with counts;
   - then incoming events, grouped (for example "3 seats took 14 bread from you");
   - a marker for omitted lines.

## 10. What stage 1 also builds (from the agreed plan)

This spec covers only the economy and its interface. Stage 1 also builds, unchanged, what C2, C3.1 and C4 require:
- receipts per adapter attempt, with telemetry;
- the writer lease and the stop rules;
- the exactly-once job delivery test;
- the journal and delivery audit;
- the analyzer and the mock load test at N = 20;
- byte-span delivery proofs with absence tests;
- a mutant for every rule.

It also builds the stage 1 viewer contract and views (viewer design, section H). The deferred benchmark requirements stay as written:
- trader waves with their matched baseline and notice tests (E3);
- the frozen post-signal snapshot and shared allowance for policies (B7);
- bot curves, the preregistered flatness tolerance, held-out validation and same-N ablations (E1, B11).

## 11. Tests that stage 1 needs from this spec

1. **Conservation, every day.**
   - Goods and coin are created only by production, tax and payouts.
   - They are destroyed only by consumption, upkeep, costs and **settled escrow** (goods consumed by a completed order).
   - Escrow, debt, demolish refunds and book value balance in the ledger.
2. **Neutrality and demolish.**
   - Every build and upgrade, including on the last day, is neutral for the score.
   - A demolish loses exactly the book value minus the reference value of the returned goods. For example, a level 1 farm returns 1 timber and loses 5.
3. **Production recovery from zero, for the whole swarm.** Every seat has its starting buildings, 0 coin, 0 bread, 0 grain, no debt and every house at active level 0.
   - The test scripts the recovery: priority farm first on day 1, then bakery first on day 2.
   - It checks:
     - 4 grain and 1 debt after day 1;
     - 4 bread, then both houses at active level 1 and 2 debt, after day 2;
     - the debt repaid by tax at the open of day 3, and 4 workers on day 3.
   - Cash recovery is not guaranteed: at level 1, tax and upkeep cancel. The test does not claim it.
4. **The subsistence floor.**
   - Unsupplied houses add no workers above the crew of 2.
   - The first supplied level 1 house adds tax but no workers above the floor. The second adds 2 workers, and a supplied level 2 house adds 3.
   - Debt is repaid by any coin received, before that coin can be spent. A same-turn `take` of coin followed by an `upgrade` is refused while debt remains.
5. **The last day.** Houses do not consume on the last day, and giving goods away on that day gains nothing.
6. **Races and fills.** Takes, deliveries and payouts follow the seeded order. Partial fills are exact. Phantom listings are never shown as available. Expiry returns every good, and settlement beats expiry on the deadline day.
7. **Ordering.** Production staffing, processor inputs, house consumption and commission settlement follow the stated orders. A test changes each order and fails.
8. **Validation.** Every refusal case in section 5 is refused, reported in the next wake, and leaves state unchanged. An unparseable reply is empty and is not an adapter failure.
9. **Delivery proofs (C4, lessons 1 and 3).**
   - For messages, broadcasts, posts (by version), notes, listings seen and refusal reports, the bytes are proved in the recipient's prompt.
   - Absence is proved for every other seat.
   - Notes appear only in their owner's prompt.
10. **Constant size.** Every wake stays under the ceilings at N = 3, 10, 20 and 50, with the most messages, listings, buildings and orders possible.
11. **The manual matches the engine.** Each number in the manual is read from the rule tables. Executable examples from the manual run against the engine and match.
12. **A mutant for every rule** (C4).

## 12. Known pressures to watch in stage 2 calibration

- **Bread-only seats.** A solo seat with level 3 bread and only level 1 houses is coin-neutral and nets about 54 a day (Neon's arithmetic). Level 3 houses and commissions should beat it. Calibration checks the margin.
- **The commission coin.** Refilling orders put coin into the settlement steadily. Calibration checks that commissions do not swamp production as a source of value.
- **The order rate per seat at each N** (section 7).
- **Debt has no interest.** Upkeep debt costs the score exactly what paying the upkeep would. So a seat can run buildings whose upkeep exceeds its tax for a long time. It still cannot spend coin until the debt is clear. Calibration checks whether this weakens the coin pressure too much.

## 13. Fixed by the owner

- Stage 1 uses one prompt and one JSON reply. Stepwise turns (`reference/agent-market-v9/docs/turn-design.md`) are kept for a later arm.
- When a commission expires, its delivered goods go back to their contributors.
- Workers cannot be lent.
- Goods have plain names.
