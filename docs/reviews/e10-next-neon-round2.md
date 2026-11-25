# Neon review, round 2 (fixes in 46afb2d, e10-next)

Gemini 4 Neon (high), read only, 2026-11-24.

# Review, round 2: fixes since 8722c03 (`e10-next`)

## Remaining findings

1. **Minor** — [machine.py](eridu/machine.py#L561-L563) and [machine.py](eridu/machine.py#L630-L646)
   - **What is wrong**: `check_types` derives its work allowance as `records * (2 + 2 * seat_node_budget(state))` on the assumption that each signal or policy holds at most one expression capped at `seat_node_budget(state)` and is visited at most twice. Two cases exceed that bound:
     1. `validate_policies_patch` caps `when` and each argument expression of every `do`/`else` step separately at `seat_node_budget(state)`, so a single policy can hold many expressions rather than one.
     2. The `for sid in sorted(signals, key=_sig_num)` loop runs `infer_type` in ID order without skipping signals already checked by `env.computed` (or adding `sid` to `env.active`). Whenever a lower-ID signal in `changed` reads a higher-ID signal in `changed` (or a positive boolean cycle exists), the signal's AST is walked **3 times** (once in `own_reads`, once in `env.computed`, and once in the `for sid` loop) instead of 2.
   - **Example game situation**: Unlikely in a normal 5-agent LLM game (where `seat_node_budget` is 26,000, giving 52,002 nodes per record, and real saves stay well under 6,000 nodes), but a valid save with one policy containing three 20,000-node action expressions—or an acyclic chain of twenty existing 20,000-node computed signals where lower IDs read higher IDs—passes `validate_*_patch` and is then falsely refused by `check_types`.
   - **Fix**: Derive `limit` from the actual expression count (like `graph()` adds `write_steps`), and either record per-signal errors inside `env.computed` (with `sid` added to `env.active` during the top-level check) so each signal is type-checked at most once, or raise the per-signal factor from `2` to `3`.

---

## Round-1 findings check

All eight findings from [e10-next-neon-8722c03.md](docs/reviews/e10-next-neon-8722c03.md) are fixed correctly and completely:

1. **Major (`saved_sigs` / `saved_pols` `KeyError`)**: Fixed in [machine.py](eridu/machine.py#L584-L589). Guards `item["name"] in sig_ids`/`pol_ids` and unions surviving `item["target"]` IDs, covering same-patch creates+renames, double edits, and swaps without crashing.
2. **Major (turn-order-dependent cross-agent type checks)**: Fixed in [machine.py](eridu/machine.py#L485-L545). `_TypeEnv` treats other agents' signals and `["this_seat"]` reads as `_TBI` and drops `_signals_after`, eliminating turn-order refusals during coordinated migrations while still catching string-operator mistakes.
3. **Major (`_got_there_first` blaming earlier or self deliveries)**: Fixed in [machine.py](eridu/machine.py#L2386-L2405). Scans `reversed(d.events)` without skipping `seat`, returns `None` if `seat` (or `None`) was the most recent matching event, and normalizes bare numeric order IDs to `f"o{target}"`.
4. **Minor (uncharged quadratic AST walks and uncapped type check)**: Fixed in [machine.py](eridu/machine.py#L556-L624) and [machine.py](eridu/machine.py#L751-L773). `signal_references` bills per AST node, `changed` propagates via a reverse adjacency list + `deque` BFS in O(V + E), and `check_types` enforces a bounded allowance (with the minor bound-formula note above).
5. **Minor (incomplete write checks and missing writer re-checks)**: Fixed in [machine.py](eridu/machine.py#L656-L673) and [machine.py](eridu/machine.py#L717-L745). `_check_step` matches `write_signal`'s owner-only and verb/kind rules across all four write ops, and `check_types` re-checks untouched policies that write a changed signal.
6. **Minor (`_note_problem` dropping `"step 0: "`)**: Fixed in [machine.py](eridu/machine.py#L2372) (`if step is not None`).
7. **Minor (`note_wake` losing problems on failed wakes)**: Fixed in [machine.py](eridu/machine.py#L2419-L2430) and [engine.py](eridu/engine.py#L1314-L1315). `restore_wake` restores `woke_day` and `problems` before `run_policies` runs on the failed day, guarded on `seat in awake`, and replays identically in [audit.py](eridu/audit.py#L142-L152) and [runner.py](eridu/runner.py#L513-L540).
8. **Minor (stale `wake_policy` under `machines_awake`, linear scan in `refused`/`refused_all`)**: Fixed in [engine.py](eridu/engine.py#L121-L122) and [machine.py](eridu/machine.py#L1395-L1396) (`bisect_left(days, day) - bisect_left(days, start)`).

No Critical or Major bug remains.
