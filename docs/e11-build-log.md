# v11 Build Log

## v11 part 1: program steps (Neon)

### What was built
- **Language & validation (`eridu/machine.py`)**: Added program step verbs `if`, `for`, `while`, `let`, `try`, `break`, `return` and the expression reader `["var", name]` inside policy `do`/`else`.
  - Iterative `validate_action_list` checks step shapes, `for` sources (`range`, `buildings`, `orders`, `agents`, `listings`), definite variable assignment before read, loop-only `break`, and refuses signal writes (`set_signal`, `add_signal`, `pulse`, `clear_signal`) inside any control block (`if`, `for`, `while`, `try`) as well as `["var", ...]` in signals, `when`, or signal writes.
  - Iterative `_check_step_list` in `check_types` type-checks all nested steps, `let` bindings, `for` item types, and loop variable widening (fixed-point pass over loops so e.g. `null` widened to `string` inside a loop is accepted).
  - Iterative `_count_steps` and `_step_exprs` walk nested blocks for type-check work budgets and signal reference extraction (`_policy_signal_refs`, `external_refs_of_seat`, `reader_index`).
- **Runtime execution (`eridu/machine.py`)**:
  - Policies without program steps keep the exact v10 snapshot execution path.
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
- **Fixed-list snapshot vs live program steps**: Policies with no program verbs keep v10's snapshot read semantics so existing programs and tests behave identically; any policy containing a program verb runs iteratively against live `d.state`.
- **Definite assignment for `let`**: A variable is considered set after an `if` only if set on both branches (or on the non-terminating branch when the other ends in `break`/`return`). Variables first introduced inside `for`, `while`, or `try` are scoped to that block because the body may run zero times or abort early. A `for` loop variable shadows any outer variable of the same name and restores it on loop exit.
- **Lazy `range`**: `["range", n]` stores `[cur, max(0, n)]` instead of allocating a list, so huge ranges like `1_000_000_000` use O(1) memory and terminate on the evaluation budget.

## Part 1 fix round

- **Refusal wording compatibility (`eridu/machine.py`, `tests/test_program_steps.py`)**:
  - Restored v10's exact top-level refusal prefixes: `check_types` and `validate_policies_patch` use `policy '<name>'` (without appending `(pK)`), `_check_step_list` formats top-level steps as `do step 0` / `else step 0`, and `validate_action_list` formats top-level action errors as `step 0: ...` (fixing all 9 tests in `tests/test_e10_owner_1124.py`).
  - Extended the same phrasing for nested program steps (e.g. `policy 'third' do step 0, for body step 1: ...`, `do step 0, if condition`, `do step 0, for source`, `do step 0, let`), and updated `tests/test_program_steps.py` to match.
- **Test fixes in `tests/test_program_steps.py`** (engine live reads, scoping, and iterative execution were already working; the 4 test failures were test-setup bugs):
  - `test_rule1_if_reads_live_state_after_earlier_step_in_same_firing`: set A1's `bread` stock to 5 *before* day 1, overlooking that day 1's starting farm + bakery (+4 bread) minus 2 houses (-2 bread) raised bread to 7 before day 2 (so after giving 4, live stock was 3 > 2 -> `"plenty"`). Fixed the test to set `bread = 5` after day 1's save, right before day 2 runs.
  - `test_rule1_for_range_reads_live_count_when_reached_and_reads_once`: same day 1 (+2 bread -> 8, so live stock after giving 4 was 4, giving 5 steps ok) and day 2 close (+2 bread after policies). Switched the test to `timber` (0 production and 0 consumption) set right before day 2 so live reads drop 6 -> 2 -> 0 cleanly.
  - `test_rule5_var_scoping_and_types`: asserted `A2`'s bread stock equaled `START_STOCK + 2` (12), ignoring +2 net bread/day on both day 1 and day 2 (`10 + 2 + 2 + 2 = 16`). Switched part 3 to `timber` so final stocks reflect the exact gifts (`+2`, `+3`, `+1`).
  - `test_rule7_deeply_nested_steps_run_iteratively_without_recursion_error`: sent a `sys.getrecursionlimit() + 100`-deep policy through `E.play_day`, where `E.apply_reply` calls recursive `E.scrub(reply)` and intentionally rejects over-deep JSON replies as `reply_invalid` (so the policy was never saved). Updated the test to call `M.validate_action_list`, `M.validate_policies_patch`, `M.check_types`, `M.apply_policies_patch`, `M.begin_day`, and `M.run_policies` directly on `E.open_day(game())`, matching `tests/test_machine.py::test_deep_nesting_validates_and_evaluates_iteratively_without_recursion_error`.

## v11 part 2: castle level 2 (Neon)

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

## v11 part 3: the library (Neon)

### What was built
- **Engine state & settings (`eridu/engine.py`)**:
  - Initialized `state["library"] = {}` in `new_state` only when `switches["castle"]` is enabled, keeping older presets' state unchanged.
  - Added `publish` to `settings.machine` under `castle`, validated via `M.validate_publish_patch` and queued in `pending_patch` to take effect the next morning (refused before castle level 2, or with `castle` off).
- **Publish, import, signal resolution, updates, removal & save checks (`eridu/machine.py`)**:
  - Added iterative `_copy_json` helper to clone imported expressions/steps without Python recursion.
  - Enabled `["me"]`-relative 2-argument signal reads (`["sig", ["me"], "name"]`, `["prev", ["me"], "name"]`, `["rose", ["me"], "name"]`, `["sig_exists", ["me"], "name"]`) across `validate_expr`, `_TypeEnv`, `signal_references`, `graph`, and runtime evaluation.
  - Added `EvalContext.signal_owner` so bare signal reads in an imported signal or policy resolve to the author's signals (`Agent-2/name`), while `["me"]`, `["sig", ["me"], ...]`, stock, actions, reserves, evaluation budget, and signal writes all belong to the importer.
  - Extended `validate_signal_patch` and `validate_policies_patch` to accept `{"import": "Agent-2/s3"}` and `{"import": "Agent-2/p7"}` (with optional local `id`/`name`), running all static checks (castle level 2 gate, nesting limit, `validate_expr`, part-1 `validate_action_list` step rules, dependency budget) and naming the author's entry in every refusal.
  - Refactored `check_types` into `_check_types_on` so both initial saves and morning update re-checks enforce identical type and signal-write checks; imported policies that write a signal the importer does not have are refused (or marked BROKEN after an update) with a reason naming the entry, and deleting a signal written by an active imported policy is also refused.
  - Extended `graph` so cross-agent signal loops through imports (including `["me"]`-relative reads and writes) are caught identically to own items and name `(import <entry>)` in the loop error.
  - Implemented `_activate_library` and `_sync_updated_import` in `activate`: processes `publish.remove`/`publish.set`, detects author updates and deletions, reruns the full importer save check on every updated import (updating valid importers and marking failing importers `import_broken` with a Problems entry), breaks imports of removed/deleted entries (propagating `MISSING`/BROKEN for signals and skipping execution for policies), emits lineage events, and rebuilds `state["machine_plan"]` when needed.
  - Updated `_policy_signal_refs`, `external_refs_of_seat`, `reader_index`, and added `library_importers` so introspection and downstream reader tracking work seamlessly across imports while ignoring broken imports.
- **Wake & manual (`eridu/wake.py`)**:
  - Added `machine_library_line` and emitted the `LIBRARY:` line in `Automation in the settlement` (with `force=True`, `key=None`) when `castle` is on and castle level 2 is complete, listing each entry's ID, public name, kind, author, and importer count (names only; full code via existing `"read"` lookup).
  - Updated `machine_signal_line` and `machine_policy_line` to display imported items as `[import <entry> v<v>]` (or `BROKEN`) with their local ID, and marked published own items with `, published`.
  - Updated `machine_problem_lines` to format broken import problems clearly with local ID, entry, days, and reason.
  - Documented the shared library (publish, import, signal-read/write rules, updates, removal) inside THE LANGUAGE in `_manual_machines` (gated on `castle`, leaving older presets byte-identical), and added `lib_policy`, `lib_publish`, and `lib_import` to `MANUAL_EXAMPLES` and `EXAMPLES`.
- **Events, schema & observer (`schemas/events.schema.json`, `eridu/observer.py`)**:
  - Added `library_published`, `library_unpublished`, `library_imported`, `library_updated`, and `library_broken` to `schemas/events.schema.json` and `observer.PUBLIC_EVENTS`.
  - Exported `library` in `observer.snapshot` when present and counted machine imports in `observer.complexity()["adopted"]`.
- **Bots (`eridu/bots.py`)**:
  - Updated `StewardCastle` so seat 0 (`Agent-1`) wakes via `lib_ready` once castle level 2 completes and publishes `sell_wine`, and seat 1 (`Agent-2`) wakes via `lib_published` the following day and imports `Agent-1`'s `sell_wine` policy.
- **Tests (`tests/test_library.py`)**:
  - Added tests covering publish gating, next-day activation, importer execution context (`["me"]`, stock, actions, reserves, budget), bare vs `["me"]`-relative signal reads, signal writes, author updates, failed updates, removal/deletion, save checks (types, part-1 step rules, nesting, cross-agent signal loops), wake/lookup/manual/`MANUAL_EXAMPLES`, determinism, event schema validation, full 100-day `StewardCastle` audit+export, and older-preset isolation.

### Decisions made
- **No transitive re-publishing**: Only an agent's own (non-imported) signals and policies may be published via `settings.machine.publish`, preventing transitive import chains and keeping lineage one hop from author to importer.
- **Turn-order independence on import**: Importing reads the author's committed live definition (not an uncommitted same-day `pending_patch` from earlier in random turn order); if the author also updates or removes the entry on the same day, morning activation reconciles both deterministically on the next day.
- **Local naming for unnamed imports**: `{"import": "Agent-2/p7"}` without an explicit `"name"` adopts the author's public name when valid and free locally, falling back to the importer's local engine ID (`pK`/`sK`) on collision so an unnamed import never silently overwrites an unrelated local policy/signal.
- **Broken imports & Problems timing**: When an import breaks at morning activation (failed update check, unpublish, or delete), `_note_import_problem` records it before `begin_day`/`note_wake` runs so an awake importer sees the Problems line immediately on the day of breakage without waiting an extra day; subsequent broken days merge into the same group without re-emitting `library_broken` until the author publishes a new version.
- **Importer counts**: The `LIBRARY:` wake line counts distinct seats holding an active (non-broken) import of each entry, and uses `key=None` with `force=True` so it survives token trimming without stalling the catalog-shrinking loop.
- **All four signal kinds publishable**: Supporting `computed`, `latch`, `pulse`, and `counter` signals uniformly keeps signal publishing general and allows authors to change a published signal's kind with full importer type re-checking on update.
- **Bot wake coordination**: `StewardCastle` uses `lib_ready` (`[">=", ["castle_level"], 2]`) on seat 0 and `lib_published` (`["prev", "<seat0>/lib_ready"]`) on seat 1 with low-effort `wake_policy` (clearing both after use), guaranteeing publish and import happen immediately after castle level 2 completes on any seed while leaving the 100-day economy and audit intact.

## Fix round: Sol's part 2 review

- **Preset-scoped goods, flags, exports and monuments (`eridu/rules.py`, `eridu/automation.py`, `eridu/engine.py`, `eridu/machine.py`, `eridu/observer.py`, `eridu/runner.py`)**:
  - Added `R.prices_for(switches)` and made `R.tables(switches)` omit `wine`, `winery`, and `castle`/monument tables when `switches` has `castle` off, and updated `observer.py` to write `R.prices_for(sw)` and `R.tables(sw)` in `run_manifest.json`.
  - Initialized seat `stock` with `R.goods_for(state["switches"])` in `engine.new_state`, and switched `_escrow_rows`, `demolish`, `_close_castle`, and `_close_monuments` to `R.goods_for` / `R.tradable_for`.
  - Scoped `A.flag_vocabulary(switches)`, `A._good`, `A._flag`, `A.table(switches)`, `A.validate_signals`, `A.validate_policies`, `engine._auto_settings`, `engine._policy_flag`, and `runner.fingerprint` to the preset's tradable goods so `wine` and `*-wine` flags/requests/messages are refused whenever `castle` is off.
  - Gated `_MONUMENT_OPS` (`monument`, `project_needs`, `project_contributors`, `project_contributed`), `flag` validation/eval, `validate_reserves`, and `_got_there_first` in `eridu/machine.py`, plus `deliver` monument targets in `eridu/engine.py`, on `castle` so castle-off machines and actions behave like part 1 with no mention of wine or monuments.
- **Anti-lockout contributor reservation (`eridu/rules.py`, `eridu/engine.py`, `eridu/wake.py`)**:
  - Added reusable `R.monument_contributor_rules`, `R.monument_missing_contributors`, and `R.monument_delivery_cap` helpers supporting both overall `min_contributors` and per-good (`min_wine_contributors` for part 4's temple) contributor requirements.
  - Capped monument deliveries from existing contributors in `engine._action` so at least one unit per missing contributor remains on the bill (refusing further deliveries from existing contributors once only reserved units remain), and updated `_close_monuments` and the wake's `Monument <kind>:` line (`needs N more contributor[s]`) to share the same helper.
- **Tavern future reads after sellout (`eridu/traders.py`, `eridu/machine.py`)**:
  - Added `"reopens": day + 1` to daily standing visits in `traders.standing_visits` whenever `day < state["days"]`, and updated `trader_announced` and `trader_opens_in` in `eridu/machine.py` to report `True` and `1` after the day's tavern quota sells out when another game day remains (and `False` / `-1` on the final day).
- **Castle manual and wake wording (`eridu/wake.py`)**:
  - Updated the `castle` manual's wealth formula (including castle works, monument projects, castle and monument book value), main `ACTIONS:` line and policy economic actions line (noting refused `give`/`take`/`fill` are free while the market stands), `deliver` description and trader-vs-order line (`deliver` also goes to `"castle"` and monument projects), and `_manual_castle` (documenting contributor reservation).
  - Split `castle`-preset wake escrow lines into `held in orders:`, `held in castle works:`, and `held in monument projects:`, leaving castle-off manuals and wakes unchanged.
- **Tests (`tests/test_castle_levels.py`)**:
  - Added tests for castle-off wine/monument isolation and clean exports, single-agent anti-lockout rescue and reusable wine-contributor cap, exact wealth conservation through deposit/completion/refund and unlock timing, market free trades after all paid slots are spent (fixed-list and loops, refused trades, keeps, reserves, paid `sell`/`deliver`), winery upgrade costs/upkeep/wine stock value, tavern future reads after sellout and on the final day, castle manual/wake wording, wine production and tavern sales assertions in the 100-day bot test, and a 65-day audited+exported `_MarketTraderCastle` bot game exercising `give` and `take` while the market stands.

## Fix round: Sol's library review

- **Staged morning library reconciliation & fair conflict rule (`eridu/machine.py`, `eridu/wake.py`)**:
  - Replaced sequential per-import `_sync_updated_import` with staged morning reconciliation in `_activate_library`: every author update and import change across all seats is staged together first, validated as one set (per-import syntax/nesting/step checks, required author signal dependencies, per-seat dependency budget and type/write checks via `_seat_import_type_errors`, and global signal-graph cycle detection via `graph(..., collect_cycles=True)`), and run to a fixed point so valid paired updates (e.g. changing a published counter to a latch together with changing a published policy from `add_signal` to `set_signal true`) succeed together instead of breaking each other.
  - **Fair, deterministic conflict rule**: When simultaneous updates from different agents create a genuine conflict (such as a cross-agent same-day signal loop), no seat is favoured by its position. In each illegal cycle: (1) if any participating imports were already broken before today and were attempting recovery, only those recovering imports fail; (2) otherwise, if some participating imports changed today (newly imported, updated to a new author version, or authored by a seat patched today) while others were unchanged active imports, all changed imports in that cycle are marked BROKEN together (leaving unchanged active imports intact); (3) otherwise, all active imports in that cycle are marked BROKEN together. Documented this rule in the `castle` manual (`eridu/wake.py`).
- **Type inference for bare author reads vs `["me"]` reads (`eridu/machine.py`)**:
  - Updated `_TypeEnv` to track `(eval_seat, default_seat)` and key `memo`/`active` by `(owner, sid)`. Bare reads inside imported signals/policies now infer their types from the author's committed (or morning-staged) definitions (so a bare read of an author's counter stays an integer even through chained author computed signals), `["me"]`-relative reads stay in the importer's type context, and explicit cross-agent reads in non-imported code remain boolean-or-integer for turn-order independence.
- **Author dependency recheck & broken write target refusal (`eridu/machine.py`)**:
  - Added iterative `_check_author_deps` to verify every required `sig`/`prev`/`rose` author signal read (directly or through the author's computed signals) exists and is not a broken import, enforced both at save time (`_check_types_on`) and on every morning reconciliation (`_activate_library`), marking affected imports BROKEN with `library_broken` and a Problems line when an author deletes or incompatibly changes a dependency.
  - Updated `_check_step` to refuse importing (or keeping active) a policy whose write target is already an `import_broken` signal, matching runtime write checks.
- **Broken imported signals absent for all reads & skipped first-day init (`eridu/machine.py`)**:
  - Updated `make_live_signal_reader` to treat any `import_broken` signal as absent for `sig`, `prev`, `rose`, and `sig_exists` (`False` for `sig_exists` and `rose`, `MISSING` for `sig` and `prev`).
  - Updated `begin_day` to skip first-day `initial` initialization when `sig.get("import_broken")` is true, keeping `prev_value=None` and `start_value=None`, and cleared `prev_value`/`rose` when breaking signals in `_activate_library` and skipping broken signals in `graph` edges.
- **Final per-ID lineage events & `library_detached` (`eridu/machine.py`, `eridu/observer.py`, `schemas/events.schema.json`)**:
  - Replaced intermediate `imported_out` tracking with `_emit_import_lineage` in `activate`, computing lineage events strictly from the final before-to-after change to each local ID (eliminating phantom `library_imported` events when a patch imports and then overwrites the same local ID with an own item) and emitting `library_detached` (`reason`: `"removed"`, `"overwritten"`, or `"replaced"`) when an existing import is detached. Added `library_detached` to `schemas/events.schema.json` and `observer.PUBLIC_EVENTS`.
- **Castle-off syntax gate (`eridu/machine.py`)**:
  - Gated `["me"]` as the seat argument of two-argument signal reads (`sig`, `prev`, `rose`, `sig_exists`) in `validate_expr` on the same `castle` switch used by the manual (`eridu/wake.py`), preserving literal-seat and `["this_seat"]` two-argument forms in castle-off presets.
- **Published signal initial values in `read` & portable write manual wording (`eridu/wake.py`)**:
  - Updated `machine_signal_line` to append `initial=<val>` for published signals in non-external views (including `read` lookups) so fresh import starting values remain visible after the author's signal value changes.
  - Updated the library section of the `castle` manual to state that bare names should be used for portable signal writes while explicit `"Agent/name"` writes target only that agent and are refused on import.
- **Tests (`tests/test_library.py`)**:
  - Added tests covering paired signal-kind + policy updates, simultaneous cross-seat loops (both seat orderings plus one-sided unchanged-import preservation), bare vs `["me"]` author type inference (same-save, later-save, chained, and dependency kind change), deleted author dependencies, already-broken write targets and cascading breaks, same-day import + unpublish (`sig`, `prev`, `rose`, `sig_exists`, policy firings, and Problems line), same-patch import overwrite and detachment events (`removed`, `overwritten`, `replaced`), a 65-day `_LifecycleCastleBot` full lifecycle `runner.play` + `audit` + `observer.export` test using the pinned tokenizer, castle-off syntax compatibility, and published signal `read` lookup `initial=` display + manual wording.

## v11 part 4: castle level 3 monuments (Neon)

### What was built
- **Rules & tables (`eridu/rules.py`)**:
  - Added the five castle level 3 monuments to `MONUMENTS`: `town hall` (2x, civic), `church` (2x, wine, civic), `temple` (2x, wine from 3+ contributors, civic), `watchtower` (2x, repeatable), and `great house` (2x, wine, repeatable), all requiring castle level 3 and the `castle` switch, with book value = cost + 5% (rounded down) and doubled repeat cost per prior copy.
  - Kept `MAX_LEVEL = 3` for all non-house buildings and added house-only level 4 (`HOUSE_MAX_LEVEL = 4`, `max_level_for(building_type, switches)`): needs `bread 2, cloth 1, furniture 1, wine 1`, gives `14` workers and `15` tax, upgrade cost `timber 5, bricks 16, coin 15`.
  - Added `TOWN_HALL_ACTIONS = 1`, `PILGRIMS_PRICES = {"bread": 7, "wine": 14}`, `PILGRIMS_QUOTA_PER_SEAT = 3`, `WATCHTOWER_NOTICE = 5`, and `GREAT_HOUSE_EQUIVALENT = 2`, exposed in `R.tables(switches)` when `castle` is on and omitted when `castle` is off so older presets stay unchanged.
- **Town hall (`eridu/automation.py`, `eridu/wake.py`)**:
  - Updated `A.shared_actions(state)` to add `R.TOWN_HALL_ACTIONS` (+1) once `town hall` has completed before today (`completed_day < day`), automatically updating manual action caps, policy shared allowances, `["actions_left"]`, and `machine_problem_lines`.
  - Added `; shared actions today: N (+1 town hall)` to the wake's `Your machine` action line only when a town hall is active.
- **Church & house level 4 (`eridu/engine.py`, `eridu/machine.py`)**:
  - Updated `engine._action` (`upgrade`) to allow `house` L3 -> L4 only when `castle` is on and `church` stands (`level-4 houses unlock when the church is built`), capping all other buildings at `MAX_LEVEL = 3` and level-4 houses at `HOUSE_MAX_LEVEL = 4`. Existing `_consumption` fallback handles wine and other shortages naturally from level 4 down to 0.
  - Updated `machine._eval_eager` (`can_afford`) to check `R.max_level_for(bt, state.get("switches"))` so `["can_afford", "house", 4]` works under `castle` while remaining `False` for other buildings and castle-off presets.
- **Temple & pilgrims (`eridu/traders.py`, `eridu/machine.py`)**:
  - Added daily standing visit `"pilgrims"` to `T.standing_visits(state)` from the day after `temple` completes through the last day (`bread` at 7 coin, `wine` at 14 coin, each up to `3 x N` per day, resetting daily in `open_day`, with `reopens = day + 1` before the final day).
  - Updated `machine._REASON_TEXTS` so `"pilgrims buys no more ... today"` classifies as `"taken"` alongside `tN` and `tavern`.
- **Watchtower (`eridu/traders.py`, `eridu/engine.py`, `eridu/machine.py`, `eridu/wake.py`, `eridu/audit.py`, `eridu/observer.py`)**:
  - Added `T.watchtower_count(state)` and `T.effective_announce(visit, state)` (shifting scheduled trader visibility earlier by `w * NOTICE`, clamped to `>= 1`, leaving standing buyers and `state["traders"]` schedules unchanged) and updated `T.visible(visit, day, state=None)`.
  - Updated `engine.open_day` to emit `trader_announced` once on the day a visit first becomes visible (comparing today's visibility against yesterday's watchtower count), and wired `state` into `wake.py`, `audit.py`, `observer.py`, and `machine.py` (`trader_announced`, `trader_opens_in`).
- **Great house (`eridu/engine.py`, `eridu/machine.py`, `eridu/wake.py`, `eridu/observer.py`)**:
  - Added `great_houses_of` and `great_house_active_levels` in `eridu/engine.py`, initialized `active: [0, 0]` on completed great houses in `_close_monuments`, and integrated each owned great house as two level-4 house consumers (eating at level 4 priority with independent L4..0 fallback, emitting `consumption` flows with `building="great house"`, and granting tax and workers in `open_day` to the owner only, without needing a church).
  - Updated `machine.py` (`house_need`, `shortage`), `wake.py` (`You`, `Settlement`, `Castle orders`), and `observer.py` (`houses_by_active_level`) to include owned great houses.
- **Expression reads & manual (`eridu/machine.py`, `eridu/wake.py`)**:
  - Verified `["monument", kind]` and `["project_needs", kind, good]` work for all five new kinds and repeatable copies, and added `["monument_count", kind]` (integer built count, gated on `castle`) for policies checking repeatable monument counts.
  - Documented all five level-3 monuments, house level 4, pilgrims, watchtower notice, great house ownership/effect, repeatable cost doubling, and `["monument_count", kind]` in the `castle` manual and wake.
- **Bots & tests (`eridu/bots.py`, `tests/test_monuments.py`)**:
  - Extended `StewardCastle` to build `town hall`, `church` (then upgrade a house L2 -> L3 -> L4 with a 2-wine reserve so L4 houses stay active), `temple` (3+ wine contributors), and `watchtower` #1, pausing `sell_bread` between `temple` and `watchtower` so pilgrims do not delay the watchtower.
  - Added `tests/test_monuments.py` covering bills/tables/contributors/book values/repeat costs, all five monument effects, older-preset and no-L3-monument isolation, and the full 100-day audited+exported `StewardCastle` game.

### Decisions made
- **Preserved boolean `["monument", kind]` and added integer `["monument_count", kind]`**: Part 2 implemented `["monument", kind]` as a boolean (`_has_monument`) in `eridu/machine.py` and asserted `is False` / `is True` and boolean `and` usage in `tests/test_castle_levels.py`. To keep part 2 tests passing without weakening them while exposing the built count for repeatable monuments, `["monument", kind]` stays boolean and `["monument_count", kind]` returns the integer count (`0, 1, 2, ...`).
- **Great house lifecycle matches regular houses**: A newly completed great house starts with `active = [0, 0]` (two virtual level-4 house slots), first consumes on the day after completion (each slot falling back independently from L4 down to L0), and grants workers and tax from the day after that, avoiding unconsumed free workers/tax on the completion or final day. Its book value (`cost + 5%`) stays in `state["monuments"]["built"]` (counted in settlement wealth) like every other monument, and consumption flows tag `building="great house"` without emitting `building_state_changed` for non-building IDs.
- **Stateless first-visibility check for watchtower `trader_announced`**: Rather than mutating `state["traders"]` or adding announcement tracking fields, `open_day` computes `vis_now and not vis_prev` from today's and yesterday's standing watchtower counts (`completed_day < day` vs `< day - 1`). This guarantees each visit emits `trader_announced` exactly once on its first visible day (including if a watchtower completes mid-window or stacks), never before day 1, and leaves `state["traders"]` and `extend.py` untouched.
- **Kept `MAX_LEVEL = 3` and scoped house level 4 to `castle`**: `R.max_level_for(building_type, switches)` returns `4` only for `"house"` when `castle` is on (or `switches is None`), and `R.tables(switches)` omits level 4 from `house` and `costs["house"]` when `castle` is off so older presets' manifests and exports remain clean of wine/L4 data.
- **Protected `StewardCastle` wine without disturbing `_MarketTraderCastle` bread trades**: Added `"reserves": {"wine": 2}` (wine only, not bread) so L4 houses never lose wine to `sell_wine` or `deliver_mon_temple_wine` while keeping bread stock above 12 for `_MarketTraderCastle`'s existing market give/take test; gated `sell_bread` between `temple` and `watchtower` so surplus bread completes watchtower #1 before selling to pilgrims.

## Final fix round: Sol's part 4 review and wake sizes

- **Extension and watchtower announcements (`eridu/extend.py`, `eridu/traders.py`, `eridu/engine.py`)**:
  - Recorded `min_announce = ext["at_day"] + 1` on visits added in `extend.apply(state, ext)` (when `first_day > 1`), keeping `extend.extra_traders` pure schedule data so `audit.py`'s seam wave check stays unchanged.
  - Updated `traders.effective_announce(visit, state)` to compute the exact first-visible day across standing watchtowers (`completed_day < day`) and any extension seam (`min_announce`), clamping each watchtower step to `max(earliest, completed_day + 1, announce - i * NOTICE)` and taking the minimum across `0..K` towers. This prevents extensions with standing watchtowers from suppressing `trader_announced`, handles mid-window watchtower completions accurately, and prevents later watchtowers from retroactively rewriting an already-announced visit's date.
  - Simplified `engine.open_day` to emit `trader_announced` iff `T.effective_announce(v, state) == day and day <= v["close"]`.
- **Export announcement dates and standing buyers (`eridu/observer.py`)**:
  - Exported each announced scheduled visit's actual first-visible day as `announce` in `observer.snapshot` and retained the original schedule date as `scheduled_announce` (when `castle` is on or `announce` was shifted), leaving older presets' exports unchanged.
  - Added active standing monument buyers (`tavern`, `pilgrims`) from `T.standing_visits(state)` to `observer.snapshot["traders"]` with their daily `price`, `quota`, `sold`, and `standing: True`.
- **Castle manual clarifications (`eridu/wake.py`)**:
  - Updated the `market` monument description to state that `give` and `take` are free (0 economic actions, even when refused) by hand or by policy, and that `fill` is a free policy action (0 economic actions, even when refused).
  - Updated `HOW TO PLAY`, `ACTIONS`, `POLICIES`, `TRADERS`, and the `watchtower` monument description under `castle` to label the base shared action count and base 5-day trader notice as base rules, explain how the town hall (`+1` shared action) and watchtowers (`+5` days notice) change them, and state that a newly completed watchtower advances notice only from the next day. Older presets' manuals remain byte-identical.
- **Wake sizes without the agent's own program (`eridu/wake.py`, `eridu/runner.py`, `schemas/events.schema.json`)**:
  - Added `world_bytes` and `world_tokens` to `wake.Wake` (computed from the wake without `"Your machine"` under `machines`, or `manual + prompt` otherwise), emitted them on `wake_opened` in `runner.runner_events` (checked automatically by `audit.py`'s system-event replay and exported by `observer.py`), and added them as optional integer properties in `schemas/events.schema.json` while keeping all existing `wake_opened` fields unchanged. (Note: `viewer/src/events.gen.ts` was left untouched per brief; run `python tools/schema_types.py` when syncing the viewer.)
- **Tests (`tests/test_monuments.py`)**:
  - Added tests for extending a game with a watchtower (first-day announcement, matching wake and export dates, unchanged opening dates, in-progress extension, mid-window watchtower completion, and non-retroactive second watchtower), exporting and auditing a pilgrim sellout and next-day reset with remaining quotas (plus tavern in buyer list), auditing a full game that builds and feeds a great house and refunds unfinished level-3 projects on the final day, combining town hall + guild hall + market in one loop test (live `actions_left`, free transfers after paid slots run out, and one refusal on the next paid action), market/base-action/base-notice manual wording, and `wake_opened` `world_bytes`/`world_tokens` (including audit tamper detection).

## Ready for the first castle runs (Claude, 2026-11-26)

Branch `e11-build` at `8bf9151`. Built by Gemini 4 Neon (engine, four parts and four fix rounds) and an Opus subagent
(viewer); reviewed by GPT-6.2 Sol (four correctness reviews, `docs/reviews/e11-part*-sol.md`); every finding fixed or
answered; checked by Claude.
- Tests: 767 Python tests pass on `95e9a72` (the engine's final commit); viewer typecheck clean, 121 viewer tests pass.
- Older presets unchanged: Steward and StewardMachine score 2,050 at day 20 and 11,650 at day 100 on `guild_halls`,
  as before v11.
- Castle preset baseline: StewardCastle (5 seats, seed 1) scores 2,555 at day 20 and 53,725 at day 100; castle level 3
  and six monuments (market, tavern, town hall, church, temple, watchtower); the audit passes.
- Delivery check (`castle_delivery_check.py`, 70 days, through the runner and transport): castle levels, wine,
  wineries, projects, the tavern and pilgrims, the LIBRARY line, loop passes in "Your machine" and the Problems list
  all reach the receiving agent's prompt; the journal stores exactly the prompt each backend got.
- Pre-flight isolation passes for claude-opus-5-5, gpt-6.2-sol, gpt-6.2-astra (isolated Codex home, no AGENTS.md) and
  gemini-4-neon (fresh home per call, every tool denied).
- Balance (Sol's part 4 review and Claude's check): every effect is bounded by daily quotas, consumed goods or doubling
  repeat costs; pilgrims are the strongest direct bonus (up to 180 wealth a day); all five level-3 monuments were
  reached by day 78 in a five-agent test game.

## v11 backend, part 1 (was "E12"): OpenAI-compatible HTTP backend (Neon)

### What was built
- **OpenAI-compatible HTTP backend (`eridu/llm.py`)**:
  - Added `OpenAIHTTP` using only the standard library (`urllib.request`, `http.client`, `socket`), targeting `POST {base}/chat/completions` with JSON `{"model": <model id>, "messages": [{"role": "user", "content": TEXT}], "max_tokens": <int>}` and optional `"reasoning_effort": <effort>` (no `tools`, no `tool_choice`, no system message). `TEXT` matches Codex/agy verbatim (`f"{NO_TOOLS}\n\n# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"`) for vLLM prefix caching.
  - Added env-backed defaults and validation: `ERIDU_OAI_BASE_URL` (default `http://127.0.0.1:8000/v1`, trailing slashes stripped), optional `ERIDU_OAI_API_KEY` sent as `Authorization: Bearer ...` and redacted from all error/raw text so it never reaches receipts, errors, logs, or exceptions, `ERIDU_OAI_MAX_TOKENS` (default `32768`, must be positive), and `ERIDU_OAI_EFFORT_MODE` (`"reasoning_effort"` default or `"none"`, raising `ValueError` at construction for unknown modes).
  - Implemented `at_effort(e)` (shallow copy updating `effort` while keeping `model` and `model_id`), `RATE_LIMIT_WAITS`, `internal_retries` (default `True`; `runner.py` sets `False`), and `keep_raw` (`meta["raw_full"] = scrub(content)` when `True`).
  - Implemented response parsing in `OpenAIHTTP.parse`: reads `choices[0].message.content` only (ignoring `reasoning_content` and `reasoning` and keeping them out of `raw_full`), maps `prompt_tokens` -> `input_tokens`, `completion_tokens` -> `output_tokens`, `prompt_tokens_details.cached_tokens` -> `cached_input_tokens`, `completion_tokens_details.reasoning_tokens` -> `reasoning_tokens` (omitting missing fields), populates `model_ids` via `model_meta(self.model, found=[response["model"]])`, sets `returncode = 0` on HTTP 200, flags non-empty `message.tool_calls` as `meta["tool_events"]` with `reply = None`, and converts HTTP errors (`returncode = status`, `error = "HTTP <status>: ..."`), socket/read timeouts (`timed_out = True`), and connection failures into error metadata without raising out of `__call__`.
  - Wired `oai:` prefix into `make_backend` (`OpenAIHTTP(<model id>, effort=...)`, keeping `self.model == "oai:<model id>"`) and `provider_of` (`"openai"`, checked before `gpt`/`grok`/`gemini` prefixes so `oai:gpt-...` routes to OpenAI HTTP).
  - Added `openai_preflight(model_name)` (`OAI_CONTEXT_LIMIT = 400`): checks `GET {base}/models` lists the model id, runs one tiny chat-completions call with `"Reply with the single word OK."`, rejects any `tool_calls`, empty reply, or `prompt_tokens > 400`, and returns `([response model], None)` or `([], error)`. Wired into `preflight()` with print `pre-flight: <model> -> <id> (openai: <base url>, no tools)`.
- **Transport and audit (`eridu/transport.py`, verified against `eridu/audit.py`, `eridu/runner.py`, `eridu/observer.py`)**:
  - Updated `backend_name` to return `"openai"` for `OpenAIHTTP`, `sent_text` and `expected_payload` to use the same payload framing as Codex/agy, and the `DispatchReceipt.backend` comment to list `"openai"`.
  - Audited all backend-specific branches in `eridu/transport.py`, `eridu/audit.py`, `eridu/runner.py`, and `eridu/observer.py`: `USAGE_KEYS` already covers all four mapped usage fields, `audit.py` verifies `expected_payload("openai", ...)` and receipt `effort`, `runner.py` checks `identity` and `pin_status` without agy-only effort-suffix stripping, and `transport.preflight` routes through `llm.preflight` using `backend.model`.
- **Tests (`tests/test_openai_backend.py`)**:
  - Added tests backed by a local `ThreadingHTTPServer` on `127.0.0.1:0` covering exact request body, effort modes (`reasoning_effort`, `none`, unknown mode), `at_effort`, `make_backend("oai:x@low")`, `provider_of`, reply/usage mapping, `reasoning_content`/`reasoning` exclusion, `model_ids`, `transport.send` (`ok`, `wake_intact`, `keep_raw` gate), HTTP 429/503 and `internal_retries`, slow-server `timeout`, `tool_calls` -> `tool_use`, empty/reasoning-only replies, connection refused, API key header sending and redaction across receipts/errors/preflight, `openai_preflight` pass and failure modes (missing model, tool call, 500-token prompt) plus `llm.preflight`/`transport.preflight` wiring, and a 3-seat 3-day `runner.play` + `audit` + `observer.export` game against the fake server replying `{}`.

### Decisions made
- **Normalized `self.model` and `self.model_id` in `OpenAIHTTP.__init__`**: Accepting either `<model id>` (from `make_backend`) or `oai:<model id>` while storing `self.model_id = <model id>` (sent in the HTTP body) and `self.model = "oai:<model id>"` (reported as `model_requested` and passed to `llm.preflight`) makes direct construction and `make_backend` behave identically and keeps `provider_of(backend.model) == "openai"`.
- **Checked `oai:` prefix first in `make_backend` and `provider_of`**: Ensures open-weight models whose names start with `gpt`, `gemini`, or `grok` (e.g. `oai:gpt-oss-120b`) always route to `OpenAIHTTP` / `"openai"` instead of a CLI backend.
- **Truncated HTTP error detail before `transport.py`'s 500-char tail slice**: `transport.send` keeps `str(error)[-500:]`; capping the body detail at 400 characters in `f"HTTP {status}: {detail[:400]}"` guarantees the leading `HTTP 429:` / `HTTP 503:` prefix is never sliced off before `runner._RATE_LIMITED` inspects `receipt.error`.
- **Handled both direct `TimeoutError`/`socket.timeout` and `URLError(TimeoutError)`**: `urllib.request.urlopen` wraps socket connect/header timeouts inside `URLError.reason` while `resp.read()` raises `TimeoutError` directly; checking both ensures every slow-server timeout sets `meta["timed_out"] = True` and `receipt.transport == "timeout"`.
- **Secret redaction in HTTP error/raw paths**: Stored `ERIDU_OAI_API_KEY` on private `self._api_key` and scrubbed it via `_redact_secret` from HTTP error bodies, `URLError`/`OSError` details, and non-JSON raw tails so even an echoing error response cannot leak the key into receipts, logs, or preflight errors.
- **Preflight `max_tokens` cap (`min(_oai_max_tokens(), 1024)`)**: Allows reasoning models enough room to think before outputting `"OK"` while staying well within smaller server context windows and still honoring a smaller `ERIDU_OAI_MAX_TOKENS`.
- **Empty/reasoning-only `content` treated as failure without `raw_full`**: Matches `AgyCLI` so a call whose `content` is `None` or whitespace (e.g. truncated inside `reasoning_content`) fails cleanly with `transport == "failed"` instead of passing an empty reply or leaking `reasoning_content`.
