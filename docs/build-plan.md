# Eridu: design decisions and build plan, draft 3 (agreed)

**Status: agreed.** Draft 1 was reviewed by GPT-6.2 Sol (high) and Gemini 4 Neon (high), and draft 2 again by both (`docs/reviews/`). Both final verdicts were "agree with changes", and draft 3 adopts every change they listed. Nothing is open.

## Decision E1: Eridu is a relative benchmark (the owner's ruling, as refined by both reviewers)

- **What it measures:** how a model family's swarm behaves and performs at different population sizes. That is the benchmark in its own right. Every model family plays the same economy, the same seeds and the same N grid.
- **Headline claims cover end-to-end scaling in this economy:** "model X's swarm scales differently from model Y's here". Mechanical effects of N are shared across families, but they do **not** fully cancel. Single-agent skill can interact with easier mechanics at large N; for example, a family good at spotting easy commissions gains more from a bigger board. So:
  1. **Stage 2 engineers the economy so a solo bot's value per agent stays flat across N,** within a preregistered tolerance. Reports also give resource access, travel and commission difficulty by N.
  2. **Bot reference curves** (a solo bot with no coordination, and a competent coordinating bot) are computed at every N in the scored grid (3, 6, 12, 20).
  3. **A gain is attributed to a specific coordination feature only with a same-N ablation** of that feature. An independent-seat LLM control is optional.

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
5. **Overlapping eras,** with a transition table:
   - accepted jobs and commissions settle under their original terms;
   - foundational food, materials and core housing never expire;
   - stranded buildings and stock have stated values.

   Eras are a switch.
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
  - a day is not committed when the number of failed seats is **at least 2, or more than 10% of N**, whichever comes first. At N ≤ 9 that means at least 2 failed seats;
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
   - eras and the outside market, each a switch;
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
6. **The 2.5D viewer.** The analyzer grows at every stage.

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
