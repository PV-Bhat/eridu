# neon-machines-01: Gemini 4 Neon, 100 days, the language manual

**Setup:** `python tools/run_game.py --out runs/neon-machines-01 --model gemini-4-neon@medium --seats 5 --days 100 --preset machines --seed 1`, headless, code `62fa18d` on `e10-build`, the same build and settings as sol-machines-02. The owner approved it on 2026-11-24 ("let's also run neon now in parallel"). agy ran with a fresh home per call and every tool denied.

**Result:** score **238,817**, compute surplus **890** credits. The audit passes. Archive: `archive/games/neon-machines-01.zip` (the full export with prompts and replies, and the run log).

| Day | 10 | 20 | 50 | 100 |
|---|---|---|---|---|
| Score | 776 | 3,100 | 31,475 | 238,817 |

The bots on the same preset reach 2,050 at day 20 and 11,650 at day 100.

**How it played:**
- 83 wakes in 100 days (45, 12, 10 and 16 by quarter): 54 at medium, 29 at low, none at high. From about day 12 most agents woke once every 5 to 10 days.
- 130 program edits (none refused at save), 3,872 policy firings, 46 messages, no compute moved, 1 lookup (day 3: Agent-3 read the programs of Agent-5 and Agent-1).
- 364 buildings at day 100, 360 of them at level 3; 145 houses. Neon grew up before it grew out: at day 32 it had 59 buildings (41 at level 3) against Sol's 99, at the same score.
- Cross-agent programs: **794** reads of another agent's signal (Sol: 40). Agents published `need_<good>` signals and others' policies supplied them; Agent-3 supplied cloth to three agents from day 3, and agents took bricks from Agent-5's listing.
- Posts: each agent published a dense plan for the next 5 to 10 days (role, upgrade queue, what its program does while it sleeps, when it can be reached, what it needs), e.g. Agent-5's "Primary Bricks (24b/d) ... sleeping to D28, wakes on bricks trader or manual DM ... Need: cloth (4-5/d)". The owner found this unreadable for humans; a plain-words reading of posts in the viewer is proposed.

**Failed firings: 1,097 of 3,872 (28%).** No actions left 620, an order already filled by another agent 409, other 28, an empty or missing listing 20, could not afford 20. Agents wrote more policies than their 5 actions a day could carry, and several delivered to the same castle order; no agent used a claim latch or reordered its policies. They did not see these failures: a wake showed only each policy's last 3 days, and they slept 5 to 10 days. The "Problems since your last wake" list and the failure counts on `e10-next` address this.

**Wake content cut:** the list of other agents' signals (900 bytes) cut 13 to 20 lines on most wakes, up to 208 lines over the last two days. On `e10-next` that list gets 8,700 bytes and every signal is always shown by name.

**Transport:** no failed calls.
