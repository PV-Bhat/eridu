Adversarial review of [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md) (draft 1) against [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md), [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md) (B7, B8, C2, E1–E4), and [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md).

Draft 1 is close to a clean prototype spec, but it currently contains **non-deterministic tie-breaks, `O(N)` prompt blowups at `N = 50`, an extra-actions exploit, a covert channel, an extra-compute loophole, several direct contradictions with the agreed design docs, and missing arithmetic/validation rules** that block implementation and testing.

---

### 1. Allowance Shared Between Manual Actions and Policies (and Messages)

* **Exploit — Extra actions via `fill: request` (violates B7 & Principle 3):**
  [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L55) defines `{"fill": "request", "good": g, "max": n}` as looping *"for each `request` message shown to this seat yesterday for good `g` (oldest first)"*. A wake shows up to **8 direct messages** ([economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L302)). If one policy firing executes up to 8 `give` transfers for 1 unit of allowance, then:
  * 1 policy firing = **8 transfers for 1 action**;
  * 4 `fill: request` policies (e.g., 4 raw goods or coin at 1 unit each) = **32 transfers for 4 actions** (total outflow = 32 reference value, below the 40 cap!).
  * That directly violates *"Automation buys reliability, never extra actions"* and B7.3 (*"fulfilling an exact request"*, singular).
  * **Fix:** Either fill **at most 1 matching request per firing** (oldest eligible) or charge **1 unit of allowance per executed transfer** and stop when allowance hits 0.
* **Contradiction — Failed policy `send` vs. message caps:**
  [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L51-L52) requires policy messages to share both the 4-action allowance and the 3/day message cap, and says *"A failed attempt counts against both caps."* [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L64-L69) only charges the action allowance on refusal; it does not state whether a refused policy `send` (e.g., recipient pending-inbox full at 24) also consumes from the 2/day policy-message cap, the 3/day total message cap, and the `(recipient, tag, good)` daily dedup slot. (Also align whether a full-inbox refused *manual* message consumes 1 of the 3 daily messages.)
* **Vague — Behavior when `allowance_left == 0`:**
  If a seat already spent all 4 manual actions in phase 3 and a policy matches in phase 4, specify whether it is refused and logged (`policy_fired` with `reason = no_allowance`, `allowance_left = 0`) without going negative, matching manual actions after the 4th ([economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L172)).

---

### 2. `fill: request`, `deliver: nearest`, and the 40-Value Outflow Cap

* **Vague — Partial vs. atomic behavior on the 40-value cap:**
  Suppose a seat has 20 bread (ref price 3) and two `request` messages for 10 bread each (`max: 10`). Total value is `10 × 3 + 10 × 3 = 60 > 40`. [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L63) says *"A firing that would pass this cap is refused,"* which is unambiguous for all-or-nothing `give`, but undefined for multi-request `fill: request` (refuse both = 0, fill first = 30 and refuse second, or clamp second to `floor(10/3) = 3` bread = 39?) and for partial-fill `deliver` (if `min(qty, stock, still_needed)` exceeds remaining cap, refuse whole or clamp?).
* **Vague — Does `deliver: nearest` count against the 40-value outflow cap?**
  Line 63 says *"give away at most 40 reference value"*, whereas [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L96) says *"gross outflow"*. `deliver` removes goods from free stock into escrow (consumed on settlement). State explicitly whether `deliver` counts toward the 40-value cap (recommended: yes, by filled reference value).
* **Non-deterministic — `deliver: nearest` has no tie-breaker:**
  [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L56) picks *"the open order with the nearest deadline that still needs `g`"*. At day 0 close, `ceil(N / 3)` orders open simultaneously with the **exact same deadline** (7 identical-deadline orders at `N = 20`, 17 at `N = 50`; [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L206-L214)). Add the tie-breaker from [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L298): **lowest order ID**.
* **Edge cases missing on `fill: request` and `give`:**
  * A seat may direct-message itself ([economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L192)) but cannot `give` to itself ([economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L171)). If a seat sends itself a `request` tag, `fill: request` must skip or refuse self-requests explicitly.
  * Tags allow `number = 0` ([mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L75)), while a 0-quantity fill is a refusal ([economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L166)). Specify whether `number = 0` requests or `stock = 0` skip vs. refuse the firing.
  * State explicitly whether `coin` is allowed in `give` and `fill: request` (ref price 1; cannot use debt; received coin immediately repays recipient debt per [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L86-L89)), and disallowed in `deliver`, `shortage`, and `order`.
  * Validate policy action quantities (`qty`, `max` in `1..1,000,000`; `send.number` in `0..1,000,000`).

---

### 3. `inbox` Signals, Edge Triggers, and Sleep

* **Contradiction — `inbox` signal definition (3 conflicting rules + 2-day lag / sleep breakage):**
  * [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L29): *"tagged direct messages shown to this seat **in its last wake**"* (stays stale forever while asleep, so a `level` policy re-fires every sleeping day on an old message!).
  * [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L39) & [L55](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L55): *"**yesterday's** shown-message tags"* / *"shown to this seat **yesterday**"* (0 while asleep, AND introduces a 2-day delay: a message sent on day `d-1` is not shown until day `d`'s wake—*after* day `d`'s signal pass—so it isn't counted until day `d+1`, and can **never** wake a sleeping seat via `inbox`!).
  * [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L41-L42): *"over delivered or newly arrived messages: `inbox_count(tag, good, sender?)` for the last day. Counters never count deferred queues or broadcasts that were not shown."*
  * **Also vague:** Line 29 never states that `inbox` evaluates the **count** of matching messages (vs. sum of `number`), whether policy-sent tagged messages are counted, or what `from: []` vs. omitted `from` means.
  * **Fix:** Define `inbox` strictly as the **count** of matching tagged direct messages (manual + policy) **shown in day `d-1`'s wake** (0 if the seat slept on `d-1` or failed to wake; explicitly document the 1-wake lag and that waking on incoming messages uses `wake_rule.from`, not `inbox` signals—this prevents any covert channel over unshown/deferred messages, satisfying [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L42) & [L105](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L105)). Align `fill: request` to the exact same `d-1` shown-message set.
* **Vague / Exploitable — Edge triggers (`rise`) on day 1, on signal edits, and on flags:**
  * On day 1, or on the first day a newly added/edited signal takes effect, there is no `d-1` value. Specify whether a new/modified signal starts with `rose = false` on its first day (recommended: yes, and unchanged signal definitions kept in a `settings.signals` replacement preserve their `d-1` boolean so adding signal #2 does not cause spurious rises on signal #1).
  * **Contradiction on flags:** [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L65) requires *"Each change raises the flag's version. A policy fires at most once on each version."* [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L49) allows `level` policies on `flag` signals with no per-version cap, letting one raised flag fire a policy every day.
* **Vague — Sleep state persistence after an early wake or `awake_failed`:**
  If a seat sets `"sleep": {"until": 10}` and its `wake_rule` wakes it early on day 6 (and on day 6 it omits `"sleep"`, submits unparseable JSON, or suffers `awake_failed`), draft 1 never says whether sleep is **cleared upon waking** or resumes on day 7. Must specify: **any wake clears `sleep`** (the seat stays awake unless its reply sets `"sleep"` again). Also specify validation for `until <= today` (refuse), `until > horizon` (accept/clamp), and `until: "rule"` with empty `wake_rule` (allowed or refused).
* **Vague — Exact `wake_rule.from` message window and refused/deferred messages:**
  * Specify that `"arrived since the seat's last wake"` means accepted direct messages sent on day `t` with `last_wake_day <= t <= d - 1` (since messages sent during `last_wake_day`'s explicit actions were not shown in `last_wake_day`'s wake), excluding broadcasts and excluding messages refused due to the 24-message pending-inbox cap.
  * Note that if a triggering message from `B` sits behind 8 older deferred messages, `wake_gate` fires `rule:message:B` even though `B`'s message is not shown in that wake—state explicitly that `wake_gate` proves only the wake reason, not delivery of `B`'s message ([policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L105)).
* **Non-deterministic — `wake_gate` single `cause` string with multiple simultaneous triggers:**
  [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L123) records one `cause` (`scheduled`, `rule:signal:<id>`, `rule:message:<seat>`), with no tie-break order when scheduled wake, multiple rising signals, and multiple senders all fire on the same day. Either record a deterministic ordered list of all causes or specify priority: `scheduled` → `rule:signal:<id>` (in `wake_rule.signals` order) → `rule:message:<seat>` (in `wake_rule.from` order).
* **Unbounded at `N = 50` — `wake_rule.from` has no length cap:**
  [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L91) allows an arbitrary list of seats in `wake_rule.from` (up to 49 seats or unlimited duplicates at `N = 50`), blowing up the owner's wake prompt. Cap `wake_rule.from` (e.g., **at most 4 unique seats**, matching `inbox` and `subscribe`), cap `wake_rule.signals` to unique IDs in the seat's signal list (at most 8), and disallow `"all"`.

---

### 4. The Wake Gate and C2 (Stop Rules, Retries, and Phase Table)

* **Vague — Failure streak behavior across `sleeping` days:**
  Under [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L129-L130), a seat's failure on try 1 of an aborted day still counts once toward its streak even if try 2 succeeds—and on try 2 that seat can set `"sleep": {"until": d+2}`. [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L78) says a sleeping day *"never adds to a streak"*, which is ambiguous between **resetting** the consecutive-day failure streak to 0 (like `awake_ok`, since the seat did not fail on day `d+1`) vs. **pausing/carrying** the streak across sleep. Specify explicitly (recommended: `sleeping` resets the consecutive-day failure streak to 0, or pauses it—pick one and test it).
* **Contradiction / Missing rule — Refunds on `awake_failed` (transport failure):**
  [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L93) and [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L100) mandate: *"A transport failure refunds what was spent, with no bonus."* [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L100-L116) omits transport-failure refunds completely (both in rules and in `compute_changed`).
* **Confirm 1-awake-seat failure edge case & all-sleeping day phases:**
  Under C2 (*"2 or more seats fail, at every N. One failed seat commits"*), if 19 seats sleep and the sole awake seat fails, the day commits with 0 replies—confirm this is intended. Also confirm that on a 0-wake day, every non-adapter phase (Open, Signal pass, Wake gate, Compute routing, Action policies, Production, Consumption, Close) still executes normally, and reconcile the phase numbering across [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L108-L134), [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L13-L26), and [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md) (which never places Compute routing in the phase table!).

---

### 5. Compute Balance, Cap, Transfers, Routing, and Bank Bonus

Let `c = 4`, `low = 1`, `medium = 2`, `high = 4`, `bank_cap = 2 × price(high) = 8`, `inbound_cap = 2c = 8`.

* **Contradiction 1 — Hardcoded cap of 8 vs. `2 × price(high)`:**
  [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L106) hardcodes the balance cap to **8**, whereas [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L87) sets it to `2 × price(high)`. If stage-4 model calibration prices `high = 10` (with `c = 4`), a hardcoded cap of 8 makes `high` permanently unreachable. Use the symbolic formula `2 × price(high)`.
* **Contradiction 2 — Excess inflow "lost" vs. "refused and returned":**
  [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L106) says *"The balance is capped at 8; excess is lost"*, while [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L87) says *"Excess inflow is refused and returned, and both seats are told"* (and [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L124) logs `refused_inflow`). Separate the two cases explicitly: excess **inbound transfers** (above `2c` OR above recipient's remaining bank room) are **refused and returned to the sender**; excess **own grant / bonus / refund** above `bank_cap` is **lost** and reported.
* **Arithmetic bug — Order of cap vs. wake spend:**
  Suppose a seat starts day `d` with `balance = 8`, gets grant `c = 4`, and wakes at `high = 4`.
  * If capped *before* wake spend: `min(8 + 4, 8) - 4 = 4` → **4 credits are silently destroyed** just for running `high` at full bank!
  * If wake spend is deducted *before* applying the end-of-day `bank_cap`: `8 + 4 - 4 = 8` → 0 lost.
  * State the exact day-`d` compute order of operations (and starting balance on Day 1 = `0`, plus default effort on Day 1).
* **Contradiction 3 — Sleeping seat minimum keep (`price(low)`):**
  [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L85) says *"An **awake** seat keeps at least the minimum effort's cost before sending any"* (so a sleeping seat can route all `c = 4`). [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L109) says *"A seat must keep the price of `low`"*, forcing sleeping seats to keep 1. Align to awake-only (which is known after Wake Gate, before Compute Routing).
* **Exploit — Extra compute & multi-hop laundering via bank transfers and FIFO spend:**
  1. **Bank-bonus FIFO exploit:** [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L113) adds `bank_bonus` to *"the part of the day's own grant that was saved."* If wake spend draws from the *old balance* first (FIFO), a seat with `balance = 4` that wakes at `high = 4` every day pays `4` out of old balance and "saves" `4` from today's grant **every single day**, farming `bank_bonus` forever without ever delaying consumption!
     * **Fix:** Wake spend MUST draw from **today's retained own grant first**: `saved_own_grant = max(0, own_grant_kept - wake_spend_if_awake_ok)`.
  2. **Bank-bonus integer rounding bug:** Credits are whole numbers ([L102](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L102)), `c = 4`, and `bank_bonus` is a fraction ([L129](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L129)). With `bank_bonus = 0.1` or `0.2`, `4 × 0.1 = 0.4` and `4 × 0.2 = 0.8`:
     * Under `floor`, **any `bank_bonus < 0.25` produces literally 0 bonus credits** even when saving 100% of `c = 4`! (At `0.25`, saving 1–3 gives `0`, saving 4 gives `+1`.)
     * Under `ceil`, saving 1 credit gives `+1` (a 100% bonus).
     * **Fix:** Specify exact rounding (`floor`), and either raise the base credit unit (e.g., `c = 40`, `low = 10`, `medium = 20`, `high = 40` so a 10% bonus on saved `c` is an exact integer `+4`) or explicitly restrict `bank_bonus` to values that yield integers on `c`.
  3. **Transfers from balance vs. own grant:** Line 108 (*"moves `n` credits from the next day"*) does not explicitly forbid transferring from saved bank balance. If allowed, seats can launder received credits in 2 hops across consecutive days AND you would need a dual-bucket balance to stop bonus credits from being transferred. Explicitly restrict **all** transfers (both reply `compute.give` and sleeping `compute_plan`) to **day `d`'s own grant `c` only** ([policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L84)), forbid self-transfers, cap the number of recipients in `compute.give` (e.g., at most 4, avoiding `O(N)` fan-out at `N = 50`), specify atomic refusal when `sum(give) > max_sendable`, and define precedence when a seat has both a one-shot reply `compute.give` and a sleeping `compute_plan`.
* **Non-deterministic — Inbound transfer overflow & top-3 donors tie-break:**
  * If three senders each transfer `4` credits to one recipient (`12 > 2c = 8`), line 110 does not state **which** sender's credits are accepted and which are returned, nor whether partial fill applies. Process senders in the **day's seeded order** (and a sender's recipients in **fixed seat order**), partially filling up to `min(amount, remaining_inbound_cap, remaining_bank_room)` and returning the remainder.
  * Line 115 (*"top 3 donors"*) has no tie-breaker when donors tie (break ties by **fixed seat order**), omits the donor count and omission marker, and omits sleep-window aggregation required by [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L96-L97).
  * Also specify whether an effort downgrade (line 107) is one-day-only or overwrites the seat's stored effort preference.
* **Score gain from compute:** Checked — credits are excluded from wealth/score and never buy extra wakes, replies, or actions (no direct score exploit once the bank-bonus FIFO bug is fixed).

---

### 6. Trader Quantities and Their Scaling with `N` (Section 9 vs. E1 & E3)

Let's check the formula in [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L133-L134): `V = ceil(N / 4)` visits over 20 days, each good capped at `6 × N / ceil(N / 4)`:

| `N` | `V = ceil(N / 4)` | Cap per good (`6N / V`) | Integer? | Cap per seat per visit | Avg concurrent visible visits (`7V / 20`) |
|---:|---:|---:|:---:|---:|---:|
| 3 | 1 | 18 | Yes | 6.00 | 0.35 |
| 6 | 2 | 18 | Yes | 3.00 | 0.70 |
| 12 | 3 | 24 | Yes | 2.00 | 1.05 |
| 20 | 5 | 24 | Yes | 1.20 | 1.75 |
| **50** | **13** | **23.0769…** | **NO** | **0.46** | **4.55 (up to 13!)** |

Every piece of this breaks E1, E3, or B10:

1. **Non-integer quantity cap:** At `N = 50` (and `N = 5, 7, 9, 10, 11, 13…`), `300 / 13 = 23.0769…` is not an integer, and rounding breaks exact `6N` totals vs. `traders = flat`.
2. **Unbounded at `N = 50`:** Because `V = ceil(N / 4)` grows linearly with `N`, up to **13 visits** (26 good entries) can be simultaneously announced/open in the 16 open-eligible days (days 5–20, after 4-day notice), violating constant-size prompts (B10) since [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L24) requires every announced visit to stay in every seat's state until it ends.
3. **Contradicts E3 & breaks solo-bot flatness (E1):** [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L25) explicitly requires: *"For each good, the quantity of **each visit** is proportional to `N`, with a stated constant, so the solo-bot curve stays flat (E1)."* Scaling visit count with `N` gives `N = 3` only **1 visit** (so a bread solo bot hits a matching visit in < 20% of seeds, and can dump 6/seat at once), while `N = 20` gets **5 visits** covering most goods steadily across the run at 1.2/seat per visit.
   * **Fix:** Keep the **number of visits constant in `N`** (e.g., `V = 4` visits over 20 days, spaced across days 5–18), with each visit's per-good cap set to **`k × N`** (e.g., `2 × N` — always an exact integer, constant `2.0` per seat per visit, and `O(1)` prompt size at `N = 50`!).
4. **Non-integer buy prices & `coin` exploit:**
   * `1.5` to `2.5 × reference price` produces **non-integer prices**: `1.5–2.5` coin for raw goods (ref price 1) and `4.5–7.5` coin for processed goods (ref price 3)! Specify an exact **integer price table** per good (and confirm `coin` is excluded from trader goods so traders cannot buy `1 coin` for `2 coin`!).
5. **Exploit / mismatch in `traders = flat` baseline:**
   * [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L137) puts the entire 20-day quantity into *"one standing visit"*. If open from Day 1 with the full 20-day cap, seats can dump starting bread on **Day 1** for instant upgrade coin—impossible with waves ON (first wave opens no earlier than Day 5 after 4-day notice), and average premiums across integer prices may also be non-integer. Give `traders = flat` a **daily quota** (or per-window release starting on the same schedule) and integer price matching total max profit.
6. **Missing trader details vs. E3/B5:**
   * Specify the exact seeded generator table (eligible goods, no duplicate good within one visit, open-day distribution within `[5, 18]` so 4-day notice and 3-day window fit `[1, 20]`, overlap rules).
   * State that `["sell", visit_id, good, qty]` uses 1 action allowance, refuses 0-fills, repays debt with proceeds, and updates the conservation ledger.
   * Explicitly state whether wave-opened commissions ([build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L21), [L77](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L77)) are included in stage 2 or deferred.
   * Add trader events (`trader_announced`, `trader_opened`, `trader_closed`, `trader_sold`) and enumerate `traders` switch values (`off`, `flat`, `waves`).

---

### 7. Other Issues Found Across Sections 1–8

* **Covert channel — `listing` signal bypasses top-3 digest visibility and message/flag caps:**
  At `N = 50`, the digest shows only the **top 3** listings per good ([economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L288)). Yet `listing(seat, good, op, n)` ([mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L27)) lets Seat A read *any* seat B's exact available listing quantity, even when B is not in the top 3 or A's roster. Because `settings.list` is free (0 actions, 0 messages, no flag limit), B can encode arbitrary integers up to its stock/coin via `list` and A can read them through `listing` signals—bypassing the 3/day message cap, the 4-flag cap, and the top-3 visibility cap. Either restrict `listing` signals to **visible top-3 listings** (or to the seat's **4 subscriptions**) and document any remaining channel explicitly.
* **Vague / broken — Versioned adoption of signals and policies (tier 2):**
  * Version numbering is never defined (per-signal monotonic vs. per-list? What happens on delete + recreate—immutability requires monotonic versions!).
  * No bounded discovery view/catalog exists in the wake for seats to learn `<seat>/<id>@<version>` (required by B10).
  * Adopting a **composite signal** (`all`/`any`) has undefined semantics (inline/snapshot sub-DAG vs. rebind to adopter's local IDs; how sub-nodes count against the 8-signal cap).
  * Adopted signals lack a local `"id"` field (two adoptions `B/low@1` and `C/low@1` collide!).
  * Policy adoption ([L70](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L70)) has no JSON syntax, doesn't specify how `when: <signal id>` binds (snapshot author's signal or require adopter's local signal?), and doesn't handle adopting a policy whose `give` target is the adopter itself.
  * Missing cross-setting validation order: if one reply updates both `settings.signals` and `settings.policies` / `settings.wake_rule`, validate against the **new accepted signal set**; if a signal is removed while referenced by an active policy or `wake_rule`, specify atomic refusal or bounded stale-signal error reporting (note: reporting errors to author *and* every reader per B7 must be aggregated/capped at `N = 50`).
* **Header byte-budget overflow & missing prompt budgets at `N = 50`:**
  * [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L40) puts message tags inside the **50-byte message header budget**, and [L47](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L47) requires provenance `policy:<id>@v<ver>` (omitted from [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L57)!). Arithmetic: sender (~12 B) + day (~4 B) + `policy:<24B-id>@v99` (~35 B) + tag `request furniture 1000000` (~25 B) ≈ **76 bytes > 50 bytes**! Increase the header budget (and verify total inbox fits the 6,000-byte reservation) or shorten provenance/tag encoding.
  * None of the new wake sections (signals, policies, flags, sleep/wake_rule, compute ledger, traders, adoption catalog, expanded roster/subscription lines with up to 4 × 24B flags + sleep status) have per-section **byte budgets** inside the 32,000-byte / 8,000-token ceiling ([policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L102)).
* **Missing visibility items from agreed design:**
  * Flags and sleep status must appear in **subscriptions** as well as roster lines, and messaging an unlisted sleeper must emit a **delivery notice** ([policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L66), [L76](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L76)).
  * Flag display order (e.g., alphabetical), `settings.flags` validation (disjoint `raise`/`clear`, list cap 4, `clear` applied before `raise`, atomic refusal if net > 4), broadcast-with-tag refusal, and `coin` signal signed comparison (debt makes `coin - debt < 0`) need explicit rules.
* **Switch name mismatch & missing dependency rules:**
  * [mechanics-stage3-4.md](file:///C:/Users/astro/Desktop/Eridu/docs/mechanics-stage3-4.md#L129) calls the switch `routing`, while [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md#L120) calls it `routing_policies`.
  * Define valid switch combinations (e.g., `policy_messages` requires `policies == 3` and `tags`; `transfers`/`routing_policies`/`bank_bonus` require `compute`; `routing_policies` requires `sleep`; `traders` enum is `off | flat | waves`), and note that B7.4 (stateful chains) is deferred to a later draft.
* **Missing event fields:**
  * `compute_changed` lacks `requested_effort`, `refunded`, `bonus`, `lost_over_cap`, and `returned_outflow`; `settings_changed` lacks `effort`, `sleep`, and `compute` transfers.

---

FINAL: AGREE WITH CHANGES
- Fix `fill: request` so it either fills at most 1 matching request per firing or charges 1 action allowance per executed transfer, and specify its exact interaction with the 40-value outflow cap, self-requests, `number = 0`, and `coin`.
- Specify whether `deliver: nearest` counts toward the 40-value outflow cap and add lowest-order-ID tie-breaking when multiple open orders share the nearest deadline.
- Charge refused policy `send` attempts against both the 4-action allowance and the message caps (2/day policy, 3/day seat), define `allowance_left == 0` refusal logging, and align full-inbox manual message refusals.
- Reconcile `inbox` signal semantics (and `fill: request`) to the exact count of matching tagged direct messages shown in day `d-1`'s wake (0 if asleep on `d-1`), and specify whether policy-sent messages carry structured tags and count in `inbox`.
- Define `rise` edge behavior on day 1 and across `settings.signals` edits (preserve prior state for unchanged definitions; `rose = false` on first day of new/edited signals), and enforce per-flag-version once-only firing for flag-driven policies per [policy-and-compute-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/policy-and-compute-design.md).
- Clear `sleep` automatically upon any wake (scheduled, rule, or `awake_failed`), define the exact `wake_rule.from` message window (`last_wake_day <= t <= d - 1`, excluding refused messages and broadcasts), cap `wake_rule.from` (e.g., at most 4 unique seats), and add a deterministic multi-cause order for `wake_gate`.
- Specify whether a `sleeping` seat-day resets or pauses a C2 failure streak, confirm non-adapter phases still run on 0-wake days, and publish one unified phase table including Compute Routing.
- Add transport-failure credit refunds (no bonus) to section 6 and `compute_changed`, set `bank_cap = 2 × price(high)` (not hardcoded 8), and distinguish refused/returned excess inbound transfers from lost excess own grant/bonus/refund.
- Define the exact compute-phase order of operations: deduct wake spend from today's retained own grant first (closing the FIFO bank-bonus exploit) before applying the end-of-day bank cap, allow sleeping seats to route all `c` while awake seats keep `price(low)`, restrict all transfers to day `d`'s own grant `c` only (forbidding self-transfers and capping recipients), and process inbound overflow and top-3 donor ties deterministically (seeded day order for overflow, fixed seat order for ties).
- Fix `bank_bonus` integer rounding (specify `floor` and either scale base credit units up, e.g., `c = 40`, or restrict `bank_bonus` so it is non-zero on `c`), specify Day-1 starting balance (`0`), default effort, downgrade persistence, and sleep-window compute summary with donor count and omission marker.
- Fix trader scaling to use a constant `O(1)` number of visits over 20 days with exact integer per-visit caps proportional to `N` (e.g., `k × N`), specify an exact integer buy-price table excluding `coin`, fix `traders = flat` to release quota evenly rather than all on Day 1, specify generator/overlap/`sell`/commission rules, and add trader events and `off | flat | waves` switch values.
- Restrict `listing` signals to close the free-setting covert channel (e.g., only visible top-3 listings or subscribed seats) and clarify signed comparison for `coin` signals and `stock`/`settlement` escrow exclusion.
- Specify monotonic version numbering, local IDs, composite-signal and policy `when` binding, self-target handling, bounded adoption discovery catalog, and cross-setting validation order for tier-2 adoption.
- Add policy message provenance (`policy:<id>@v<ver>`), resize or compact the 50-byte DM header budget so provenance + tag fit, add per-section byte budgets inside the 32,000-byte / 8,000-token ceiling at `N = 50`, and include flags/sleep in subscriptions plus unlisted-sleeper delivery notices.
- Align `settings.flags` validation (disjoint `raise`/`clear`, list cap 4, `clear` before `raise`, atomic refusal, deterministic display order), refuse tags on broadcasts, reconcile the `routing` vs. `routing_policies` switch name with a valid switch-dependency table, and add the missing fields to `compute_changed` and `settings_changed`.
