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
