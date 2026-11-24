# Bot baselines after the 3 shared + 2 policy-only split (2026-11-24)

5 agents, seed 1, `machines` preset, through the runner. Every game passed the audit. The old 4 shared + 0 split is shown so the split's own effect is visible.

| Days | Split | Steward value | StewardMachine value | StewardMachine compute surplus |
|---|---|---|---|---|
| 20 | 3 + 2 (now) | 2,050 | 2,050 | 190 |
| 20 | 4 + 0 (before) | 2,115 | 2,115 | 190 |
| 100 | 3 + 2 (now) | 11,650 | 11,650 | 990 |
| 100 | 4 + 0 (before) | 11,715 | 11,715 | 990 |

The split costs both bots 65 value, all of it in the first 20 days. Their plans need a fourth manual action on a few early days and never more than 3 after that. StewardMachine was written for the old budget, so it does not use the 2 policy-only actions to gain anything.

Agent runs on the `machines` preset compare against 2,050 at 20 days and 11,650 at 100 days. Steward wakes every day and saves no compute (surplus 0).
