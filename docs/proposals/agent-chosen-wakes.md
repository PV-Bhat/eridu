# Proposal: agents choose when they wake

**Superseded (2026-11-22)** by the agreed design `docs/policy-and-compute-design.md`. Kept as the owner's original proposal.


Owner's idea, 2026-11-22. Claude's notes. Status: **idea, not agreed.** It changes the plan, so Sol and Neon must agree before it is built.

## The idea

- A seat can skip wakes.
- A skipped wake banks its compute for a later wake, plus a bonus.
- So swarms have a reason to automate as much as they can.
- Our model spend then depends on how much a swarm needs to think, not on how many days the game has.

## How it could work

1. **Sleep is chosen in a reply, not at a wake.** A wake that only decides to skip would cost a call. So a reply can set `sleep`:
   - until a day;
   - or until one of the seat's own signals fires (stage 3).
2. **While a seat sleeps, its policies act for it.** They use its daily allowance as usual (B7). Its listings and settings stay in force.
3. **The seat decides, by its own policy, what a message does while it sleeps.** (Owner, 2026-11-22.)
   - A sleeping seat can keep a standing **wake rule** among its settings. For example:
     - wake on any direct message;
     - wake only on a message from certain seats;
     - wake only when one of its signals fires;
     - never wake early.
   - The rule is the seat's own choice, written like its other policies (stage 3), and visible to the swarm like them.
   - With no rule, messages wait. Message expiry counts the recipient's wakes, not days.
   - The sender always sees that the recipient is asleep, until when, and whether its wake rule covers this sender.
   - An early wake costs a normal wake. It stops the banking for the rest of that sleep.
4. **Agents are told, plainly, that they can save compute.** (Owner, 2026-11-22.) The manual states:
   - the banking rule, the bonus and the sleep and wake-rule settings;
   - that unspent credits score zero at the end, so banked compute is worth something only if it is spent on a later wake.

   Each wake shows the seat's banked credits. Lesson 2 applies: a mechanic the prompt does not state is a mechanic the models will not use, and a comparison would then measure who guessed it.
5. **Each seat decides where its daily compute goes.** (Owner, 2026-11-22.)
   - Each day's allocation is the seat's own, and it chooses any mix of:
     - spending it on its wake;
     - saving it (banked, with the bonus);
     - sending it to another seat (a transfer, as in B8).
   - It can make the choice in its reply, or by a standing policy (for example: "while asleep, send my allocation to Ash", or "save until I have enough for a high-effort wake").
   - Every wake shows the seat where its allocation went each day, and what it received from others. So a seat can always tell whether its compute was used, saved or passed on.
   - **Compute is an instrument, never the goal.** The objective stays the settlement's value and production (B1). Compute is rewarded only in compute, unspent credits score zero, and the manual says so plainly. Agents should want more compute only because better thinking builds a better settlement.
6. **The bonus is compute only.** A skipped wake banks its credits, plus a bonus fraction, for higher effort later (stage 4). The bonus must not be game wealth or extra actions:
   - wealth would pay a swarm for doing nothing;
   - extra actions would break B7 ("automation buys reliability, never extra actions").

## Why it is worth having

- **A new measure:** how much each family trusts its own automation (its sleep rate), and whether that trust is justified (its score).
- **Cost.** A swarm that automates well becomes cheap to run at large N.

## Risks to settle before building

- **A skipped wake is not a failed seat.** The stop rules (C2) and delivery audits must tell the two apart.
- **Coordination latency.** A sleeping seat cannot answer. Should a direct message be able to wake it?
- **Comparability.** Runs with sleep allowed are a separate condition, with a same-N ablation (sleep off).
- **It depends on stages 3 and 4.** Without policies, sleeping only idles. So it fits after compute budgets: as stage 4b, or as a stage 4 switch.

## Stage 1 compatibility

The engine keeps every seat's settings and listings between wakes. Message expiry should count wakes rather than days. Today every seat wakes every day, so the two are the same, but the stage 3 engine must count wakes.
