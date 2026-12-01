# v11 build spec: program steps, castle levels 2 and 3, wine, monuments, and the City's board-game pieces

**Owner's decisions, 2026-11-25.** Build everything below and get to the point of a first run list. Neon builds with
Claude (an Opus subagent may help), Sol reviews adversarially. Background: `docs/proposals/program-steps.md`,
`docs/proposals/castle-levels-2-3.md`, `docs/proposals/new-icons.md`. Branch `e11-build` (from `e10-build`).

All of this is a new preset, `castle`: `guild_halls` plus every feature here. Older presets do not change, and their
journals, fingerprints and bot baselines stay as they are. The program steps (part 1) are on for `machines` and every
preset built on it.

**Numbers.** The owner said: keep it cheap. Each number below is derived from an existing table by the stated rule.
The table "Derived numbers" at the end lists them for the owner's sign-off with the first run list. Every value lives
in `eridu/rules.py` (`tables()`), so the fingerprint and the manual see it.

## 1. Program steps in policies

As in `docs/proposals/program-steps.md` (approved). In `do` and `else`:
`["if", cond, [steps], [steps]?]`, `["for", name, source, [steps]]` with sources `["range", n]`,
`["buildings", type, level?]`, `["orders", good]`, `["agents", cond]`, `["listings", good]`,
`["while", cond, [steps]]`, `["let", name, expr]`, `["try", [steps]]`, `["break"]`, `["return"]`; read a variable
with `["var", name]`.

- A step's condition, count or source is read when the step is reached (live state after the steps before it). A
  policy's `when` keeps today's rule.
- Every loop pass and expression node is charged to the agent's daily evaluation budget. A loop ends when the budget is
  spent, its economic actions run out, its condition fails or at `break`. Running out of actions inside a loop ends the
  loop and records one refusal, not one per pass.
- Signal writes stay at the top level of `do`/`else` (refused at save inside a loop, `if` or `try`).
- A refusal outside `try` stops the firing as today. Inside `try` it ends the `try` list only; it still counts as a
  refusal of the policy (Problems list, `refused`).
- Save check: types, variables set before they are read in the same firing, sources, loop bodies; the reason names the
  policy and the step path.
- History: each firing records loop passes and the step that ended each loop. The wake shows them in "Your machine".
- Determinism and the audit: the replay gives the same steps. Tests prove it.
- Manual: THE LANGUAGE section, beside the step rules, with one example the tests run (the housing ladder as one
  `for`).

## 2. Castle level 2: library, wine, wineries, market, tavern

**Castle level 2** is built like level 1 (escrow, completes at the close, refunded on the last day if unfinished),
after level 1. Bill: the same per-agent bill as level 1 (`castle_l1_bill`). Unlocks:

### 2.1 Wine and the winery
- New good `wine` (after `furniture` in `GOODS`; `PROCESSED` gains it). Reference price **6** (rule: its inputs' value
  1 + 3, plus processing's value added 2, as raw 1 becomes processed 3).
- New building `winery`, a processor of kind "processor" (costs, slots, rates, upkeep as every processor). Each unit
  made uses **1 grain and 1 furniture** (rule: one unit of each input, as processors use one unit today). Output per
  staffed worker as `RATE`, limited by the scarcer input.
- **Traders do not learn wine.** The trader schedule keeps sampling from the original eight goods (a fixed
  `TRADER_GOODS`), so every seed's traders stay the same as in rounds 1 to 3.
- Houses do not need wine, except level 4 (section 3.2).

### 2.2 The library (code reuse)
- **Publish:** `settings.machine.publish: {"set": [ids or names], "remove": [...]}`. A published signal or policy is a
  library entry with its engine ID (`Agent-2/p7`). Free; takes effect tomorrow.
- **Import:** a program item `{"import": "Agent-2/p7"}` in `policies.set` or `signals.set`. It runs the author's current
  version in the importer's program: `["me"]`, stock, actions and budget are the importer's. It gets its own local ID.
- **Updates:** when the author changes an entry, importers run the new version from the next day. A removed or broken
  entry is BROKEN for importers, with a Problems line, like a deleted signal.
- **Save check** includes imported items (types, signal loops), with the author's entry named in the reason.
- **Wake:** a LIBRARY line lists entries by name with author and number of importers (names only; full text by the
  existing `"read"` lookup of the author).
- **Credit:** the export records every import (who, what, when); the viewer can show code lineage.

### 2.3 Market (monument, level 2)
- **Effect:** while the settlement has a market, `give`, `take` and `fill` cost **0 economic actions** (trades between
  agents are free). Selling to traders and delivering to orders still cost an action.
- One per settlement.

### 2.4 Tavern (monument, level 2)
- **Effect:** the tavern buys wine every day: up to `QUOTA_PER_SEAT x N` wine a day (the trader quota rule) for **9
  coin** each (rule: reference price x the order premium 90/60 = 1.5). A sale is `["sell", "tavern", "wine", qty]`,
  one action (the market makes only trades between agents free).
- One per settlement.

## 3. Castle level 3: monuments

**Castle level 3:** after level 2, bill as level 1. Unlocks the monuments below.

### 3.0 How every monument is built
- **Together, in escrow:** `["deliver", kind, good, qty]` (by hand or policy, one action) delivers toward the open
  project of that kind. The first delivery opens the project. Goods and coin wait in escrow (counted in wealth),
  are refunded on the last day if unfinished, and the project completes at the close when its bill is met and it has
  enough contributors.
- **Bill:** a multiple of the castle level 1 bill (which already has bread, cloth, bricks and furniture, so every
  monument needs all processed goods). Level 2 monuments: **1x**. Level 3 monuments: **2x**. Monuments that need wine
  add wine equal to the bill's bread.
- **Contributors:** at least **2 different agents** delivered; the temple needs wine from **3 different agents**.
- **Value:** a finished monument's book value is what went into it **plus 5%**, counted in wealth.
- **One per settlement** for civic monuments; **repeatable** ones cost double for each copy built before.
- The tavern, market, town hall and church are monuments now, so **the viewer's earned landmarks are removed** in the
  `castle` preset. Every building on the map is real.

### 3.1 Town hall (civic)
- **Effect:** +1 shared action a day for every agent.

### 3.2 Church (civic, needs wine)
- **Effect:** houses can be upgraded to **level 4**. A level-4 house needs bread 2, cloth 1, furniture 1, **wine 1**;
  gives **14 workers** and **15 tax** (rule: the next step of each series: workers 2, 5, 9 then +5; tax 1, 3, 7 then
  +8). Upgrade cost: timber 5, bricks 16, coin 15 (rule: timber +1, bricks x2, coin +5 per level).

### 3.3 Temple (civic, the `shrine` model, needs wine from 3 agents)
- **Effect:** pilgrims. From the day after it completes, a standing visit `pilgrims` buys bread and wine every day,
  each up to `QUOTA_PER_SEAT x N` a day, at the top trader price step for the reference price: bread **7**; wine
  **14** (rule: 7/3 of the reference price, the top step's ratio for processed goods).

### 3.4 Watchtower (repeatable)
- **Effect:** each watchtower lets the settlement see trader visits `NOTICE` (5) days further ahead (announcements come
  earlier).

### 3.5 Great house (repeatable, the agent's own, the board-game toy house in its colour, needs wine)
- Owned by the agent that opened the project; others may contribute.
- **Effect:** counts as two level-4 houses for its owner (workers, tax, needs), without needing a church.

## 4. The City viewer
- **Meeples** (Board Game Bits `meeple_<colour>`) replace the agent pawns; asleep: lying down. Tint for colours beyond
  the four.
- **Board-game pieces in each district**, in the agent's colour: a flag, tokens, a player stand.
- **The barrel leaves the level-2 house.** **Barrels represent wine** (stock piles, carts, the winery).
- **Winery** look: a workshop with barrels. **Monuments** near the castle: market and tavern (existing models), town hall
  and church (existing models, no longer earned landmarks), temple (`shrine`), watchtower (`building_watchtower`),
  great house (`building_<colour>` toy house). Castle levels 2 and 3 show on the castle.
- **Icons** (drawn by the owner): `wine`, `loop`, `monument`, `library`.
- Network and Advanced: wine as a good; loop passes and library imports in the Programs view.
- PROVENANCE.md lists every new model and icon.

## 5. Everything else that must learn the new rules
- `eridu/bots.py`: a StewardCastle bot that builds wineries, delivers to castle levels and a monument (baseline).
- Audit, export and the observer events: castle levels, projects, contributors, imports, loop passes.
- `tools/run_game.py`: the `castle` preset.
- Tests for each part; the replay audit on a bot game of the `castle` preset.

## Derived numbers (for the owner's sign-off with the first run list)

| Value | Number | Rule |
|---|---|---|
| Castle level 2 and 3 bills | as level 1 | owner: keep it cheap |
| Wine reference price | 6 | inputs 1 + 3, plus value added 2 |
| Winery inputs per wine | 1 grain + 1 furniture | one unit of each input |
| Tavern price, quota | 9 coin; 3 x N a day | reference x order premium 1.5; trader quota |
| Level 2 / level 3 monument bill | 1x / 2x the level 1 bill (+ wine = bread where needed) | owner: keep it cheap |
| Repeatable monuments | x2 per copy | the owner's escalating-cost idea |
| Contributors | 2 agents; temple wine from 3 | owner |
| Monument value | cost + 5% | owner |
| Town hall | +1 shared action per agent | smallest step |
| House level 4 | needs + wine 1; 14 workers; 15 tax; cost timber 5, bricks 16, coin 15 | next step of each series |
| Pilgrims | bread 7, wine 14; 3 x N a day each | top trader step ratio; trader quota |
| Watchtower | +5 days notice each | NOTICE |
| Great house | two level-4 houses | house level 4 |
