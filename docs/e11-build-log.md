# E11 Build Log

## E11 part 1: program steps (Neon)

### What was built
- **Language & validation (`eridu/machine.py`)**: Added program step verbs `if`, `for`, `while`, `let`, `try`, `break`, `return` and the expression reader `["var", name]` inside policy `do`/`else`.
  - Iterative `validate_action_list` checks step shapes, `for` sources (`range`, `buildings`, `orders`, `agents`, `listings`), definite variable assignment before read, loop-only `break`, and refuses signal writes (`set_signal`, `add_signal`, `pulse`, `clear_signal`) inside any control block (`if`, `for`, `while`, `try`) as well as `["var", ...]` in signals, `when`, or signal writes.
  - Iterative `_check_step_list` in `check_types` type-checks all nested steps, `let` bindings, `for` item types, and loop variable widening (fixed-point pass over loops so e.g. `null` widened to `string` inside a loop is accepted).
  - Iterative `_count_steps` and `_step_exprs` walk nested blocks for type-check work budgets and signal reference extraction (`_policy_signal_refs`, `external_refs_of_seat`, `reader_index`).
- **Runtime execution (`eridu/machine.py`)**:
  - Policies without program steps keep the exact E10 snapshot execution path.
  - Policies with program steps run on an explicit frame stack against live `d.state` so `if` conditions, `while` conditions, `for` sources, `let` values, and action arguments read state mutated by earlier steps in the same firing.
  - `_eval_for_source` evaluates each `for` source once when reached (`range` is stored lazily as `[0, limit]`; `buildings` sorted by building ID; `orders` deliverable orders needing the good sorted by deadline then ID; `agents` in seat order with `this_seat`; `listings` other seats with available stock in seat order).
  - Every loop pass and step dispatch charges `ctx.nodes_used` before executing, stopping cleanly on budget exhaustion.
  - Running out of economic actions inside a loop ends the enclosing loop(s) and records a single `"no actions left"` refusal instead of one per pass.
  - Refusals inside `try` unwind only to the enclosing `try` frame and still count toward the policy's Problems list, `refused`, and `refused_all`.
  - Per-firing loop summaries (`path`, `kind`, `passes`, `ended`, `ended_step`) are recorded on `policy_fired` events and in policy history.
- **Manual, wake & schema (`eridu/wake.py`, `schemas/events.schema.json`)**:
  - Documented all program steps, `for` sources, and `["var", name]` inside THE LANGUAGE in `_manual_machines`, and added the housing-ladder `MANUAL_EXAMPLES` (`room_for_houses`, `housing_starts`, `house_starts`).
  - Added `_loops_text` to `machine_policy_line` so "Your machine" displays loop passes and end reasons in plain words.
  - Extended `policy_fired` in `schemas/events.schema.json` with the optional `loops` array.
- **Tests (`tests/test_program_steps.py`, `tests/test_manual_examples.py`)**:
  - Added tests for rules 1-10, including a 6-day bot game with `eridu.runner.play`, `eridu.audit.audit`, and `eridu.observer.export`, plus a manual example test for `house_starts`.

### Decisions made
- **Fixed-list snapshot vs live program steps**: Policies with no program verbs keep E10's snapshot read semantics so existing programs and tests behave identically; any policy containing a program verb runs iteratively against live `d.state`.
- **Definite assignment for `let`**: A variable is considered set after an `if` only if set on both branches (or on the non-terminating branch when the other ends in `break`/`return`). Variables first introduced inside `for`, `while`, or `try` are scoped to that block because the body may run zero times or abort early. A `for` loop variable shadows any outer variable of the same name and restores it on loop exit.
- **Lazy `range`**: `["range", n]` stores `[cur, max(0, n)]` instead of allocating a list, so huge ranges like `1_000_000_000` use O(1) memory and terminate on the evaluation budget.

## Part 1 fix round

- **Refusal wording compatibility (`eridu/machine.py`, `tests/test_program_steps.py`)**:
  - Restored E10's exact top-level refusal prefixes: `check_types` and `validate_policies_patch` use `policy '<name>'` (without appending `(pK)`), `_check_step_list` formats top-level steps as `do step 0` / `else step 0`, and `validate_action_list` formats top-level action errors as `step 0: ...` (fixing all 9 tests in `tests/test_e10_owner_1124.py`).
  - Extended the same phrasing for nested program steps (e.g. `policy 'third' do step 0, for body step 1: ...`, `do step 0, if condition`, `do step 0, for source`, `do step 0, let`), and updated `tests/test_program_steps.py` to match.
- **Test fixes in `tests/test_program_steps.py`** (engine live reads, scoping, and iterative execution were already working; the 4 test failures were test-setup bugs):
  - `test_rule1_if_reads_live_state_after_earlier_step_in_same_firing`: set A1's `bread` stock to 5 *before* day 1, overlooking that day 1's starting farm + bakery (+4 bread) minus 2 houses (-2 bread) raised bread to 7 before day 2 (so after giving 4, live stock was 3 > 2 -> `"plenty"`). Fixed the test to set `bread = 5` after day 1's save, right before day 2 runs.
  - `test_rule1_for_range_reads_live_count_when_reached_and_reads_once`: same day 1 (+2 bread -> 8, so live stock after giving 4 was 4, giving 5 steps ok) and day 2 close (+2 bread after policies). Switched the test to `timber` (0 production and 0 consumption) set right before day 2 so live reads drop 6 -> 2 -> 0 cleanly.
  - `test_rule5_var_scoping_and_types`: asserted `A2`'s bread stock equaled `START_STOCK + 2` (12), ignoring +2 net bread/day on both day 1 and day 2 (`10 + 2 + 2 + 2 = 16`). Switched part 3 to `timber` so final stocks reflect the exact gifts (`+2`, `+3`, `+1`).
  - `test_rule7_deeply_nested_steps_run_iteratively_without_recursion_error`: sent a `sys.getrecursionlimit() + 100`-deep policy through `E.play_day`, where `E.apply_reply` calls recursive `E.scrub(reply)` and intentionally rejects over-deep JSON replies as `reply_invalid` (so the policy was never saved). Updated the test to call `M.validate_action_list`, `M.validate_policies_patch`, `M.check_types`, `M.apply_policies_patch`, `M.begin_day`, and `M.run_policies` directly on `E.open_day(game())`, matching `tests/test_machine.py::test_deep_nesting_validates_and_evaluates_iteratively_without_recursion_error`.

## E11 part 2: castle level 2 (Neon)

### What was built
- **Switch & preset (`eridu/automation.py`, `tools/run_game.py`)**: Added boolean switch `castle` (requires `guild_halls`) and `PRESETS["castle"] = {**PRESETS["guild_halls"], "castle": True}`.
- **Rules & tables (`eridu/rules.py`)**:
  - Added `wine` after `furniture` in `PROCESSED` / `GOODS` / `TRADABLE` with reference price 6, keeping `BASE_PROCESSED`, `BASE_GOODS`, `BASE_TRADABLE` and `goods_for(sw)` / `tradable_for(sw)` so older presets stay unchanged.
  - Generalised `PROCESSORS` to `((inputs...), output)` and added `winery` (`(("grain", "furniture"), "wine")`), keeping `BASE_PROCESSORS` and `TYPES` for older presets while allowing `winery` under `castle` once castle level 2 is complete.
  - Added `CASTLE_MAX_LEVEL = 3`, `MONUMENT_BONUS_PCT = 5`, `TAVERN_PRICE = 9`, `TAVERN_QUOTA_PER_SEAT = 3`, the general `MONUMENTS` table (`market`, `tavern`), `castle_bill`, `monument_bill`, and `monument_book_value`, all exposed in `R.tables()`.
- **Traders & standing monument buyers (`eridu/traders.py`)**:
  - Pinned `_waves` and `schedule` to `TRADER_GOODS = R.BASE_GOODS` so every seed's trader schedule is unchanged.
  - Added `standing_visits(state)` and `all_visits(state)` so the completed `tavern` appears as a daily standing buyer of `wine` (`QUOTA_PER_SEAT x N` per day at 9 coin, resetting each morning) without disturbing `state["traders"]` or `eridu/extend.py`.
- **Engine (`eridu/engine.py`)**:
  - Generalised castle delivery and `_close_castle` for levels 1, 2 and 3 (same per-agent bill `castle_l1_bill(N)`, cumulative `book_value`, escrow counted in wealth at every level, last-day refund).
  - Generalised `_production` to handle multi-input processors (`winery`: 1 grain + 1 furniture per wine, capped by `staffed * RATE` and the scarcer input).
  - Implemented monument projects (`state["monuments"]`): `["deliver", kind, good, qty]` opens a project on first delivery, holds escrow in wealth, tracks contributors, settles at close once bill and `min_contributors` (2) are met with book value = cost + 5% (rounded down), refunds on the last day if unfinished, and blocks duplicate civic kinds.
  - Implemented `market` (manual `give`/`take` cost 0 economic actions while standing) and `tavern` (daily standing wine buyer via `["sell", "tavern", "wine", qty]`).
- **Policy language (`eridu/machine.py`)**:
  - Added expression reads `["monument", kind]`, `["project_needs", kind, good]`, `["project_contributors", kind]`, and `["project_contributed", agent?, kind]`, plus updated `castle_needs` for levels 1–3.
  - Connected `best_trader`, `trader_price`, `trader_avail`, `trader_open`, `trader_announced`, and `trader_opens_in` to `T.all_visits(state)` so policies see the tavern for wine.
  - Made `give`, `take` and `fill` cost 0 economic actions in both fixed-list and program-step (loop) policies while `market` stands.
  - Scoped `"wine"` and `"winery"` validation to `castle` on so older presets never see them.
- **Manual, wake, audit, observer, schema (`eridu/wake.py`, `eridu/audit.py`, `eridu/observer.py`, `schemas/events.schema.json`)**:
  - Added castle levels 2–3, wine, wineries, monuments, market, tavern and the new grammar ops to the manual and wake under `castle`, leaving older presets byte-identical with no mention of wine.
  - Added `monument_opened`, `monument_progressed`, `monument_completed`, `monument_refunded`, `resource_flow` `"wine"`, and optional `castle_progressed.level` to `PUBLIC_EVENTS` and `schemas/events.schema.json`, exported `monuments` in snapshots, and updated `audit.py` to verify standing-buyer `trader:tavern` spans. (Note: `viewer/src/events.gen.ts` was left untouched per brief; run `python tools/schema_types.py` when syncing the viewer.)
- **Bots & tests (`eridu/bots.py`, `tests/test_castle_levels.py`, `tests/test_wake.py`)**:
  - Kept `StewardMachine` scoped to `R.goods_for(switches)` so `machines` and `guild_halls` baselines stay identical; added `StewardCastle` which builds all chains including wineries, completes castle levels 1–3, completes market and tavern, and sells wine to the tavern.
  - Added `tests/test_castle_levels.py` covering all rules and a 100-day audited+exported `StewardCastle` game.

### Decisions made
- **Standing buyers outside `state["traders"]`**: Kept scheduled visits (`t0`, `t1`, ...) alone in `state["traders"]` and generated daily standing monument buyers (`tavern`, and later `pilgrims`) via `traders.standing_visits(state)` backed by `state["monuments"]["daily"]` (reset at `open_day`). This avoids breaking `int(vid[1:])` assumptions in `engine.py`, `wake.py` and `extend.py` while letting `sell`, all trader expression reads, wake rendering and `audit.py` treat the tavern uniformly as a buyer.
- **`project_needs` before project open**: Returns the full computed bill once a monument kind is unlocked and buildable (and 0 if locked or already built for civic kinds), so policies can use `project_needs` to make the opening delivery as well as subsequent ones.
- **Older-preset isolation**: Kept `BASE_GOODS` / `BASE_TRADABLE` / `BASE_PROCESSORS` alongside the expanded `GOODS` / `TRADABLE` / `PROCESSORS` and filtered wakes, manuals, bot sales policies and expression validation by `switches["castle"]`, so `machines` and `guild_halls` manuals, wakes, trader schedules and bot baselines remain byte-identical with no mention of wine. Updated `tests/test_wake.py` to check `BASE_TRADABLE` on the stage-1 manual and all `R.PRICE` on the `castle` manual.

## Part 1 review fixes (Neon)

- **Deep nesting (`eridu/rules.py`, `eridu/engine.py`, `eridu/machine.py`, `eridu/llm.py`, `eridu/contract.py`, `tests/test_program_steps.py`)**:
  - Replaced recursive walks over nested JSON/agent data with explicit-stack iterative implementations in `eridu/engine.py` (`_copy_state_tree`, `scrub`), `eridu/llm.py` (`scrub`, `find_model_fields`), and `eridu/contract.py` (`check`).
  - Added `MAX_PROGRAM_DEPTH = 200` to `eridu/rules.py` (and `R.tables()["limits"]["program_depth"]`) with a comment documenting its derivation from Python's default recursion limit (1000) across `json.loads`, `json.dumps` (including pure-Python indented export), `copy.deepcopy`, and wrapper/call-stack overhead.
  - Added iterative node-capped `_check_nesting` in `eridu/machine.py`, enforced in `validate_signal_patch` and `validate_policies_patch` (refusals name the policy/signal and limit).
- **Signal write after `return` (`eridu/machine.py`, `eridu/wake.py`, `tests/test_program_steps.py`)**:
  - Updated `validate_action_list` in `eridu/machine.py` to refuse any top-level signal write (`set_signal`, `add_signal`, `pulse`, `clear_signal`) that follows a top-level `return` (or terminating block) in `do` or `else`, naming the policy and step.
  - Updated `HOW THE ENGINE RUNS PROGRAMS` in `eridu/wake.py` to state that a fired policy's valid signal writes take effect together during settling, before its steps run, so no step (including `return`) can stop them.
  - Added tests in `tests/test_program_steps.py` covering exact-limit save/run/audit/export, one-over-limit refusal, iterative deep copy/scrub, signal writes after vs before `return`, and the manual wording.

## Fix round: part 2 and part 1 review

- **`StewardCastle` worker/economy deadlock (`eridu/bots.py`)**:
  - Root cause of `test_full_castle_bot_game_completes_levels_and_monuments_and_audits` staying at castle level 0: `StewardCastle.PLAN` upgraded `farm` and `bakery` to L2 with only 7 L1 houses (14 workers), which filled all 14 worker slots on `farm L2 (4) + bakery L2 (4) + woodlot (2) + clay pit (2) + kiln (2) = 14`, leaving 0 workers for `flax field`, `weavery`, and `joinery`. Upgrading houses to L2 then added 0 workers because L2 houses require cloth to activate at L2, so cloth and furniture production stayed permanently at 0 (and early `deliver_castle_*` policies also drained starting bread/coin before the core chains were built, while commissions ran ahead of castle deliveries).
  - Fix: updated `StewardCastle.PLAN` to build houses #3–#6 before `farm L2`/`bakery L2`, then houses #7–#9 before `flax field`/`weavery`/`joinery` (18 workers so cloth starts flowing before any L2 house upgrade), then interleave L2 house upgrades with `woodlot L2`, `flax field L2`, `weavery L2`, extra `woodlot` + `farm` (for winery grain/timber), `joinery L2`, `clay pit L2`, and `kiln L2`. Gated `deliver_castle_*` on having `joinery` built, ordered castle and monument deliveries ahead of commissions, and used net `["coin"]` with a 25-coin upkeep buffer in `project_spare("coin")` so deliveries never cause upkeep debt.
- **Market test stale log check (`tests/test_castle_levels.py`)**:
  - Root cause of `test_market_makes_give_take_fill_free_by_hand_and_by_policy_and_in_loops` failing at line 346: the test setup was wrong, not the engine. `state["log"][A1]` retains the last 3 days of log lines (`engine.py:_close` keeps `line["day"] > day - 3`), so the previous day's intentionally refused 4th manual `build house` (`no allowance`) was still in `state["log"][A1]` when line 346 checked `assert not any("refused" in r["text"] for r in state["log"][A1])` after saving `market_loop`.
  - Fix: scoped the assertion to `r["day"] == state["day"]` and asserted `"machine patch accepted"` on that day.
- **Part 1 review fixes**: Completed both Sol review findings as recorded under `Part 1 review fixes (Neon)` above.
