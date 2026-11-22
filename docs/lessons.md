# Lessons and priors from Agent-Market (private)

Agent-Market (versions 1 to 9) was the owner's earlier study of AI agent teams in a trading game. Its data and reports stay private. These are the lessons that shape Eridu, and the behavioral priors to test.

## Lessons in method

1. **Only the recipient's prompt proves delivery.** In v8.1 (runs 26–65), direct and team messages never reached any prompt for weeks. Every check had looked at the sender's side: logs, counts, the viewer and "read" receipts. Eridu proves each channel by the exact bytes in the recipient's prompt, and it tests absence for everyone else.
2. **Check prompts for what they lack.** The v9 rulebook shipped with no objective, no scoring and no time rules, and three reviews missed it. Golden prompts and a game manual checked against play exist because of this.
3. **Isolation is verified, never assumed.** No seat may read the owner's instructions, memory, the journal, observer files or the other side's state. Prove it with presence and absence tests before any run.
4. **Self-review misses things that adversarial review by another model family catches.** In v9, GPT-6.2 Sol and Gemini found more than 50 real defects in code that its author had called done, including two false "it works" claims.
5. **Single games cannot rank models.** An exact repeat of a game flipped its winner. Identical bot swarms differ by 12–16% of a team's total once their decisions diverge and dungeon luck compounds. Plan sample sizes from a measured spread.
6. **Bot results reflect the bots' clumsiness.** "Dungeons add almost nothing" was an artifact of bots that wore mixed kits. A bot with matched kits made dungeons pay. Test economic claims with competent bots and with arithmetic.
7. **A shared market lets one side move the other's score.** In a six-day test, one team's sales cost the other 649 points and decided the winner. In Eridu, absolute scoring and a single swarm remove that confound.
8. **Shared mutable objects gridlock agents that act at the same moment.** Give every object one writer, and show the swarm a merged view.
9. **Some providers never report which model answered.** Codex returns only the requested name. Model pins must record where an identity came from.
10. **Models use the format they find natural.** GPT-6.1 Terra wrote `"to": "Fox"` for about one direct message in nine. Accept natural forms, or the channel looks less used than it is.

## Behavioral priors (from v8.1, where messages silently failed)

- **No model noticed that its messages were never delivered.** Message volume even rose over each game. Prediction: in Eridu, models will not check whether their signals or policies work unless the prompt makes failures visible.
- **GPT-6.2 Sol swarms coordinated purely through traces:** no statuses and no board posts in runs 55–61, and they won 5 of 6. Prediction: Sol swarms will use signals and policies more, and messages less, than other families.
- **Families that post plans readily may write governing policies early.** Check this against the v8.1 channel-use data before stating it as a prediction.

Write the predictions for each Eridu comparison here before its runs.
