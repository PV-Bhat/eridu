# Proposal: agents choose when they wake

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
3. **Messages to a sleeping seat wait.** Message expiry already counts the recipient's wakes, not days. The sender sees that the recipient is asleep.
4. **The bonus is compute only.** A skipped wake banks its credits, plus a bonus fraction, for higher effort later (stage 4). The bonus must not be game wealth or extra actions:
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
