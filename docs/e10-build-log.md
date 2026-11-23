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
