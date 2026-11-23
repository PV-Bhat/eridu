I will start by reading [PROPOSAL_BRIEF.md](file:///C:/Users/astro/Desktop/Eridu/PROPOSAL_BRIEF.md) using the file viewing tool.
I will now read the new manual, the relevant engine/wake/automation/traders source files, the manual tests, and the referenced run notes in parallel using `read_file`.
I will read the remaining lines of [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py) and [rules.py](file:///C:/Users/astro/Desktop/Eridu/eridu/rules.py) to check every engine rule against the manual.
Reviewed [PROPOSAL_BRIEF.md](file:///C:/Users/astro/Desktop/Eridu/PROPOSAL_BRIEF.md), [manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py), [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py), [automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py), [traders.py](file:///C:/Users/astro/Desktop/Eridu/eridu/traders.py), [rules.py](file:///C:/Users/astro/Desktop/Eridu/eridu/rules.py), [test_manual.py](file:///C:/Users/astro/Desktop/Eridu/tests/test_manual.py), [sol-thrift-01.md](file:///C:/Users/astro/Desktop/Eridu/docs/run-notes/sol-thrift-01.md), and [hydrogen-thrift-01.md](file:///C:/Users/astro/Desktop/Eridu/docs/run-notes/hydrogen-thrift-01.md). No files were edited and no shell commands were run.

### 1. Answering from the manual alone

1. **(a) Selling 10 flax to `t2` and score effect:** Put `["sell", "t2", "flax", 10]` in `"actions"` while `t2` is OPEN (uses one action; partial fills apply if you have less flax or `t2` has less quota left). Each unit adds `listed price - reference price` to the score; flax's reference price is `1`, so at `3` coin per flax it adds `10 * (3 - 1) = 20` (in general, `10 * (price - 1)`).
2. **(b) Default effort and when to choose high:** If you never set effort, your next normal wake uses **medium** (capped by what your credit balance can pay for), except that an early wake from the default `wake_rule` or a 10-day free check-in uses **low** for that wake only. Choose **high** for complex work: multi-day plans, designing signals and policies, or choices other seats depend on.
3. **(c) Policies while sleeping and setting both in one reply:** Yes to both. Policies can run `{"give": seat, "good": g, "qty": n}` (and `{"fill": "request", ...}`) while you sleep, and you can send `"signals"`, `"policies"`, and `"sleep"` in the same reply so all of them start tomorrow.
4. **(d) JSON placement:** `"policies"` goes inside `"settings"` (`{"settings": {"policies": [...]}}`). `"sleep"` goes at the top level (`{"sleep": {"until": 12}}`).
5. **(e) When `{"until": 12}` wakes you:** On day 12, unless your `wake_rule` wakes you earlier (a listed signal rises, or under the default rule any direct/group message sent after your sleep began) or the free 10-day check-in wakes you first (if you slept more than 10 days before day 12).

---

### 2. False, incomplete, or easily misread statements in the new/changed text

1. **False placement of `"wake_rule": null` (silent bug trap):**
   - *Exact sentence ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L89), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L139)):* `reply "wake_rule": null to sleep through messages.`
   - *Problem:* Every other `"reply ..."` phrase in the manual refers to top-level keys (`"sleep"`, `"effort"`, `"compute"`), but `"wake_rule"` is only read inside `"settings"` ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L424)). Top-level `"wake_rule": null` is silently ignored with no refusal logged, leaving the default wake rule active. Setting `"wake_rule": null` also disables signal wakes, not just message wakes.
   - *Fix:* `set "wake_rule": null inside "settings" to disable your wake rule completely, or set "from": [] to sleep through messages while still waking on signals.`

2. **False claim that signals and policies run "exactly as when you are awake":**
   - *Exact sentence ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L83-L84), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L125-L126)):* `your flags, signals and policies keep running exactly as when you are awake.`
   - *Problem:* Two issues: (i) `inbox` signals and `{"fill": "request", ...}` policies read `shown_yesterday()` ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L366-L377), [automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L608)), and sleeping seats are shown nothing ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L1100-L1101)). After your first sleeping day, `inbox` signals always read `0` and `fill: request` policies can never fire while you sleep. (ii) In [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L125), this text is gated only on `sw.get("policies")`, so it mentions flags and policies even when `flags` is off or `policies` is 1 or 2.
   - *Fix:* Gate each noun on its own switch (`flags`, `signals`, `policies >= 3`), and replace `"exactly as when you are awake"` with `"while you sleep (except inbox signals and fill-request policies, which only read messages shown to you in a wake yesterday)"`.

3. **False mention of "group message" when `groups` is off (including the thrift preset):**
   - *Exact sentence ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L89), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L136-L137)):* `a direct or group message sent after your sleep began wakes you, at low effort for that wake.`
   - *Problem:* `groups` is `False` in the thrift preset and is omitted everywhere else in the manual, so "group message" refers to a mechanic that does not exist in this game.
   - *Fix:* Gate `"or group "` on `sw.get("groups")`.

4. **Incomplete/trap on setting signals + sleep in the same reply (`fresh` edge suppression and independent sleep):**
   - *Exact sentence ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L85), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L127-L128)):* `send them and "sleep" in the same reply, and both start tomorrow.`
   - *Problem:* (i) Whenever `"signals"` changes, `activate()` sets `fresh = True` ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L308-L309), [automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L394)), so no signal can `"rise"` tomorrow — `"level"` policies fire tomorrow, but `"rise"` policies and `wake_rule` signal triggers cannot fire on the first day after a signal change. (ii) `"sleep"` is applied in `_auto_reply` even if `"signals"` or `"policies"` in `_auto_settings` is refused ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L823-L832)), so a typo in a policy still puts the seat to sleep with no policy active.
   - *Fix:* Add: `"A newly set or changed signal cannot 'rise' on its first day (it sets its baseline then), though 'level' policies can fire on day one. If your signals or policies are refused, 'sleep' in the same reply still takes effect."`

5. **Easily misread trader quota (`"buys 15 today"` looks like a daily refill):**
   - *Exact sentence ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L33), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L258-L259)):* `A visit buys only the goods it lists, at the coin price it lists, up to the amount it shows ("buys 15 today": all seats share it, in turn order).`
   - *Problem:* In `waves` mode, `available()` returns `quota - sold` for the **entire 3-day visit** ([traders.py](file:///C:/Users/astro/Desktop/Eridu/eridu/traders.py#L76-L85)). Calling it `"buys 15 today"` without stating that the quota does not reset each day misleads agents into expecting 15 per day (45 total).
   - *Fix:* Clarify for waves mode: `("buys 15 today" is what remains of the visit's total 3-day quota—it does not reset each day—and all seats share it, in turn order).`

6. **False trader IDs and missing premium-price note in `traders="flat"` mode:**
   - *Exact sentences ([wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L259-L264), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L273)):* `Sell with ["sell", "t2", "flax", 10]`, `for coin (t1, t2, ...)`, and the REPLY example `["sell", "t2", "flax", 10]`.
   - *Problem:* In `flat` mode, the only visit ID is `"t0"` ([traders.py](file:///C:/Users/astro/Desktop/Eridu/eridu/traders.py#L63)). Also, `flat` mode uses two-tier pricing (`price + 1` for the first `premium` units, then `price`, [traders.py](file:///C:/Users/astro/Desktop/Eridu/eridu/traders.py#L70-L73)), whereas the text says `"at the coin price it lists"` (singular) and `"from its first to its last day"` (which can be misread as day 1..last day rather than `open..close`).
   - *Fix:* Use `"t0"` in the example and ACTIONS line when `mode == "flat"`, note `"on its open days (shown in your wake)"`, and mention that in `flat` mode the first units listed at the higher price sell first.

7. **False `"policies"` field listed in REPLY when `policies` is 1 or 2:**
   - *Exact sentence ([wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L276-L277), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L302)):* `if sw.get("policies"): inside += ["signals", "policies"]`
   - *Problem:* `validate_policies` refuses `"policies"` unless `policies >= 3` ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L239-L240)).
   - *Fix:* Append `"signals"` when `sw.get("policies")`, and append `"policies"` only when `sw.get("policies", 0) >= 3`.

8. **Overstated caption under the REPLY example:**
   - *Exact sentence ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L102), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L299-L300)):* `This reply works today, sets a policy and sleeps from tomorrow: the policy runs every day while it sleeps.`
   - *Problem:* The policy only *fires* on days its signal (`cloth > 20`) is true (and only while the seat stays asleep—if `Agent-3` answers the example's message tomorrow, the default `wake_rule` wakes the seat).
   - *Fix:* `In this example, the actions run today, and the settings and sleep start tomorrow; the policy is evaluated every day while asleep and fires whenever its signal is true.`

9. **Incomplete `wake_rule` spec (missing cap, omitted-field defaults, sleep termination, and exact message-day boundary):**
   - *Exact sentences ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L86-L89), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L132-L141)):* `Free setting "wake_rule": {"signals": [your signal ids], "from": [seats], "source": "manual"|"any"} wakes you early when a listed signal rises or a listed seat messages you after your sleep began` ... `After 10 days asleep in a row you get one free low-effort wake (no credits).`
   - *Problem:* (i) `"signals"` allows at most **4** IDs ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L437)). (ii) Omitted fields default to `"signals": []`, `"from": []` (not `"any"`), `"source": "manual"` (not `"any"`), `"effort": "low"` ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L434-L455)), and `"wake_rule"` takes effect from tomorrow. (iii) Waking for *any* reason (scheduled, rule, or 10-day check-in) clears sleep permanently ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L446)); you stay awake unless you send `"sleep"` again. (iv) `"after your sleep began"` means messages sent **on or after your first sleeping day** (`m["day"] >= sleep["since"]`, [automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L433))—a message sent on the day you replied `"sleep"` does not wake you tomorrow.
   - *Fix:* State the 4-signal cap, the omitted-field defaults (including `"effort"` in the template when thrift is on), that `"on or after your first day of sleep"` is the cutoff, and that any wake ends your sleep until you send `"sleep"` again.

10. **Incomplete partial-fill sentence and effort-persistence sentence:**
    - *Exact sentences ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L46), [manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L93-L94), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L476)):* `Partial fills: take, deliver and sell fill what is available.` / `Your effort starts at medium and stays at the level you choose until you change it` / `next effort ... (it stays until you change it)`.
    - *Problem:* (i) If 0 is available (or you have 0 stock), `take`, `deliver`, and `sell` are refused and still spend an action ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L601), [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L625), [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L646)); `give` does not partial-fill. (ii) Rule wakes and free check-ins override effort for that single wake without changing your standing effort. (iii) Minor: a failed wake's credit refund to your bank is capped by `BALANCE_CAP` (8) ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L1042)), though the score charge is always refunded.
    - *Fix:* Add `"(if 0 is available, the action is refused; give does not partial-fill)"` and `"(except that a wake-rule wake or free check-in uses its own effort for that wake only)"`.

11. **Budget risk from the new Traders wake hint in `flat` mode:**
    - *Code ([wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L20), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L553)):* `BUDGET["traders"] = 700`, `MARK = 60` (640 usable bytes). Adding the 93-byte hint leaves 536 bytes after the `## Traders\n` header. In `flat` mode, a single `t0` line covering 8 goods with premium tiers at larger `N` can exceed 536 bytes, causing `_Section.add()` to drop `t0` completely (`(1 more left out)`).
    - *Fix:* Shorten the hint or raise `BUDGET["traders"]` (rebalancing `BUDGET` to keep `sum == WAKE_BYTES`), and test `flat` mode with all 8 goods having premiums.

---

### 3. Does the new text steer agents beyond what the owner asked for?

Yes. The `OBJECTIVE` price clause (`"minus 1 for every credit of thinking any seat spends (see COMPUTE)"`) is neutral, **but four passages in `THE PRICE OF THOUGHT`, `COMPUTE`, and `SLEEP` actively steer agents toward specific strategies** (especially toward sleeping+policies and away from low effort), which contaminates a study measuring what strategies models choose:

1. **Strong steering (explicitly prescribes the research-hypothesis strategy and discourages low effort):**
   - *Quote ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L97)):* `"Value comes first. Save credits mainly by sleeping while policies and signals do routine work, not by thinking too little about hard choices."`
   - *Why it steers:* `"Value comes first"` nudges spending above what the score formula alone specifies (especially if `compute_price > 1`). `"Save credits mainly by sleeping..."` literally hands agents the exact strategy the experiment is testing whether they discover on their own, and tells them not to use low effort.
   - *Neutral wording:* `"THE PRICE OF THOUGHT: every credit spent on a wake lowers the shared score by 1 (a failed wake costs nothing). Sleeping days spend no credits; waking days spend the effort cost."` (Or stop after `"(a failed wake costs nothing)."`.)

2. **Moderate steering (narrows when low effort should be used and nudges toward designing policies):**
   - *Quote ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L91-L93)):* `"Higher effort reasons longer and more carefully, and is better for complex work: a plan for many days, designing signals and policies, a choice other seats depend on. Medium is the default and suits most wakes. Low suits a short wake where little has changed."`
   - *Why it steers:* The owner asked to clarify that higher effort is better for complex tasks and medium is the default for most tasks—not to restrict low effort to `"a short wake where little has changed"` or specifically prompt `"designing signals and policies"`.
   - *Neutral wording:* `"Higher effort reasons longer and more carefully, which helps on complex tasks. Medium is the default for most tasks; low uses less reasoning."`

3. **Mild steering (frames policies + sleep + wake rule as the intended workflow):**
   - *Quote ([manual-thrift-2026-11-23.txt](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/manual-thrift-2026-11-23.txt#L85)):* `"So you can set signals and policies that do your routine work and then sleep: send them and \"sleep\" in the same reply, and both start tomorrow. Your wake rule wakes you when something needs thought."`
   - *Why it steers:* `"do your routine work and then sleep"` and `"when something needs thought"` prescribe a playstyle instead of just stating the rule.
   - *Neutral wording:* `"You can send signals, policies, a wake rule, and \"sleep\" in the same reply; all of them take effect tomorrow."`

---

### 4. Important engine rules still missing from the manual

1. **Extractors run before processors on the same day, and input-starved processors still pay upkeep** ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L868-L885)): Raw goods extracted today can be processed today (with partial processing up to available input), and any building with at least 1 worker owes full upkeep even if a processor has 0 input and makes nothing.
2. **You cannot leave a building unstaffed via `"priority"`** ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L330), [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L970)): Omitted production buildings are automatically kept at the end of your priority list (and new builds are appended there), so spare workers still staff them and charge upkeep.
3. **`"listing"` signals require subscribing to that seat** ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L163-L165), [automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L351-L352)): Naming a seat you are not subscribed to refuses the entire `"signals"` setting; unsubscribing later makes the signal read `0`.
4. **Allowed signal operators and ID format are never stated** ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L20-L24)): Operators are `<`, `<=`, `>`, `>=`, `==` (`!=` is refused). Signal/policy IDs must be 1–24 ASCII letters, digits, `-`, or `_` (no spaces).
5. **Exact semantics of `"inbox"`, `"coin"`, and `"stock"`/`"settlement"` signals** ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L344-L363)): `"inbox"` compares `n` against the **count** of matching tagged messages shown yesterday (not the tag's `number` field); `"coin"` evaluates `coin - debt` (net coin); `"stock"` and `"settlement"` exclude goods held in orders (escrow).
6. **Composite (`all`/`any`) signals cannot be adopted** ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L233-L234)).
7. **Policy quirks** ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L265), [automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L580-L631)): Policies run in listed order; `give` does not partial-fill (refused if stock < qty, spending an action); `send` policies use an action slot, share your 3-message daily cap, and deduplicate `(recipient, tag, good)` per day.
8. **Within-turn execution order and what takes effect today vs. tomorrow** ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L823-L848)): Settings (`priority`, `list`, `subscribe`, `note`) apply *before* your actions today (so seats acting after you today can already `take` from a new listing), whereas `signals`, `policies`, `flags`, `wake_rule`, `compute_plan`, `sleep`, `effort`, and `compute` transfers take effect tomorrow.
9. **House consumption order and new/upgraded house timing** ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L113), [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L892-L906)): Houses eat highest built level first (then lowest ID); a new house finishes at close at active L0 (0 workers/tax on its first day after building, first eats that evening); an upgrading house eats at its old level today and finishes at close.
10. **Message expiry and wake caps** ([rules.py](file:///C:/Users/astro/Desktop/Eridu/eridu/rules.py#L65), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L23), [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L1008-L1012)): At most 8 direct messages (and 4 broadcasts) are shown per wake; deferred direct messages expire after 3 of the recipient's wakes.
11. **Compute transfer caps** ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L519), [automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L499-L504)): Manual `"compute": {"give": ...}` takes at most 4 recipients; only fresh daily grants (not banked/bonus credits) can be transferred; transfers exceeding a receiver's 8-credit bank cap are returned to the sender.
12. **Order board size and replacement** ([rules.py](file:///C:/Users/astro/Desktop/Eridu/eridu/rules.py#L84-L85), [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L985-L988)): There are `ceil(N / 3)` open orders at once; settled/expired orders are replaced at close (ready for delivery tomorrow), and incomplete orders expire on the last day regardless of deadline.

---

### 5. Verdict

**Agree with changes.** The clarity pass solves the three real failures from the run notes (trader `sell` vs. `deliver`, effort default/persistence, and policies + sleep), but must not ship before fixing the following:

1. **Remove steering** from `THE PRICE OF THOUGHT` (cut `"Value comes first. Save credits mainly by sleeping while policies and signals do routine work, not by thinking too little about hard choices."`), soften `COMPUTE` (drop `"designing signals and policies"` and the `"Low suits a short wake where little has changed"` restriction), and make the `SLEEP` workflow sentence purely factual.
2. **Fix `"wake_rule": null` placement** (`"settings"` vs. top-level `"reply"`), and clarify that `null` disables signal wakes too (use `"from": []` to keep signal wakes).
3. **Fix the false `"exactly as when you are awake"` claim** in `SLEEP`: note that `inbox` signals and `fill: request` policies only read messages shown in a wake yesterday, and gate `"flags"`, `"signals"`, and `"policies"` on their own switches in [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L125).
4. **Gate `"or group "` on `sw.get("groups")`** in the thrift `wake_rule` sentence ([wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L137)).
5. **Fix `flat` mode trader text** (`"t0"` instead of `"t2"` / `t1, t2, ...`, plus premium-tier pricing and `BUDGET["traders"]` headroom), and clarify that `"buys 15 today"` in `waves` mode is the remaining **visit total**, not a daily refill.
6. **Document the sleep/signal gotchas:** new/edited signals cannot `"rise"` on their first day (`fresh`), `"sleep"` still activates if `"signals"`/`"policies"` are refused, any wake ends sleep until `"sleep"` is sent again, and `wake_rule` defaults/caps (`<= 4` signals, omitted `from` is `[]`, omitted `source` is `"manual"`).
7. **Fix `"policies"` in `_manual_reply`** so it is only listed in `"settings"` when `policies >= 3`, and tighten the REPLY caption (`"evaluated every day while asleep and fires whenever its signal is true"`).
8. **Add the highest-impact missing engine rules** (at minimum: `listing` signals require subscribing; allowed `op` values; extractors feed processors on the same day and staffed idle processors pay upkeep; `"priority"` cannot unstaff buildings; `"inbox"` counts messages rather than reading tag `number`).
