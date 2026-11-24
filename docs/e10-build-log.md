# E10 Stage 1 Build Log

## Milestone 1: value_first compute system

**Done:**
- Fixed failed-wake refunds under `value_first` in `eridu/engine.py` so credits return in full without `BALANCE_CAP`.
- Updated `eridu/observer.py` (`snapshot`, `compute_conserved`, `analyze`, `_write_export`) and `eridu/audit.py` to record, reconcile, and conserve compute under `value_first`, including `compute_surplus` in snapshots, daily summaries, run manifests, and audit reports.
- Added optional `compute_surplus` to `day_committed` in `schemas/events.schema.json` and regenerated `viewer/src/events.gen.ts` with `tools/schema_types.py`.
- Added the `machines` preset (`full` + `thrift` + `value_first`) in `tools/run_game.py`.
- Added `tests/test_value_first.py` covering switch validation, two-number scoring (`score` + `compute_surplus`), event contract validation, uncapped accumulation, uncapped saved-credit transfers (past `INFLOW_CAP`, `BALANCE_CAP`, and `MAX_FANIN`), compute policies moving more than one grant, uncapped failed-wake refunds, manual/wake text, and full runner + audit + observer export.

**Tests:**
- `tests/test_value_first.py` (8 tests) plus the full Python suite and viewer `tsc` + `vitest`.

**Open issues / questions:**
- None for M1.

## Milestone 2: Rule language (`eridu/machine.py`)

**Done:**
- Created `eridu/machine.py`: typed prefix-list JSON expression language with purely iterative validation (`validate_expr`, `static_signal_refs`) and purely iterative short-circuiting evaluation (`evaluate`, `EvalContext`).
- Covered arithmetic (`+`, `-`, `*`, `//`, `%`, `min`, `max`, `abs`, `clamp`), strict comparisons (`<`, `<=`, `>`, `>=`, `==`, `!=`), Kleene 3-valued logic (`and`, `or`, `not`, `if`, `exists`, `default`) with explicit `MISSING` propagation for broken signal reads, time/identity, own state/buildings/affordability, settlement totals, castle reads, listings, castle orders, traders (including flat-visit live premium pricing), flags, arrived messages/requests, signal hooks (`sig`, `prev`, `rose`, `sig_exists`), and iterative seat selectors (`first_seat`, `count_seats`, `this_seat`).
- Added `tools/bench_machines.py` and measured the real evaluator on this machine at N = 20:
  - Arithmetic/logic tree: ~761k nodes/s
  - State + selector + seat-loop workload: ~422k nodes/s
  - Derived `NODE_BUDGET_PER_SEAT = 4,000` nodes/seat/day (~254 ms/day at 100% 20-agent worst-case saturation, ~161 ms/day arithmetic; small next to an 8–35 s model call).
- Added `machine.py` to `_SOURCES` in `eridu/runner.py` so the rule fingerprint covers it.
- Added `tests/test_machine.py` (13 tests, including nesting deeper than `sys.getrecursionlimit()` without `RecursionError`).

**Tests:**
- `tests/test_machine.py` (13 passed) plus the full Python suite.

**Open issues / questions:**
- Technical serialization bound `INT_BOUND = 2^53 - 1` (JavaScript `Number.MAX_SAFE_INTEGER`) is applied to arithmetic results to protect JSON/SQLite/viewer interchange; no small literal cap is imposed.

## Milestone 3: Signal networks (`eridu/machine.py`, `eridu/engine.py`, `eridu/automation.py`)

**Done:**
- Added switches `machines` (depends on `policies>=3`, `sleep`, `tags`) and `guild_halls` (depends on `machines`) to `eridu/automation.py`, off by default.
- Implemented E10 signal networks in `eridu/machine.py`:
  - Four signal kinds: `computed` (arbitrary E10 expression), `latch` (held bool), `pulse` (one-day auto-clearing bool that rises every time it fires), and `counter` (bounded integer with `set`/`add`/`clear`).
  - Stable monotonic public engine IDs (`Agent-N/s1`, never reused on deletion) alongside public human-readable names; `resolve_signal` resolves either ID or name.
  - Incremental patch edits (`settings.machine.signals`: `set` and `remove`) that preserve untouched signals' runtime values, `prev_value`, and per-signal `fresh` flags.
  - Owner-only writes (`write_signal`), visible immediately to the owner's own subsequent rules and to other seats at the next morning open.
  - Iterative Tarjan SCC + deterministic Kahn condensed topological sort (`_signal_schedule`): acyclic cross-agent chains resolve same-day independent of seat order; intra-SCC cycle edges read previous-day values (`cycle_fallback=True`); explicit `prev` reads break cycles cleanly; deleted/missing external signals return `MISSING` and mark readers `broken=True` without blocking owner edits.
  - Live signal reader (`make_live_signal_reader`) for policy-phase live reads with cycle protection.
- Wired deterministic per-day event IDs (`eid`, `cause_eid`) in `eridu/engine.py` under `machines`, plus `M.activate` and `M.signal_pass` in `open_day` and `settings.machine` handling in `_auto_settings`.
- Updated `schemas/events.schema.json` (optional `eid`/`cause_eid` on envelope, optional E10 fields on `signal_evaluated`, new `signal_written` event), `eridu/observer.py`, and regenerated `viewer/src/events.gen.ts`.
- Added `tests/test_machine_signals.py` (8 tests).

**Tests:**
- `tests/test_machine_signals.py`, full Python suite, and viewer `tsc` + `vitest`.

**Open issues / questions:**
- None for M3.

## Milestone 4: Machine policies (`eridu/machine.py`, `eridu/engine.py`, `eridu/automation.py`)

**Done:**
- Implemented full E10 machine policies in `eridu/machine.py`:
  - Patch editing by stable monotonic rule ID (`r1`, `r2`, ...) or name via `settings.machine.rules` (`set`, `remove`, `order`), reserves via `settings.machine.reserves`, and immediate same-day pause via `settings.machine.pause`.
  - Every agent action as a policy action: economic (`build`, `upgrade`, `demolish`, `give`, `take`, `deliver`, `sell`, `fill`) and free/coordination (`list`, `priority` by building ID or building type, `flag`/`raise_flag`/`clear_flag`, `send`, `compute`, `set_signal`, `add_signal`, `pulse`, `clear_signal`, `wake`, `sleep`).
  - Lists of actions, `else` branches, live expression evaluation for targets/amounts/selectors (`first_order`, `best_trader`, `best_listing`, `first_seat`), reserves enforcement (refuse `give`/`build`/`upgrade`, clamp `deliver`/`sell`), stop at first refusal (preserving successful prefix), and removal of legacy `POLICY_OUTFLOW = 40` and implicit `flag_fired` dedup under `machines`.
  - Added `count_ge` expression read for building level-or-higher counting.
- Parameterized `phase`, `cause_eid`, and `reserves` in `eridu/engine.py`'s `_action`, `_pay`, and `_move` so policy actions reuse manual validation and emit events in `phase="policies"` with `cause_eid` pointing to `policy_fired`.
- Integrated policy `wake`/`sleep` actions and machine signals into `eridu/automation.py`'s `wake_gate` (removing `RULE_WAKE_COOLDOWN` under `machines`).
- Updated `schemas/events.schema.json` (`policy_fired` widened + optional tracing fields; added `wake_scheduled`), `eridu/observer.py`, regenerated `viewer/src/events.gen.ts`, and enabled `"machines": True` in `PRESETS["machines"]` in `tools/run_game.py`.
- Added `tests/test_machine_policies.py` (7 tests, including the owner's trader+request+give+wake example and cross-agent signal wake chain).

**Tests:**
- `tests/test_machine_policies.py`, `tests/test_value_first.py`, full Python suite, and viewer `tsc` + `vitest`.

**Open issues / questions:**
- None for M4.

## Milestone 5: Tracing, sleeping message reads, and the growing wake

**Done:**
- Sleeping machines read arrived messages without faking wake delivery proofs: requests filled by policy while `delivery == "queued"` transition to `"policy_filled"`, so they immediately leave `PENDING_INBOX`, never clog a later wake's inbox, never falsely expire, and never claim a `"shown"` delivery proof.
- Added introspection helpers in `eridu/machine.py` (`external_refs_of_seat`, `downstream_readers`).
- Added the `"Your machine"` section in `eridu/wake.py` with unlimited growth (`budget=None`) outside the fixed world budgets, excluded from `TRIM_ORDER`'s token ceiling so large machines never trim inbox/posts/roster/log. Shows node budget usage, reserves, pending edits, own signals with downstream readers, referenced external signals (including `[BROKEN: missing]` and `[cycle: prev day]`), and own rules with 3-day execution summaries. Updated the settlement catalog under `machines` to show public machine signals and lookup hints.
- Added delivery-proof span verification for `msig:`, `msig_missing:`, `mrule:`, and `msig_cat:` in `eridu/audit.py`.
- Updated `complexity()` in `eridu/observer.py` to count E10 machine signals, rules, and active seats.
- Added `tests/test_machine_tracing.py` (4 tests, including a 30-request sleeping-fill inbox test, a 60-rule growing-wake non-trimming test, external/broken/reader wake spans, and an end-to-end 5-day runner + audit + observer export test that walks a full cross-agent multi-day causal `cause_eid` chain from `wake_gate` back to upstream `policy_fired`).

**Tests:**
- `tests/test_machine_tracing.py` and the full Python suite.

**Open issues / questions:**
- None for M5.

## Milestone 6: In-turn machine lookups, castle level 1, and guild halls

**Done:**
- Implemented in-turn read-only machine lookups (`{"read": ["Agent-2", ...]}`):
  - `eridu/wake.py`: `LOOKUP_COST = 1`, `is_lookup_request`, `render_lookup` (appending a `## Machine lookup` section with `lookup_sig:` / `lookup_rule:` delivery-proof spans).
  - `eridu/runner.py`: multi-step wake loop inside `_play_day` bounded naturally by available compute credits; every step recorded in `attempts` and proved in `runner_events`; `"read"` added to `REPLY_KEYS`.
  - `eridu/engine.py`: `resolve_day(..., lookups=...)` deducts 1 credit per lookup step on committed non-failed wakes and emits `compute_lookup`.
  - `eridu/audit.py`: deterministic multi-step replay (`_walk_seat_steps`) verifying every step's prompt, receipt, pin status, retries, lookup spans, and lookup charges.
  - `eridu/observer.py`: `compute_conserved` accounts for `compute_lookup` charges.
- Implemented castle level 1 and worker-staffed guild halls behind switch `guild_halls` (depends on `machines`):
  - `eridu/rules.py`: `GUILD_HALL = "guild hall"` (processor cost tier), `castle_l1_bill(n)` derived directly from existing tables (`n * (cost("bakery", 2) + ORDER_BASKET)`).
  - `eridu/engine.py`: `["deliver", "castle", good, qty]` accepts both goods and `coin`, tracks contributor escrow in `escrow_of` (wealth-neutral), completes castle level 1 at close (`castle_completed`, adding `book_value` to `wealth`), refunds unfinished works at final close (`castle_refunded`), unlocks `"guild hall"` at castle level 1, and fixes guild hall policy-only actions at `open_day` from yesterday's staffed workers.
  - `eridu/wake.py`: shows castle level 0/1 status in `"Castle orders"`.
  - `schemas/events.schema.json`, `eridu/observer.py`, `viewer/src/events.gen.ts`: added `compute_lookup`, `castle_progressed`, `castle_completed`, `castle_refunded`, and `guild_halls` preset in `tools/run_game.py`.
- Added `tests/test_lookups_and_castle.py` (3 tests covering multi-step lookup audit/export, castle L1 + guild hall policy actions, and final-day refund audit/export).

**Tests:**
- `tests/test_lookups_and_castle.py`, full Python suite, and viewer `tsc` + `vitest`.

**Open issues / questions:**
- Castle level 1 bill uses the L2 processor upgrade step (`R.cost("bakery", 2)`) + 1 order basket per agent (88 value/agent); guild hall uses the `"processor"` cost tier. Both are derived directly from `eridu/rules.py` tables; confirm with the owner if cumulative L1+L2 processor cost or extractor tier is preferred.

## Milestone 7: Manual rewrite, `StewardMachine` reference bot, and E10 mutants

**Done:**
- Rewrote the automation manual in `eridu/wake.py` when `machines` is switched on (`_manual_machines`, plus updated `_manual_reply` with `"read"` and `"machine"`): documents the full typed prefix-list JSON grammar, signal kinds & cross-agent SCC dependency/cycle rules, owner-only writes, all economic & free policy actions, reserves, same-day pause, sleeping message reads, in-turn machine lookups, optional castle level 1 + guild halls, and complete worked examples (including the owner's trader + request + give + wake rule and a full seller/deliverer/builder/durable-handoff machine). Non-`machines` manuals remain unchanged.
- Added `bots.StewardMachine` in `eridu/bots.py`: compiles `Steward.PLAN`, chain priority, castle order delivery, and trader selling into E10 machine rules on day 1, then sleeps for the entire game (re-sleeping on free check-ins). Measured on 5 agents, seed 1 (`machines` preset):
  - 20 days: `Steward` = 2,115 value (0 surplus, 200 charged) vs `StewardMachine` = **2,115 value** (190 surplus, 10 charged).
  - 50 days: `Steward` = 5,715 value (0 surplus, 500 charged) vs `StewardMachine` = **5,715 value** (490 surplus, 10 charged).
- Added all 7 E10 test files and 10 targeted `e10:` rule mutants to `tools/mutants.py`.
- Added `tests/test_e10_milestone7.py` covering manual content, manual example & worked-machine execution with zero refusals, and a 20-day `StewardMachine` vs `Steward` comparison through `runner.play` + `audit` + `observer.export`.

**Tests:**
- `tests/test_e10_milestone7.py`, `tools/mutants.py "e10:"` (10/10 E10 mutants killed), and the full Python suite.

**Open issues / questions:**
- Stage 1 is complete. All 7 milestones committed and pushed on `e10-build`.

## Sol Review Fixes (post-M7)

Fixed all 15 bugs from Sol's code review (`docs/reviews/e10-build-sol.md`, kept untracked) and applied the owner's answers to all five review questions.

**Done:**
- **Iterative signal-chain evaluation (#1, Critical):** Moved signal reads (`sig`, `prev`, `rose`, `sig_exists`) directly onto `evaluate()`'s explicit `frames` stack in `eridu/machine.py` (`exit_live_sig` and `finish_morning_sig` frames with `val_depth` unwinding). 400+ cross-seat signal chains evaluate with zero Python recursion.
- **Signal graph & cycle parity (#4, #5):** Morning `signal_pass` stores its SCC graph (`node_to_scc`, `cyclic_sccs`, `old_values`, `old_rose`, `old_eids`) on `state["today"]["signal_graph"]` so policy-phase live reads apply identical intra-SCC cycle fallback and trace actual live inputs. Dynamic acyclic references inside `if`/`this_seat` resolve iteratively on demand in the morning pass with no 1-day lag.
- **Accounting & action caps (#3, #6, #7, #8, #9, #10):**
  - Under `machines`, `eridu/engine.py` refuses legacy `settings.signals`/`settings.policies` and runs `M.run_policies` exclusively (no double action budget).
  - Policy steps charge 1 node per step before execution (blocking unbounded `wake`/free-step loops) and preserve `ctx.nodes_used` across nested signal errors.
  - Economic policy steps decrement `actions_left` before evaluating arguments so deleted-signal refusals still consume 1 action slot.
  - `fill` passes `fill_msg_id` to `_action` so the exact selected request is marked filled; plain `give` only auto-closes positive arrived requests.
  - `resolve_day` validates `lookups` (requires `machines`, positive `int` steps, `cost <= avail`), and charges completed lookups on committed days even when a later continuation step fails.
  - `eridu/runner.py` `_streaks` and `earlier` SQL join against `MAX(attempt)` (the terminal attempt per `(day, try, seat)`), fixing failed-continuation streak tracking.
- **Proofs, tracing & viewer parity (#2, #11, #13, #14, #15, #16):**
  - `runner_events` emits `channel_delivery_checked` for every proved call (including earlier lookup steps and failed continuations), and `audit._walk_seat_steps` verifies `spans`, `shown`, and `_check_items` on every proved call.
  - `sig_exists` records a read; false-with-no-`else` rules emit `policy_evaluated` when reads occurred; viewer `firingsOf` pairs E10 events by `cause_eid === parent.eid`.
  - Added policy actions `tell`, `broadcast`, `group_message`, and `post` sharing the seat's daily message/broadcast/group quotas and updated the manual.
  - Gated `"read"` behind `MACHINE_REPLY_KEYS` in `runner.py` (`decode`/`_objects`) when `machines` is on, and logged an explicit refusal if an unaffordable lookup arrives in `apply_reply`.
  - Fixed `"Your machine"` wake reporting: `nodes_used_yesterday` / `budget_hit_yesterday` saved before morning reset, and true 3-day rule history window (`day - 3 .. day - 1`).
  - Viewer now displays `compute_surplus` (summary + dashed chart series in `views.tsx`) and `compute_lookup` spending (`lookup` column + tooltip in `compute.tsx`, folded into `spent`/`closing` in `network/summary.ts`).
- **Owner decisions applied:**
  - **Q1 (full-path benchmark & shared daily budget):** Rewrote `tools/bench_machines.py` to measure the full path (`open_day` + SCC signal graph + `resolve_day` + policies + tracing + JSON). Replaced the fixed 4,000/seat cap with a shared 500 ms/day settlement budget (`NODE_BUDGET_PER_DAY = 130_000`, divided evenly among the `N` seats via `seat_node_budget`): **6,500 nodes/seat at N=20** and **26,000 nodes/seat at N=5** (4× as much).
  - **Q2 (limits):** Raised signal/rule name cap from 40 to **120 chars**; removed `R.MAX_QTY` cap on compute transfers/policies under `value_first` (bounded naturally by balance up to `INT_BOUND`); kept `INT_BOUND = 2^53 - 1` (JavaScript `Number.MAX_SAFE_INTEGER`) so JSON and the viewer hold every integer exactly without precision loss or Python int-string blowup.
  - **Q3 (castle bill & guild hall tier):** Kept Option 1 (`L1->L2 processor upgrade + 1 order basket` = 88 value/agent) and `"processor"` cost tier for guild halls.
  - **Q4 (lookup cost):** **2 free agent machine lookups per wake, then 1 credit per additional agent machine** inspected in that wake (`FREE_LOOKUPS_PER_WAKE = 2`, `LOOKUP_COST = 1`). Prevents opening all other agents' machines on autopilot while keeping normal partner inspection free.
  - **#12 (public catalog):** Kept public signal names and values visible in the settlement catalog.

**Tests:**
- Added `tests/test_sol_review_fixes.py` (13 tests covering every review bug plus Sol's combined 15-day mock game with repeated lookups, a failed lookup continuation, a cross-seat signal cycle, castle L1 completion, and staffed guild halls verified across journal, `audit`, and `observer.export`).
- Added `viewer/test/e10-summary.test.ts` (2 tests covering `cause_eid` rule pairing and `compute_lookup` ledger folding).
- Updated `tools/mutants.py` (all mutant targets verified; 13 `e10:` mutants all killed).

## Sol's second review fixes

Sol's second review (`docs/reviews/e10-build-sol-2.md`, kept untracked) found 10 new defects and marked 9 original
findings as only partly fixed. This round fixes all of them.

**One read rule for signals (new #1, #2, #3; original #4, #5, #6):**
- The morning pass no longer evaluates a signal inside another one. The earlier fix did that for dynamic references,
  and it caused the budget overrun, the leaked context and the order-dependent loops.
- Now every reference a computed signal could read goes into the day's dependency graph before any value is computed
  (`signal_read_candidates`). That includes the string literals inside a dynamic reference, such as both branches of an
  `if`, and every seat when the owner comes from a seat-valued operator such as `this_seat`.
- The same rule applies in the morning and in policies. Inside a signal, a computed target is read today only along a
  graph edge that leaves the reader's cycle. A same-cycle edge, `sig` or `rose`, or a target the text could not name,
  reads yesterday's value. The graph's edges are saved on `today.signal_graph`, so policies use the morning's graph.
- Each seat has one budget meter, charged before each node runs, so `nodes_used` never passes the allowance.
- Unwinding a failed nested signal restores the `this_seat` binding of every loop it leaves. A signal read live runs
  in its owner's context, including the owner's remaining actions and guild hall actions.

**Lookups, refunds and messages (new #4, #5, #6, #8, #9; original #8, #9, #13, #14):**
- A lookup is billed only when its result prompt is proved delivered. If every call carrying the result fails, the
  lookup is not billed. Earlier proved lookups stay on the bill. The runner and audit use the same rule.
- Lookups settle before a failed wake's refund, from the balance after the effort charge. The refund's room under the
  cap comes after the lookup. The export check follows the same order.
- Only known seats other than the reader are priced. A misspelled name shows "unknown seat" and costs nothing. The
  reader's own seat is not counted. The log says whether a lookup was refused for its targets or for credits.
- Tagged `send` uses the same daily message limit as manual messages and `tell`.
- The runner records each seat's terminal wake outcome (`outcomes` table). Interrupted tries, earlier tries and
  streaks all use it. A proved lookup request with no finished result call counts as an unfinished wake.

**Proofs and viewer (new #7, #10; original #2, #11, #16):**
- The public aborted-try export now carries item proofs for every proved call.
- The viewer builds gift and message links from each child event, so a rule that gives to Agent-2 and then tells
  Agent-3 shows the gift to Agent-2. Partial rules keep their successful steps. Recorded signal reads become cascade
  links.
- The compute view shows lookup spending as its own part and includes refunds in closing balances.

**Benchmark (original #17):** `tools/bench_machines.py` now also times a saturated 20-seat mock run and its audit
replay (120 rules and 15 signals on every seat). Measured on this machine:
- Engine day at full saturation: 472-478 ms/day at 20 seats (6,500 nodes each), 529-694 ms/day at 5 seats (26,000
  each; the spread is run-to-run noise). Realistic 20-seat machines: 169-181 ms/day.
- The first audit measurement exposed a cost the node budget does not cover: each wake's "read by" lists rescanned
  every rule in the settlement for every signal line. A saturated run took 6.3 s/day to play and 21 s/day to audit.
  A reader index built once per wake (`M.reader_index`) brought that to 2.1 s/day and 3.3 s/day. What remains is
  rendering and token-counting very large wakes, which grows with machine size, not with evaluation nodes.

**Tests:** `tests/test_sol_review2_fixes.py` (14 tests) covers each new finding and each untested original case.
`tools/mutants.py` has 11 new `e10:` mutants for these fixes. `viewer/test/e10-summary.test.ts` has 6 new tests.

## Sol's fix round (review 3)

- A possible cycle uses yesterday's values, including links in untaken branches. Signal reads take literal
  names or IDs, with a literal seat or `this_seat`. The manual shows how to put the reads inside an `if`.
- Saving a signal records its possible targets. The graph charges each computed signal and candidate
  against the existing seat budget. A patch whose graph alone would exceed that budget is refused.
  The graph uses indexed targets and the engine copies large machine snapshots without sharing mutable data.
- A wake's last attempt and its outcome are saved together. A restart stops on a saved pin mismatch
  before probing or sending again. Audit replays the outcomes, checks failures and streaks, and verifies
  item spans on every proved call, including a mismatched continuation in an aborted try.
- Direct and signal reads of remaining actions both see the count before the step. A refused economic
  step still uses its slot. The runner, engine and audit share lookup validation and refusal text.
- The viewer follows event IDs through morning and live computed reads and keeps distinct read modes.
  Transfers use the child event's verb and request ID. Credits lost on a failed wake's refund go in the cap loss bar.

The full engine benchmark includes opening the day, running policies and serializing events. Median
times for saturated 20-seat and five-seat policy days were 447.1 ms and 431.7 ms. The dependency-heavy
cases took 211.3 ms and 498.5 ms at those seat counts. The 20-seat saturated mock run took 1.98 s/day
with wakes and journal writes. Audit replay took 3.71 s/day.

Regression tests are in `tests/test_sol_review3_fixes.py` and `viewer/test/e10-summary.test.ts`.
The earlier cycle tests use the new literal syntax and still check both definition orders.
`python -m pytest -q tests` passed all 494 tests. The viewer type check and all 95 Vitest tests passed.
All 13 selected mutations were killed. Two Python hash seeds produced identical engine output.
Verification used mocks and bots.

## Rebuild on the ninth-round model

Manual actions finish before machines read the economy. The save check links literal signal names and IDs across seats. It includes pending edits that other seats have already saved. Signals and rules in one edit pass or fail together. Iterative Tarjan finds the strongly connected components. A negative edge or a numeric feedback path refuses the edit and names the signals and rules involved. A previous-day read adds no dependency to today's graph.

The day uses the saved component order. A positive loop starts off and uses a worklist until its values stop changing. Rules with no signal outputs can wait until all signals settle. The queue then follows the seeded turns and each seat's explicit rule order. Guards, computed signals and action arguments see the post-manual economy. The action handlers check current holdings, reserves, allowance and quotas.

Manual and policy writes count together. One counter add can have several identical writers and still increment only once. A conflict keeps the starting value and records the writers and operations. Writes survive later queue refusals. Pulse history now distinguishes consecutive on days from a new rise. The morning wake gate checks the previous settle before opening today's signals.

The viewer follows recorded causes from a read through a writable signal to its writers. The wake omits missing candidates in a `this_seat` scan and still shows an explicit missing seat/name reference. Restart recovery closes interrupted tries and checks the saved failure streak and try count before probing a model.

### Changed test expectations

- The numeric, negative, `rose` and untaken-branch cycle tests in `test_machine_signals.py`, `test_sol_review2_fixes.py` and `test_sol_review3_fixes.py` now identify the refused edit. The combined journal, castle and lookup test in `test_sol_review_fixes.py` uses an explicit `prev` edge to keep its numeric feedback legal.
- The pulse and owner-visibility tests now check the day of the write. The three-seat handoff in `test_machine_policies.py` and its export trace in `test_machine_tracing.py` schedule the wake on day 2 and observe it on day 3. The reserve-refusal test credits both the successful delivery and the pulse.
- The wake node-count and selector-returned-name tests inspect computed values after settling. Opening the day spends zero expression nodes. The allowance regression expects another rule to read the same post-manual allowance. A refused gift still uses a queue slot.
- The long-chain and zero-argument dispatch tests give installation a separate test allowance so they still reach the intended runtime exhaustion. The broken-expression test charges the failed computation to its signal and checks the rule's read links to that event.

`tests/test_machine_settle.py` covers queue contention, conflicting writers, positive loops, budget exhaustion, restart recovery and filtered seat selectors. The randomized harness generates 2,508 seat machines across 19 games with 2 through 20 seats. Its slow evaluator computes transitive closure, then rescans every equation in a component until the values agree. The harness compares settled values and branches, reverses seat and rule listings, reconciles goods, money and credits, and replays journals under two Python hash seeds. Each generated seat has one rule that queues an economic transfer. Separate contention tests check cases where the specified queue order changes which gift succeeds.

The full Python suite passed all 513 tests in 646.36 seconds. TypeScript passed its type check. Vitest passed all 96 tests in 10 files. All eight new settle mutations were killed. Verification used bots and mocks.

### Benchmark

Median milliseconds per day from `tools/bench_machines.py`. Timings include opening, resolving and serializing the engine day. The two journal rows also include runner or audit work.

| Workload | Seats | ms/day |
| --- | ---: | ---: |
| Full 130,000 nodes | 20 | 389.7 |
| Original 420 rules per seat, 61,671 nodes | 5 | 635.0 |
| Full 130,000 nodes | 5 | 665.9 |
| 10 signals and 12 rules per seat | 20 | 79.3 |
| Dependency-heavy | 20 | 373.2 |
| Dependency-heavy | 5 | 1,197.9 |
| Mock runner with wakes and journal | 20 | 2,285.6 |
| Audit replay | 20 | 3,800.2 |

**The five-seat workloads missed the 500 ms target.** The shared budget remains 130,000 nodes. The benchmark checks that the policy workloads installed every requested rule. It preinstalls the dependency-heavy graphs for timing because a single save can exhaust its seat's graph-check allowance before installing them.

### Open questions

The remaining performance question is how to bring the five-seat day under 500 ms at the approved node count. No game limit changed for these measurements.

## Tenth-round changes

- Counter adds sum across manual writes and rules. One write event records the final value and links the contributing rules. Identical sets, clears and pulses still merge. A conflict refuses the day's writes and keeps the starting value. A counter total outside the safe integer range is refused.
- Save work has its own meter. Validation keeps the seat's daily share as the limit per expression or action list. Linking covers the whole proposed settlement graph, including pending edits and untaken branches. Each record and write step allows two charges for the walk and the component pass, plus one expression at the daily share. Each expression node allows one visit and up to three charges per seat candidate for linking, number propagation and the component edge. The daily meter and dependency limit still apply. The benchmark now installs both large graphs through normal edits.
- The random mock games check the new totals against the reference evaluator and replay the journals under two hash seeds.

All 517 Python tests and 96 viewer tests passed. The viewer type check passed. All eight settle mutations were killed.

### Noticed, not fixed

- When an earlier signal write conflicts and a later queued action fails, the policy event reports the later step and reason. The signal conflict still has its own event.

## Fix loop 1

- Wake rules accept names and IDs for the seat's active and pending machine signals. A rise wakes the seat the next morning.
- A conflicting or overflowing signal write stops later queued steps. The policy event keeps the first refused step and reason.
- A computed boolean in a positive loop stops evaluating once it reaches true.

Regression tests cover the rising `low_bread` signal, the queued gift after a refused counter write, and the two-seat loop with a five-node budget per seat.
`python -m pytest -q tests` passed all 526 tests.

## Fix loop 2

`can_afford` passes the guild hall name to `R.cost`, which already looks up the processor price. Four regression cases check both results at levels 1 and 2 in a computed signal and a rule's `when` condition. The day closes in each case.

`python -m pytest -q tests` passed all 530 tests.

### Noticed, not fixed

- A wake rule can still accept a signal name removed or renamed in the same reply.
- A later signal write can still take effect when an earlier write in the same rule conflicts or overflows.
- With a game duration of `10**4300 - 1`, `["-", ["days"], -1]` crashes settle. Formatting the out-of-range result hits Python's 4,300-digit limit and raises `ValueError`.

## Fix loop 3

A policy sleep step keeps the original sleep start and any pending wake. Adding a wake date to an open-ended sleep records one `sleep_changed` event.

Regression tests cover next-morning message wakes, free check-ins and scheduled wakes. The StewardMachine bot test confirms it goes back to sleep after its free check-in.

`python -m pytest -q tests` passed all 535 tests.

### Noticed, not fixed

No other bugs found in this pass.

## Final loop (after hydrogen-machines-01)

- Agent-supplied rule and signal IDs can supply a missing name. An explicit name wins. The wake log reports the engine ID.
- The wake and catalog show yesterday's settled values, including pulses and rises. The machine manual drops the legacy flag deduplication and two-day policy wake cooldown.
- Wake rules check the signals that will exist after the edit. A refused signal write stops later writes in the rule. Write targets settle in step order, so an edit that creates a circular write order is refused on save.
- A sleep rule preserves a pending policy wake whether the seat is awake or asleep.

Regression tests cover all six fixes. `python -m pytest -q tests` passed all 549 tests. Verification used bots and mocks.

### Noticed, not fixed

- A read in a positive signal loop can still point to yesterday's event.
- The viewer still omits policy-triggered wakes from its rule-wake count and misses trace links for machine signal wakes.

## Final loop round B (Neon)

- Removed the circular-write-order edge from `graph()` and made a fired rule's valid signal writes simultaneous during settle (`_settle()`). Local write errors (unknown or computed signal, type/evaluation error, budget) still stop later writes and queued steps in step order. Multi-writer conflicts and counter-total overflows refuse all writes to that one signal and stop that rule's later queued steps, without cancelling its other valid signal writes. Updated the manual text in `eridu/wake.py` and the round A conflict test in `tests/test_machine_settle.py`.
- Reserved engine-ID-shaped names (`s1`, `s2`, ... for signals; `r1`, `r2`, ... for rules). An inactive engine-ID-shaped `id` is not copied into `name`, so the item receives its assigned engine ID as usual. Creating an item whose assigned ID already appears as another live item's name is refused.
- Updating by an agent-supplied name in `id` now resolves against live item names and updates (and optionally renames, with normal collision checks) the existing item in place instead of creating a second one.
- Added regression tests in `tests/test_machine_settle.py` for opposite write orders and helper pulses in loops, simultaneous writes on conflict/overflow, local write errors, engine-ID-shaped names and assigned-ID collisions, and updating/renaming signals and rules by agent-supplied name in `id`.
