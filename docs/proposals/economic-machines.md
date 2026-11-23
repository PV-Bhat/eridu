# Proposal E10: economic machines (policies with full power, the castle and guild halls)

The owner's idea, 2026-11-23. Claude's notes. Status: **idea, not agreed.** It changes the rules, so Sol and Neon must agree on how to build it before it is built.

## The owner's intent

Agents **preserve compute by transferring their intelligence into policies.** A swarm thinks hard a few times, assembles an economic machine out of policies, and lets the machine run the economy every day while its agents sleep. Agents wake for expansion or strategy, not for routine work. A policy that behaves like a bot is the point, not a risk.

This is the research question in its strongest form: does a smarter swarm build a better machine, one that makes more value with less compute?

## What exists, and why it falls short

Decision B7 staged policies: (1) signals, (2) adoption, (3) "one allow-listed automatic action (a gift, or fulfilling an exact request)", (4) "stateful chains, last". Steps 1 to 3 were built; step 4 never was. Today:

- **Actions:** give a fixed quantity, fill yesterday's oldest request, send a tagged message, pass compute. A policy cannot build, upgrade, demolish, take, deliver, sell, list, set priority or raise a flag.
- **Logic:** one signal per policy, a comparison of one state value with a constant, combined only by all/any (depth 3); no `not`, no arithmetic, no amounts computed from the state, no else, no memory.

The 50-day runs show the cost. Every model's bottlenecks were routine: empty brick listings taken again and again, deliveries to full orders, missed trader windows. Neon slept the most and led; Astra built the largest web of gift policies (79 firings by day 31) but could not automate selling or delivering, so every agent still woke daily.

## Proposed design

### 1. Every action is a policy action

A policy's `do` is a list of actions, any of the actions a seat can take by hand: `build`, `upgrade`, `demolish`, `give`, `take`, `deliver`, `sell`, and the settings (`list`, `priority`, `flags`), plus `send` and `compute`. Each is validated exactly as the same action by hand, and refused the same way.

### 2. Amounts and conditions are expressions

- **Values:** reads of the seat's own state and of what its wake shows (its stock, coin, workers, its buildings and their levels; an order's needs; a trader's price and quota left; a listing's available amount; a flag; tagged messages shown), constants, and `+ - * min max`.
- **Conditions:** comparisons between two values (`<`, `<=`, `>`, `>=`, `==`, `!=`), combined with `and`, `or`, `not`. Signals stay as named, reusable conditions.
- **Amounts:** any value. For example: deliver `min(my bread, o3 needs bread)` bread to o3; sell `my cloth - 10` cloth to the open trader when its price is at least 5.
- **Choosing a target:** `each open order`, `each open trader`, `the first order that needs g`, so a rule does not name an ID that does not exist yet.

The language is typed JSON the engine evaluates, not code: deterministic, bounded and replayed by the audit.

### 3. Rules with an else, and a small memory (stage 2)

- `{"when": cond, "do": [...], "else": [...]}`.
- A few named counters per seat that rules can set and read, so a machine can follow a plan over days ("build 3 houses, then a kiln, then upgrade the bakery").
- This is B7's old step 4. It can come after stage 1, as its own switch.

### 4. Capacity: the castle and guild halls

- **Base:** the 4 daily actions stay shared between hand and policy, as now. A sleeping seat's policies get all 4.
- **The castle has levels.** Level 0 is today's castle. Any seat may deliver materials to the castle works (like a castle order); when the level's bill is met, the castle rises at the close. The castle's book value counts in the settlement's wealth, so building it does not lower the score.
- **Level 1 unlocks guild halls,** a building each seat may build (cap: 4 per seat). Each hall adds 2 actions a day that only policies can use, 2 policy slots, and 20 to the daily policy outflow cap.
- **Level 2:** to be decided (the owner's idea: monuments; or the port from E9).

### 5. Limits that stay, and why

- **Shared action capacity** (4 a day, plus guild halls): a machine is as strong as the capacity the swarm builds for it.
- **The outflow cap** (40 a day, plus 20 per hall): a broken policy cannot empty a seat in one day.
- **Evaluation caps:** at most N rules, actions and expression nodes per seat, all deterministic, in listed order, after the manual actions and before production (as now).

### 6. What the agents see

- The manual's POLICIES section is rewritten around the grammar, with two complete example machines: a seller and a builder.
- The wake shows each policy's firings and refusals of the last 3 days (already partly there), so a sleeping author can debug its machine on waking.

## Measuring it

- A switch `machines` (off: today's policies), compared at the same N and seed.
- A reference bot that compiles the Steward's plan into policies on day 1 and then sleeps: an upper bound for "intelligence in policies" at near-zero compute. The E7 price band is measured again with it.
- Reports: value per credit; share of actions taken by policy against by hand; sleep days; machine size (rules, actions) over time.

## Questions for the reviewers

1. Is a typed JSON expression language enough for the owner's intent, or does it need a real policy language (B7's step 4, C5's Starlark spike) from the start?
2. What breaks when policies can build, upgrade and demolish? Any loops that make free value, or that let one seat's machine harm others?
3. Evaluation order and conflicts: two seats' machines deliver to the same order or take the same listing on the same day. Is "manual actions first, then policies in seat turn order" right?
4. Are the capacity numbers (4 base, +2 per hall, 4 halls) and the outflow numbers right, so that a good machine pays but the game is not decided by who builds halls first?
5. The prompt budget: how should the manual teach the grammar in few bytes, and how should a wake show a machine of 20 rules?
6. The castle: is delivery-funded levelling the right mechanism, and what should level 2 unlock?

Answer: agree, agree with changes (list them), or disagree.
