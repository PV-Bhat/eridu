# E11 part 3 (library): Sol's correctness review

GPT-6.2 Sol (high), read only, on a frozen copy of `ac52d0a`, 2026-11-25.

1. **Major — Valid updates can break both imports.** Agent-1 changes a published counter to a latch and changes its published policy from `add_signal` to `set_signal true` in one save. The author’s save passes. The next morning, Agent-2’s signal is checked against the old policy, then its policy is checked against the old signal. Both become BROKEN. Two simultaneous updates that close a cross-agent loop also give the first seat a fixed advantage. Stage the morning’s changes together, check the resulting programs, and use a fair, deterministic rule for genuine conflicts. [eridu/machine.py:2782](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:2782) · [eridu/machine.py:2888](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:2888)

2. **Major — The save check loses known types for bare author reads.** Agent-1 publishes `copy = ["sig","count"]`, where `count` is a counter. Agent-2 imports `copy` and uses it as a policy condition. The save passes, then the condition fails at runtime because it gets an integer. The same condition is refused in Agent-1’s own program. Infer bare reads from the author’s committed definitions and keep `["me"]` reads in the importer’s type context. [eridu/machine.py:599](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:599)

3. **Major — An unchanged import can become unusable and still show as active.** Agent-1 publishes a policy whose condition is `["sig","ready"]`, then deletes its `ready` latch. Agent-2’s import starts failing every day but keeps its active version tag and emits no `library_broken` event. I also confirmed that a policy can be imported successfully when its required write target is already a BROKEN signal, even though runtime refuses the write. Recheck affected imports when required dependencies change, reject broken write targets at save time, and mark invalid imports BROKEN with a Problems line. [eridu/machine.py:1067](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:1067) · [eridu/machine.py:2915](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:2915)

4. **Major — A broken signal can still trigger a policy.** Agent-2 imports a latch with `initial: true` on the same day Agent-1 unpublishes it. The next morning, the wake shows BROKEN, yet both `["prev","ready"]` and `["sig_exists","ready"]` return true and fire policies. Treat a broken import as absent for signal reads, and skip first-day initialization when it breaks before its first run. [eridu/machine.py:2506](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:2506) · [eridu/machine.py:2543](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:2543)

5. **Minor — The event stream can report an import that never ran.** Agent-2 saves two definitions for the same local policy ID in one patch, first an import and then an own policy. The export records `library_imported`, although only the own policy becomes active. Removing an existing import also produces no lineage event. Exported snapshots show the correct state. Emit lineage events from the final changes to each local ID, including detachments. [eridu/machine.py:2959](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:2959) · [eridu/machine.py:3356](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:3356)

6. **Minor — Castle-off games accept new syntax.** The `guild_halls` preset accepts and runs `["sig_exists",["me"],"x"]`. Part 2 refused that form, and the castle-off manual still omits it. Gate the new form with the same switch as the manual. Publishing and importing themselves are refused before level 2 and with `castle` off. [eridu/machine.py:429](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:429) · [eridu/wake.py:294](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:294)

7. **Minor — The manual overstates what lookup and signal writes do.** A published counter initialized to 2 can show `9; prev=9` in `read`, with no way to see that a fresh import starts at 2. The write rule also needs a qualifier. An author’s explicit `Agent-1/ready` write is refused on import even if the importer has its own `ready`. Show initial values in published signal lookups and say to use bare names for portable writes. [eridu/wake.py:301](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:301) · [eridu/wake.py:955](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:955)

**Verification.** The importer’s goods, actions, reserves, budget and signal-write ownership checks passed. A cross-agent loop introduced by an initial import was refused. A 10-day in-memory game starting at castle level 2 passed audit and export through publish, import, update, break and unpublish, with identical states and engine events under two Python hash seeds. The pinned tokenizer was unavailable, so that run used a substitute token count. No files were changed.

**Missing tests**

- A paired signal-kind and policy update, plus simultaneous cross-seat updates that create a loop.
- A known author signal type flowing through an import into a local policy, a deleted author dependency, and an already-broken write target.
- Same-day import and unpublish, asserting `prev`, `sig_exists`, policy firings and the Problems line.
- Import overwrite and detachment in exported events, plus a full lifecycle runner audit and export with the pinned tokenizer.
- Castle-off syntax compatibility and lookup of a published signal’s initial value after its value changes.

Yes, Major problems remain.

## Claude's verdicts

All seven findings are accepted for fixing, with the missing tests. Finding 6: gate the new two-argument `sig_exists` form on the same switch as the manual that describes it.
