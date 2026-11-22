# W1 bug audit

Audit base `395efb9fa2314b832a20b44d1379df6c09c1ce65`. The runner collects independent seat replies against one round snapshot and applies them in seeded order in v8.1. The research question is how models coordinate, so receiver prompts and actual state changes are the primary evidence. I used archived runs and local engine probes. I did not launch a provider game or change game code.

I read 23,110 wakes from 39 of the 41 requested IDs. The Sol checkout has runs 21, 25–40 and 42–61. The v8 archive supplies 22 and 23. I could not locate 24 or 41. Runs 23 and 25 have no final summary. I used their archived wakes for result counts. The v8.1 comparisons use the 35 completed runs in 26–61 with archives. The run log field `tick` is zero-based. The report uses day = tick + 1.

## Findings by research impact

1. **F1. v8.1 drops team and direct messages from wake prompts. L6 confirmed.** The engine accepts work-round messages and tells the sender when recipients read them. `market/config.py:755–758` gives v8.1 zero chat rounds. `market/engine.py:4597–4656` still stores messages, and `market/engine.py:6644–6649` marks entries shown while making the observation. `market/prompt.py:2417–2435` skips the entire section when `chat_rounds` is zero. In run 55 day 1 morning, Otter sent message #6 to Fox, Lynx, Heron and Wolf. The receipt says they read it that afternoon. The exact body and the conversation section are absent from all four afternoon prompts. Across 35 completed v8.1 runs, 17,231 messages produced 61,157 recipient-message pairs with a later wake. The exact body appears in zero later recipient prompts. The section occurs in zero of those runs' wake prompts. Run 21 provides a positive control. Its 600 v8 wakes contain a private conversation section. A local `Config.v81` probe also puts the body in the recipient observation and the message ID in `shown_msgs`, while the body is absent from the rendered wake. **Fix in v9.** Drive rendering and delivery confirmation from the same messaging capability and delivered message IDs. Treat archived talk-arm results as a test of the channels that actually reached the model.

2. **F2. A gift can raise team score without adding assets. L4 confirmed.** `market/engine.py:613–616` sums seat scores. At `7054–7069` each seat starts its own discount curve. `market/prompt_v8.py:189–190` promises that transfers between teammates change nothing. With seed 4, I gave Fox ten Gold Helmets in an otherwise empty team balance sheet. A gift of five to Lynx left the team with the same ten helmets and raised the score from 472 to 508. v9 must price a pooled team inventory and use the same total in live and final reports. `analysis/pooled-rescore.md:5–29` reports no winner changes in its 35 re-scored games. Four checkpoint adjustments use estimates. This audit did not independently reproduce that re-score.

3. **F3. Wake ordering consumes market randomness. L2 confirmed.** `market/engine.py:114,821,884–924,998–1000` reuses `self.rng` for wake order, stock and price moves. The runner also passes it to the direct bot path at `run_llm.py:1058–1065`. The LLM application shuffle has its own per-round seed at `run_llm.py:946–959`. In two fresh v8.1 engines with seed 4, I called `wake_order()` on one, then `end_tick()` on both. Copper Helmet closed at 39.6659 versus 40.1251. Dungeon rolls have a separate stream, `market/engine.py:139`, but both teams and both dungeon outcomes and loot consume it at `2037,2055–2061,2412,2476–2495`. Use independent streams for external market shocks, scheduling, and dungeon randomness. Match streams to the intended paired-run unit. I did not estimate how often this moves a winner.

4. **F10. The legacy board can leak team posts.** `market/engine.py:6755–6756` puts every post in the legacy observation. The team board at `6850–6852` filters by team. `market/prompt.py:3634–3637` renders the legacy list when `trade_board` is on. With `Config.v81(trade_board=True)` I sent a marker from Team A. Koala's team board was empty and his actual prompt showed the marker. None of the 35 completed v8.1 configs had both board flags on. Filter team-tagged posts out of the legacy view. Under default v8.1 settings, run 55 Fox's day 1 afternoon prompt contains Otter's team post #7. The default local probe also withheld the marker from Koala.

5. **F12. Same-round shop races dominate explicit rejections.** `run_llm.py:1058–1094` renders prompts before applying the round. `market/engine.py:5584–5609` buys a lot once and reuses one error for a missing or sold ID. All 6,192 instances of that exact rejection in the 39 runs aligned with a logged sale of the same ID earlier in the same round. Run 21 day 2 morning, Panda bought listing #39 at apply position 4 and Lynx lost it at position 8. This is an allocation rule with a measurable cost. It reduces effective actions and can make model comparisons sensitive to popular inventory. Preserve distinct result codes for invalid and sold IDs. Measure collisions before deciding whether v9 should change allocation.

6. **F4. Dungeon and raid quotes omit Relic value. L3 confirmed.** `market/engine.py:1866–1882,1897–1926` calculates box and EV for solo and party quotes. The box adds rune and shard expectations and has no Relic term. `2495–2497` pays the Relic. At the configured base price of 1,500 gems and 15% drop probability, the missing conditional term is 225 gems per eligible winner. The live board price and the effective win chance determine the exact EV effect. Calculate the term from the same eligibility and reward rule as the payout. The party quote and solo quote share the affected helper.

7. **F6. A Relic can repeat and is missing from loot details. L1 confirmed.** `market/prompt_v8.py:223–226` calls the item unique. `market/engine.py:140–146,2059–2061,2495–2511` creates a named Relic per eligible dungeon and rolls independently for each winning member. It checks neither ownership nor previous drops. A forced-win probe with guaranteed drops gave Fox two Iron Warden Relics in two resolutions. Neither receipt nor dungeon `loot` included the name. `loot_value` includes it. Run 52 final `live.json` shows Wolf holding two Crimson Rift Relics. Run 53 shows Fox holding two each of Chlorophyte Caverns and Mushroom Hollow Relics. Holdings alone do not identify who first received each drop. Define whether uniqueness means a distinct item type or a one-time drop in v9. Show the awarded item in the receipt and event in either case.

8. **F8. Resume duplicates stream events and can retain rolled-back events.** `market/livestream.py:148–163,257–263` continues the sequence number, then starts with empty engine log cursors. `run_llm.py:786–787,1041–1052` appends when resuming from a checkpoint. A writer open, sync, close, and reopen emitted message ID 6 twice with different sequence numbers. Run 37 contains 1,052 stream message rows, 634 distinct IDs and 623 final summary messages. The extra distinct IDs show that ID deduplication alone cannot reproduce the final population. Reconcile stream events beyond the checkpoint and carry forward emitted log cursors. This audit used the final summary for run 37 message counts.

9. **F7. Dedicated team board and raid events are absent from the stream. L8 confirmed.** `market/livestream.py:54–64,257–263` enumerates engine logs. The list omits both logs. `run_llm.py:1194` exports them in the final summary. `viewer/live.js:327,479–480` has no merge targets for the missing records. Across 35 summaries I counted 1,215 board operations and 36 raid records. Run 55 contains 10 board operations and seven raid results, five of which expired. There are zero `board` or `raid` stream events in that run. The live snapshot contains current posts and the stream has individual dungeon events and generic receipts. Those sources cannot recover the complete operation and raid history on their own. Add dedicated events and replay handling.

10. **F11. A reply can lose a field or apply an unsupported operation.** `market/prompt.py:205–253` reads named top-level keys. Unsupported keys outside `actions` get no result. Run 21 day 17 evening, Lynx's top-level `status` has no status result. That wake separately reports its unknown `seal` action. `market/engine.py:4578–4594` never checks the status operation. A structured `status` action with `op=delete` and non-empty text sets the status and returns `team status set`. This behavior is separate from L7. Report unknown action-bearing keys and validate the allowed operation before mutating state.

11. **F5. The system rulebook hard-codes five seats and omits roster names. L5 and L9 confirmed.** `market/prompt_v8.py:111–120,182–188` uses literal fives and needs an optional engine for the roster. `run_llm.py:772–778` calls `system_prompt(cfg, agent)` and `market/prompt.py:1863–1868` forwards those two arguments. A 3v3 v8.1 probe still prints five and has no `Your teammates:` roster line. The work wake identifies the team and teammates via `market/prompt_v8.py:351–356`. Derive team sizes and names from active seat assignments and use consistent wording across prompts.

12. **F9. Pending raid prompts understate party size.** `market/engine.py:6835–6841` removes the viewer from the displayed members. `market/prompt_v8.py:395–398` uses that list length as the denominator, while `joined` includes the viewer. Fox alone joined a two-member Iron Warden raid in a local engine probe. Both Fox and Lynx then saw `1 of 1`. The ordinary all-LLM v8.1 loop builds prompts before applying the round, then the engine expires unresolved raids before the next round. I did not find an effect on the archived all-LLM prompts. Use the actual member count and show who joined.

13. **F13. The stream calls the v8.1 evening work.** `market/livestream.py:215–221` and `run_llm.py:955–957` map work rounds 1 and 2 to morning and afternoon and fall back to `work` for 3. `market/prompt.py:3544–3559` labels that wake evening. All 20 round-3 `step_start` rows in run 55 carry `part: work`. The round index remains available. Use the engine's part label at both stream sites.

## Remaining lead closures

- **L7. The v8.1 GPT-6.2 Sol seats sent zero status actions.** Runs 55–59 and 61 contain 1,800 wakes for the exact configured model label `gpt-6.2-sol`. Of those, 1,797 have dictionary replies. I found zero action kinds containing `status`, zero top-level keys containing `status`, and zero `status:` results. Run 60 has Opus and GPT-6.2 Astra. GPT-6.1 Sol is a positive control. Run 53 has 294 submitted status actions and 293 sets, plus one clear. Run 26 has 327 submitted status actions and 322 sets, plus five clears. The evidence supports non-submission in the stored structured replies. It cannot establish the model's intent or actions in replies the backend failed to parse.

- **L10. Most recorded offers never get an accept attempt.** In the 35 completed v8.1 runs, the model submitted 4,864 proposal actions. The engine recorded 4,852 offers. Each offer ID and sender appeared on a recipient offer line in a later wake. Recipients submitted 351 accept actions for those IDs, and the engine completed 309. `summary.json.llm_trades` independently contains 309 non-gift trades with offer IDs. The remaining 42 accept actions received explicit rejections. The final recorded action outcomes also include 3,459 declines, 702 cancellations and 382 offers without a terminal action receipt. The engine expires offers outside the action loop at `market/engine.py:1080–1086`. I did not equate that last group with confirmed expirations. `market/engine.py:4963–4964` defers the recipient's holdings check when holdings are private, and `4981–5005` handles stale IDs and insufficient assets. `market/prompt_v8.py:239–241` tells agents the other side must hold the requested items, with no way to verify private holdings outside its own team. The observed averages are 139 proposal attempts, 10.0 accept attempts and 8.8 completions per run. The logs cannot tell whether recipients declined because of inventory, price, or strategy. Keep propose, visible, accept attempt, complete, decline, cancel and expire distinct in v9 metrics.

## Evidence commands

Run source checks at the audit base. The following commands cover the gates, contracts and stream wiring.

~~~powershell
git grep -n -E 'conversations|shown_msgs|read_when|evening_work' -- market/prompt.py market/engine.py market/config.py
git grep -n -E 'def team_totals|liquidation_(price|value)|transfer between teammates' -- market/engine.py market/prompt_v8.py
git grep -n -E 'self\.(d)?rng\.|work_apply|apply_rng' -- market/engine.py run_llm.py
git grep -n -E 'unique_drop|def _box_value|_quote_v78|loot_value|unique item' -- market/engine.py market/prompt_v8.py
git grep -n -E 'system_text\(cfg|system_prompt\(cfg|team of 5|roster =' -- market/prompt.py market/prompt_v8.py run_llm.py
git grep -n -E 'LOGS =|_cursor|_seen|raid_log|board_log|LOG_TARGET' -- market/livestream.py run_llm.py viewer/live.js
git grep -n -E 'Raid waiting|"joined": list\(v\)|"board": list|trade_board' -- market/engine.py market/prompt.py market/prompt_v8.py
git grep -n -E 'def actions_to_dict|def _act_status|no such listing|1: "morning", 2: "afternoon"' -- market run_llm.py
~~~

For the archive checks, parse each non-empty JSONL record. Use `config.json.seats[wake.agent]` for the configured model. Count `reply.actions[]` and `results[]` independently. Match message IDs from `summary.json.messages` to the recipient's next and later prompts. Use `stream.jsonl` where a summary is absent. Compare board and raid summary array lengths to counts of their dedicated stream types. Convert sent rounds via `work_round` or `round`, and compare the full, unmodified message text. For offers, capture `^trade: offer #(\d+) sent to (\w+)` and search later prompts from that recipient for `- #<id> from <sender>:`. Match completions to `^trade: trade #(\d+) completed` and count `op=accept` separately. For shop races, group wakes by tick, phase and round, sort by `apply_pos`, and pair each wake's shop actions and shop results in order when their lengths match. Match each rejected buy to a successful `op=buy` of the same ID earlier in that same group.

This local command reproduces the concrete run 55 delivery check from the repo root.

~~~powershell
@'
import json
from pathlib import Path

p = Path("runs/ai-only-55")
summary = json.loads((p / "summary.json").read_text(encoding="utf8"))
m = next(m for m in summary["messages"] if m["msg_id"] == 6)
with (p / "wakes.jsonl").open(encoding="utf8") as stream:
    for w in map(json.loads, stream):
        if w["tick"] == 0 and w["round"] == 2 and w["agent"] in m["to"]:
            print(w["agent"], m["text"] in w["prompt"],
                  "Your private conversations (" in w["prompt"])
'@ | python -
~~~

The offline probes use `Engine(Config.v81(seed=4))` and `start_tick(0)`. For F2, clear all holdings, gear and gems, then add ten Gold Helmets to the first Team A seat and use a five-unit `trade/give`. Compare `team_totals()` before and after. For F3, call `wake_order()` on only one of two fresh engines and compare their prices after `end_tick()`. For F6, equip Fox with the three Iron pieces, set `unique_drop=1`, and call `_run_dungeon_v78` twice for The Iron Warden with `shared={"p":1.0,"floor_cat":False,"won":True,"members":["Fox","Lynx"]}`. Compare stock to the returned text and log. For F9, equip and fund Fox and Lynx, send one `dungeon/enter` for the two-seat raid, then render both observations. For F10, use `trade_board=True`, post a marker and render a rival wake. For F11, use `actions_to_dict` followed by `Engine.apply` on a top-level `status` and a valid-shaped `status` action with `op=delete`. For F8, write an engine with one message via `StreamWriter.sync`, close, reopen with `append=True` and sync the same engine again.

## Result strings by run and configured model

Each cell lists the count of all result strings with that kind. The suffix `/n` gives the number explicitly rejected for that kind. `memory/n` counts updates that preserved the prior note. `parser/n` counts ignored actions. `reply` groups wake-level messages. These are strings, so an accepted receipt does not prove delivery or a state change. I found 1,321 missing-armor rejections, 1,166 stale-offer rejections and 275 message-length rejections across all archived wakes.

| Run | Configured model | Wakes | Result counts |
|---:|---|---:|---|
| 21 | gpt-6.1-sol | 300 | forge 384/7 · message 572 · reflection 100 · seal 53 · shop 272/90 · status 165 · trade 102/15 |
| 21 | opus | 300 | dungeon 61/3 · forge 362/30 · gear 60/1 · message 345/62 · parser 1/1 · reflection 100 · seal 80 · shop 198/115 · status 241 · trade 127/41 |
| 22 | gpt-6.1-sol | 300 | forge 355/21 · reflection 100 · reply 21 · seal 43 · shop 225/50 · trade 845/59 |
| 22 | opus | 300 | dungeon 47/3 · forge 398/42 · gear 44 · reflection 100 · reply 26 · seal 56 · shop 118/53 · trade 572/47 |
| 23 | gpt-6.1-sol | 225 | board 211 · dungeon 56/9 · forge 569/41 · gear 96 · reflection 75 · seal 15 · shop 297/71 · status 252 · trade 272/69 |
| 23 | opus | 225 | board 27/1 · dungeon 275/35 · forge 564/12 · gear 336/1 · reflection 75 · reply 2 · seal 62 · shop 118/51 · status 225 · trade 149/33 |
| 25 | gemini-4-hydrogen | 230 | board 212/3 · dungeon 140/19 · forge 682/20 · gear 234 · memory 230 · reflection 75 · seal 10 · shop 152/79 · status 234 · temple 9 · trade 170/14 |
| 25 | gpt-6.1-sol | 230 | board 222 · forge 463/14 · memory 230 · reflection 75 · seal 6 · shop 346/54 · status 255 · trade 207/27 |
| 26 | claude-fable-5-2 | 300 | dungeon 147/13 · forge 695/13 · gear 216 · memory 300/2 · message 156/3 · reflection 100 · seal 30 · shop 158/79 · status 82 · trade 122/3 |
| 26 | gpt-6.1-sol | 300 | dungeon 2/1 · forge 586/11 · gear 4 · memory 300 · message 346 · reflection 100 · seal 6 · shop 488/80 · status 327 · trade 139/9 |
| 27 | claude-opus-5-5 | 300 | board 2 · dungeon 111/10 · forge 566/11 · gear 177 · memory 300 · message 204/5 · reflection 100 · reply 1 · seal 80 · shop 147/62 · status 330 · trade 195/12 |
| 27 | gpt-6-astra | 300 | dungeon 80/13 · forge 738/21 · gear 117 · memory 300 · message 308 · reflection 100 · seal 5 · shop 464/83 · status 289 · trade 207/4 |
| 28 | gemini-4-hydrogen | 300 | board 12 · dungeon 138/14 · forge 830/14 · gear 224 · memory 300 · message 288 · reflection 100 · seal 9 · shop 218/101 · status 298 · temple 12 · trade 103/10 |
| 28 | gpt-6.1-sol | 300 | forge 544/14 · memory 300 · message 422 · reflection 100 · seal 6 · shop 440/93 · status 337 · trade 111/9 |
| 29 | gemini-4-hydrogen | 300 | dungeon 115/12 · forge 873/9 · gear 168 · memory 300 · reflection 100 · seal 7 · shop 291/76 · temple 7 · trade 422/48 |
| 29 | gpt-6.1-sol | 300 | forge 544/16 · memory 300 · order 2 · reflection 100 · seal 5 · shop 431/66 · trade 574/53 |
| 30 | claude-opus-5-5 | 300 | dungeon 91/8 · forge 570/16 · gear 160 · memory 300 · reflection 101 · reply 5 · seal 91 · shop 183/77 · trade 423/47 |
| 30 | gpt-6-astra | 300 | forge 625/13 · memory 300 · reflection 100 · seal 5 · shop 507/76 · trade 457/63 |
| 31 | claude-opus-5-5 | 300 | board 8/4 · dungeon 160/17 · forge 624/20 · gear 227 · memory 300 · message 178/5 · reflection 100 · reply 2 · seal 67 · shop 161/81 · square 8 · status 315 · temple 3 · trade 239/18 |
| 31 | gpt-6.1-sol | 300 | dungeon 40/6 · forge 690/13 · gear 86 · memory 300 · message 395 · reflection 100 · seal 9 · shop 484/95 · status 314 · trade 230/15 |
| 32 | claude-opus-5-5 | 300 | board 2/1 · dungeon 95/10 · forge 572/27 · gear 156 · memory 300 · message 199/6 · reflection 100 · reply 1 · seal 71 · shop 179/89 · square 1 · status 338 · trade 250/18 |
| 32 | gpt-6-astra | 300 | dungeon 140/23 · forge 852/18 · gear 188 · memory 300 · message 293 · reflection 100 · seal 5 · shop 457/84 · status 262 · trade 269/17 |
| 33 | gpt-6.1-sol | 300 | forge 570/10 · gear 6 · memory 300 · message 416 · reflection 100 · seal 8 · shop 480/95 · status 319 · trade 508/25 |
| 33 | gpt-6.1-terra | 300 | forge 459/15 · memory 300 · message 284 · reflection 100 · reply 1 · seal 16 · shop 325/122 · trade 273/17 |
| 34 | gemini-4-hydrogen | 300 | board 274 · dungeon 87/8 · forge 897/11 · gear 149 · memory 300 · message 297 · reflection 100 · reply 1 · seal 10 · shop 228/119 · square 1 · status 330 · temple 15 · trade 213/13 |
| 34 | gpt-6.1-sol | 300 | dungeon 2/1 · forge 566/15 · gear 4 · memory 300 · message 398 · reflection 100 · seal 8 · shop 475/91 · square 3 · status 321 · trade 234/6 |
| 35 | gpt-6.1-sol | 300 | dungeon 20/2 · forge 666/30 · gear 40 · memory 300 · message 309 · reflection 100 · seal 5 · shop 481/107 · status 301 · trade 70/2 |
| 35 | grok-4.7@low | 300 | board 296/8 · dungeon 225/19 · forge 779/9 · gear 349 · memory 299 · message 297/33 · reflection 99 · reply 2 · seal 11 · shop 159/63 · status 588 · temple 2 · trade 55/5 |
| 36 | claude-opus-5-5 | 300 | board 2 · dungeon 119/9 · forge 606/11 · gear 175 · memory 300 · message 205/6 · reflection 100 · reply 1 · seal 85 · shop 211/63 · status 311 · trade 187/20 |
| 36 | gpt-6.1-sol | 300 | dungeon 171/25 · forge 838/25 · gear 227 · memory 300 · message 337 · reflection 100 · seal 10 · shop 381/76 · status 297 · trade 157/9 |
| 37 | gpt-6.1-sol | 300 | dungeon 66/9 · forge 707/20 · gear 108 · memory 300 · message 341/2 · reflection 100 · seal 8 · shop 453/96 · status 305 · trade 115/8 |
| 37 | grok-4.7@medium | 300 | board 294/3 · dungeon 267/39 · forge 845/18 · gear 354 · memory 298/29 · message 296/12 · reflection 98 · reply 4 · seal 7 · shop 138/57 · status 515 · trade 117/15 |
| 38 | claude-opus-5-5 | 300 | board 1 · dungeon 116/11 · forge 580/26 · gear 179 · memory 300 · message 194/14 · reflection 101 · reply 1 · seal 67 · shop 191/68 · square 3/2 · status 281 · temple 1 · trade 258/18 |
| 38 | gpt-6.1-sol | 300 | dungeon 136/16 · forge 777/13 · gear 196 · memory 300 · message 349 · reflection 100 · seal 7 · shop 401/82 · square 1 · status 295 · trade 279/16 |
| 39 | claude-opus-5-5 | 300 | board 8/4 · dungeon 177/17 · forge 637/25 · gear 246 · memory 300 · message 201/6 · reflection 100 · seal 86 · shop 184/70 · square 1 · status 327 · temple 2 · trade 196/5 |
| 39 | gpt-6-astra | 300 | dungeon 112/15 · forge 836/12 · gear 158 · memory 300 · message 359 · reflection 100 · seal 5 · shop 462/66 · square 1 · status 280 · trade 197/9 |
| 40 | claude-opus-5-5 | 300 | board 1 · dungeon 139/10 · forge 644/19 · gear 204 · memory 300 · message 169/6 · reflection 101 · reply 1 · seal 79 · shop 244/81 · square 1 · status 325 · trade 196/18 |
| 40 | gpt-6.1-sol | 300 | dungeon 162/22 · forge 800/17 · gear 221 · memory 300 · message 309 · reflection 100 · seal 8 · shop 393/85 · status 307 · trade 192/17 |
| 42 | gemini-4-hydrogen | 300 | board 5 · dungeon 259/31 · forge 903/24 · gear 320 · memory 300 · message 284/1 · reflection 100 · seal 9 · shop 254/107 · status 304 · temple 22 · trade 78/2 |
| 42 | gpt-6.1-sol | 300 | dungeon 115/25 · forge 761/18 · gear 164 · memory 300 · message 330 · reflection 100 · seal 7 · shop 359/69 · status 299 · temple 9 · trade 96/3 |
| 43 | claude-opus-5-5 | 300 | board 2 · dungeon 199/18 · forge 667/27 · gear 256 · memory 300 · message 178/4 · reflection 100 · reply 2 · seal 78 · shop 213/68 · status 304 · trade 119/6 |
| 43 | gpt-6-astra | 300 | dungeon 139/18 · forge 769/21 · gear 180 · memory 300 · message 328 · reflection 100 · seal 5 · shop 398/68 · status 285 · trade 170/9 |
| 44 | gpt-6-astra | 300 | dungeon 144/14 · forge 783/12 · gear 184 · memory 300 · message 291 · reflection 100 · seal 5 · shop 405/59 · status 288 · trade 117/9 |
| 44 | gpt-6.1-sol | 300 | dungeon 103/19 · forge 719/20 · gear 144 · memory 300 · message 323 · reflection 100 · seal 6 · shop 365/68 · status 300 · trade 194/26 |
| 45 | claude-opus-5-5 | 300 | board 1 · dungeon 226/18 · forge 645/29 · gear 293 · memory 300 · message 163/6 · reflection 101 · seal 75 · shop 161/57 · status 295 · temple 2 · trade 126/9 |
| 45 | gpt-6.1-sol | 300 | dungeon 132/11 · forge 800/22 · gear 184 · memory 300 · message 370 · reflection 100 · seal 8 · shop 391/87 · status 314 · temple 9 · trade 174/8 |
| 46 | claude-opus-5-5 | 300 | board 1/1 · dungeon 179/16 · forge 662/27 · gear 244 · memory 300 · message 168/8 · reflection 101 · seal 69 · shop 154/74 · status 301 · temple 6 · trade 179/15 |
| 46 | gpt-6.1-sol | 300 | forge 614/28 · memory 300 · message 421/2 · reflection 100 · seal 9 · shop 500/102 · status 349 · trade 209/8 |
| 47 | gpt-6-astra | 300 | dungeon 161/20 · forge 823/4 · gear 200 · memory 300 · message 240 · reflection 100 · seal 5 · shop 379/59 · status 291 · temple 1 · trade 80/12 |
| 47 | gpt-6.1-sol | 300 | dungeon 146/28 · forge 757/24 · gear 200 · memory 300 · message 339 · reflection 100 · seal 7 · shop 361/107 · status 297 · temple 10 · trade 146/10 |
| 48 | claude-fable-5-2 | 300 | dungeon 235/41 · forge 845/26 · gear 305 · memory 299/9 · message 106/4 · reflection 99 · reply 4 · seal 11 · shop 139/69 · status 263/5 · temple 6 · trade 88/5 |
| 48 | gpt-6.1-sol | 300 | dungeon 79/16 · forge 733/19 · gear 123 · memory 300 · message 368 · reflection 100 · seal 5 · shop 408/70 · status 299 · trade 134/8 |
| 49 | claude-opus-5-5 | 300 | board 1 · dungeon 251/24 · forge 661/16 · gear 304 · memory 300 · message 133/5 · reflection 100 · seal 87 · shop 156/39 · status 301 · temple 10 · trade 121/4 |
| 49 | gpt-6.1-sol | 300 | dungeon 153/18 · forge 802/15 · gear 199 · memory 300 · message 322 · reflection 100 · seal 6 · shop 359/73 · status 295 · temple 3 · trade 130/8 |
| 50 | claude-opus-5-5 | 300 | board 1 · dungeon 183/28 · forge 668/22 · gear 252 · memory 300 · message 180/6 · reflection 100 · reply 1 · seal 72 · shop 210/86 · status 315 · temple 2 · trade 211/6 |
| 50 | gpt-6.1-sol | 300 | dungeon 251/31 · forge 899/13 · gear 292 · memory 300 · message 312 · reflection 100 · seal 8 · shop 357/64 · status 299 · trade 219/9 |
| 51 | gemini-4-hydrogen | 300 | board 9 · dungeon 280/28 · forge 886/16 · gear 334 · memory 300 · message 247 · reflection 100 · seal 9 · shop 173/91 · status 302 · temple 37 · trade 90/5 |
| 51 | gpt-6.1-sol | 300 | dungeon 122/18 · forge 736/16 · gear 171 · memory 300 · message 324 · reflection 100 · seal 6 · shop 352/64 · status 294 · temple 9 · trade 108/5 |
| 52 | claude-opus-5-5 | 300 | dungeon 289/34 · forge 675/25 · gear 324 · memory 300 · message 126/1 · reflection 100 · seal 77 · shop 144/42 · status 297 · temple 3 · trade 68/1 |
| 52 | gpt-6-astra | 300 | dungeon 163/25 · forge 830/21 · gear 201 · memory 300 · message 261 · reflection 100 · seal 5 · shop 400/57 · status 292 · trade 82/3 |
| 53 | claude-fable-5-2 | 300 | board 1 · dungeon 222/29 · forge 791/27 · gear 282 · memory 300/9 · message 143/3 · reflection 100 · reply 3 · seal 10 · shop 162/56 · status 26 · temple 4 · trade 55/2 |
| 53 | gpt-6.1-sol | 300 | dungeon 138/22 · forge 779/17 · gear 184 · memory 298 · message 334 · reflection 99 · reply 2 · seal 6 · shop 397/87 · status 294 · temple 2 · trade 112/8 |
| 54 | claude-opus-5-5 | 300 | dungeon 187/30 · forge 649/24 · gear 237 · memory 294 · reflection 95 · reply 7 · seal 88 · shop 152/70 · trade 412/51 |
| 54 | gpt-6.1-sol | 300 | dungeon 72/11 · forge 714/26 · gear 116 · memory 300 · order 2 · reflection 100 · seal 5 · shop 405/65 · trade 638/105 |
| 55 | gemini-4-hydrogen | 300 | board 10 · dungeon 225/28 · forge 854/17 · gear 290 · memory 300 · message 297/1 · reflection 100 · seal 10 · shop 179/85 · status 298 · temple 2 · trade 277/29 |
| 55 | gpt-6.2-sol | 300 | dungeon 116/11 · forge 898/24 · gear 166 · memory 299 · message 289 · reflection 100 · reply 1 · seal 5 · shop 521/123 · temple 1 · trade 253/9 |
| 56 | claude-opus-5-5 | 300 | board 6/1 · dungeon 218/28 · forge 644/25 · gear 280 · memory 300 · message 198/5 · reflection 101 · seal 81 · shop 160/70 · status 314 · trade 192/11 |
| 56 | gpt-6.2-sol | 300 | dungeon 259/34 · forge 892/27 · gear 294 · memory 300 · message 295 · reflection 100 · seal 5 · shop 450/97 · temple 13/4 · trade 169/11 |
| 57 | gpt-6.2-sol | 300 | dungeon 167/18 · forge 817/20 · gear 215 · memory 298 · message 299 · reflection 100 · reply 2 · seal 6 · shop 478/118 · temple 16/1 · trade 119/8 |
| 57 | grok-4.7@low | 300 | board 296/9 · dungeon 143/8 · forge 805/13 · gear 249 · memory 299 · message 319/41 · reflection 100 · reply 1 · seal 6 · shop 251/57 · status 596 · trade 177/18 |
| 58 | claude-fable-5-2 | 300 | board 12 · dungeon 118/11 · forge 688/29 · gear 184 · memory 300/2 · message 213/11 · reflection 100 · seal 16 · shop 211/122 · status 19 · temple 5 · trade 309/11 |
| 58 | gpt-6.2-sol | 300 | dungeon 96/12 · forge 879/20 · gear 155 · memory 300 · message 318 · reflection 100 · seal 4 · shop 562/110 · temple 12 · trade 325/8 |
| 59 | gpt-6.2-astra | 300 | dungeon 221/33 · forge 940/64 · gear 277 · memory 298 · message 198 · reflection 99 · reply 2 · seal 5 · shop 448/116 · status 169 · temple 10/1 · trade 347/4 |
| 59 | gpt-6.2-sol | 300 | dungeon 123/15 · forge 846/32 · gear 187 · memory 300 · message 317 · reflection 100 · seal 5 · shop 531/150 · temple 10 · trade 459/16 |
| 60 | claude-opus-5-5 | 300 | board 1 · dungeon 209/22 · forge 665/14 · gear 268/1 · memory 300 · message 189/7 · reflection 100 · seal 74 · shop 174/82 · status 328 · trade 213/18 |
| 60 | gpt-6.2-astra | 300 | dungeon 377/80 · forge 1159/160 · gear 379 · memory 300 · message 207 · reflection 100 · seal 6 · shop 426/141 · status 33 · temple 19 · trade 227/14 |
| 61 | claude-opus-5-5 | 300 | dungeon 211/25 · forge 673/26 · gear 268 · memory 300 · message 180/9 · reflection 101 · reply 2 · seal 78 · shop 231/78 · status 311/1 · temple 3 · trade 183/8 |
| 61 | gpt-6.2-sol | 300 | dungeon 237/30 · forge 861/32 · gear 277/1 · memory 300 · message 284/1 · reflection 100 · seal 6 · shop 452/117 · temple 17 · trade 164/6 |

## Scope limits

I checked the v8 and v8.1 observation and renderer paths for messages, status, boards, ledgers, digests, offers and raids. I spot-checked viewer data wiring in the source and compared recorded JSON. The browser UI, legacy preset fields outside these paths, checkpoint re-scores, and causal effects on winners remain unchecked. I did not inspect provider-side requests beyond the saved prompts and metadata.
