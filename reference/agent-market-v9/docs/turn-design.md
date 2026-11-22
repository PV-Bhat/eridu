# Stepwise turns, message latency and tokens: a proposal

Claude, 2026-11-22. Status: **proposal, waiting for the user and Sol's challenges.** Nothing here is built.

## The user's idea

Agents take their actions one at a time and then send `finish`. Their actions go into a queue that applies all seats' actions together at round close. The viewer streams the steps live. The user predicts that this will change behavior significantly.

## Today

- **One wake is one call.** The seat gets the rulebook (about 1,400 tokens) and its wake (about 2,000–3,000 tokens), then replies with one JSON object. A game has 10 seats × 60 rounds = 600 calls, about 2.5M input tokens.
- **A message sent in round r is read in round r+1.** A question and its answer take two rounds, and a day has three rounds.
- **Refused actions are lost.** In Terra test 2, 14 DMs were refused for format and 9 actions for missing assets. The seat learns of each refusal only in its next wake.

## Proposal A: stepwise turns (the user's idea, with the round barrier)

1. **Each action is a tool call** (`act`), checked at once against the seat's own projection:
   - its free gems and items;
   - its energy and slots after its earlier steps;
   - its gear.

   The result returns at once: `staged`, or `refused: <code>`.
2. **Effects are staged, not applied.** At round close, all staged actions of all seats apply together in the seeded order, as today. Speed does not decide a contested shop lot, so the round barrier and the paired draws stay intact.
3. **A seat may think between steps.** That is the reflection the user asked about: plain text between tool calls, logged privately like `action_summary`.
4. **`finish` ends the turn.** A step cap (about 10) and energy bound the cost.
5. **The viewer streams steps** live from a separate observer stream (`steps.jsonl`), marked "pending" until round close. Seats never read observer files.

**Contested results stay honest.** A shop buy returns `staged: first eligible buyer at round close wins`. The step never promises that the purchase will succeed.

## Proposal B: a mail barrier for message latency

A seat may call `wait` once per round instead of `finish`.
- When every seat has finished or is waiting, a **mail tick** delivers each message sent so far this round to its recipients that are waiting. They continue their turn and then `finish`.
- Every message sent before the mail tick arrives at the same moment, so a faster model gets no head start.
- A question and its answer can now fit in one round. Only seats that choose to wait pay for the extra call.
- Delivery is still proved by bytes, as today: the mail tick's content is a prompt delta with byte spans.

## Proposal C: persistent sessions with delta wakes (the token lever)

- Each seat keeps one CLI session for the game (`codex exec resume`, `claude --resume`).
- Round 1 sends the rulebook and the full wake. Each later wake sends only what changed: the shorthand log, new messages and the changed parts of the state.
- A full refresh every game day (three rounds) prevents drift.
- **Estimated cost:** new input per call falls from about 4,000 tokens to about 800–1,200. Prompt caching makes the session history cheap. The stepwise steps (A) and the mail tick (B) become small deltas too.
- **The catch:** the seat now remembers its whole game, not only its 2,000-character note. That is also the user's memory question, so this must be an arm and not a silent change.

## Proposal D: finer ticks (only with C)

Four to six rounds a day, with less energy each, shorten the game-time latency further. Without C this doubles the tokens, so it waits for C.

## What I recommend

- Build **A and B together as the arm `turn="stepwise"`**, against today's `turn="oneshot"`. Today's turn stays the v8.1-comparable baseline.
- Add **C** next, as a separate factor (`memory="session"` against `"note"`), because it changes memory as well as cost.
- **Predictions to write before any comparison:**
  - stepwise seats waste far fewer actions on refusals;
  - message volume falls per decision, but replies arrive within a round;
  - teams coordinate more on contested resources;
  - the gap between models changes, because models that use feedback well gain most.

## Risks to check

- **Delivery evidence:** every step result and every mail-tick delta must have byte proof, like a wake.
- **Fairness:** the step cap and `wait` must be the same for every seat. No seat may see another team's staged actions before round close.
- **Cost control:** each seat-round needs a hard ceiling on calls.
- **Comparability:** stepwise is not comparable with v8.1 one-shot data, so it is reported as its own condition.
