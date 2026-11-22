# Eridu mechanics for policies, signals, flags, sleep, compute and traders: draft 2

Claude, 2026-11-23. Status: **built and tested; under adversarial review.**
- Draft 1 was reviewed by GPT-6.2 Sol and Gemini 4 Neon (`docs/reviews/mechanics-draft1-*`). Both answered "agree with changes". Draft 2 adopts their changes, and the code follows it:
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
- **Limits:** depth at most 3, and a cycle refuses the list.
- **No orphans:** a signals list that drops a signal still used by a policy or the wake rule is refused.
- **Rises:** a signal rises on the day it becomes true. Edges are tracked every day.
- **Versions:** a changed list raises the version. Its first sample never rises, and an edit that changes nothing keeps the version and the edge baseline.
- **Adoption** (`policies` ≥ 2): `{"adopt": "<seat>/<id>@<version>", "id": local id}` copies a committed item at its current version, to run on the adopter's own inputs. Composite signals cannot be adopted.

## 3. Policies (switch `policies` = 3)

**The list.** `settings.policies` is a full list of at most 6, each `{"id", "when": signal id, "trigger": "level" | "rise", "do"}`. The allowed actions are:
- `{"give": seat, "good", "qty"}`: all or nothing, never to oneself;
- `{"fill": "request", "good", "max"}` (needs `tags`): **one exact gift.** It pays the oldest request for that good shown to the seat on d−1 that is still unfilled, with `0 < number ≤ max`, by giving exactly that number. The request is then used up.
- `{"send": seat, "tag", "good", "number"}` (needs `policy_messages`): a templated direct message with provenance `policy:<id>@v<version>`.

Automatic commission delivery is **not** allowed (B7.3).

**Slots and caps.**
- Each seat has **4 action slots a day**. Manual actions use them in reply order, refusals included. Its policies then get what is left: one slot per firing attempt, applied or refused.
- A policy whose trigger is false, or that finds no slot left, does not fire. A sleeping seat or a seat with no manual actions has all 4.
- **Outflow:** a seat's automatic gifts may move at most **40 reference value a day**, checked before anything moves. 13 bread (39) passes; 14 (42) is refused.
- **Messages:** at most **2 policy messages a day**, and at most one a day for each (recipient, tag, good). They share the **3 a day** message cap with manual messages, and the quotas are reserved before delivery.

## 4. Tags and flags

**Tags** (switch `tags`).
- A direct message may carry `{"kind": request|offer|status|alert, "good", "number" 0..1,000,000}`. A tag on a broadcast is refused.
- The wake shows the tag, and the policy provenance, in the message header.

**Flags** (switch `flags`) come from a **fixed public vocabulary**, so they carry no free text: `busy`, `help`, `ready`, `need-<good>`, `have-<good>`, `supplier-<good>`.
- At most 4 can be raised, and each changes at most once a day.
- `settings.flags` `{"raise", "clear"}` is applied whole or refused, clears before raises, and must not name the same flag twice.
- A flag is visible from the next day: in roster lines (with proof spans), to `flag` signals, and in the raiser's own wake.

## 5. Sleep (switch `sleep`)

**Sleeping.** Reply `"sleep": {"until": day}` (a later day) or `{"until": "rule"}`. Sleep starts tomorrow. While asleep:
- the seat is not called;
- its settings, listings, flags, signals and policies keep working;
- messages wait for it, up to the 24-message inbox cap.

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
4. **Charges:** the wake costs its chosen effort, or the highest the balance pays for (at least low).
5. A sleeping day saves the grant and adds `bank_bonus` whole credits (0 by default) as non-transferable bonus.
6. Anything over the cap spills (bonus first).

**Checks.**
- **Every day balances:** opening + grant + received + bonus − spent − sent − lost = closing. A test checks it.
- **Credits never enter the score:** a test checks that identical economic play with different compute ledgers scores the same.

## 7. Traders (switch `traders`: off, flat or waves)

**The schedule.**
- **The same for every N:** 5 visits per run from the seed alone, opening on evenly spaced days. Each is announced **5 days** before it opens, is open for 3 days, and never overlaps another.
- **Goods and prices:** each visit buys 1 or 2 goods (never coin) at whole-coin prices above the reference price (raw 2–3, processed 5–7).
- **Quotas:** each good's quota is **3 × N**.

**Selling.** `["sell", visit, good, qty]` uses one action slot and fills `min(qty, stock, quota left)`. Same-day sales fill in the seeded order, and the coin repays debt first. A sale changes the score by `qty × (price − reference price)`.

**The flat baseline** gives the same goods and the same total quantity per good, at the quantity-weighted mean price rounded to a whole coin. It is released evenly over the same days, and unused quota carries over.

**Proofs.** Visits are shown, with proof spans, from their announcement to their close.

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
| own automation | 1,800 |
| settlement catalog (rotating) | 900 |
| posts | 3,000 |
| inbox (direct 3,800, broadcasts 1,700, notices 500) | 6,000 |
| log | 2,000 |

The total is 32,000 bytes. The 8,000-token ceiling is enforced in a fixed trim order.

## 9. Not in this draft

Stateful chains (B7.4) come later, with explicit step, memory and state caps.
