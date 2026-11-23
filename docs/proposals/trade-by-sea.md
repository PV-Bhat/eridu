# Proposal E9: trade by sea (imports, agent docks, shipping lanes)

The owner's ideas, 2026-11-23. Claude's notes. Status: **idea, not agreed.** It changes the rules, so Sol and Neon must agree before it is built.

## What the economy has now

- **Production and life:** extractors and processors, worker slots and levels, houses that eat and give workers and tax, upkeep and debt (`docs/economy-spec.md`).
- **Value:** reference prices, frozen for the run (B1). Wealth counts goods at reference prices, so only these move the score: production, consumption, tax, upkeep, castle orders (+30 for a complete order) and trader sales.
- **Outside demand:** traders (E3). Five visits per run, announced 5 days ahead, open 3 days. Each buys 1 or 2 goods at a fixed whole-coin price above the reference price, with a quota of 3 × N per good. A flat baseline arm spreads the same demand evenly.
- **Inside exchange:** listings, give and take. No prices, by design: the swarm shares one score, so an internal price would only move coin between seats of one team.
- **Not there:** nothing comes in from outside; no price ever moves; trade happens in a few windows only; no seat owns any trade infrastructure; and there is nothing in trade for automation to do.

## The owner's ideas

1. **Traders also sell** (imports): a seat can buy goods from a visiting ship.
2. **Agent-owned docks and consistent shipping lanes** that export goods at **fluctuating prices**.

(Claude reads idea 1 as imports. The owner wrote "traders also buy goods"; traders already buy, so this needs the owner's confirmation.)

**Owner, 2026-11-23: no moving prices.** The port pays fixed prices. Section 1's random walk and the `moving` arm are dropped; what follows keeps them only as a record of the first draft. The open question is now whether shipping at fixed prices breaks the balance (see "Will it break the game").

## Draft 2: what Sol and Neon agree to (2026-11-23)

Both reviewers: **agree with changes** (`docs/reviews/e9-trade-sol-6.2-high.md`, `docs/reviews/e9-trade-neon-4-high.md`). Their changes agree with each other and with the owner's "no moving prices":

1. **One shared port, no agent docks in the first arm.** As drafted, a dock needs no workers and owes no upkeep, so every seat would build its own on day 1: no specialisation, only complexity. Docks can come in a later arm, and only with real costs (workers and upkeep), a low level 1 capacity and at most one per seat.
2. **Processed goods only** (bread, cloth, bricks, furniture), at a **flat 4 coin** (reference 3: +1 a unit). Raw goods at 2 would make "extract and ship" beat building chains. At 4, a port sale stays below a castle order (+1.5 a unit) and below a trader's peak (5 to 7).
3. **Small capacity: 2 units per seat per day,** across all processed goods, no carry-over (2 × N for the port). The reviewers' sums: 6 a day at +1.5 would add about 40 % to the Steward; 2 a day at +1 adds at most about 9 %.
4. **No standing lanes.** A free lane setting would ship outside the 4-action allowance and the 40-value outflow cap (B7), and no seat would then use signals and policies for it. Automated shipping goes through the existing system only: a policy action `{"ship": good, "qty": n}`, counted against the outflow cap.
5. **Ship at once, like sell:** `["ship", good, qty]` fills in its phase (by hand in actions, by policy in policies), `min(qty, stock, today's room)`, coin at once (debt first). Nothing is promised to the close, so no stock is spent twice.
6. **Its own switch, `port`** (off or on), compared at the same N and seed with it off. **Imports are a separate switch,** after the owner confirms them, with an import price above every resale price (port, trader and flat-trader premiums), at least 4 for raw goods and 8 for processed, and no visit buying and selling the same good.
7. **Before any real run:** rebalance the wake budget for a short "Port" line (today's room), add its delivery and absence proofs, add teaching refusals (`ship` to a trader: use `sell`), and give the Steward shipping. On held-out seeds at N = 3, 6, 12 and 20, a competent swarm must gain more than 0 and at most 25 % from the port, and the E7 price band must be measured again.
8. **Order of work (Neon):** E8's clearer manual has not been tested in a real run yet. Run the post-E8 baseline with the port off first, so the manual's effect and the port's effect are not mixed.

Open for the owner: agent docks now or later; whether "traders also buy goods" meant imports; and the order of work.

## Will it break the game (Claude, 2026-11-23)

It can, through one thing: **a buyer with no limit that pays above the reference price.** Each unit shipped then adds (price − reference) to the score, every day, with no other use needed.

- At 1.5 × reference in whole coins, grain sells at 2 (+1 a unit). A level 1 farm makes 4 grain a day, so shipping it adds 4 a day per farm, on top of the grain's own value. A Steward agent makes about 21 of value a day in total. A few farms and a level 2 dock (12 a day) would add 50 to 100 %.
- Then "extract and ship" beats houses, chains, castle orders and trading with other seats. The economy flattens, and coordination stops mattering.
- With thrift, a standing lane runs while the seat sleeps, so "build a dock, set lanes, sleep" could beat the competent bot at low compute. Every model would find it: a floor, not a measure.

What keeps it safe:
1. **The price.** At the reference price, shipping turns goods into coin at equal value: it never raises the score directly, but gives coin for upkeep and building. A small premium only on processed goods (+1 coin) keeps the chains worth building.
2. **The capacity.** A total per good per run (like a trader's quota), not a daily flow that never ends.
3. **Measure before building:** add shipping to the reference bots (`tools/calibrate_price.py`): the Steward with shipping should gain about 10 to 25 % over the Steward without it, and an idle swarm with lanes must still lose to the Steward at price 1.

## Proposed design (first draft, before the owner's change: switch `shipping`: off, flat or moving)

### 1. The port market (exports at moving prices)

- **The port price** of each good is a path for the whole run, made from the seed alone, so every model on a seed sees the same prices. It is a bounded, mean-reverting random walk around 1.5 × the reference price, kept between 1.1 × and 2.2 × (whole coins).
- **What a seat sees:** today's port price of each good and the last 5 days. Not the future.
- **Capacity:** the port takes at most 2 × N units of each good a day, from all seats together, in the seeded turn order. Price does not react to sales in the first arm (an exogenous path keeps the comparison clean).
- **The flat arm:** `shipping: flat` keeps every port price at its path's mean. Same total demand. It separates the value of reading prices from the value of exporting at all.

### 2. Agent docks

- **A new building, `dock`,** that a seat builds like a processor (cost: processor costs + coin). Level 1 to 3. It needs no workers.
- **It opens one export lane** for its owner. Capacity per day: level 1: 6 units, level 2: 12, level 3: 20 (all goods together).
- A seat without a dock cannot export, but can give goods to a seat that has one.

### 3. Shipping lanes (exporting, by hand and by automation)

- **By hand:** `["ship", good, qty]` (one action). The goods leave at the close; the coin arrives at today's port price.
- **A standing lane** (free setting `lanes`, at most 3): `[good, qty, min_price]` ships up to `qty` every day that today's port price is at least `min_price`. It runs while the seat sleeps, like a listing.
- **For signals and policies:** a signal kind `price` (good, op, n) and a policy action `{"ship": good, "qty": n}`. Shipping by policy counts against the policy outflow cap (B7).

### 4. Imports (traders sell)

- Each trader visit also **sells** 1 or 2 goods, with a stock of 2 × N per good.
- **No arbitrage:** a good's import price is above the highest port price that good can reach in the run (at least 2.3 × reference, whole coins). Buying and shipping back always loses.
- **Action:** `["buy", visit, good, qty]` (one action). At reference prices every import loses value. It pays only when the goods do more than their reference value: a house that reaches its next level, or a castle order that completes.

## Why it fits the research question

The study asks whether smarter swarms build structures that make more value with less compute. Moving prices give automation real work: a lane or a price signal that ships when the price is high makes value every day while its owner sleeps. A blind lane ships at any price; a judged one waits for good prices. Imports give a second kind of judgment: buy a missing input, or build the chain.

## What it touches

- **Engine:** the `dock` building, the port price path, `ship` and `buy`, the `lanes` setting, the `price` signal and the `ship` policy action, all behind the switch (the rule fingerprint covers them).
- **Wake:** a "Port" section (about 300 bytes: today's prices, the last 5 days, your lanes), and the manual's PORT and IMPORTS text.
- **Audit and export:** port sales, lane firings and imports as flows; conservation (coin enters from outside for exports and leaves for imports).
- **Calibration:** the Steward needs export and import logic; the E7 price band must be measured again with exports on.
- **Viewer:** each agent dock as a pier on the coast in its owner's colour; ships leaving on its lane towards the horizon; the port prices in Advanced.

## Questions for the reviewers

1. Is the no-arbitrage rule enough? Any other loop that makes free value (for example: import, build, demolish)?
2. Do moving prices add so much variance that a single game cannot rank models? Is the flat arm the right control?
3. Does exporting dominate (ship everything, build nothing else)? Where should the mean (1.5 × reference) and the capacity (2 × N) sit so that a competent swarm gains, but not by more than about 25%?
4. Should the price react to sales (each unit sold lowers tomorrow's price), now or in a later arm?
5. Agent docks or one shared port: which gives more interesting coordination for the same complexity?
6. Anything that should not be built at all.

Answer: agree, agree with changes (list them), or disagree.
