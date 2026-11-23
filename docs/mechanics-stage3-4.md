# Eridu mechanics for policies, signals, flags, sleep, compute and traders: draft 3.4

Claude, 2026-11-23. Status: **built and tested; under adversarial review.**
- Draft 1 was reviewed by GPT-6.2 Sol and Gemini 4 Neon (`docs/reviews/mechanics-draft1-*`). Both answered "agree with changes". Draft 2 adopted their changes.
- Draft 3 fixes the 12 defects of Sol's prototype review (`docs/reviews/prototype-review-sol-6.2-high.md`). Each has a regression test in `tests/test_review4.py`. Section 10 lists the changes.
- Draft 3.1 fixes the 11 defects of Sol's re-review (`docs/reviews/prototype-review2-sol-6.2-high.md`), with tests in `tests/test_review5.py` (section 10b).
- Draft 3.2 fixes the 8 defects of Sol's third review (`docs/reviews/prototype-review3-sol-6.2-high.md`), with tests in `tests/test_review5.py` (section 10c).
- Draft 3.3 fixes the 9 defects of Sol's fourth review (`docs/reviews/prototype-review4-sol-6.2-high.md`), with tests in `tests/test_review5.py` (section 10d).
- Draft 3.4 fixes the 7 defects of Sol's fifth review (`docs/reviews/prototype-review5-sol-6.2-high.md`), with tests in `tests/test_review5.py` (section 10e). The code follows this draft:
  - `eridu/automation.py`;
  - `eridu/traders.py`;
  - `eridu/engine.py`;
  - `tests/test_automation.py`.
- It makes `docs/policy-and-compute-design.md` (E4) and E3 exact.
- Numbers are provisional until stage 2 calibration.

## 1. The day

1. **Open:** tax and workers; trader announcements and openings.
2. **Activation:** what yesterday's replies set takes effect. That covers signals, policies, flags, the wake rule, the compute plan, sleep and effort.
3. **Signal pass:** every seat, asleep or not, from the opening state and yesterday's committed facts.
4. **Wake gate:** which seats are called today (at most once each).
5. **Compute:** fresh grants, routing of fresh grants, inflow admission and wake charges.
6. **Actions:** each awake seat's reply, in the day's seeded order.
7. **Policies:**
   - every seat runs them, awake or asleep;
   - seats go in the seeded order, and each seat's policies in the order it listed them;
   - they use the seat's remaining action slots.
8. **Production,** then **consumption** (not on the last day).
9. **Close:** builds finish, traders and orders close, messages expire by **wakes**, and the day commits.

A seat-day is `awake_ok`, `awake_failed` or `sleeping`. Sleeping is never a failure, and it breaks a failure streak (C2). A day with no wakes commits with no adapter calls. A failed wake gets its compute back (no bonus).

## 2. Signals (switch `policies` ≥ 1)

**The list.** `settings.signals` is a full list of at most 8. It is validated now, activated tomorrow, and refused whole on any error.

| Kind | Inputs | Number compared |
|---|---|---|
| `stock` | good, op, n | own stock |
| `coin` | op, n (may be negative) | own coin minus debt |
| `workers` | op, n | own workers today |
| `settlement` | good, op, n | all seats' stock (escrow excluded) |
| `shortage` | good | true when settlement stock is below what houses eat |
| `listing` | seat (**only a seat you subscribe to**), good, op, n | its available listing, 0 if none |
| `order` | good, op, n | the most any open order still needs, 0 if none |
| `inbox` (needs `tags`) | tag, good?, from? (at most 4), op, n | tagged direct messages **shown to you on day d−1** |
| `flag` (needs `flags`) | seat, flag | that seat's flag is raised |
| `all` / `any` | `of`: 2 to 4 different signal ids | — |

**Rules.**
- **Limits:** depth at most 3, and a cycle refuses the list. Thresholds are from 0 to 1,000 (coin: −1,000 to 1,000). Policy numbers are bounded too: a gift's `qty` and a fill's `max` by 40, a sent `number` by 1,000. Every seat sees all of these in the catalog, so the bounds keep that public side channel narrow: at most about 10 bits per signal per day, against 3 messages of up to 400 bytes a day.
- **No orphans:** a signals list that drops a signal still used by a policy or the wake rule is refused.
- **Rises:** a signal rises on the day it becomes true. Edges are tracked every day.
- **Versions:** a changed list raises the version. Its first sample never rises, and an edit that changes nothing keeps the version and the edge baseline.
- **Adoption** (`policies` ≥ 2):
  - Other seats see an item **by its place, never by its id**: `S03/s2@4` is S03's second signal at version 4, and `S03/p1@2` is its first policy. Ids are free text, so showing them would be a talk channel outside the message cap.
  - `{"adopt": "S03/s2@4", "id": local id}` copies a committed item at its current version, to run on the adopter's own inputs. An adopted policy also needs `"when"`, one of the adopter's own signals.
  - Composite signals cannot be adopted.
  - The `adopted` provenance comes only from a real adoption. A reply cannot set it.
- **The group rule:** signals, policies and the wake rule sent in one reply must fit together. If tomorrow's policies or wake rule would name a missing signal, every one of the three that the reply set is refused.

## 3. Policies (switch `policies` = 3)

**The list.** `settings.policies` is a full list of at most 6, each `{"id", "when": signal id, "trigger": "level" | "rise", "do"}`. The allowed actions are:
- `{"give": seat, "good", "qty"}`: all or nothing, never to oneself;
- `{"fill": "request", "good", "max"}` (needs `tags`): **one exact gift.** It pays the oldest request for that good shown to the seat on d−1 that is still unfilled, with `0 < number ≤ max`, by giving exactly that number. The request is then used up.
- `{"send": seat, "tag", "good", "number"}` (needs `policy_messages`): a templated direct message with provenance `policy:<id>@v<version>`.

Automatic commission delivery is **not** allowed (B7.3).

**Slots and caps.**
- Each seat has **4 action slots a day**. Manual actions use them in reply order, refusals included. Its policies then get what is left: one slot per firing attempt, applied or refused.
- A policy whose trigger is false, or that finds no slot left, does not fire. A sleeping seat or a seat with no manual actions has all 4.
- **Flags:** a policy whose signal reads a flag (directly or through a composite) fires at most once on each version of those flags (E4). A firing attempt counts, applied or refused. Only raised flags count. The seat remembers each (raised flag version, action) it has fired on, so pointing a policy at another signal and back, naming a flag twice, or renaming the policy does not fire it again. A new raise of any flag it reads is a new firing.
- **Outflow:** a seat's automatic gifts may move at most **40 reference value a day**, checked before anything moves. 13 bread (39) passes; 14 (42) is refused.
- **Messages:** at most **2 policy messages a day**, and at most one a day for each (recipient, tag, good). They share the **3 a day** message cap with manual messages, and the quotas are reserved before delivery. A manual message to a full inbox (24 waiting) is refused and uses one of the 3, like a failed policy send.

## 4. Tags and flags

**Tags** (switch `tags`).
- A direct message may carry `{"kind": request|offer|status|alert, "good", "number" 0..1,000,000}`. A tag on a broadcast is refused.
- The wake shows the tag, and the policy provenance, in the message header.

**Flags** (switch `flags`) come from a **fixed public vocabulary**, so they carry no free text: `busy`, `help`, `ready`, `need-<good>`, `have-<good>`, `supplier-<good>`.
- At most 4 can be raised, and each changes at most once a day.
- `settings.flags` `{"raise", "clear"}` is applied whole or refused, clears before raises, and must not name the same flag twice.
- A flag is visible from the next day: in roster lines (with proof spans), to `flag` signals, and in the raiser's own wake.

## 5. Sleep (switch `sleep`)

**Sleeping.** Reply `"sleep": {"until": day}` (a later day, at most the last day) or `{"until": "rule"}`. Sleep starts tomorrow. While asleep:
- the seat is not called, and the engine never applies a reply for it;
- its settings, listings, flags, signals and policies keep working;
- direct messages wait for it, up to the 24-message inbox cap;
- broadcasts due on a sleeping day are missed ("not shown"), as in stage 1. The manual says so.

**The wake rule.** `settings.wake_rule` is `{"signals": up to 4 own ids, "from": up to 4 seats, "source": "manual"|"any"}`. It is edge-triggered and wakes the seat when:
- its sleep day comes;
- a listed signal rises;
- a listed seat sends it a direct message (of the right source) **after the sleep began**.

The precedence is scheduled, then signal, then message. Any wake clears the sleep. Roster lines show "asleep until …" and whether the rule listens to the viewer.

## 6. Compute (switches `compute`, `transfers`, `routing`, `bank_bonus`)

**Prices and grants.**
- Credits are whole numbers. Effort prices are provisional and are calibrated per family in stage 4: low 1, medium 2, high 4.
- The grant is **2 a day**, so medium every day is affordable, while high needs saving or transfers.
- The balance cap is **8**, which is 2 × the price of high.

**Order on each day:**
1. Grants.
2. **Routing of fresh grants only.**
   - A sleeping seat's `compute_plan` `{"give": seat}` sends its whole grant.
   - Otherwise yesterday's reply `"compute": {"give": {seat: n}}` sends up to the grant, keeping the low price if the seat is awake.
   - Received, banked and bonus credits are never sent on, and a transfer is one hop.
3. **Inflow admission,** in fixed seat order: up to **2 × grant** a day, and never past the receiver's bank room. The rest goes back to the sender.
   - The bank room is `cap − (balance + bonus + fresh grant)` at that moment. The balance already includes earlier receipts, and the fresh grant is already net of earlier sends.
4. **Charges:** the wake costs its chosen effort, or the highest the balance pays for (at least low). The provider call runs at exactly that effort: the runner calls a copy of the backend at that effort, and the audit checks each receipt's effort.
5. A sleeping day that keeps its whole grant adds `bank_bonus` whole credits (0 by default) as non-transferable bonus. A sleeper that routes its grant gets no bonus.
6. Anything over the cap spills (bonus first).
7. **Refunds:** a failed wake's charge comes back, up to the cap. The rest is reported as `lost` in `compute_refund`. The day's ledger entry gets `refund`, and its `closing` is updated.

**Checks.**
- **Every day balances:** opening + grant + received + bonus − spent − sent − lost = closing, and closing + refund = the snapshot's balance. The export checks this for every seat and day from the public events and snapshots alone.
- **Credits never enter the score:** a test checks that identical economic play with different compute ledgers scores the same.

## 7. Traders (switch `traders`: off, flat or waves)

**The schedule.**
- **The same for every N:** 5 visits per run from the seed alone, opening on evenly spaced days (floor spacing). Each is announced **5 days** before it opens, is open for 3 days, and never overlaps another. A run needs at least 20 days for 5 visits; a shorter run gets as many as fit. The last visit closes on the last day.
- **Goods and prices:** each visit buys 1 or 2 goods (never coin) at whole-coin prices above the reference price (raw 2–3, processed 5–7).
- **Quotas:** each good's quota is **3 × N**.

**Selling.** `["sell", visit, good, qty]` uses one action slot and fills `min(qty, stock, quota left)`. Same-day sales fill in the seeded order, and the coin repays debt first. A sale changes the score by its coin minus `qty × reference price`.

**The flat baseline** is one standing visit from the first opening to the last close. It buys the same goods, the same total quantity per good, for **exactly the same total coin**. Whole coins cannot always give one price, so the first `premium` units of a good pay one coin more than the rest. The quota is released evenly over the span, and unused quota carries over. Unlike the waves, it is open on the days between visits: that continuous demand is the baseline.

**Proofs.** Visits are shown, with proof spans, from their announcement to their close. Snapshots export every announced visit with its quota and sales.

## 8. Prompt bounds

| Section | Bytes |
|---|---|
| manual | 7,800 |
| time | 200 |
| own state | 3,200 |
| digest | 2,600 |
| roster | 2,400 |
| orders | 1,400 |
| traders | 700 |
| own automation | 2,400 |
| settlement catalog (rotating) | 900 |
| posts | 3,000 |
| inbox (direct 3,800, broadcasts 1,700, notices 500) | 6,000 |
| log | 1,400 |

The total is 32,000 bytes. The 8,000-token ceiling is enforced in a fixed trim order, with 120 tokens kept for the backend's framing (agy's, the largest, is about 50), so the exact payload stays under the ceiling. tiktoken is required, and its version and encoding are part of the fingerprint, so one fingerprint always renders the same wakes.

A message's proof span covers its **whole line**: sender, day, tag and policy provenance, and text. Exported messages keep their source, tag and policy provenance.

## 9. Audit additions

- Attempts by a sleeping seat are refused in **every** try of a day, aborted tries included.
- Each attempt's receipt effort must equal the effort the seat's compute bought.
- Agy reports the effort in its model name, so a pin compares the model without that suffix.

## 10. Changes from draft 2 (Sol's prototype review)

| # | Defect | Change |
|---|---|---|
| 1 | Non-string values crashed the runner | Every membership check takes strings only; a fuzz test sends random JSON into every reply key |
| 2 | Bank room double-counted | Room from current holdings (section 6) |
| 3 | Gemini kept its configured effort; backends were changed in place | A per-wake copy at the bought effort; the audit checks it |
| 4 | Refunds left the ledger wrong | Refund in the ledger; `lost` reported; export checks conservation |
| 5 | A refused replacement left orphans | The group rule (section 2) |
| 6 | Signal ids were a free-text channel; `adopted` could be forged | Positional refs; provenance only from real adoption |
| 7 | Sleeper attempts in aborted tries passed; the engine applied sleeper replies | Audit checks every try; `resolve_day` drops sleeper replies |
| 8 | The tokenizer fallback changed wakes under one fingerprint | tiktoken required and fingerprinted |
| 9 | Tag headers outside proofs; export dropped tags and traders | Whole-line spans; tags, provenance and traders exported |
| 10 | Probing a full inbox was free | The attempt uses a message |
| 11 | Visit count and flat value depended on the horizon and rounding | Floor spacing; exact two-tier flat price |
| 12 | Reply and rule gaps | Prose with only `sleep` or `effort` decodes; flag-version firing; the manual states the sleep, broadcast and bonus rules |

## 10b. Changes from draft 3 (Sol's re-review)

| # | Defect | Change |
|---|---|---|
| 1 | A policy could fire again on an unchanged flag version (retarget, duplicate reference) | Every fired flag version is remembered per policy |
| 2 | Thresholds and policy ids carried text | Thresholds bounded; a policy message names its policy by place (`Ash/p1@1`) |
| 3 | Stopped-day and aborted-try attempts escaped the sleeper and effort checks | One check for every try of every day, and for the stopped day |
| 4 | The agy model name could ask for another effort | The audit checks the name's effort suffix |
| 5 | `resolve_day` refunded a seat twice and applied a failed seat's reply | Failed seats are unique, and their replies are not applied |
| 6 | The export's compute check missed rows and unmatched transfers | One row per seat, at most one refund, transfers match the ledger; a test proves the export runs it |
| 7 | Absence proofs ignored tags, policy refs and cleared flags; a message could be proved before it was due | Blinded too; the item check needs a due, queued message |
| 8 | A refused group still logged "accepted" | Acceptance is logged after the group check |
| 9 | Adoption aliases made new versions | Provenance is the canonical ref |
| 10 | Sale and announcement events lost the premium | `premium` in both |
| 11 | `bank_bonus` was unbounded | 0 to the daily grant |

Sleep's "a later day" means at least two days ahead, because sleep starts tomorrow; the manual says so.

## 10c. Changes from draft 3.1 (Sol's third review)

| # | Defect | Change |
|---|---|---|
| 1 | Policy numbers carried text through the catalog | Bounded (section 3 limits) |
| 2 | Unraised flags and renamed policies reset the flag guard | Raised flags only; memory per seat by flag version and action |
| 3 | The runner committed a wake whose agy name reported another effort | The runner treats it as a pin mismatch; the audit checks the requested name on its own |
| 4 | Abandoned attempts skipped receipt checks; attempts two days past the head passed | Every attempt of every try is a checked receipt; nothing past the day being played |
| 5 | The compute check accepted a day with no ledger and unknown seats | Rows are required when compute is on; every compute event names a known seat |
| 6 | An early broadcast or a sleeping seat could be marked shown | Broadcasts only on their due day; sleeping seats are never marked |
| 7 | A full automation setup hid the seat's own ledger and wake rule | Status and ledger first; the section has 2,400 bytes (the log 1,400) |
| 8 | Four mutant anchors no longer matched | Re-pointed; six new mutants |

## 10d. Changes from draft 3.2 (Sol's fourth review)

| # | Defect | Change |
|---|---|---|
| 1 | The runner and the audit disagreed on agy effort mismatches | One rule: the request must name the bought effort; a reply at another effort is allowed only on an attempt the runner flagged (which stops the run), never on a committed try |
| 2 | Attempts past the last day, numbered past 2, or after an accepted one passed | The audit checks every try's numbering and acceptance, and no day after the last |
| 3 | Absence proofs skipped the stopped day and settled messages | The stopped day is checked; a seat's own settled or not-due messages are blinded |
| 4 | One line could carry two delivery proofs | Proof spans never overlap |
| 5 | Agy thinking tokens were dropped | Kept in receipts and counted as reasoning tokens |
| 6 | The compute check accepted made-up grants, prices and refunds | The grant and effort price are the rule's; a refund needs a failed wake and equals what it cost |
| 7 | The framed agy payload could pass 8,000 tokens | 120 tokens reserved for framing |
| 8 | The catalog hid an inbox signal's sender filter | Shown |
| 9 | Broken anchors and surviving mutants | Anchors re-pointed; a test kills each survivor; seven new mutants |

## 10e. Changes from draft 3.3 (Sol's fifth review)

| # | Defect | Change |
|---|---|---|
| 1 | A model name with two effort suffixes asked for the wrong effort; a flagged mismatch passed without its stop | The agy copy names exactly one effort; a flagged mismatch is allowed only on the stopped day with its stop record |
| 2 | A fourth try, try 0 or day 0 passed | Days and tries in the runner's range only |
| 3 | A settled message's tag and policy ref were not blinded | Every hidden message hides body, tag and policy ref |
| 4 | Made-up bonuses, missing or wrong refunds passed the compute check | Bonus only for a sleeper that kept its grant; every failed, paid wake has a refund, equal to what the cap allowed |
| 5 | A message proof could cover part of a line | A message proof is a whole line |
| 6 | Trader lines followed dict order | Fixed goods order |
| 7 | A stale mutant anchor | Re-pointed; five new mutants |

Rounds 4 and 5 found no way through ordinary replies to exceed the action, message or compute limits, or to turn compute into score, and two hash seeds with one or four workers gave identical runs. Their findings were in the audit and export: records that only a forged journal could hold.

**Accepted residual side channel.** Numbers in the public catalog (signal thresholds, policy quantities and numbers) can encode a few bits a day, for example `HELLO` in five thresholds. They are bounded (section 2), visible to the observer as settings changes, and far smaller than the talk cap. The study measures talk through messages and posts; this channel stays documented, not closed.

## 11. Not in this draft

Stateful chains (B7.4) come later, with explicit step, memory and state caps.
