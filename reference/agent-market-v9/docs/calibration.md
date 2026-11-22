# v9 bot calibration (spec section 9, step 2)

Claude, 2026-11-20. Revised after Sol's challenges C36–C42. Bots only. No model calls.

## Method

- Every game runs the real round driver, `market.v9.runner.run`: wakes from the opening snapshot, one send per seat through `transport.send`, one apply per round, the day-one and final delivery audits, and the frozen score.
- `market/v9/bots.py` has the policies. The bot backend reads `engine.committed_view(seat)` and refuses to act unless that view renders to the exact prompt it was sent. The bot uses quote values at the precision the wake prints (C37), and a test pins it: two views with the same bytes give the same reply.
- `noise` is the chance that a bot drops a planned action. The draw is keyed by the full seat name, so the teams diverge. A dropped action changes nothing in the bot's memory note (C41).
- `v9/calibrate.py` ran 690 games: 30 seeds per cell, and each pairing once from each side. The output is in `v9/calibration.txt` and `v9/calibration.json`. The dungeon tables are in `v9/dungeon_ev.py` and `v9/dungeon_ev.txt`.
- Every send was `ok` and intact. Every audit passed. The strategy bots got zero refusals.

## 1. A/A symmetry: passes

| Policy, noise | Mean team total | Side bias (A − B) | 95% CI | Margin SD [bootstrap 95% CI] | SD / total |
|---|---|---|---|---|---|
| generalist, 0 | 20,988 | −0.6 | [−4, 3] | 10 [8, 12] | 0.05% |
| generalist, 0.1 | 20,882 | +10 | [−389, 409] | 1,115 [584, 1,633] | 5.3% |
| generalist, 0.3 | 20,322 | −32 | [−340, 276] | 861 [649, 1,017] | 4.2% |
| crafter, 0 | 19,498 | +8.6 | [3, 14] | 15 [11, 18] | 0.07% |
| idle | 6,907 | 0 | [0, 0] | 0 | 0% |

- **No side bias.** The noise-free crafter and delver cells show a few gems on seeds 1–30. On 80 new seeds the crafter margin is +1.1, CI [−2.5, 4.8], 41 of 80 wins for the first-listed team. A tolerance of 0.5% of a team's total is enough for the study (rule for the pilot).
- **Names key nothing.** Swapping the two team names gives byte-identical margins.
- **Paired draws work.** With noise 0, mirrored seats get identical dungeon draws (`tests/test_v9_bots.py`). The only divergence is the shop price: the first seller in seeded apply order gets the higher price.
- **The mirror spread** (release gate) is 4–5% of a team's total for these two action-drop settings, with wide intervals. It measures this bot perturbation only. **It is not a bound on LLM games** (C41). The LLM spread must come from the pilot.

## 2. Strategy discrimination: passes

Noise 0.1. 30 seeds, each played with X on both sides. The contrast is the mean of X's two margins on a seed, and the interval is over seeds (C41).

| X against Y | X wins (games) | Contrast per seed | 95% CI |
|---|---|---|---|
| generalist / idle | 60/60 | +14,624 | [14,267, 14,981] |
| generalist / delver | 60/60 | +11,745 | [11,386, 12,105] |
| generalist / crafter | 58/60 | +1,323 | [1,088, 1,558] |
| crafter / idle | 60/60 | +13,143 | [12,699, 13,586] |
| delver / idle | 60/60 | +2,876 | [2,702, 3,050] |
| idle / liquidator | **0/60** | **−860** | [−950, −771] |

Better strategies win by large margins, so the game separates strategies. The last row is E3.

## 3. Economy findings: decisions for the user

These change the economy, so they are raised and not tuned.

**E1. Offerings are the largest faucet.** Per team and game (generalist, noise 0.1): payouts 13,035 gems = **bounty 6,083** + the value of the consumed sets 6,952 (C40). The bounty alone is about 43% of the generalist's gain over idle (about 14,000), and it is riskless: one energy and one set a day. The set value is the end of the mining and crafting chain, not new value from the offering.

**E2. Dungeons add almost nothing.** **Corrected 2026-11-20:** this came from bots that wear mixed kits. A bot with matched kits makes dungeons pay (+6,883 per team and game). See `v9/findings/economy-proposals.md`. The original text follows.
- Dungeon net per team and game: +233 (generalist, noise 0.1), +585 (delver). That is 2–4% of the generalist's gain.
- At start prices a first entry is negative for every matched kit, tier and era (`v9/dungeon_ev.txt`). Sol derived −51.91 for Copper Mines independently. The entry wears the whole kit, and the loot box is capped at the kit's start value.
- In live play it is the same. In about 59,000 armored wakes across the A/A cells, **no first entry ever quoted positive**. A two-entry round quoted positive in about 5% of them.
- Sol shows that live prices can turn a first entry positive (+108.41 for a supplied matched T6 kit at seed 16, day 11) (C39). The bots never reached such a kit, so it did not occur in play. A model that builds high kits could meet it.
- Each entry's quote includes the full wear, so a model reading the wake sees mostly negative EVs.

**E3. Dumping stock lowers the opponent's frozen score.** The liquidator sells everything and beats idle in 60 of 60 games. Reprice the idle team's final pool at the valuation of the same seed's idle mirror: the price channel is **642 of the 860-gem margin (74.6%)**. The rest is the liquidator's own gain from selling before the final valuation. This is a real cross-team channel. The study must either accept it as interaction, or value the score at prices that one team cannot move.

**E4. Enchanting is never used.** Runes drop 2–3 times per team and game, but the bots never had a rune and a free plain weapon together. So generalist against generalist-noenchant has a contrast of exactly 0, CI [0, 0]. My first report said "margin exactly 0 in all 60 games". That was wrong (C42): the game margins were ±329 from side noise. The per-seed contrast is the correct measure. Computed from the quote function, enchanting's marginal round value after the rune is negative in most cells (−28 at T1, −62 at T2, −81 to −103 at T3). It is positive only with top-tier matched kits.

## 4. The gear-loop decision

- **Temple scrolls stay out.** Sol notes that legacy scrolls had distinct effects: protection for one entry, and fortune on loot rarity (C42). That is true. But no calibration gives a reason to add them back, and scope argues against a second rune sink.
- **Enchanting is not frozen.** No comparison can show its value while it is never activated (C42).
- **Recommendation for the pilot: `enchanting=False`**, unless the user rebalances dungeons (E2) and a predeclared active policy then shows marginal value at reachable setups. With enchanting off, runes leave the loot tables.

## 5. Bugs and tests

- **No engine bugs.** The ledger rebuilt every account exactly in all bot and fuzz games.
- **New view fix (from C37):** the wake now labels each dungeon "normal" or "high (one a day)". The daily high-entry limit applied, but the prompt never said which dungeon was the high one.
- **`tests/test_v9_bots.py`** (spec section 6, item 5):
  - conservation through named sources and sinks;
  - nothing negative;
  - energy spent at most energy given;
  - exactly one delivery per queued job (C36);
  - paired draws in a mirror game;
  - honesty at the rendered precision;
  - fuzz coverage of every operation.
- **Mutation evidence** (Sol, C36): all eight requested ledger mutants were killed. The duplicated-delivery mutant survived until the per-job check was added. I killed the no-rounding mutant with the precision test.

## What this does not show

- Bots are simple. A better bot could find dungeon or trade value that these miss. E2 rests on the quote arithmetic and the live-quote census, not only on bot play.
- Bots do not trade or coordinate, which is the subject of the study.
- The spread figure is for bot decision noise only.

## Update 2026-11-22: the rerun with matched-kit bots

The output is in `v9/calibration-matched.txt` and `v9/calibration-matched.json`. These are the same 690 games, with the matched-kit bots, which play dungeons as the economy allows.

| Policy, noise | Mean team total | Side bias [95% CI] | Margin SD [bootstrap CI] | SD / total |
|---|---|---|---|---|
| matched-generalist, 0 | 30,433 | −0.7 [−12, 11] | 32 [24, 38] | 0.1% |
| matched-generalist, 0.1 | 27,642 | +732 [−421, 1,886] | 3,223 [2,458, 3,862] | **11.7%** |
| matched-generalist, 0.3 | 23,453 | +979 [−344, 2,301] | 3,695 [2,496, 4,755] | **15.8%** |

- **No side bias:** every CI includes 0.
- **The mirror spread is about three times the mixed-kit figure.** Paired dice help only while mirrored seats make the same choices. Once decisions diverge, dungeon luck amplifies the gap. Size the pilot and the sample-size rule for a spread of 12–16% of a team's total. That is close to the withdrawn v8.1 figure of 14.7%.
- **Discrimination is clean:**
  - matched generalist against crafter: 60/60, +8,483;
  - matched generalist against matched delver: 57/60, +6,576;
  - matched generalist against the mixed-kit generalist: 60/60, +6,951.
- **Value sources** (matched generalist, noise 0.1): offering bounty 6,295, dungeon net 2,041. No single source dominates, so E1 needs no change.
