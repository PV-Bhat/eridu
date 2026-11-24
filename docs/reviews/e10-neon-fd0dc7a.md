# Neon review of fd0dc7a (the language is how you play)

Gemini 4 Neon (high), read only, 2026-11-24. Brief: NEON_REVIEW_BRIEF.md. Claude checked every finding against the code; all ten hold, and all ten are fixed in the next commit. A first attempt ended after one turn because the sandbox denied a shell command; the second attempt read the diff from a file.

1. **Major** — [wake.py](eridu/wake.py#L240), [machine.py](eridu/machine.py#L1764-L1776), [run_game.py](tools/run_game.py#L34-L35)
   - **What is wrong:** `PRESETS["machines"]` inherits from `PRESETS["full"]`, where `groups` is `False`, so group messages are switched off ([engine.py](eridu/engine.py#L895-L896)). Yet `_manual_machines` always lists `["group_message", [agents...], text]` as a policy free action, and `validate_action_list` lets a policy save it without checking `switches["groups"]`.
   - **Example:** In a `machines` preset game, Agent-1 saves a policy with `do: [["group_message", ["Agent-2", "Agent-3"], "low bread"], ["build", "bakery"]]`. It saves with no error on day 1, then fails every time it fires with `"group messages are switched off"`, stopping `["build", "bakery"]` from running.
   - **Fix:** Show `["group_message", [agents...], text]` in [wake.py](eridu/wake.py#L240) only when `sw.get("groups")` is true, and reject `group_message` during save in [machine.py](eridu/machine.py#L1764) when `not (switches or {}).get("groups")`.

2. **Major** — [wake.py](eridu/wake.py#L146), [wake.py](eridu/wake.py#L515)
   - **What is wrong:** HOW TO PLAY states `"A message reaches another agent only at its next wake, and only an awake agent can act on it"` (and TALK says `"Messages arrive in the next wake"`). Under `machines`, this is false for tagged messages: `_arrived_messages` ([machine.py](eridu/machine.py#L497-L527)) and `fill` ([machine.py](eridu/machine.py#L2225-L2235)) let a sleeping agent's program read and act on arrived tagged messages on the next day (`due <= day`) without waking. This directly contradicts [wake.py](eridu/wake.py#L221) (`"a sleeping agent's program reads arrived messages directly"`).
   - **Example:** Agent-1 sends a tagged request for 4 bread to Agent-2 on day 1 while Agent-2 sleeps with `"wake_policy": null`. On day 2, Agent-2 stays asleep, yet its policy sees `["has_request", "any", "bread"]` and fills 4 bread that day. An agent trusting line 146 will assume sleeping suppliers cannot act on tagged requests.
   - **Fix:** Reword [wake.py](eridu/wake.py#L146) to distinguish free-text messages (read only at the next wake by an awake agent) from tagged messages (arrive the next day for a sleeping agent's program, never the same day), and qualify [wake.py](eridu/wake.py#L515) the same way when `machines` is on.

3. **Major** — [wake.py](eridu/wake.py#L363), [wake.py](eridu/wake.py#L370)
   - **What is wrong:** Two statements in WAKE POLICY contradict the engine under `machines`:
     - Line 363 says: `so {"signals": ["s1"]} alone turns off message wakes; add "from": "any" to keep them.` Because the default wake policy starts with `"source": "any"` ([automation.py](eridu/automation.py#L40)) while an omitted `"source"` defaults to `"manual"` ([engine.py](eridu/engine.py#L540)), sending `{"signals": ["s1"], "from": "any"}` silently drops all policy-sent message wakes ([automation.py](eridu/automation.py#L484)).
     - Line 370 says: `"wake_policy": null turns off every early wake.` Under `machines`, a program policy's `["wake", effort?]` action still wakes a sleeping agent early ([automation.py](eridu/automation.py#L463-L464)), and the 10-day free check-in still wakes it ([automation.py](eridu/automation.py#L494-L495)).
   - **Example:** Agent-1 follows line 363 and sets `"wake_policy": {"signals": ["s1"], "from": "any"}`; when Agent-2's policy sends it a `tell` or `send` alert, Agent-1 sleeps through it because `"source"` became `"manual"`. Separately, Agent-1 sets `"wake_policy": null` and sleeps until day 15 expecting no early wake, yet its own policy fires `["wake", "medium"]` on day 4 and wakes it on day 5.
   - **Fix:** Change line 363 to `add "from": "any", "source": "any" to keep all message wakes` (or state that `"from": "any"` alone keeps only manual messages), and change line 370 under `machines` to note that `"wake_policy": null` turns off wake-policy wakes while a program's `["wake"]` action and the 10-day check-in can still wake you.

4. **Major** — [automation.py](eridu/automation.py#L640), [wake.py](eridu/wake.py#L325)
   - **What is wrong:** `check_switches` ([automation.py](eridu/automation.py#L50), [automation.py](eridu/automation.py#L73-L75)) allows setting `shared_actions` on non-machine presets, and `apply_reply` ([engine.py](eridu/engine.py#L1029-L1030)) caps manual actions at `shared_actions`. However, the non-machine `A.run_policies` still computes `left = R.ACTIONS_PER_DAY - used.get(seat, 0)` instead of using `shared_actions(state)`, and the non-machine POLICIES manual text still prints `{R.ACTIONS_PER_DAY}`.
   - **Example:** In a non-machine game with `policies=3` and `shared_actions=3`, Agent-1 uses all 3 manual actions (`used=3`). `A.run_policies` computes `4 - 3 = 1` and lets a policy take a 4th action. With `shared_actions=5` and 0 manual actions, policies stop after 4 actions instead of 5.
   - **Fix:** Use `left = max(0, shared_actions(state) - used.get(seat, 0))` in [automation.py](eridu/automation.py#L640) and `sw.get("shared_actions", R.ACTIONS_PER_DAY)` in [wake.py](eridu/wake.py#L325).

5. **Minor** — [wake.py](eridu/wake.py#L142)
   - **What is wrong:** HOW TO PLAY says `"Conditions for the language read the same economy that your wake shows you."` Your wake shows the state at the open ([wake.py](eridu/wake.py#L472)), whereas conditions read the state after manual actions ([wake.py](eridu/wake.py#L189-L190), [engine.py](eridu/engine.py#L1337-L1344)), and cannot read free-text messages or posts shown in the wake.
   - **Example:** Agent-1 sees 10 bread in its wake, gives 6 bread away manually, and expects a policy checking `[">=", ["stock", "bread"], 8]` to match the wake's 10; it sees 4 and does not fire.
   - **Fix:** Reword to `"Conditions read the economy after today's manual actions (stock, coin, buildings, orders, traders, listings, flags, tags and signals)."`

6. **Minor** — [wake.py](eridu/wake.py#L235-L236)
   - **What is wrong:** POLICIES describes `["fill", good, max_qty]` as `"(gives the oldest request for that good that arrived in your inbox, if it asks for at most max_qty)"`. In [machine.py](eridu/machine.py#L2225-L2230), `fill` filters to unfilled arrived requests with `1 <= number <= max_qty` and fills the oldest eligible one, skipping already-filled requests and requests over `max_qty`.
   - **Example:** Agent-1 has an older request for 10 bread and a newer request for 4 bread. `["fill", "bread", 5]` skips the 10-bread request and fills the 4-bread one, rather than failing on the oldest request.
   - **Fix:** Reword to `"(fills the oldest unfilled arrived request for that good asking for 1 to max_qty)"`.

7. **Minor** — [wake.py](eridu/wake.py#L360)
   - **What is wrong:** WAKE POLICY says `{"signals": [up to 4 of your signal ids], ...}`. Under `machines`, [engine.py](eridu/engine.py#L526) and [automation.py](eridu/automation.py#L472) accept both signal IDs (`"s1"`) and signal names (`"low_bread"`).
   - **Example:** Agent-1 creates signal `"low_bread"` and sets `wake_policy` in the same reply, assuming it must guess the engine ID `"s1"` instead of using `"low_bread"`.
   - **Fix:** Under `machines`, write `[up to 4 of your signal IDs or names]`.

8. **Minor** — [wake.py](eridu/wake.py#L514)
   - **What is wrong:** TALK says `"up to 3 messages a wake"`, then adds `"Messages your policies send count toward the same limits."` In [engine.py](eridu/engine.py#L1433) and [engine.py](eridu/engine.py#L1452), the cap is 3 messages a day, including days the agent sleeps.
   - **Example:** Agent-1 sleeps for several days and thinks its policy cannot send messages while asleep because the limit is stated per wake.
   - **Fix:** Under `machines`, say `"up to 3 messages a day"`.

9. **Minor** — [bots.py](eridu/bots.py#L44-L47), [bots.py](eridu/bots.py#L106), [bots.py](eridu/bots.py#L118)
   - **What is wrong:** `Steward` was updated to `A.shared_actions(state)`, but `Builder` (up to 4 actions) and `Auto` (`[:4]`) still hardcode 4 manual actions.
   - **Example:** Running `Builder` with `shared_actions=3` causes its 4th action (`["upgrade", "bakery L1"]`) to be refused every day.
   - **Fix:** Cap `Builder` and `Auto` with `A.shared_actions(state)`.

10. **Minor** — [machine.py](eridu/machine.py#L2432)
    - **What is wrong:** The docstring of `downstream_readers` still says `Seat/rK` instead of `Seat/pK` (the code itself produces `p`-IDs).
    - **Example:** No runtime effect; only misleads a reader of the code.
    - **Fix:** Change `Seat/rK` to `Seat/pK` in the docstring.

**Verified clean:** In the `machines` preset, the action split (`shared_actions` + `policy_actions` + guild hall actions), refusal charging, audit/replay agreement, and old-state defaults (4 shared, 0 policy-only) all work correctly; no runtime code still reads or writes the old rule/wake_rule keys or mischecks `p`-IDs; and the unknown-key checks on `settings` and `settings.machine` do not refuse any valid reply (including top-level `note` and preset-specific keys).

Four Major bugs remain (no Critical bugs).
