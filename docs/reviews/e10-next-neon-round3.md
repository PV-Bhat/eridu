# Neon review, round 3 (052b083, e10-next)

Gemini 4 Neon (high), read only, 2026-11-24. Both Minors fixed in the next commit.

1. **Minor** — [machine.py](eridu/machine.py#L2387-L2394)
   - **What is wrong**: Three patterns in `_REASON_TEXTS` (` needs no more `, ` buys no more `, and ` has no listing for `) are unanchored substring matches. Any engine refusal that echoes an unvalidated dynamic string argument (such as an unknown order, trader, agent, building, or signal reference) can be misclassified as `"taken"` or `"listing"` instead of `"other"`.
   - **Example game situation**: Unlikely in a normal 5-agent game, since real IDs and seat names do not contain spaces, but a buggy policy that passes a descriptive string to `deliver` or `sell` (e.g., `"order needs no more bread"`) raises `no open order 'order needs no more bread'` and gets counted under `"taken"` instead of `"other"`.
   - **Fix**: Anchor those patterns to the exact engine refusal shapes (`r"^(?:o\d+|castle level 1) needs no more \S+$|..."`, `r"^t\d+ buys no more \S+ today$"`, and `r"^\S+ has no listing for \S+$"`).

2. **Minor** — [wake.py](eridu/wake.py#L251-L254)
   - **What is wrong**: Example 7's new sentence in `_manual_machines` unconditionally mentions `"the castle's need"` and `"the trader's quota"` even when `guild_halls` is off or `traders` is `"off"`, whereas the rest of `_manual_machines` gates castle and trader references on those switches.
   - **Example game situation**: Does not affect the standard 5-agent, 100-day E10 setup (where both switches are on), but a test or variant game with `machines=True`, `guild_halls=False`, or `traders="off"` tells agents about mechanics that are switched off.
   - **Fix**: Build that phrase from the active switches (`halls_on` and `sw.get("traders", "off") != "off"`), matching lines 243–248.

---

### Verification of the reviewed items
- **Refusal classification**: Every refusal string across all 23 policy verbs in [engine.py](eridu/engine.py#L674-L861), [engine.py](eridu/engine.py#L1389-L1486), and [machine.py](eridu/machine.py#L2479-L2893) maps to its intended `REFUSAL_REASONS` category, and none of the matched strings can exceed the 200-character truncation cap.
- **Save-time check & types**: [machine.py](eridu/machine.py#L373-L380) rejects non-literal or unknown reasons and `days < 1` literals at save time, and `_OP_TYPES` ([machine.py](eridu/machine.py#L420)) handles both arities cleanly.
- **Bounded history & no same-day loop**: `_note_problem` ([machine.py](eridu/machine.py#L2402-L2409)) records at most one entry per `(pid, day)`, partitioning `m["refused"][pid]` across the six categories (at most 100 ints total per policy in a 100-day game), and `bisect_left(days, day) - bisect_left(days, day - n)` ([machine.py](eridu/machine.py#L1409-L1411)) excludes today even if an earlier policy failed earlier in `run_policies`.
- **Type-check allowance bound**: [machine.py](eridu/machine.py#L588-L591) matches every `_step_exprs` / `_check_step` walk and strictly dominates worst-case billing (including BFS edge charges and repeated computed-signal walks), resolving the round-2 Minor.
- **Broken signal write refusal & audit determinism**: [machine.py](eridu/machine.py#L2504-L2505) replaces the non-deterministic `repr(MISSING)` (`<object object at 0x...>`) with a fixed string classified as `"broken"`; no other `evaluate` call site can leak `MISSING`, `refused_by_reason` sums are order-independent, and `NO_SLEEP_EDITS["compute"]` still matches cleanly with the added effort guidance sentence in [wake.py](eridu/wake.py#L518).

No Critical or Major bug remains.
