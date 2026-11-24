# E10 economic machines: plan and status

Last updated 2026-11-23. Branch `e10-build` (worktree `Desktop/Eridu-e10`). Nothing is merged into `stage1` or `main`.

## What E10 is

Agents transfer their intelligence into machines (signals and policies) that run every day, also while the agents sleep. The machines can do anything an agent can do. Together they form a program across agents that no single agent has to understand, and every step is traced. The score is settlement value first and the swarm's compute surplus second.

## Decisions so far (all the owner's)

**Compute (`value_first`):** value first, compute surplus second. No balance cap and no transfer limits. The manual's guidance: sleep when actions are automated, low effort for routine wakes, medium as the best balance, high when large systems are set up or big decisions are made.

**Limits:**
- Evaluation budget: 500 ms a day on the owner's machine, shared among the seats (`NODE_BUDGET_PER_DAY` = 130,000; 6,500 nodes per seat at N = 20, 26,000 at N = 5).
- Lookups of another agent's machine: part of the wake, 2 free per wake, then 1 credit each.
- Names up to 120 characters. Integers up to 2^53 (exact in JSON and the viewer).
- Castle level 1 bill: one L1-to-L2 processor upgrade plus one order basket per agent. Guild halls use the processor cost tier; each staffed worker gives 1 policy-only action. Castle level 2 is shelved.
- Signal names and values are public.

**The language:**
- Expressions: typed prefix JSON. Reads of the economy, arithmetic, logic, `if`, and seat loops with `this_seat`. No side effects; every expression ends.
- Signal names in `sig`, `prev`, `rose` and `sig_exists` are literal text. The seat is literal or `this_seat`. Other forms are refused when the machine is saved.
- Signal kinds: computed, latch, pulse, counter. A pulse is on from when it is written until the end of the day. `rose` means off at the end of yesterday and on now. `prev` reads yesterday's final value.

**The day (ninth round):**
1. Manual actions settle first. Manual signal writes count for the day.
2. Policies read the economy from one snapshot taken after the manual actions.
3. Signals are live: a write is seen at once by every reader in every seat. The day runs to a settled point. A policy is false only when nothing left can change what it reads. Each policy fires at most once a day. `else` runs only when the policy is finally false.
4. The actions of all fired policies run together as one queue, in the seeded order. An action that no longer fits is refused.
5. A machine that can contradict itself, or a loop of number signals without `prev`, is refused at save. A loop that only feeds itself is allowed and stays off unless something starts it.
6. Different writes to one signal on the same day are all refused. Identical writes merge (Claude's reading).
7. A signal write takes effect in the settle, even if an action of the same policy is later refused in the queue (Claude's reading).

**The techniques:** static linking; a save check that refuses loops with a negative edge (Datalog stratified negation, Esterel causality) or number loops without `prev` (Lustre); settling in strata, with positive loops iterated to their least fixed point (worklist evaluation); Screeps-style action queue.

## Progress

| Step | Who | Result |
|---|---|---|
| Build M1-M7 | Gemini 4 Neon | Done; 449 tests |
| Review 1 | GPT-6.2 Sol | 16 bugs (1 critical) |
| Fixes 1, budget and lookup changes | Neon | 462 tests |
| Review 2 | Sol | 10 new bugs from the fixes |
| Fixes 2 | Neon | 476 tests |
| Review 3 | Sol | 10 new bugs from the fixes |
| Fixes 3, Rules A and B | Sol | 494 tests (`f2214dd`) |
| Independent review of fixes 3 | Neon | Fixes correct; 1 major, 3 minor, 1 question |
| Ninth-round model decided | Owner | `37cf555` |
| Rebuild of the core on the ninth-round model | GPT-6.2 Astra (medium) | Done; 513 Python and 96 viewer tests, 2,508 random machines match the reference evaluator; 5-seat days miss the 500 ms target (up to 1.2 s) |
| Tenth-round decisions (counter adds sum; save allowance) | Sol | 517 tests |
| Review loops 1-3 | Neon reviews, Sol fixes only blockers | 3 major, then 1 critical, then 1 major fixed; last check clean |
| Real test run hydrogen-machines-01 (5 agents, 5 days) | Gemini 4 Hydrogen | Value 281, audit ok; agent-chosen policy IDs refused whole edits |
| Final loop round A | Sol writes, Neon reviews | 6 fixes from the run; Neon found 3 major |
| Final loop round B | Neon writes, Sol reviews | Simultaneous signal writes; 556 tests; Sol found no critical or major bug |

About 36 bugs were found in review, 20 of them added by fix rounds. The hand-written tests caught none of them. That is why the rebuild adds a slow reference evaluator and a random-machine harness.

## Next

1. Astra finishes the rebuild. Claude reruns every test suite and the benchmark, checks that no test was weakened, and reads the build log.
2. An independent review of the new core. Neon fixes the bugs that are found (the owner's rule: bigger models for hard work, Neon for fixes).
3. Make the random-machine harness strong enough to compare against the reference evaluator across 2 to 20 seats, loops, conflicts and budget exhaustion.
4. A measurement plan: the causal graph of who triggers whom, chain depth and authors per chain, value through machine actions against manual actions, a frozen-machine test (all agents asleep, machines only, after SwarmWorld's held-out assay), and protocol adoption. Consider a "copy another agent's policy" action with lineage.
5. A benchmark protocol: seeds per model (one game cannot rank models within about 20k), held-out seeds and trader schedules, and fair per-model compute prices.
6. A mock game, then a short real run with the owner's yes. Then merge to `stage1` with the owner's yes.

## Related work

SwarmWorld (Pal, Wang, Buehler, MIT, arXiv 2608.26081): homogeneous LLM societies with agent-written artifact programs that run without model calls. Its programs are local to one artifact; ours form networks across agents. It has no compute measure and uses one model. Cite it.
