# E11 part 1 (program steps): Sol's correctness review, salvaged

GPT-6.2 Sol (high), read only, on a frozen copy of `fd7d9e0`, 2026-11-25. Both runs ended early: OpenAI's filter flagged
the session as a possible cybersecurity risk (most likely its scripts that built very deeply nested programs). The
findings below come from Sol's probe output in its logs; Claude checked each one.

1. **Critical: a deeply nested program crashes the game.** Programs nested about 491 to 493 levels pass the save check
   and the reply decoder, then `engine.open_day` copies the state with the recursive `_copy_state_tree` and raises
   `RecursionError`, so the whole game stops. Deeper programs are refused at decode or save. Fix: make every
   state-tree walk on agent-controlled data iterative (at least `_copy_state_tree`), and refuse at save any program
   whose nesting exceeds what every later stage (decode, scrub, copy, export, audit, viewer) handles, with a reason.
2. **Major: a signal write after a `return` still takes effect.** Top-level signal writes are staged in the settle,
   before any step runs, so `[["return"], ["set_signal", "x", true]]` writes `x`. Fix: refuse at save a top-level
   signal write that comes after a top-level `return`, and say in the manual that a policy's signal writes take effect
   in the settle, before its steps run, so no step (including `return`) can stop them.
3. **Rejected:** "`try` does not contain an unknown-agent refusal." Claude's check: with one valid recipient, the `try`
   contains the refusal and the loop finishes both passes (outcome `partial`). Sol's probe had two invalid recipients.
4. **Confirmed correct:** a variable set only in the branch that does not run is refused at save
   (`var 'x' is read before it is set`); a `while` with only free steps ends at the evaluation budget (16,246 passes,
   `ended: budget`).
