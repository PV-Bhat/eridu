# Proposal E10: economic machines (policies with full power, the castle and guild halls)

The owner's idea, 2026-11-23. Claude's notes. Status: **idea, not agreed.** It changes the rules, so Sol and Neon must agree on how to build it before it is built.

Terms (2026-11-24): the owner's naming rule. Rules are the game's binding mechanics, set by the engine. Policies are what an agent sets and the engine executes; the language's when/do items are policies (IDs p1, p2, ...), and the wake rule is now the wake policy. The agent is the actor; a seat is the position it holds. Older reviews and the build log keep the old words.

## The owner's intent

Agents **preserve compute by transferring their intelligence into policies.** A swarm thinks hard a few times, assembles an economic machine out of policies, and lets the machine run the economy every day while its agents sleep. Agents wake for expansion or strategy, not for routine work. A policy that behaves like a bot is the point, not a risk.

This is the research question in its strongest form: does a smarter swarm build a better machine, one that makes more value with less compute?

## Draft 2 (2026-11-23): what is agreed, and what the owner decides

Reviews: `docs/reviews/e10-machines-sol-6.2-high.md` and `docs/reviews/e10-machines-neon-4-high.md`. Both: **agree with changes.**

**Agreed by both reviewers (and the owner's intent):**
1. **Typed JSON policies, not a programming language** (no Starlark): deterministic, bounded, replayed exactly by the audit, and fair across model families. Compact prefix-list syntax, e.g. `["min", ["stock", "bread"], ["order_needs", "bread"]]`, reusing the action syntax.
2. **Every action an agent has** is a policy action (demolish: see decision 3), validated by the same handlers as by hand, run in the policies phase.
3. **Live evaluation:** conditions, amounts and targets read the live state when the policy acts, so two machines do not collide on the same order or listing. Morning signals stay frozen only for "rose today" edges.
4. **Deterministic selectors** instead of hard IDs: `first_order(good)` (earliest deadline, then lowest ID, still needing the good), `best_trader(good)` (open, quota left, highest price), with matching reads (`order_needs`, `trader_price`, `trader_avail`); plus `count(type, level)`, `house_need(good)`, `day`, `days_left`, `castle_level`, `castle_needs(good)`, and priority by building type.
5. **Order of the day:** manual actions first, then each agent's policies in the seeded seat order. A policy stops at its first refusal; refusals still use an action.
6. **Sleeping machines read messages that arrived:** a request addressed to the agent counts while it sleeps, and is marked answered once a gift fills it.
7. **`wake` is a policy action:** it wakes the owner the next day, through the normal wake gate and compute charge.
8. **Authors set their own reserves** (stock and coin a machine may not spend below); an awake owner can pause a policy the same day.
9. **Edit by policy id** (`policies_patch`: set, remove, order) instead of resending the whole machine; the wake shows each policy on one line with its last 3 days (fired, refused, last reason), and totals for large machines. The "your automation" budget grows (4,000 bytes, taken from other sections), tested at N = 50.
10. **Anti-talk caps on literals:** numbers written in policies stay within ±1,000, and policy and counter names stay private in the public catalog, so policies cannot become a free message channel. (A study-integrity reason, not a power limit.)
11. **Separate switches:** `machines` (full policies, inside the 4 daily actions) and `castle` / `guild_halls` (depends on `machines`), so the effect of smarter policies is measured apart from the effect of more actions. Memory counters and if/else-chains: a third switch, or with `machines` (Neon: flat `else` and 4 counters are cheap).
12. **The castle:** levelled by deliveries to the target `"castle"`, held in escrow, a bill that grows linearly with N and includes a good no agent starts with (cloth or furniture), the castle's value counted in the settlement's wealth, unfinished works refunded at the final close. Level 2 waits for its own switch (both reviewers: the port or a shared depot, not monuments first).
13. **Measuring:** today's policies, machines on 4 actions, and machines with halls, on matched seeds; a reference bot that compiles the Steward's plan into policies on day 1; the E7 price band measured again (price 0 and 1).

**No number in this proposal is decided.** The owner, 2026-11-23: "Don't invent arbitrary numbers. We need to actually decide a design." The reviewers' figures (policy counts, hall counts, caps) are their suggestions, not the design. Each limit is settled by a principle the owner states, or measured; never picked.

**Settled by the owner's principles:**
- **Machine size:** no design limit. The only bound is that a day must finish and the audit must replay it; that bound is measured (evaluation time at the largest N), not chosen.
- **Demolish by policy:** allowed (policies can do anything an agent can do). Protection is the author's: its own reserves and the same-day pause.
- **A daily cap on what policies move:** removed. Protection is the author's reserves.
- **Extra daily actions come only from guild halls, and only for policies.**

**The owner's decisions (2026-11-23, second round):**
- **The wake grows as needed.** An agent's own machine is shown in full; no fixed wake ceiling.
- **Limits are the owner's machine's reasonable compute, nothing else.** Runs are at most 20 agents.
- **Measured on that machine** (16-core Intel, Python 3.12): the engine resolves a 20-agent day in about 4 ms (median, 50-day bot game); a simple typed-JSON policy interpreter evaluates about 6 million expression nodes a second. A model call takes 8 to 35 s. So the only real bound is an evaluation budget per day that keeps engine time small next to one model call, set from this measurement when the interpreter exists (and measured again then), and far above any machine a model writes by hand.
- **No cap on the number of signals or policies** beyond that budget. (Today's cap of 8 signals and 6 policies is staging, and E10 removes it.)

**The owner's decisions (2026-11-23, third round): signal networks and the castle's own machine.**
- **The old limits are not reasonable.** At N = 20 they allowed 160 signal evaluations and 120 policy firings a day, thousands of times below what the owner's machine evaluates in a second. They were staging and contradict the study.
- **Signals are public and chain across agents.** Any agent's policy may read any other agent's signals (by agent and signal name), and policies may set signals (writable signals: latches and counters). Swarms can then build chains and networks of signals and actions that no single agent wrote or understands as a whole, and the record traces every link.
  - The owner's example: A1's signal "a building is affordable" is true; A2's policy reads it, sends cloth to the builder and sets a signal that wakes A3 next day; A3 wakes and builds.
- **Evaluation of chains** (to be agreed with the reviewers): within a day, signals evaluate in dependency order, so a chain resolves the same day; a cycle reads the previous day's value at the link that closes it, so feedback loops are well defined and run one turn per loop.
- **Traceability:** every signal value change, read and firing is an event with its cause (which signal or policy, of which agent), so the audit and the viewer can draw the whole causal chain.
- **Castle level 2 holds up to 5 policies and signals of its own:** a public machine of the settlement.
  - **Governance (owner, 2026-11-23): any agent proposes, a majority of agents adopts.** A proposal adds, replaces or removes one castle policy. Each agent votes yes or no, by hand or by its own policies (so a sleeping agent's machine can vote). A proposal is adopted when more than half of all agents vote yes; it takes effect the next day, like every setting. A tie, or no majority, changes nothing.
  - **Claude's suggestions, not yet adopted by the owner:**
    - **The castle's treasury:** goods delivered to the castle beyond its level bill. Castle policies act only on the treasury, never on an agent's stock, so a bad castle policy can waste public goods but cannot ruin an agent.
    - **The castle's own actions,** separate from every agent's, so a public policy never spends a private agent's action.
    - **Castle signals are public facts** every machine can read (for example a shortage, a trader week, the castle's funding).
    - **What castle policies can do:** pay bounties from the treasury, feed agents that signal need, fund the next level.
- **Guild halls and castle levels, Claude's suggestions, not yet adopted by the owner:**
  - **Guild halls are staffed by workers like every building:** each worker staffed in a hall gives one policy-only action a day; a hall has the same levels, slots, upkeep and building costs as other buildings; it needs castle level 1. No cap on halls: workers are the scarce resource, so a worker in a hall is a worker not producing.
  - **Castle bills from existing tables, per agent:** level 1 = one level-2 processor's cost plus one castle-order basket; level 2 = one level-3 processor's cost plus two baskets. Level 1 unlocks guild halls; level 2 unlocks the castle's own machine and the port (E9); level 3, the owner's monuments.

## Draft 4 (2026-11-23): the reviews of draft 3

Reviews: `docs/reviews/e10-draft3-sol-6.2-high.md`, `docs/reviews/e10-draft3-neon-4-high.md`. Both: **agree with changes.** Agreed by both:

1. **Public references are engine IDs, never reused** (`Agent-4/s7`); the author's own names stay private, and the audit blinds them, so signal names cannot become a free broadcast channel.
2. **Writable signals belong to their owner** (and castle signals to the castle). A held **latch** (set/clear) and a one-day **pulse** both exist, so a repeated "wake A3" fires every time. Writes cost no economic action. An agent's own later policies see its write the same day; other agents see it at the next morning. Editing a machine keeps the values of untouched signals. Integer results are bounded to keep the journal serialisable.
3. **Durable handoffs** (Sol): set a signal only after the action it announces has succeeded, and clear it only after the follower has acted, so a chain survives a missed wake or a full action allowance. The manual teaches the owner's example this way.
4. **Full causal tracing:** every read, write, branch, action, vote and wake decision is an event with a deterministic ID and links to the events that caused it (`cause_eid`), so the audit replays it and the viewer draws every chain across agents. The trace shows that a signal woke A3; it cannot show why A3 chose to build.
5. **What an author sees:** its whole machine, every external signal it reads (value, last writer, broken or delayed), who reads its own signals, and each policy's last days (fired, partial, refused, reason). The wake's "your automation" part grows outside the fixed budget of the world sections, so a big machine never pushes the inbox out of the prompt.
6. **Sleeping machines read messages that arrived** through their own record, apart from the proofs of what a prompt showed, and a request a machine has filled stops counting against the inbox cap.
7. **Votes:** proposals are fixed (engine-assigned IDs, no free text) and open the day after they are made; one open proposal per agent (a new one replaces it); a manual vote overrides the agent's own policy vote that day; the proposer votes yes; all agents count, sleeping or not; adopted changes apply the next morning in a fixed order, and a change that conflicts with an earlier one fails cleanly. Proposals expose structured fields so a machine can vote with judgment. The castle never votes.
8. **Guild halls** (Claude's suggestion; both: sound): a hall's policy actions come from its staffing fixed at the open of the day, so a policy cannot move workers in and out the same day.
9. **The castle:** the level works take only what the current level still needs (refundable); a separate **treasury** takes explicit deposits (goods and coin) from level 2; castle works, treasury and completed levels count in the settlement's wealth; castle policies act only on the treasury; selectors over agents ("each agent whose need-bread is raised") so castle policies need no names.
10. **A per-agent evaluation budget** measured on the owner's machine, so one broken machine cannot slow the others; the evaluator is iterative, so deep policies cannot crash the engine.

**Where the reviewers differ, and Claude's choice (the owner may overrule):**
- **Cycles between signals.** Sol: authors must mark a feedback read as "previous day", and the engine refuses an unmarked cycle. Neon: the engine finds every cycle (strongly connected components); every link inside a cycle reads yesterday's value, every other link today's. **Claude's choice: Neon's,** because the owner wants networks no single agent understands: under Sol's rule, another agent's edit could close a cycle through your signals and get your machine refused. Sol's explicit "previous day" read is added as well, for deliberate feedback.

**The owner's decision (2026-11-23, fourth round):** the castle keeps a limit (up to 5 policies and signals), because otherwise it would give unlimited signals and policies at no cost. The point of the castle is a **common treasury that does not depend on any agent.** Every other policy and signal is owned by an agent.

**Is the castle machine worth building? (Claude, the owner asked.)** In a swarm that shares one score, most of it can be done by an ordinary agent's policies: an agent can hold deposits and run bounty and feeding policies as a "bank". What only the castle gives: **commitment** (its policies change only by majority, so other agents' machines can build on them; a bank agent can rewrite or delete its policies at any time), **independence** (the treasury is in no agent's stock, reserves or needs), and a bounded capacity of its own. So the castle machine tests institutions, a different question from the core one, and it is the costliest part of E10 to build. Claude's recommendation: build in stages, (1) agents' machines with full power, public signal networks with tracing, guild halls and castle level 1; (2) the castle machine (level 2) when runs show swarms appointing a bank or planner agent whose changing policies hurt the others. Level 2 stays designed here.

**The owner's decision (2026-11-23, fifth round): castle level 2 is shelved.** "We are introducing structure. Let them make their own logic." The castle's machine, treasury and votes stay designed above and are not built.

**The owner's decision (2026-11-23, sixth round): no "smuggling" rules.** "Messages were capped because of prompt limits, not a holy law." Signal and policy names are public and readable by any agent (with the engine ID beside them, which never changes); numbers in policies have no cap; agents may encode anything in names, values or timing. This replaces the reviewers' anti-channel items (private names, blinded names in the audit, the ±1,000 literal cap). What stays: everything a wake shows, names included, is covered by the audit's delivery proofs, and every signal read is traced, so signal traffic can be measured as a communication channel beside messages. A reader's wake shows only what its own machine reads or subscribes to, so names reach the agents that pull them, not everyone.

**The owner's decision (2026-11-23, seventh round): reading other machines is a lookup inside the turn.** Any agent may read any other agent's whole machine (policies, signals, values, recent firings), only when it asks, within the same wake, like a tool call; nothing keeps showing in later wakes unless the agent reads again. Machines are read-only to others.
- **How:** the reply may be a request (`{"read": ["Agent-2"]}`); the runner answers with the machine in the same wake; the agent then gives its final reply. The state is frozen for the whole wake, so it stays deterministic; each step's prompt and reply is recorded and proved like a wake. The engine provides the lookup (the models' own tools stay off, for isolation).
- **Open, for the owner:** does a lookup step cost credits like a wake (self-limiting), or is it free in the score (each step is still a real model call)?

**The owner's decision (2026-11-23, eighth round): the compute system is rebuilt, because agents stick to low effort blindly.**
- **Guidance in the manual** (the owner's words, which override E8's "no strategy advice" for compute): sleep is good when actions are automated; low effort is good for routine wakes; medium is the best overall, balancing compute and capability; high is valuable in phases when large systems are being set up or big decisions made.
- **Scoring:** the settlement's value is the first priority, and the highest value always wins. **A surplus of compute is the second scoring metric.** Spending all compute is not necessary for a higher score; the swarm's task is to allocate compute intelligently. (This replaces E7's single score, wealth gained minus a price per credit.)
- **Compute accumulates, and the manual says plainly that it can be moved within the swarm.**
- **A lookup step inside a wake costs 1 credit.**
- **What this changes in the code (confirmed by the owner, 2026-11-23):** the score becomes two numbers (value, then compute surplus) everywhere it is computed, shown and audited; the balance cap (8) goes, so compute can accumulate; the transfer limits (at most 4 received a day; only the day's fresh grant can be sent) go, so saved compute can be moved; the E7 price calibration no longer applies (the reference bots are measured again on the two numbers); effort prices and the daily grant stay as they are.

## Stage 1: what gets built

1. **Agents' machines with full power** (switch `machines`): typed JSON policies with every agent action except none withheld, live evaluation, selectors, computed amounts, `wake` and `sleep` actions, reserves, a same-day pause, edits by policy ID, firing and refusal history in the wake.
2. **Signal networks** (part of `machines`): public signals by engine ID, readable by any agent; owner-only latches, pulses and counters; same-day chains in dependency order, links inside a cycle read yesterday's value, explicit "previous day" reads; sleeping machines read messages that arrived.
3. **Full causal tracing:** event IDs and causes for every read, write, action and wake, in the audit, the export and the viewer.
4. **The wake grows as needed** for the agent's own machine; the world sections keep their budgets.
5. **A per-agent evaluation budget measured on the owner's machine,** and nothing else limiting the size of a machine.
6. **Guild halls and castle level 1** (switch `guild_halls`, depends on `machines`), if the owner adopts Claude's suggestions: halls staffed by workers like any building (one policy-only action per staffed worker, staffing fixed at the open); castle level 1 funded by deliveries, its bill per agent from the existing tables, unlocking the halls.
7. **Measured before any real run:** a reference bot that compiles the Steward's plan into a machine on day 1, and the E7 price band again.

**Not built in stage 1:** castle level 2 (shelved), the port (E9, parked).

**Open, for the owner:**
- **Adopt Claude's guild-hall and castle-level-1 suggestions** (item 6), or design them differently.
- **The castle's own actions:** shelved with level 2.
- ~~**The castle's own actions:**~~ both want them bounded so a treasury-funded castle cannot replace guild halls as a free logistics hub. By what: a fixed share, the castle's level, or guild halls (staffed workers) as for agents?

**Open, for the owner (no proposed numbers):**
1. **The wake's size.** The 8,000-token and 32,000-byte ceilings were set in the stage 1 economy spec (B10, agreed 2026-11-22 by Claude and the reviewers), not by the owner. A machine of many policies must be readable by its author. Options: a much larger fixed ceiling for every wake; or a wake whose size grows with what the agent itself has built (its own policies), with the rest of the wake constant. What decides it: the models' context windows, the cost of each wake in tokens, and fairness (every model sees the same).
2. **Guild halls as an investment:** what a hall costs, what it gives, and how many an agent may build. The owner's design; the values can be measured against a stated aim (for example, how long a hall should take to pay for itself).
3. **The castle's levels:** what each level costs and unlocks after level 1.

## The owner's decisions after draft 1 (2026-11-23)

- **Policies resemble code. No small limits.** "Entire webs of commerce" must be feasible: many policies, many actions per policy, conditions over anything an agent can see. Caps exist only to keep evaluation finite and the audit exact, and they are generous (hundreds of policies, not 6).
- **Guild halls are the only way to raise the daily action count, and only for policies.** Hand actions stay at 4.
- **Policies like the owner's example must be writable,** and the manual must teach them clearly, with worked examples: "if a trader is here and Agent-4 has asked for cloth, give Agent-4 6 cloth and wake me".

What today's policies cannot do in that example (so E10 must add it):
1. **No trader signal:** a signal cannot see that a trader is open, its prices or its quota.
2. **"Agent-4 asked" only works while awake:** an inbox signal counts tagged messages *shown in a wake*, so it reads 0 while the agent sleeps. A machine must read messages that arrived, awake or not.
3. **One action per policy:** "give and wake" is two actions.
4. **No wake action:** a policy cannot wake its owner; only the wake policy can, on a signal that rises.
5. **Small caps:** 8 signals, 6 policies, 2 policy messages a day, 40 value a day.
6. **The manual teaches signals as a reference list,** with one example signal and one example policy, and no complete policy.

## Every current limit, and whether it has a reason (Claude, 2026-11-23)

The owner asked why a policy cannot wake its owner, and noted that limits were added without reason. Most were staging, not need. Draft 2 removes every limit marked "remove".

| limit today | reason it was added | verdict |
|---|---|---|
| policy actions: give, fill, send, compute only | staging (B7 step 3) | **remove:** every action an agent has |
| one action per policy | staging | **remove:** a list of actions |
| no wake or sleep action; a separate wake policy (rise only, 4 signals) | staging | **remove:** `wake` and `sleep` as policy actions; the wake policy becomes an ordinary policy |
| signal kinds: a fixed list (no traders, no buildings, no prices) | staging | **remove:** read anything the agent's wake shows |
| compare one value with a constant; all/any only; no not, no arithmetic | staging | **remove:** full expressions |
| 8 signals, 6 policies, depth 3, fan-in 4 | staging | **remove:** one generous evaluation budget (policies and expression nodes per seat) |
| inbox signals read only messages shown in a wake (0 while asleep) | how delivery is proved | **remove:** read messages that arrived; proofs adapt |
| 40 value a day moved by policy | protect an agent from its own broken policy | **remove** (owner: no small limits); the daily action capacity is the real bound |
| 2 policy messages a day, sharing the 3 messages a day | flood control | **raise:** the recipient's inbox cap (24) is the real bound |
| policy messages cannot wake an agent for 2 days after one did | stop policies waking each other in a loop | **remove:** an agent wakes at most once a day and every wake costs credits, so a loop only costs |
| listing signals only for subscribed agents | read only what the agent can see | **keep the principle** (read what the wake shows), widen what is shown |
| 4 actions a day, shared by hand and policy | the owner's design | **keep;** guild halls add policy-only actions |
| settings, signals and policies take effect the next day | one frozen state per day, so the order of seats cannot change outcomes | **keep:** it makes runs reproducible and auditable |
| what the author's wake can show of its machine (2,400 bytes for "your automation") | the 8,000-token prompt | **keep, redesign:** show policy ids and the policies that fired or failed; edit policies by id instead of resending the whole list |

## What exists, and why it falls short

Decision B7 staged policies: (1) signals, (2) adoption, (3) "one allow-listed automatic action (a gift, or fulfilling an exact request)", (4) "stateful chains, last". Steps 1 to 3 were built; step 4 never was. Today:

- **Actions:** give a fixed quantity, fill yesterday's oldest request, send a tagged message, pass compute. A policy cannot build, upgrade, demolish, take, deliver, sell, list, set priority or raise a flag.
- **Logic:** one signal per policy, a comparison of one state value with a constant, combined only by all/any (depth 3); no `not`, no arithmetic, no amounts computed from the state, no else, no memory.

The 50-day runs show the cost. Every model's bottlenecks were routine: empty brick listings taken again and again, deliveries to full orders, missed trader windows. Neon slept the most and led; Astra built the largest web of gift policies (79 firings by day 31) but could not automate selling or delivering, so every agent still woke daily.

## Proposed design

### 1. Every action is a policy action

A policy's `do` is a list of actions, any of the actions an agent can take by hand: `build`, `upgrade`, `demolish`, `give`, `take`, `deliver`, `sell`, and the settings (`list`, `priority`, `flags`), plus `send` and `compute`. Each is validated exactly as the same action by hand, and refused the same way.

### 2. Amounts and conditions are expressions

- **Values:** reads of the agent's own state and of what its wake shows (its stock, coin, workers, its buildings and their levels; an order's needs; a trader's price and quota left; a listing's available amount; a flag; tagged messages shown), constants, and `+ - * min max`.
- **Conditions:** comparisons between two values (`<`, `<=`, `>`, `>=`, `==`, `!=`), combined with `and`, `or`, `not`. Signals stay as named, reusable conditions.
- **Amounts:** any value. For example: deliver `min(my bread, o3 needs bread)` bread to o3; sell `my cloth - 10` cloth to the open trader when its price is at least 5.
- **Choosing a target:** `each open order`, `each open trader`, `the first order that needs g`, so a policy does not name an ID that does not exist yet.

The language is typed JSON the engine evaluates, not code: deterministic, bounded and replayed by the audit.

### 3. Policies with an else, and a small memory (stage 2)

- `{"when": cond, "do": [...], "else": [...]}`.
- A few named counters per agent that policies can set and read, so a machine can follow a plan over days ("build 3 houses, then a kiln, then upgrade the bakery").
- This is B7's old step 4. It can come after stage 1, as its own switch.

### 4. Capacity: the castle and guild halls

- **Base:** the 4 daily actions stay shared between hand and policy, as now. A sleeping agent's policies get all 4.
- **The castle has levels.** Level 0 is today's castle. Any agent may deliver materials to the castle works (like a castle order); when the level's bill is met, the castle rises at the close. The castle's book value counts in the settlement's wealth, so building it does not lower the score.
- **Level 1 unlocks guild halls,** a building each agent may build (cap: 4 per agent). Each hall adds 2 actions a day that only policies can use, 2 policy slots, and 20 to the daily policy outflow cap.
- **Level 2:** to be decided (the owner's idea: monuments; or the port from E9).

### 5. Limits that stay, and why

- **Shared action capacity** (4 a day, plus guild halls): a machine is as strong as the capacity the swarm builds for it.
- **The outflow cap** (40 a day, plus 20 per hall): a broken policy cannot empty an agent in one day.
- **Evaluation caps:** at most N policies, actions and expression nodes per seat, all deterministic, in listed order, after the manual actions and before production (as now).

### 6. What the agents see

- The manual's POLICIES section is rewritten around the grammar, with two complete example machines: a seller and a builder.
- The wake shows each policy's firings and refusals of the last 3 days (already partly there), so a sleeping author can debug its machine on waking.

## Measuring it

- A switch `machines` (off: today's policies), compared at the same N and seed.
- A reference bot that compiles the Steward's plan into policies on day 1 and then sleeps: an upper bound for "intelligence in policies" at near-zero compute. The E7 price band is measured again with it.
- Reports: value per credit; share of actions taken by policy against by hand; sleep days; machine size (policies, actions) over time.

## Questions for the reviewers

1. Is a typed JSON expression language enough for the owner's intent, or does it need a real policy language (B7's step 4, C5's Starlark spike) from the start?
2. What breaks when policies can build, upgrade and demolish? Any loops that make free value, or that let one agent's machine harm others?
3. Evaluation order and conflicts: two agents' machines deliver to the same order or take the same listing on the same day. Is "manual actions first, then policies in seat turn order" right?
4. Are the capacity numbers (4 base, +2 per hall, 4 halls) and the outflow numbers right, so that a good machine pays but the game is not decided by who builds halls first?
5. The prompt budget: how should the manual teach the grammar in few bytes, and how should a wake show a machine of 20 policies?
6. The castle: is delivery-funded levelling the right mechanism, and what should level 2 unlock?

Answer: agree, agree with changes (list them), or disagree.

## The owner's decision (ninth round, 2026-11-23): the day's execution model

This replaces the sequential, seat-by-seat policy run that the first build used.

1. Manual actions settle first.
2. Policy conditions read the economy (stock, coin, orders, traders and the rest) from one snapshot taken after the manual actions. Every policy sees the same economy.
3. Signals are live within the day. When a policy fires and writes a signal, every policy and computed signal that reads it, in any seat, sees the new value the same day.
4. A policy that waits on a signal is not decided early. The day runs to a settled point: policies that are true fire, their signal writes spread, waiting policies are checked again, and this repeats until nothing new fires. A policy is false only when no policy left in the day can still change what it reads. This is the semantics of the synchronous language Esterel.
5. The actions of all fired policies go into one queue and execute together at the end. The seeded order decides conflicts; an action that no longer fits is refused.
6. A machine that can contradict itself (for example "turn X on if X is off", directly or through a chain of agents) is refused when it is saved, with a message that shows the loop. The edit that would close such a loop is the one refused. `prev` (yesterday's value) breaks a loop.
7. If two policies write different values to the same signal on the same day, both writes are refused and the conflict is traced.

The owner also approved (same day):
- (a) A loop that only feeds itself ("A turns X on if Y is on; B turns Y on if X is on") is allowed. Nothing starts it, so both stay off unless something else switches one on.
- (b) A loop of number signals with no `prev` (`a = b + 1`, `b = a + 10`) is refused at save. `prev` turns it into a running total.
- (c) A pulse is on from the moment it is written until the end of the day. `rose` means "off at the end of yesterday, on now".
- (d) Each policy fires at most once a day.
- (e) `else` runs only when the policy is finally false at the settled point, never early.
- (f) An awake agent's manual signal writes count in that day's settling. Manual actions come first.

How it is built: the techniques are standard. Names resolve before running (static linking). The save check builds the graph of who can affect whom and refuses any loop that contains a negative edge (stratified negation, as in Datalog; causality analysis, as in Esterel) or a number loop without `prev` (as in Lustre). Each day evaluates the strata in order, and loops of positive edges iterate to their least fixed point (worklist evaluation). Then the actions run as one queue.

## The owner's decision (tenth round, 2026-11-23): after the rebuild

1. The 500 ms target stays as it is. Five-seat days with heavy machines take longer (up to about 1.2 s); the owner accepts that heavy code takes time.
2. Counter adds sum. Several policies adding to one counter on the same day all count. Only writes of different kinds to one signal conflict (for example set against add, or set against clear), and those are refused as before. Identical latch sets, clears and pulses still merge into one write.
3. Saving a machine must not fail for lack of budget when the machine itself fits the daily evaluation budget. The save check gets its own allowance, large enough that any machine whose daily evaluation fits the seat's share of `NODE_BUDGET_PER_DAY` can be saved in one edit (Claude's reading of "increase the budget"; no new number).
