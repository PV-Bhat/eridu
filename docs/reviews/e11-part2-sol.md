# E11 part 2: Sol's correctness review

GPT-6.2 Sol (high), read only, on a frozen copy of `6e186e2`, 2026-11-25. Claude's verdicts follow the review.

1. **Major. Part 2 rejects part 1 journals with `castle` off.** I replayed a two-day `guild_halls` journal successfully with part 1. Part 2 rejected it with a fingerprint mismatch. The fingerprint hashes changed source and tables for every preset. Keep version-specific replay for existing journals and preserve the old fingerprint for any preset that promises exact compatibility. [runner.py:76](C:/Users/astro/Desktop/Eridu-e11-review/eridu/runner.py:76) · [audit.py:67](C:/Users/astro/Desktop/Eridu-e11-review/eridu/audit.py:67)

2. **Major. Wine leaks into old games.** Every seat starts with a `wine: 0` stock entry. In `full`, a legacy policy successfully sent a tagged wine request and the agent raised `need-wine`. Part 1 refused both. Castle-off machines also accept `["monument", "market"]`. Use preset-specific goods in state, exports, flags and legacy validation, and gate monument expressions and action targets on `castle`. [engine.py:181](C:/Users/astro/Desktop/Eridu-e11-review/eridu/engine.py:181) · [automation.py:97](C:/Users/astro/Desktop/Eridu-e11-review/eridu/automation.py:97) · [automation.py:297](C:/Users/astro/Desktop/Eridu-e11-review/eridu/automation.py:297) · [machine.py:398](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:398) · [observer.py:395](C:/Users/astro/Desktop/Eridu-e11-review/eridu/observer.py:395)

3. **Major. Manual `fill` is missing.** With a market standing and a valid timber request in the wake, `["fill", "timber", 1]` was refused as unknown and used an action. A manual `give` moved the timber and left the request unfilled. Share request selection and fulfillment between manual and policy actions, and charge both zero while the market stands. [engine.py:853](C:/Users/astro/Desktop/Eridu-e11-review/eridu/engine.py:853) · [engine.py:1185](C:/Users/astro/Desktop/Eridu-e11-review/eridu/engine.py:1185) · [machine.py:3273](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:3273)

4. **Major. One agent can block a civic monument for the rest of the game.** One agent paid the full market bill. The market correctly stayed unfinished, but a second agent’s delivery was refused because nothing remained due. The only recovery was the last-day refund. Reserve the final unit for a new contributor when the project still needs one, and show that requirement in the wake. [engine.py:953](C:/Users/astro/Desktop/Eridu-e11-review/eridu/engine.py:953) · [engine.py:1411](C:/Users/astro/Desktop/Eridu-e11-review/eridu/engine.py:1411)

5. **Minor. The tavern’s future reads lose tomorrow’s opening.** After the day’s quota sold out, `trader_announced` returned `false` and `trader_opens_in` returned `-1`. The tavern reopened the next morning as promised. Keep today’s availability at zero and expose tomorrow’s reset to the future reads when another game day remains. [traders.py:72](C:/Users/astro/Desktop/Eridu-e11-review/eridu/traders.py:72) · [machine.py:1646](C:/Users/astro/Desktop/Eridu-e11-review/eridu/machine.py:1646)

6. **Minor. The castle manual and wake give conflicting rules.** The main action text says refused actions always use a slot, but a refused market `take` is free. It says `deliver` works only on orders, but castle and monument deliveries work. The main wealth formula omits project escrow and civic book value, and the wake calls castle and monument deposits “held in orders.” Update those lines for the castle preset. The castle-off machine manual also changed its signal-write wording, so the existing test’s substring checks do not establish byte equality. [wake.py:402](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:402) · [wake.py:609](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:609) · [wake.py:667](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:667) · [wake.py:755](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:755) · [wake.py:1180](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:1180)

### Missing tests

Ten focused tests passed. The 100-day StewardCastle game replayed exactly and passed the export checks in memory. It reached level 3, built both monuments, scored **51,594**, and made **81 tavern sales**. It made zero market transfers, so it proves construction and replay but does not exercise the market benefit. The sampled castle-off bot scores, ordinary engine events, and first wakes matched part 1. The scheduled traders use the original eight goods in the original order for every seed.

- Compare exact castle-off state, manual, wake and event fixtures against part 1. Replay a part 1 journal and test that wine signals, flags and messages are refused.
- Assert exact wealth through deposit, completion and refund. Use two contributors with different goods and coin, and test that a second contributor can rescue a nearly full project. Check that an unlock cannot be used before the close.
- Test manual `fill` before and after the market, plus fixed-list and loop trades after all paid slots are spent. Check listing keeps, policy reserves and that sales and deliveries still cost a slot.
- Check winery upgrade costs and upkeep with and without staffing, including a staffed winery missing one input. Assert the wine stock’s value independently.
- Test tavern reads after sellout and on the final day. Assert actual wine production and tavern sales in the bot test, and audit a short game that uses the market.

Major problems remain.

## Claude's verdicts

1. Rejected: by design. The fingerprint covers all engine source, so a journal replays on its own build only (see the resume-fingerprint rule). Old games replay on their commit.
2. Valid, Major: fix (preset-specific goods in state, exports, flags, requests and validation; gate monument reads and targets on `castle`).
3. Rejected for this change: `fill` was always a policy-only action; a manual `give` never filled requests.
4. Valid, Major: fix (keep the last unit of a bill for a new contributor while the project lacks contributors; show it in the wake).
5. Valid, Minor: fix.
6. Valid, Minor: fix the castle manual and wake. The castle-off language wording change (signal writes during settling) is intended: program steps apply to every machines preset.
Missing tests: add them, including a bot game that uses the market.
