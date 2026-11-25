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
