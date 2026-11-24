# Viewer: showing the programming language (E10)

Status: owner direction 2026-11-24, built by Claude. The owner decided: City stays as it is (the language is too complex to show there). Network shows more, compressed well. Advanced gets much more. No new tests are required for the viewer; the existing viewer tests and the typecheck must still pass. The owner draws new icons with GPT image generation; until they arrive, each new icon name falls back to an existing icon.

Demo data: `python tools/demo_programs.py --out runs/demo-programs --days 20` plays 5 bots with the manual's cross-agent patterns (a same-day supply chain, a claim, a vote, compute grants, a wake policy on a signal, and an edit on day 9). The viewer's run picker lists it.

## Terms on screen

Agent (never seat for the actor), program, signal (computed, latch, pulse, counter), policy, policy-only action, wake policy, claim (a latch other agents' policies read under "not"), lookup (an agent reading another agent's program). No other new words.

## Network (main view): more, compressed

1. **Signal links.** A link from the agent that owns a signal to each agent whose program reads it (static, from the programs of that day). Thin and quiet by default. On a day a policy fired because of that read, the link lights in gold, with a small moving dot from owner to reader. This is the main new cue: the language at work between agents.
2. **Same-day chains.** When a firing's reads come from signals that other firings wrote the same day, the chain lights in order (cascade icon on the last step). At most the three longest chains of the day are lit, so the view stays calm.
3. **Actions ring.** Around each agent disc, a thin ring in three parts for the day: actions by hand, shared actions used by policies, policy-only actions used. Unused parts are faint. A hover shows the numbers.
4. **Claims.** A small pennant on an agent disc while it holds a latch that another agent's policy reads under "not".
5. **Lookups.** A short dotted arrow with the lookup icon from the reader to the agent whose program it read, on that day only.
6. **Layer toggle "Programs"** replaces nothing: it turns 1, 2, 4 and 5 on or off together (on by default for machines runs). The existing Policies layer stays.
7. **Story.** One new kind of sentence, at most one a day: the longest same-day chain in plain words, for example "Agent-1's need_bread turned on and Agent-3's policy gave it 3 bread the same day."
8. **Timeline.** Under the wealth line, a slim bar per day: economic actions by hand vs by policies (policy-only shown as part of the policy share).

## Advanced: a new "Programs" tab

1. **Programs by agent.** Pick an agent (or all). Its signals: kind icon, name and engine ID, value today and yesterday, who reads it. Its policies in plain words (when, do, else), their engine IDs and order, and each one's last firings (day, outcome, steps done, reason). Deleted items shown struck through.
2. **Edits.** A per-day list of program edits: accepted and refused saves with the reason, manual signal writes, conflicts (conflict icon) and broken reads (broken-signal icon).
3. **Signal graph.** All agents' signals and policies as one dependency graph (signal -> policy that reads it -> signal it writes), across agents. Pick a day to see which nodes fired and the order the engine settled them.
4. **Actions table.** Per day and agent: actions by hand, shared used by policies, policy-only used, guild hall actions, refused.
5. **Lookups.** Who read whose program, on which day, and the credits charged.
6. **Wakes.** What woke each agent early: wake policy signal, message, a policy's wake action, or the free check-in.
7. **Program growth.** A small chart per agent of its number of signals and policies by day.
8. **Lineage (later).** Policies that match another agent's earlier policy in structure (names ignored), as a possible copy.

## Icons (the owner's, coming)

program, signal-computed, signal-latch, signal-pulse, signal-counter, signal-link, cascade, policy-only-action, manual-action, lookup, claim, wake-policy, conflict, broken-signal, vote. Files go to `viewer/assets/icons/<name>.png` at 128 px; `viewer/src/icons.tsx` maps each name, with a fallback to an existing icon until the file exists.
