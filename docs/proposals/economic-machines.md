# Proposal E10: economic machines (policies with full power, the castle and guild halls)

The owner's idea, 2026-11-23. Claude's notes. Status: **idea, not agreed.** It changes the rules, so Sol and Neon must agree on how to build it before it is built.

## The owner's intent

Agents **preserve compute by transferring their intelligence into policies.** A swarm thinks hard a few times, assembles an economic machine out of policies, and lets the machine run the economy every day while its agents sleep. Agents wake for expansion or strategy, not for routine work. A policy that behaves like a bot is the point, not a risk.

This is the research question in its strongest form: does a smarter swarm build a better machine, one that makes more value with less compute?

## Draft 2 (2026-11-23): what is agreed, and what the owner decides

Reviews: `docs/reviews/e10-machines-sol-6.2-high.md` and `docs/reviews/e10-machines-neon-4-high.md`. Both: **agree with changes.**

**Agreed by both reviewers (and the owner's intent):**
1. **Typed JSON rules, not a programming language** (no Starlark): deterministic, bounded, replayed exactly by the audit, and fair across model families. Compact prefix-list syntax, e.g. `["min", ["stock", "bread"], ["order_needs", "bread"]]`, reusing the action syntax.
2. **Every action a seat has** is a policy action (demolish: see decision 3), validated by the same handlers as by hand, run in the policies phase.
3. **Live evaluation:** conditions, amounts and targets read the live state when the policy acts, so two machines do not collide on the same order or listing. Morning signals stay frozen only for "rose today" edges.
4. **Deterministic selectors** instead of hard IDs: `first_order(good)` (earliest deadline, then lowest ID, still needing the good), `best_trader(good)` (open, quota left, highest price), with matching reads (`order_needs`, `trader_price`, `trader_avail`); plus `count(type, level)`, `house_need(good)`, `day`, `days_left`, `castle_level`, `castle_needs(good)`, and priority by building type.
5. **Order of the day:** manual actions first, then each seat's policies in the seeded seat order. A rule stops at its first refusal; refusals still use an action.
6. **Sleeping machines read messages that arrived:** a request addressed to the seat counts while it sleeps, and is marked answered once a gift fills it.
7. **`wake` is a policy action:** it wakes the owner the next day, through the normal wake gate and compute charge.
8. **Authors set their own reserves** (stock and coin a machine may not spend below); an awake owner can pause a rule the same day.
9. **Edit by rule id** (`policies_patch`: set, remove, order) instead of resending the whole machine; the wake shows each rule on one line with its last 3 days (fired, refused, last reason), and totals for large machines. The "your automation" budget grows (4,000 bytes, taken from other sections), tested at N = 50.
10. **Anti-talk caps on literals:** numbers written in rules stay within ±1,000, and rule and counter names stay private in the public catalog, so rules cannot become a free message channel. (A study-integrity reason, not a power limit.)
11. **Separate switches:** `machines` (full policies, inside the 4 daily actions) and `castle` / `guild_halls` (depends on `machines`), so the effect of smarter policies is measured apart from the effect of more actions. Memory counters and if/else-chains: a third switch, or with `machines` (Neon: flat `else` and 4 counters are cheap).
12. **The castle:** levelled by deliveries to the target `"castle"`, held in escrow, a bill that grows linearly with N and includes a good no seat starts with (cloth or furniture), the castle's value counted in the settlement's wealth, unfinished works refunded at the final close. Level 2 waits for its own switch (both reviewers: the port or a shared depot, not monuments first).
13. **Measuring:** today's policies, machines on 4 actions, and machines with halls, on matched seeds; a reference bot that compiles the Steward's plan into policies on day 1; the E7 price band measured again (price 0 and 1).

**For the owner to decide (the reviewers disagree with the owner's "no small limits", or with each other):**

| question | Sol | Neon | Claude's recommendation |
|---|---|---|---|
| A. rules per seat and size | 256 rules, 32 actions per branch, 65,536 evaluation steps a day | 12 base slots (+3 per hall), 4 actions per rule, 300 nodes per seat | **Sol's** (owner: code-like, no small limits) |
| B. guild halls | 1 per seat, +1 policy action | 2 per seat (3 at most), +2 policy actions each, with a real cost | **Neon's:** 2 per seat at first, +2 each, a real building cost; raise after the first runs if halls are clearly worth it |
| C. demolish by policy | allow, with the same-day pause | forbid (a bad rule can destroy a district while its owner sleeps) | **allow** (owner: anything an agent can do), with reserves and the pause |
| D. daily cap on what policies give other seats | 40 a day (and 48 for building) | 40 + 30 per hall, only for gifts and takes (not sales, deliveries or building) | **Neon's scope** (gifts and takes only), owner to set the number or remove it |

## The owner's decisions after draft 1 (2026-11-23)

- **Policies resemble code. No small limits.** "Entire webs of commerce" must be feasible: many rules, many actions per rule, conditions over anything a seat can see. Caps exist only to keep evaluation finite and the audit exact, and they are generous (hundreds of rules, not 6).
- **Guild halls are the only way to raise the daily action count, and only for policies.** Hand actions stay at 4.
- **Rules like the owner's example must be writable,** and the manual must teach them clearly, with worked examples: "if a trader is here and Agent-4 has asked for cloth, give Agent-4 6 cloth and wake me".

What today's rules cannot do in that example (so E10 must add it):
1. **No trader signal:** a signal cannot see that a trader is open, its prices or its quota.
2. **"Agent-4 asked" only works while awake:** an inbox signal counts tagged messages *shown in a wake*, so it reads 0 while the seat sleeps. A machine must read messages that arrived, awake or not.
3. **One action per policy:** "give and wake" is two actions.
4. **No wake action:** a policy cannot wake its owner; only the wake rule can, on a signal that rises.
5. **Small caps:** 8 signals, 6 policies, 2 policy messages a day, 40 value a day.
6. **The manual teaches signals as a reference list,** with one example signal and one example policy, and no complete rule.

## Every current limit, and whether it has a reason (Claude, 2026-11-23)

The owner asked why a policy cannot wake its owner, and noted that limits were added without reason. Most were staging, not need. Draft 2 removes every limit marked "remove".

| limit today | reason it was added | verdict |
|---|---|---|
| policy actions: give, fill, send, compute only | staging (B7 step 3) | **remove:** every action a seat has |
| one action per policy | staging | **remove:** a list of actions |
| no wake or sleep action; a separate wake rule (rise only, 4 signals) | staging | **remove:** `wake` and `sleep` as policy actions; the wake rule becomes an ordinary rule |
| signal kinds: a fixed list (no traders, no buildings, no prices) | staging | **remove:** read anything the seat's wake shows |
| compare one value with a constant; all/any only; no not, no arithmetic | staging | **remove:** full expressions |
| 8 signals, 6 policies, depth 3, fan-in 4 | staging | **remove:** one generous evaluation budget (rules and expression nodes per seat) |
| inbox signals read only messages shown in a wake (0 while asleep) | how delivery is proved | **remove:** read messages that arrived; proofs adapt |
| 40 value a day moved by policy | protect a seat from its own broken policy | **remove** (owner: no small limits); the daily action capacity is the real bound |
| 2 policy messages a day, sharing the 3 messages a day | flood control | **raise:** the recipient's inbox cap (24) is the real bound |
| policy messages cannot wake a seat for 2 days after one did | stop policies waking each other in a loop | **remove:** a seat wakes at most once a day and every wake costs credits, so a loop only costs |
| listing signals only for subscribed seats | read only what the seat can see | **keep the principle** (read what the wake shows), widen what is shown |
| 4 actions a day, shared by hand and policy | the owner's design | **keep;** guild halls add policy-only actions |
| settings, signals and policies take effect the next day | one frozen state per day, so the order of seats cannot change outcomes | **keep:** it makes runs reproducible and auditable |
| what the author's wake can show of its machine (2,400 bytes for "your automation") | the 8,000-token prompt | **keep, redesign:** show rule ids and the rules that fired or failed; edit rules by id instead of resending the whole list |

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
