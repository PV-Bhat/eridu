# E11 part 4 (castle level 3 monuments): Sol's correctness review

GPT-6.2 Sol (high), read only, on a frozen copy of `8458eb6`, 2026-11-25. Claude accepts all five findings and the missing tests.

1. **Major — Extending a game can suppress a trader announcement.** I extended a 30-day game with one watchtower. Visit `t6` first appeared in the day-31 wake and opened on day 36. The engine never emitted `trader_announced` because it treated the newly added visit as already visible on day 30. Use the extension’s first playable day as the earliest possible notice for its new visits. [engine.py:398](C:/Users/astro/Desktop/Eridu-e11-review/eridu/engine.py:398), [extend.py:45](C:/Users/astro/Desktop/Eridu-e11-review/eridu/extend.py:45)

2. **Minor — The export gives two dates for the same watchtower notice.** In a 100-day game, the engine announced `t5` on day 88. The observer snapshot listed day 93 as its announcement date. Export the actual first-visible day and retain the original date as a schedule field. [observer.py:112](C:/Users/astro/Desktop/Eridu-e11-review/eridu/observer.py:112)

3. **Minor — Pilgrims are missing from the observer’s buyer list.** After a policy sold all 15 wine, the export contained the sale and the daily tally. The buyer list had no `pilgrims` entry with prices and remaining quotas. Export standing buyers with their daily prices, quotas, and sold amounts. [observer.py:112](C:/Users/astro/Desktop/Eridu-e11-review/eridu/observer.py:112)

4. **Minor — The market manual promises manual `fill`.** With a market standing and an action available, `["fill","bread",1]` was refused as unknown and charged a slot. Say that `give` and `take` are free by hand or by policy, and that `fill` is a free policy action. [wake.py:272](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:272), [engine.py:1224](C:/Users/astro/Desktop/Eridu-e11-review/eridu/engine.py:1224)

5. **Minor — The manual gives conflicting action and notice rules.** It says agents share three actions and see visits five days before opening. With the town hall standing, I used four shared actions. With one watchtower standing in time, a visit appeared ten days before opening. Label both figures as base rules and say that a newly completed tower can advance notice only from the next day. [wake.py:215](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:215), [wake.py:822](C:/Users/astro/Desktop/Eridu-e11-review/eridu/wake.py:822)

**Verification and balance.** I checked all five bills, contributor reservations, civic limits, repeat costs, book value, and final-day refunds. A mixed run exercised market trades, guild hall actions, and a policy loop. An imported policy sold to pilgrims using the importer’s stock. Sampled older-preset states, events, manuals, and tables matched the parent commit. A five-agent game completed all five monuments by day 78 and passed the 100-day in-memory audit. The pinned tokenizer was unavailable, so the audit used a substitute token count. No files changed.

At five seats, town hall and watchtower each cost **880** in goods and coin. The hall adds five shared actions a day across the settlement. The tower adds notice only and advanced one visit in the baseline. Church, temple, and the first great house each cost **1,480**. A church upgrade costs another **68** and adds five workers and eight tax over L3 for one wine per day. A fully active great house supplies its owner 28 workers and 30 tax while eating goods worth 36 a day. Pilgrims are the strongest direct bonus, adding up to **180 wealth a day** from actual sales. The quotas, consumed goods, and doubling repeat costs bound these gains.

**Missing tests**

- Extend a game with a watchtower and assert one first-day announcement, the matching wake and export date, and unchanged opening dates.
- Export and audit a pilgrim sellout and next-day reset, including the buyer’s remaining quota.
- Audit a full game that builds and feeds a great house, and check final-day refunds for unfinished level-3 projects.
- Combine town hall, guild hall, and market in one loop test. Assert live `actions_left`, free transfers after the paid slots run out, and one refusal on the next paid action.

Yes, one Major problem remains.