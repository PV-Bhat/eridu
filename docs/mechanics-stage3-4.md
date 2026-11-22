# Eridu mechanics for policies, signals, flags, sleep and compute (stages 3 and 4): draft 1

Claude, 2026-11-23. Status: **draft, under adversarial review.** This spec makes `docs/policy-and-compute-design.md` (agreed, decision E4) and build-plan B7 and B8 exact enough to build and test. Every number is provisional and is calibrated with the rest in stage 2. Each piece is a run switch (section 8).

## 1. Principles

- **Declarative and typed.** Policies are data, not code: no expressions, no loops, no free text (B7, C5). The engine evaluates them deterministically.
- **Frozen inputs, next-day effects.**
  - Signals read only the opening state and the previous day's committed facts.
  - Any change a reply makes to signals, policies, flags, wake rules or compute plans takes effect the next day.
- **Automation buys reliability, never extra actions.** Policy actions share the seat's daily allowance (4) and its message cap (3 a day). A refused firing still uses one unit.
- **Everything is visible to its owner.** A seat's wake shows its own signals' values, its policies' last firings and refusals, its flags, its sleep and wake rule, and its compute ledger, all bounded.

## 2. Signals (tier 1, switch `policies` ≥ 1)

A seat declares up to **8 signals** in `settings.signals` (a full replacement list; the new version applies from the next day). Each signal has:
- an `id` of 1 to 24 ASCII letters, digits, `-` or `_`, unique within the seat;
- one `kind` from the table below, with its static inputs.

| Kind | Inputs | Value |
|---|---|---|
| `stock` | `good`, `op`, `n` | own stock of `good` compared with `n` |
| `coin` | `op`, `n` | own coin minus debt |
| `workers` | `op`, `n` | own workers today |
| `settlement` | `good`, `op`, `n` | settlement stock of `good` |
| `shortage` | `good` | the good is in the digest's shortage list |
| `listing` | `seat`, `good`, `op`, `n` | that seat's available listing quantity |
| `order` | `good`, `op`, `n` | the most any open order still needs of `good` |
| `inbox` | `tag`, `good?`, `from?` (a list, at most 4 seats), `op`, `n` | tagged direct messages shown to this seat in its last wake |
| `flag` | `seat`, `flag` | that seat's flag is raised (as committed yesterday) |
| `all` / `any` | `of`: 2 to 4 signal ids of the seat | a conjunction or disjunction |

- **Operators** are `<`, `<=`, `>`, `>=`, `==`. `n` is a whole number from 0 to 1,000,000.
- **Limits.** Composite depth is at most 3, and fan-in at most 4. A cycle refuses the whole new signal list, and the old one stays.
- **Adoption** (tier 2): `{"adopt": "<seat>/<signal id>@<version>"}` copies another seat's signal at that exact version. It is then evaluated on the adopter's own inputs (its own stock and inbox). Adopted signals count toward the 8.
- **Evaluation.** Every signal is evaluated in the signal pass (phase 2), from:
  - the opening snapshot;
  - the previous day's committed flags;
  - yesterday's shown-message tags.

  The result is a boolean, plus the number compared where there is one.
- **Edges.** A signal **rises** on day `d` when it was false on `d−1` and is true on `d`.

## 3. Policies (tiers 2 and 3)

A seat declares up to **6 policies** in `settings.policies` (a full replacement list, applied from the next day). Each has:
- an `id`;
- `when`: a signal id of the seat;
- `trigger`: `level` (fires each day the signal is true) or `rise` (fires only on the day it rises);
- `do`: exactly one allow-listed action.

| `do` | Tier | Effect |
|---|---|---|
| `{"give": seat, "good": g, "qty": n}` | 3.3a | a give, all or nothing |
| `{"fill": "request", "good": g, "max": n}` | 3.3a | for each `request` message shown to this seat yesterday for good `g` (oldest first), give the requester `min(number, max, stock)` |
| `{"deliver": "nearest", "good": g, "qty": n}` | 3.3a | deliver to the open order with the nearest deadline that still needs `g` |
| `{"send": seat, "tag": t, "good": g, "number": n}` | 3.3b | a templated direct message. The text is generated: `"[policy] <tag> <good> <number>"` |

- **When policies run:** in phase 4, after every seat's manual actions. Seats run in the day's seeded order, and each seat's policies in their listed order.
- **Caps:**
  - A policy uses the seat's remaining allowance (4 minus the manual actions it used).
  - Each policy fires at most once a day.
  - A seat's policies may give away at most **40 reference value a day** in total. A firing that would pass this cap is refused.
  - A refused firing uses one unit of allowance and is logged with its reason.
- **Policy messages:**
  - at most 2 a day;
  - at most one a day for each (recipient, tag, good);
  - never to `all`;
  - they share the 3 a day message cap and the pending-inbox cap.
- **Adoption:** a seat may adopt another seat's policy at a version. It then runs as the adopter's own, acting on the adopter's goods.

## 4. Tags and flags (switches `tags` and `flags`)

**Tags.**
- A direct message may carry `"tag": {"kind": k, "good": g, "number": n}`, where `k` is `request`, `offer`, `status` or `alert`, `g` is a good or coin, and `n` is 0 to 1,000,000.
- The tag is shown with the message and counts only through `inbox` signals.

**Flags.**
- `settings.flags`: `{"raise": [names], "clear": [names]}`. A name is 1 to 24 characters from `a-z`, `0-9` and `-`.
- At most **4 raised flags** a seat. Each flag changes at most once a day, and a write that changes nothing is ignored.
- A raised flag is visible from the next day:
  - to `flag` signals that name the seat;
  - in roster lines (up to 4 flags a line);
  - in the raiser's own wake, prominently.

## 5. Sleep and wake rules (switch `sleep`)

- **Sleep.** A reply may set `"sleep": {"until": d}` (a day after today), or `"sleep": {"until": "rule"}`. Sleep begins the next day.
  - While asleep, the seat makes no model call. Its settings, listings, flags, signals and policies stay in force.
- **The wake rule.** `settings.wake_rule`:
  - `{"signals": [ids], "from": [seats], "source": "manual" | "any"}`;
  - **edge-triggered:** it fires when any listed signal rises, or when a direct message from a listed seat (manual messages only, unless `source` is `any`) arrived since the seat's last wake.
- **The wake gate** (phase 2b, after the signal pass):
  - a sleeping seat wakes today if its sleep day has come, or its rule fired;
  - the wake cause is recorded as an event, and a seat wakes at most once a day;
  - the gate reads only frozen inputs, so messages sent today cannot wake anyone today.
- **Seat-days** are `awake_ok`, `awake_failed` or `sleeping`. A sleeping seat-day is never a failure under C2, and a day with no wakes commits with no adapter calls.
- **What others see.** Roster lines show `asleep until d` (or `asleep (rule)`), and whether the rule listens to the viewer's seat. Messages to a sleeper queue under the pending-inbox cap (24).

## 6. Compute (switches `compute`, `transfers`, `bank_bonus`, `routing`)

- **Credits** are whole numbers. Each seat gets **c = 4 credits** every day.
- **Effort prices** are provisional and calibrated per model family in stage 4: `low` 1, `medium` 2, `high` 4. The wake's effort is the one the seat chose in its last reply (`"effort": "high"`), or its default.
- **Balance and bank.**
  - A wake costs its effort's price. Credits a seat does not spend stay in its balance.
  - The balance is capped at **8**; excess is lost and the seat is told.
  - With too little balance for the chosen effort, the wake runs at the highest effort the balance pays for (at least `low`, which is always affordable from the daily grant).
- **Transfers** (`transfers`): `"compute": {"give": {seat: n}}` in a reply moves `n` credits from the next day.
  - A seat must keep the price of `low` for itself.
  - Each seat may receive at most **2c = 8 a day**, and excess goes back to the sender.
  - Transfers are one hop only: received credits cannot be sent on that day.
- **Routing policies** (`routing`): `settings.compute_plan`, `{"while_asleep": "save" | {"give": seat}}`. The plan is applied to each sleeping day's grant.
- **The bank bonus** (`bank_bonus`, 0 by default): the bonus fraction is added once, to the part of the day's **own grant** that was saved. Bonus credits cannot be transferred.
- **Score.** Credits never count toward the score. Extra credits buy effort, never wakes, replies or actions.
- **Each wake shows** the balance, today's spend, what was saved and sent, and the incoming transfers, grouped with the top 3 donors.

## 7. Events (new types for the observer contract)

- `signal_evaluated`: seat, signal, version, value, number, rose.
- `policy_fired`: seat, policy, version, trigger, do, outcome (applied or refused), reason, allowance_left, outflow_value.
- `flag_changed`: seat, flag, raised, version.
- `sleep_changed`: seat, asleep, until.
- `wake_gate`: seat, woke, cause (`scheduled`, `rule:signal:<id>`, `rule:message:<seat>`), or slept.
- `compute_changed`: seat, grant, spent, effort, saved, sent, received, refused_inflow, balance.
- `settings_changed`: seat, which (`signals`, `policies`, `flags`, `wake_rule` or `compute_plan`), version, accepted or refused, reason.

## 8. Switches and defaults

`policies` (0 = off, 1 = signals, 2 = adoption, 3 = actions), `policy_messages`, `tags`, `flags`, `sleep`, `compute`, `transfers`, `routing`, `bank_bonus` (a fraction, default 0) and `traders` (E3). The stage 1 rules are all switches off. Each switch is in the run config and the fingerprint, and each is a same-N ablation in stage 5.

## 9. Traders (E3, switch `traders`)

- **The schedule.** Visits are generated per seed. There are `ceil(N / 4)` visits over a 20-day run.
  - Each visit wants 1 or 2 goods, each with a quantity cap of `6 × N / ceil(N / 4)` and a buy price of 1.5 to 2.5 times the reference price.
  - A visit's window is 3 days. It is announced 4 days before it opens, and stays shown until it closes.
- **Selling.** The action `["sell", visit, good, qty]` fills `min(qty, stock, remaining cap)` at the visit's price. Same-day sales fill in the seeded order.
- **Baseline.** With waves off (`traders = flat`), the same total quantity and average premium are spread evenly over the game as one standing visit.
- **Score.** A sale changes the score by `qty × (price − reference price)`.
