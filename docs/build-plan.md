# Eridu: design decisions and build plan, draft 3 (agreed)

**Status: agreed.** Draft 1 was reviewed by GPT-6.2 Sol (high) and Gemini 4 Neon (high), and draft 2 again by both (`docs/reviews/`). Both final verdicts were "agree with changes", and draft 3 adopts every change they listed. Nothing is open. Owner decisions E2 and E3 and the viewer amendment (`docs/viewer-design.md`, section H) were added later. Both reviewers agreed to them with changes (`docs/reviews/viewer-draft3-*.md`), and the text includes those changes.

## Decision E1: Eridu is a relative benchmark (the owner's ruling, as refined by both reviewers)

- **What it measures:** how a model family's swarm behaves and performs at different population sizes. That is the benchmark in its own right. Every model family plays the same economy, the same seeds and the same N grid.
- **Headline claims cover end-to-end scaling in this economy:** "model X's swarm scales differently from model Y's here". Mechanical effects of N are shared across families, but they do **not** fully cancel. Single-agent skill can interact with easier mechanics at large N; for example, a family good at spotting easy commissions gains more from a bigger board. So:
  1. **Stage 2 engineers the economy so a solo bot's value per agent stays flat across N,** within a preregistered tolerance. Reports also give resource access and commission difficulty by N.
  2. **Bot reference curves** (a solo bot with no coordination, and a competent coordinating bot) are computed at every N in the scored grid (3, 6, 12, 20).
  3. **A gain is attributed to a specific coordination feature only with a same-N ablation** of that feature. An independent-seat LLM control is optional.

## Decision E2: no spatial mechanics (owner, 2026-11-22)

The game has no space. Buildings and goods are owned assets with no coordinates: no adjacency, no distance, no travel time and no map size. Nothing in play depends on position. Any layout in the viewer is cosmetic, drawn deterministically from ownership, and it never feeds back into the game.

## Decision E3: no eras; a stable economy with trader demand waves (owner, 2026-11-22)

The game has no eras. Buildings, recipes and production chains are the same all game, and nothing expires, so no assets are stranded. Change comes only from **traders**:
- **A preset wave schedule, fixed per seed.** A wave generator table and the notice lead are rule tables, so they are part of the rule fingerprint. The generator makes each seed's schedule, which is the same for every model family on that seed and is recorded in the run manifest.
- **What a wave does.** For a window of days, a trader visit buys some goods. Each visit has, for each good, a total quantity cap and a buy price, and it can open commissions for those goods (B6).
- **Traders only buy.** Nobody can buy from a trader, so there is no arbitrage against the reference prices.
- **Quotas.** Sales on one day that exceed a visit's remaining quantity are filled in the seeded conflict order (B3). The last sale is filled partly. Overlapping visits for the same good fill in a stated order.
- **Advance notice.** Each visit is announced a fixed number of days before trading opens. The lead comes from the phase table, so that two complete message round trips finish before trading opens. With next-day message delivery, that is 4 days. A test checks the lead against the actual delivery phases. An announced visit stays in every seat's compact state from its announcement to its end, so a seat that missed the announcement day still sees it.
- **Scaling with N.** For each good, the quantity of each visit is proportional to N, with a stated constant, so the solo-bot curve stays flat (E1).
- **A switch with a matched baseline.** With waves off, the traders buy the same total quantity of each good, at the same average premium over the reference price, spread evenly over the game. Waves-on minus waves-off then measures adaptation to timing, not a larger profit. The solo-bot flatness is validated on held-out seeds in both settings.
- **The score is unchanged.** It stays at the frozen reference prices (B1). A settled trader sale changes the score by the quantity times (the trader price minus the reference price). A commission changes it by the payout minus the reference value of the goods given. Tests check both.

Decision E3 replaces B5 (overlapping eras). The traders are the outside market of stage 2.

## Decision E4: policies on messages, manual flags, sleep and compute routing (owner, 2026-11-22)

**What agents may do:**
- write policies that read messages (through bounded tag counters) and send templated messages;
- raise flags by hand;
- sleep with edge-triggered wake rules;
- bank compute;
- route their daily compute to themselves, to savings or to another seat.

**What stays fixed:**
- the objective is the settlement's value, and compute is never scored;
- the manual says all of this plainly.

**How it is engineered:** in `docs/policy-and-compute-design.md`, agreed by both reviewers with changes. It amends:
- **B7:** frozen inputs, next-day effects, shared action and message quotas, and new tier 3.1a, 3.1b and 3.3b switches;
- **B8:** integer credits, inflow and bank caps, and a non-compounding bonus that is 0 by default;
- **B9:** a cap of **3 messages a day**, not 3 a wake;
- **C2:** sleeping seat-days are never failures;
- **C3:** stage 4 splits into 4a (budgets and transfers) and 4b (sleep, banking, routing policies).

Stage 1 gains one rule: a **pending-inbox cap** of 24 direct messages a recipient.

## Decision E5: agents are named Agent-1, Agent-2, ... (owner, 2026-11-23)

Real runs name their seats `Agent-1` to `Agent-N`, and the agents see and use these names in their prompts and replies ("easier to read"). The engine orders seat names naturally (Agent-2 before Agent-10). The manual's examples use the same form. Older runs and the viewer fixtures keep `S00`-style ids; the viewer shows those as Agent-N. The name is the same for every model, so it does not change the comparison between models.

## Decision E6: group messages (owner, 2026-11-23; Sol and Neon: "agree with changes")

In terra-01, 36 of 37 messages were broadcasts: agents had no way to talk to a subgroup. With the switch `groups` on (off by default, part of the rule fingerprint), a message's `to` may list 2 to min(4, N - 2) seats; with 3 seats there are no groups, because two peers would be everyone.

- **Cost:** at most 1 group message a day, and it is one of the day's 3 messages. A valid group costs its slot even when every named inbox is full (no free probing).
- **Validation first:** text, size, tag and every name are checked before any inbox. A wrong, repeated (ignoring case and `@`) or self-naming entry refuses the whole message and costs nothing.
- **Delivery:** each named seat with room receives it like a direct message (inbox cap of 24, sleep, expiry after 3 due wakes, tags read by inbox signals the day after it is shown). A seat whose inbox is full does not receive it and is named in the sender's private log; it is not stored as a recipient, so it gets no roster contact and no wake trigger.
- **Header:** `from Agent-1 (day 3) to you, Agent-5 [status bread 4]: ...` names the other recipients, never the reader; with one recipient left it reads as a direct message.
- **Tags:** offer, status and alert; never request (a request goes to one seat, so no two fill policies can pay it).
- **Policies:** `send` stays one seat.
- **Audit:** each copy is proved whole-line in its recipient's wake; the absence check also hides who was in a group from every seat that is neither the sender nor a recipient. Tests: `tests/test_groups.py`, with mutants in `tools/mutants.py`.
- **Comparison:** the `groups` preset in `tools/run_game.py` is `full` plus groups; a claim about groups needs a matched same-N run of each.

## Decision E7: thrift, structures that make value with less thought (owner, 2026-11-23; Sol and Neon: "agree with changes")

**The question it serves.** Do smarter swarms build coordination structures (signals, policies, wake chains, compute routing) that create more economic value with less compute? Coordination counts while agents sleep, not only when they are awake. City value stays the primary measure. Thrift is a **condition**, switched on and off at the same N and seed (E1); the presets are `thrift` (price 1) and `thrift0` (the same mechanics, price 0), against `full`.

With the switch `thrift` on (off by default; it needs compute, sleep, transfers and policy actions; it, `compute_price`, the check-in interval, the cooldown and the default rule are in the rule fingerprint):

1. **A price on thought.** Score = wealth gained − `compute_price` × credits charged for committed wakes. A failed wake is not charged; grants, transfers and saved credits add nothing. The price is a whole number from 0 to 4. Calibrated on held-out seeds with the competent `bots.Steward` (docs/run-notes/price-calibration.md): the band is 0.53 to 2.62 per credit (idle would win only above 7.85, blind sleep above about 6.5; sleeping by judgment pays at any price), and the price stays at 1. The manual's OBJECTIVE and COMPUTE state the price; each wake shows the score with wealth gained and the compute deduction.
2. **A default wake on messages.** Every seat starts with the wake rule `{"signals": [], "from": "any", "source": "any", "effort": "low"}`: a direct or group message (manual or by policy, never a broadcast) sent after its sleep began, still waiting in its inbox, wakes it at the rule's effort for that wake only. The seat may narrow the rule, set its effort, or clear it. The message that woke a seat comes first in its inbox, so it is always shown and proved. After a policy message wakes a seat, policy messages cannot wake it for 2 days (no ping-pong between policies); manual messages still can.
3. **A free check-in.** A seat asleep for 10 days in a row wakes once at low effort, for no credits, and may sleep again. The export's compute check accepts a zero-cost low wake only when the wake gate recorded the cause `checkin`.
4. **Compute by policy.** `{"compute": seat, "credits": 1..2}` queues a transfer from the seat's next fresh grant (never saved, received or bonus credits), at most one firing a day, using no action. Tomorrow's ledger admits it under the inflow cap (4) and the balance cap (8), after the seat's own manual transfer and before its sleep plan.
5. **Limits unchanged for the first pilot:** 8 signals, 6 policies, depth 3, fan-in 4, the shared 4 actions and 3 messages a day, the 40-value daily outflow (B7).

**Guarding the comparison** (both reviewers): doing nothing must not win. Reports give gross wealth, credits, provider tokens, value per credit, coordination acts by source (policy against hand), sleep days and wake causes, and structure size over time; an idle reference curve and the `thrift0` arm separate the price from the mechanics; a preregistered value-loss tolerance applies. Tests: `tests/test_thrift.py`; mutants named "thrift:" in `tools/mutants.py`.

## Decision E8: the manual states every rule an agent needs, and no strategy (owner, 2026-11-23; Sol and Neon: "agree with changes")

The first two real thrift runs (`docs/run-notes/sol-thrift-01.md`, `docs/run-notes/hydrogen-thrift-01.md`) showed gaps in the manual. The wake listed trader visits, but the manual never named traders or the `sell` action: Gemini 4 Hydrogen sent `deliver` to traders 19 times and never sold. The manual said what effort costs, never what it does or that it persists. It said in one clause that policies run during sleep. The owner asked for "crystal clarity" on traders, on effort (higher effort is better for complex tasks; medium is the default for most tasks), and on sleeping with policies active.

- **New and rewritten text** (`eridu/wake.py`): a TRADERS section; ACTIONS as a list with `sell` and the rule "deliver works only on orders, sell only on traders"; ORDERS with the value they add (+30), the order board size, the last-day expiry and the payout rounding; COMPUTE with the owner's effort guidance (as statements: higher effort reasons longer and helps on complex tasks; medium is the default for most tasks; the setting persists; a rule wake or check-in uses its own effort once); SLEEP stating what goes on while a seat sleeps, gated on each switch, that signals, policies, a wake rule and sleep can be sent in one reply, that a refused policy does not stop the sleep, and that any wake ends the sleep; the WAKE RULE defaults, caps and the cutoff day; REPLY with where every field goes and one example reply built from the switches that are on.
- **Rules the reviewers found missing, now stated:** extractors before processors; staffed buildings owe upkeep; priority keeps omitted buildings last; listing quantities are totals and `keep` guards only against take; give is all or nothing, take/deliver/sell fill partly; signal operators, id format, coin minus debt, stock without escrow, inbox counts messages shown in a wake (0 while asleep), listing signals need a subscription, a new signal list cannot rise on its first day; policies fire in order before production; a send policy uses an action and a message.
- **No strategy advice** (both reviewers): the price clause states only the price ("every credit charged for a wake lowers the shared score by 1"). The earlier "Build value first; spend thought where it pays, and let policies, signals and sleep do routine work" and the draft "Save credits mainly by sleeping ..." are gone. The study measures what models choose.
- **In the wake:** a one-line how-to at the top of Orders and Traders; trader amounts read "15 left" (in waves mode the amount is the visit's remaining total, not a daily refill, so "buys 15 today" misled); the compute line reads "effort setting medium (it stays until you change it)".
- **The castle** (owner, 2026-11-23): orders are the castle's. The manual says "THE CASTLE'S ORDERS ... The castle asks the settlement for goods", the wake's section is "Castle orders", and the viewer's plaza is the castle's courtyard. The rules, the IDs (o1, o2, ...) and the action `deliver` are unchanged.
- **Refusals that teach:** `deliver` to a trader says to use `sell`, and `sell` to an order says to use `deliver`.
- **Comparison:** the manual and the refusal texts are in the rule fingerprint, so runs before and after E8 are separate sets (sol-thrift-01 and hydrogen-thrift-01 are pre-E8). Reviews: `docs/reviews/manual-clarity-sol-6.2-high.md`, `docs/reviews/manual-clarity-neon-4-high.md`. Tests: `tests/test_manual.py` (the manual's own example reply is accepted, and its policy fires every day the seat sleeps); mutants named "manual:" in `tools/mutants.py`.

## A. What Eridu is

Eridu is a relative benchmark of swarm intelligence. A swarm of N agents (scored N = 3, 6, 12, 20, plus 50 as a load test), all from one model family, builds a settlement economy together. Families are compared on identical worlds and N grids.

## B. Design decisions

1. **One swarm, one settlement, an absolute score.**
   - **Score:** end wealth minus start wealth. Goods and completed buildings are valued at a frozen reference price table fixed per seed. Liabilities are subtracted. Unspent compute credits score zero.
   - **Comparison:** duplicate play on the same seed.
2. **N up to 20, no plot or slot limits.** Exact laws for how resources, commissions and market depth scale with N are written in the spec, and the solo bot's curve is held flat within tolerance (E1).
3. **One round is one day,** with a published phase table:
   - **Fixed order:** the signal pass, then explicit actions, then action policies, then production, consumption and close.
   - **Snapshots:** every wake resolves from one opening snapshot. Action policies evaluate on a frozen snapshot taken after the signal pass, and they are checked against live free assets when they execute.
   - **Conflicts** resolve in seeded order.
   - **Missed wakes, submissions and deliveries** have written rules.
   - **Deadlines:** commission deadlines allow at least two to three message round trips.
4. **The settlement loop.** Written rules for:
   - worker assignment;
   - upkeep;
   - ownership;
   - flows that create, transfer or consume goods and cash.

   A low-friction internal exchange primitive moves goods between owners. Tests cover housing spam, last-day construction and unrecoverable shortage spirals.
5. **Trader waves (E3),** with written rules:
   - a commission that a wave opens stays open to its own deadline after the wave ends, and settles under its original terms;
   - overlapping visits for the same good resolve in a stated order, and quotas fill in the seeded order (E3);
   - trader announcements are a channel. Each one is proved in every seat's prompt, and absence is proved before its announcement day and in every run with waves off.

   Waves are a switch.
6. **Commissions,** with:
   - stable IDs;
   - partial-fill rules;
   - seeded tie-breaking for same-day completions;
   - one payout per fulfilment;
   - a stated scaling with N that keeps prompts bounded.
7. **Policies, tiers 1–3,** each a separate switch, in this order:
   1. read-only monitors and signals;
   2. immutable, versioned adoption;
   3. one allow-listed automatic action (a gift, or fulfilling an exact request);
   4. stateful chains, last.

   **Automatic and manual actions share one daily action allowance per seat,** and failed attempts count against it. Automation buys reliability, never extra actions.

   Signals declare their inputs statically. Fan-in and depth are capped, and cycles are refused for a whole batch. Each seat has hard caps on steps, memory, state, daily firings and gross outflow, counted across copies and versions. Policy errors and stale signals appear prominently in the wakes of the author and of every reader.
8. **Compute budgets,** after a fixed-effort baseline:
   - effort, usage (including reasoning tokens), cost and the identity source are logged on every adapter attempt from stage 1;
   - a per-model price calibration on a fixed suite of wakes, run for every competing family, using only the effort levels every participating provider supports;
   - credits refunded on transport failure;
   - transferable credits, with a fixed, non-transferable budget as the control, and the same credits issued per seat.
9. **Coordination channels:** messages and single-writer, versioned per-seat posts. The record shows who saw each version, and backpressure and overflow rules are written.
10. **Prompts of constant size, with bounded discovery for everything that grows with N:**
    - **Bounded summaries plus the seat's own subscriptions or queries** cover the posts, the seat roster, the policy catalog and the available signals.
    - **A hard ceiling** in bytes and tokens per wake, tested at N = 3, 10, 20 and 50.
    - **Reserved space for unread messages.** Excess is rejected or explicitly deferred before any delivery is promised.
    - **A compact snapshot of the current state** and an explicit marker for omitted history.
11. **No enchanting, no skills, original names.** Numeric calibration targets are preregistered before tuning (including the solo-bot flatness tolerance), and **checked on held-out seeds** after tuning. The calibrated tables are locked into the journal's rule fingerprint before any real model run.

## C. Build plan

**C1. Layout.** `eridu/` (running code), `reference/agent-market-v9/` (frozen and never imported; a test enforces it), `viewer/`, `tools/`, `docs/`.
- The port defects are fixed:
  - journal tests, with a manually verified stale-writer mutant;
  - a `publication()` test;
  - the server root;
  - the dead mock and the wording leftovers.
- The isolated Codex and Grok login homes under `~/.armor-exchange` are a marked shortcut.
- The suite has 85 tests.

**C2. Engine architecture.** The v9 patterns (registry, pure renderer, atomic day commit, keyed randomness), plus:
- **Receipts per actual adapter attempt, retries included.** Each one stores the private payload, `effort`, `usage` (with reasoning tokens) and `cost_usd`. **A blocked or failed attempt never counts as delivery.** Today's receipt hashes reconstructed text even when the launch was blocked, and stage 1 fixes that.
- At most one accepted reply per wake. The writer lease is taken before any probe or send. Resume and failure rules are predefined.
- (model, effort) pins with the identity source recorded. Private tables for wakes, receipts, stopped sends, pins and interviews. Interviews stay out of gameplay sessions.
- Provenance tags on events, and byte-span proofs for signals, posts and policy errors.
- **Stop rules:**
  - a day is not committed when **2 or more seats fail**, at every N. One failed seat commits, and two abort. Tests cover N = 3 and 20, and Health and Audit shows the threshold and each seat's failure streak. (This replaces "at least 2, or more than 10% of N, whichever comes first", which halted on one failed seat at N ≤ 9 and contradicted its own example.);
  - an aborted day is retried at most twice. If its third try also aborts, the run stops;
  - a seat's failure on any try of a day counts once toward its streak for that day;
  - a run stops when one seat fails 3 days in a row.

**C3. Stage order.**
1. **Core settlement:**
   - the loop and the internal exchange;
   - **one fixed commission class;**
   - messages and posts, and constant-size views tested at N = 3 and 20;
   - the frozen score and the phase table;
   - the runner, with journal, delivery audit and attempt telemetry;
   - an **exactly-once job delivery test** that runs separately from the balance ledger;
   - a minimal analyzer, and a mock load test at N = 20.
2. **The full economy and bot reference curves:**
   - the trader wave schedule (E3), a switch;
   - the scaling laws for N;
   - solo and coordinating bots at N = 3, 6, 12 and 20;
   - the flatness tolerance, and validation on held-out seeds.
3. **Policies and signals,** in the order of B7, each a switch, with bots that use policies.
4. **Compute budgets** (B8).
5. **Scale and pilots,** after **preregistering**:
   - the fixed-effort primary outcome, horizon, seed blocks, repeats and smallest worthwhile effect;
   - the rules for inclusion, outages, retries and identity drift;
   - same-N ablations;
   - schedules that interleave the families' paired runs.

   Then the N = 50 stress test, real-model cost and latency, and repeated same-model pilots to set the seeds per cell.
6. **The City, Compare and export** (`docs/viewer-design.md`, section H). The data contract and the other views are built from stage 1, and the analyzer grows at every stage.

**C4. Rules for every stage.**
- Delivery is proved by the bytes in the recipient's prompt, and absence is tested for everyone else, on every channel.
- The manual is checked against the engine by executable tests.
- Every rule has a mutant that a test kills.
- A different model family reviews every change adversarially before it merges.
- **GPT-6.1 Terra test runs are capped** at 10 seats, 6 days and 400 calls per run, retries included, unless the owner approves more.

**C5. The policy language: a one-day spike.** Test `starlark-pyo3` on Windows with Python 3.12 (and 3.14 if wheels exist) against:
- a CPU bomb, a memory bomb and deep recursion;
- determinism;
- hard step and memory caps that don't crash the host;
- the absence of loaders and host callbacks.

If it passes, use Starlark. If not, use a small, pure-Python interpreter for a whitelisted Python subset, with exact step, byte and state caps. The first automatic action (B7.3) needs only a typed condition-and-action schema either way.
