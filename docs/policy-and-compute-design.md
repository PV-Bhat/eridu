# Policies on messages, manual flags, sleep and compute routing: design (agreed)

Status: **agreed.** The owner decided the features on 2026-11-22. GPT-6.2 Sol and Gemini 4 Neon (both high effort) reviewed how to engineer them, and both answered "agree with changes" (`docs/reviews/proposals-*.md`). This text adopts every change they asked for. It replaces `docs/proposals/agent-chosen-wakes.md` and `docs/proposals/message-policies-and-manual-signals.md`. The build plan's decision E4 points here.

## 1. What the owner decided

- **Messages.** Agents may write policies about messages: policies read them and may send templated ones.
- **Manual flags.** Agents may raise and clear signals by hand.
- **Sleep and compute.** Agents may sleep, bank compute, and route their daily compute to themselves, to savings or to another seat, by reply or by policy. Each seat can always see where its allocation went.
- **The manual says all of this plainly.**
- **The objective stays the settlement's value.** Compute is never scored: unspent credits score zero.

## 2. The day, with the new phases

1. **Open.**
2. **Signal pass.** Signals read only frozen inputs:
   - the day `d−1` committed inbox counters;
   - flags committed on `d−1`;
   - the opening state.
3. **Wake gate** (new, stage 4b). Each sleeping seat's wake rule is evaluated on the signal pass. A seat wakes at most once a day.
4. **Compute routing** (new, stage 4a/4b). Each seat's routing plan for day `d`'s fresh grant is applied:
   - one hop only, so a same-day cycle is impossible;
   - before any adapter call.
5. **Explicit actions:** the wakes that run, and their replies.
6. **Action policies.**
7. **Production, consumption and close.**

**Timing rules:**
- A reply's changes to flags, wake rules and routing plans take effect from day `d+1`.
- A flag raised on day `d` is visible to signals on `d+1`.
- A message sent on day `d`, by hand or by policy, can trigger nothing before `d+1`.

## 3. Policies on messages (stage 3)

**3.1a. Tags and message counters.**
- A message may carry an optional header:
  - a **tag** from `request`, `offer`, `status`, `alert`;
  - a **good**;
  - a whole **number** from 0 to 1,000,000.
- The header lives inside the 50-byte message header budget.
- Signals read tags, never free text, and only through **bounded engine counters** over *delivered or newly arrived* messages: `inbox_count(tag, good, sender?)` for the last day.
- Counters never count deferred queues or broadcasts that were not shown, so they cannot carry an unlogged channel around the inbox cap.
- A sender list in a signal is declared statically, under B7's fan-in cap.

**3.3b. Policy-sent messages** (a separate switch, after 3.3a):
- They are direct messages only, never to `all`.
- They are templated (tag, good, number), with provenance `policy:<id>@v<ver>`.
- **Caps:**
  - at most 2 a day;
  - one a day for each (recipient, tag, good);
  - shared with the seat's message cap and its 4 daily actions.
- A failed attempt counts against both caps.

**The message cap becomes 3 a day,** not 3 a wake, shared by manual and policy messages. Automation buys no extra talk.

**Cross-day storms** (A requests, B's policy offers, A's policy requests again) are bounded by:
- the daily caps and dedup above;
- B7's per-seat firing and outflow caps, counted across policy versions.

The cycle check still refuses a cycle within one batch.

## 4. Manual flags (stage 3.1b, its own switch)

- **Limits.** At most 4 flags a seat. A flag name is at most 24 ASCII bytes from a fixed alphabet, with no free text. A flag can change at most once a day, and a write that changes nothing is ignored.
- **Versions and triggers.** Each change raises the flag's version. A policy fires at most once on each version.
- **Visibility.** Flags are shown only through the bounded roster (12 lines) and subscriptions (4), with an omission marker. A policy reads another seat's flags only through a statically declared, capped list.
- **The raiser's own wake** shows its active flags prominently, so a flag left raised by mistake is seen.
- **Proofs.** Flags have byte-span delivery proofs and absence tests, like posts. A cleared flag is proved absent.

## 5. Sleep and wake rules (stage 4b)

- **How to sleep.** A reply may set `sleep` until a day, or until its wake rule fires.
  - While asleep, the seat's listings, settings and policies stay in force, inside the same 4 daily actions.
- **Wake rules are edge-triggered** on signals or flags (a transition since the sleep began), never on a level. One flag left raised cannot wake a swarm every day.
  - The rule can tell `source=policy` from `source=manual` messages, so a seat can ignore automated pings.
- **The sender's view.** A seat sees a recipient's sleep status (until when, and whether the rule covers it) only through its roster and subscriptions. When it messages a sleeping seat it doesn't list, its next wake carries a delivery notice.
- **Inbox while asleep.** Each recipient has a hard **pending-inbox cap** (24 direct messages). Beyond it a send is refused, and the sender is told so. This cap starts in stage 1.
- **Days and stop rules.** A seat-day is one of `awake_ok`, `awake_failed` or `sleeping`. A planned sleep never counts as a failure, never aborts a day, and never adds to a streak (C2). A day with no wakes at all commits with no adapter calls.

## 6. Compute: credits, routing and banking (stage 4)

- **Credits are whole numbers,** mapped to B8's calibrated effort levels. Each seat gets the same daily grant `c`.
- **Routing** (4a for transfers by reply, 4b for routing policies):
  - One plan a seat a day, against its own grant, one hop.
  - An awake seat keeps at least the minimum effort's cost before sending any.
  - **Inbound transfers are capped at 2c a seat a day, whatever N is,** so one seat cannot become an N-fold "officer". At N = 20, an uncapped seat could receive 20c a day.
  - The **bank balance is capped** (2 × the cost of the highest effort). Excess inflow is refused and returned, and both seats are told.
- **The banking bonus:**
  - It is **0 by default**, a separate switch, and tested only as its own funding condition.
  - It applies **once**, only to that day's saved **own base grant**: never to transfers, the existing balance or refunds.
  - **Bonus credits cannot be transferred.**
  - Why it must not compound: a 10% bonus on the balance turns 10 days of saving 10 into about 259, not 110.
- **Refunds.** A transport failure refunds what was spent, with no bonus.
- **Extra credits buy more effort, never more wakes, replies or actions.**
- **What each wake shows,** grouped and bounded:
  - its own allocation over the last sleep window (spent, saved, sent);
  - incoming transfers: total, number of donors, the top 3 donors, and an omission marker;
  - its bank balance.

## 7. Prompts, proofs and the manual

- **Bounds.** Every new section has a byte budget and a token budget inside the 32,000-byte and 8,000-token ceiling, tested at N = 50.
- **The manual** explains tags, flags, sleep, wake rules, banking and routing, with executable examples that run against the engine.
- **Proofs on every new channel.** Tags, flags (including cleared ones), sleep and wake-rule indicators, the reasons for an early wake, compute and transfer ledgers, and policy-sent messages each get byte-span delivery proofs and absence tests.
  - A queued message, a policy read or a failed attempt earns no delivery credit.
  - Policy reads and wake causes are engine events.

## 8. Stage placement and switches (E1)

| Stage | Piece | Switch |
|---|---|---|
| 1 | Pending-inbox cap (24 direct messages a recipient) | always on |
| 3.1a | Message tags and bounded counters | `tags` |
| 3.1b | Manual flags | `flags` |
| 3.2 | Versioned adoption (B7.2) | unchanged |
| 3.3a | Gift or exact-request fill (B7.3) | unchanged |
| 3.3b | Policy-sent templated messages | `policy_messages` |
| 3.4 | Stateful chains (B7.4) | unchanged, last |
| 4a | Fixed-effort baseline, calibrated integer credits, the fixed non-transferable control, then transfers by reply with caps | `transfers` |
| 4b | Sleep with edge-triggered wake rules; banking (`bank_bonus = 0`, then > 0); routing policies | `sleep`, `bank_bonus`, `routing_policies` |
| 5 | The fixed-effort benchmark stays primary. Each switch above is a preregistered same-N ablation on the same seeds, economy and horizon, with equal base issuance and matched total credits when a bonus is isolated. Attempts, spend and settlement value are reported separately. | — |
