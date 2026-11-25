# Neon review of 8722c03 (e10-next)

Gemini 4 Neon (high), read only, 2026-11-24. Brief: NEON_REVIEW_BRIEF.md.

1. **Major** — [machine.py](eridu/machine.py#L585-L588) (via [engine.py](eridu/engine.py#L502-L505))
   - **What is wrong**: `check_types` builds `saved_sigs` and `saved_pols` by looking up every `item["name"]` from `changes[...]["set"]` in the final post-patch `sig_ids` / `pol_ids` dicts. `validate_signal_patch` and `validate_policies_patch` allow two entries in the same `set` list to target the same signal or policy under different names (for example, creating `"a"` then renaming it to `"b"`, or editing `s1` twice with different names). Only the final name survives in `sig_ids`/`pol_ids`, so the earlier name raises an uncaught `KeyError`. `_auto_settings` only catches `InvalidMachine`, so this crashes `resolve_day`.
   - **Example game situation**: An agent sends a patch that edits `s1` twice in `signals.set` with names `"bread_low"` then `"low_bread"` (or creates `"tmp"` and renames it to `"ready"` in the same list). Validation passes, then `check_types` crashes the day with `KeyError`.
   - **Fix**: Derive `saved_sigs` and `saved_pols` from the IDs actually created or updated during `apply_signal_patch` / `apply_policies_patch` (or use `{sig_ids[i["name"]] for i in sig_sets if i["name"] in sig_ids} | {i["target"] for i in sig_sets if i["target"] in signals}`, and the same for policies).

2. **Major** — [machine.py](eridu/machine.py#L494-L503) and [engine.py](eridu/engine.py#L1338-L1340)
   - **What is wrong**: When checking reads of another agent's signal, `_TypeEnv` reads that agent's current `m["signals"]` plus its `pending_patch` only if that agent already took its turn earlier in today's random `today["order"]`. If two agents coordinate a signal kind change (e.g., latch to counter) on the same day—or a reader updates a day ahead—and the reader runs before the signal's owner, `check_types` sees only the old kind and refuses the reader's entire `settings.machine` patch (dropping all other edits in that reply, while any `"sleep"` in the same reply still runs). In a mutual same-day migration, whichever agent lands earlier in random turn order is guaranteed to be refused.
   - **Example game situation**: Agent-2 has latch `need_bread` and agrees with Agent-1 to change it to a counter on day 20. Both send patches on day 20, and random order runs Agent-1 first. Agent-1's `[">", ["sig", "Agent-2", "need_bread"], 0]` is checked against Agent-2's old latch, refusing Agent-1's whole machine patch; Agent-2's patch then activates on day 21 and breaks Agent-1's old policies.
   - **Fix**: Do not let cross-agent type checks depend on random turn order: either treat other agents' signals as `_TBI` (boolean or integer—still catching string-operator mistakes without refusing kind migrations), or defer `check_types` to a second pass in `resolve_day` after all replies' patches are staged.

3. **Major** — [machine.py](eridu/machine.py#L2318-L2336)
   - **What is wrong**: `_got_there_first` scans `d.events` forward and skips `seat`, returning the *first* other agent who delivered to the order/castle or sold to the trader earlier today, rather than the agent who actually took the last remaining need or quota. If another agent delivered a partial amount earlier and `seat` itself filled the rest (manually or via an earlier policy), a later refused policy on `seat` still blames that other agent. (It also misses bare numeric order refs like `"4"` that `engine._order` normalizes to `"o4"`.)
   - **Example game situation**: Order `o4` needs 10 bread. Agent-2 delivers 2 bread, then Agent-3 (or Agent-1 itself) delivers the remaining 8. Agent-1's policy later gets `"o4 needs no more bread"`, and Agent-1's wake wrongly reports `"Agent-2 got there first"`.
   - **Fix**: Iterate `reversed(d.events)` without skipping `seat` in the match check; inspect the most recent matching event for `(kind, where, good)` and return `e["seat"]` only if it is not `None` or `seat` (otherwise `None`). Normalize non-`"o"` order IDs to `f"o{target}"`.

4. **Minor** — [machine.py](eridu/machine.py#L590-L602), [machine.py](eridu/machine.py#L622-L623), and [machine.py](eridu/machine.py#L1963-L1973)
   - **What is wrong**: `infer_type` calls `charge(1)` per node, which adds to the `machine_work` event counter, but `save_patch`'s `charge` enforces no allowance cap (only `graph()` enforces a `remaining` allowance). Worse, the `while grew:` fixpoint loop in `check_types` and the policy filter call `signal_references` across all own signal and policy ASTs repeatedly (up to O(S^2) AST walks for a chain of S computed signals) without calling `charge` at all.
   - **Example game situation**: Late in a 100-day game, an agent with a chain of 40 large computed signals edits the root signal; `while grew:` walks hundreds of full ASTs uncharged and uncapped before type inference starts.
   - **Fix**: Extract each signal's and policy's references once (charging `charge`), propagate `changed` over a reverse adjacency list in O(V + E), and enforce an explicit work ceiling in `save_patch` alongside `graph()`.

5. **Minor** — [machine.py](eridu/machine.py#L622-L624) and [machine.py](eridu/machine.py#L669-L682)
   - **What is wrong**: `_check_step` misses certainly-wrong signal writes: it returns early on 1-arg writes (`pulse`, `clear_signal`), ignores mismatched verb/kind combinations (`add_signal` on a latch/pulse/computed, `set_signal` on a pulse/computed, `pulse` on a latch/counter/computed, `clear_signal` on computed), and ignores writes targeting another agent's signal. Also, when a save changes a signal's kind, `check_types` re-checks existing policies that *read* the signal, not policies that only *write* it.
   - **Example game situation**: An agent saves `["pulse", "bread_duty"]` on a `latch`, or changes `x` from a `latch` to a `counter` while keeping an untouched policy whose action is `["set_signal", "x", true]`. Both saves pass and then fail every day at runtime.
   - **Fix**: In `_check_step`, reject writes to other seats and enforce the exact `write_signal` verb/kind rules (`pulse` only on `pulse`; `add_signal` only on `counter` with `_TI`; `set_signal` only on `latch` with `_TB` or `counter` with `_TI`; `clear_signal` only on non-computed). In `check_types`, also re-check own policies whose `WRITE_OPS` steps target a signal in `changed`.

6. **Minor** — [machine.py](eridu/machine.py#L2303-L2304)
   - **What is wrong**: `_note_problem` formats the step prefix with `if step` instead of `if step is not None`. Because `0` is falsy in Python, step-0 refusals drop `"step 0: "` and can merge with `when`-condition failures (`failed_step=None`) that share the same error text.
   - **Example game situation**: Policy `p1` hits `"daily evaluation budget exceeded"` in `when` on day 10 (`failed_step=None`) and at step 0 on day 11 (`failed_step=0`); both merge without `"step 0:"`, while a step-1 failure shows `"step 1: ..."`.
   - **Fix**: Change `if step` to `if step is not None`.

7. **Minor** — [machine.py](eridu/machine.py#L2339-L2347) (called from [engine.py](eridu/engine.py#L301-L302))
   - **What is wrong**: `note_wake` clears `m["problems"]` and updates `m["woke_day"]` during `open_day`, before the wake is actually delivered. If that seat's wake fails (e.g., timeout) and the day still commits (`failed < 2`), the next day's `open_day` overwrites `m["problems_shown"]` with only the failed day's problems, silently losing everything gathered during the prior sleep.
   - **Example game situation**: Agent-1 sleeps for days 10–19 while a policy fails 9 times. On day 20 its wake times out and day 20 commits. On day 21 Agent-1 sees `"Problems since your last wake (day 20)"` and never sees the 9 failures from days 10–19.
   - **Fix**: In `resolve_day`, for any seat in `failed`, merge `m["problems_shown"]` back into `m["problems"]` and restore the prior `woke_day` (or move the clear/advance into `mark_shown` / post-delivery in `resolve_day`).

8. **Minor** — [engine.py](eridu/engine.py#L121-L122) and [machine.py](eridu/machine.py#L1328)
   - **What is wrong**:
     (a) `new_state` initializes `auto["wake_policy"] = DEFAULT_WAKE_POLICY` whenever `thrift` is on, even when `sleep` is off (`machines_awake`). Engine execution ignores it because `wake_gate` and `wake.render` guard on `sleep`, but snapshots still carry a stale non-null `wake_policy`.
     (b) `["refused", ...]` and `["refused_all", ...]` linearly scan the full history of every refused policy (`O(P * D)`) for 2 evaluation nodes, even though each policy's day list is strictly sorted ascending.
   - **Example game situation**: Under `machines_awake`, exported snapshots show a default `wake_policy` despite sleep being off; on day 100 of a game with 30 frequently-refused policies, repeated `["refused_all", 1]` calls scan up to 3,000 entries per call instead of checking the tail.
   - **Fix**: Guard `engine.py:121` with `if state["switches"].get("thrift") and state["switches"].get("sleep"):`, and use `bisect_left` (or a reverse break) on each sorted `days` list in `machine.py:1328`.

*(Checked with no bugs found: the machines signal-list budget and token-ceiling shrinking never cut signal names and leave older presets unchanged; error wake fires once per breakage, works with sleep, `wake_policy: null`, free check-in, fix-and-rebreak, and replays identically in `audit.py`; `["refused"]`/`["refused_all"]` cannot form same-day loops; `machines_awake` refuses all sleep/wake replies, settings, and policy steps and removes sleep wording cleanly from the manual.)*

Three Major bugs remain (and zero Critical bugs).
