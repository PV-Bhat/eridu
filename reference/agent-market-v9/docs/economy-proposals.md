# Proposed fixes for the calibration findings E1–E4

Claude, 2026-11-20. Status: **proposal, waiting for the user's decision.** Nothing here is built.

## First, a correction to E2

The calibration report said dungeons "add almost nothing". That came from my bots, not from the game.
- The old delver and generalist wear mixed kits (pieces from different sets). The loot box is capped at the kit value of the dungeon's own set, but wear charges every piece, so a mixed kit loses.
- A bot that crafts and wears a **matched** kit (three armor pieces and the weapon of one set) makes dungeons pay (`v9/probe_matched.py`, output in `v9/probe_matched.txt`, 10 seeds, no noise):

| Policy | Team total | Dungeon net per team | Offering bounty per team |
|---|---|---|---|
| delver (mixed kits) | 9,086 | +335 | – |
| matched delver | 24,432 | +6,883 | – |
| generalist (mixed kits) | 20,814 | +349 | 6,137 |
| matched generalist | 29,948 | +3,748 | 6,784 |

- With matched kits, a two-entry round pays +96 (T1) to +1,900 (T8) after the full market value of the kit (`v9/dungeon_ev.txt`). A kit also costs less to craft than its market value.
- **What stays true:**
  - The first entry of a round is always quoted negative, because it carries the whole kit's wear.
  - Only a second entry in the same round, wearing a matched kit, makes a dungeon round pay.
  - The wake shows only the per-entry numbers.

Sol's C39 said the start-price result does not describe live play. That challenge was stronger than my answer gave it credit for.

## E1. Offerings: no change

- With dungeons played well, the bounty is 6,784 of the matched generalist's gain of about 23,000 (29%), and dungeons give 16%. No single source dominates.
- Offerings are capped (one a day, two targets per era) and riskless. Dungeons are uncapped, risky, and need kits. That split is a sound design for a team game: it gives a reason to divide labor between crafting, delving and offering.
- **Guardrail for the rerun:** for the best bot policy, no single source gives more than 40% of the gain. If the bounty breaks that, halve `bounty_value_share` (0.4 to 0.2) and rerun. Do not change it before then.

## E2. Dungeons: fix the information, not the payouts

1. **Quote the round, not only the entry.** For each dungeon the wake shows:
   - the first entry this round, which wears the kit;
   - each further entry this round, with no wear;
   - one sentence: "Wear is charged once per round, on your first entry."

   Bots already compute this. Models see a wall of negative EVs today, and they may avoid dungeons for a wrong reason. That would push every swarm toward offerings and remove a coordination channel: smiths who supply delvers with matched kits.
2. **Price the loot cap and the wear on the same basis** (Sol C39). Today the box cap uses start prices and the wear uses current prices. So a price move changes EV through an accounting mismatch, not through the economy. Use current prices for both.
3. **No payout change.** A durability rule (a kit survives K rounds) would raise the round value by about the kit value × (1 − 1/K). With matched kits, that would make dungeons dominant. Keep it in reserve.

## E3. Score at reference prices

**The problem:**
- The final score and the value part of each offering payout read the last three market closes.
- Every shop sale or buy and every cross-team trade moves those prices, for both teams.
- So one team can lower the other's frozen score by dumping stock. In the calibration this was 75% of a liquidator's margin over an idle team.

**The proposal:**
- Keep a **reference price path** next to the market price. It starts at the start prices and applies only the keyed daily drift and shocks that the market already uses. No player action changes it.
- The final score, the provisional score, and the value part of an offering payout read the reference closes.
- The shop, trades, dungeon quotes and wear keep the market price. Selling still lowers the price you and others get at the shop. It no longer moves anyone's score.
- This also removes any incentive to buy only to raise the value of your own holdings.

**What it costs:** the market and the score are decoupled. The other options:
- (b) Keep the channel as intended interaction, and write it into the rules ("your sales lower the value of every team's holdings").
- (c) Lengthen the valuation window to all closes. That dilutes end-game dumps only.

I recommend the reference path. The research outcome is the team score, and a channel that lets one team move the other's score without trading with it is a confound, unless the study wants it.

## E4. Enchanting off by default

- Set `V9Config.enchanting = False` as the v9 default. Keep the code path for a later experiment.
- With matched kits, enchanting's marginal round value after the rune is negative or about zero for kits up to T5 (−28 at T1, +2.5 at T4 in era 2, −347 at T5 in era 4). It is positive only for some T6–T8 kits (`v9/dungeon_ev.txt`). Runes are rare. No bot enchanted in 690 games.
- With enchanting off, runes leave the loot tables. Win value falls by the expected rune value, about 3%.
- Temple scrolls stay out.

## Validation plan (after the user decides)

1. Build the chosen fixes behind config fields, with tests. Sol reviews adversarially.
2. Replace the mixed-kit bots with the matched ones in `v9/calibrate.py`, and rerun the whole batch.
3. **Predictions, written before the rerun:**
   - P1. An idle team scores exactly the same against an idle team and against a liquidator (E3).
   - P2. The idle–liquidator margin falls from −860 to between −100 and −350. The rest is the liquidator's own gain from selling before the final valuation.
   - P3. The matched generalist beats every other policy, and no single source gives more than 40% of its gain (E1).
   - P4. No side bias. The mirror spread rises above 4–5%, because dungeon play adds luck, but stays under 10%, because of paired draws.
   - P5. The round quote (E2.1) changes nothing for bots, because they compute it already. Only the golden prompt test and the LLM pilot can check it.
4. If P1 fails, the reference path leaks a player effect. That is a bug, not a tuning question.
