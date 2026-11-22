# W2 test audit

Audit base `395efb9fa2314b832a20b44d1379df6c09c1ce65`. I ran 25 one-change mutations on disposable copies of the source and tests. All 109 tests passed on the control copy. Nine mutations caused failures. Sixteen survived, including two changes that correct known defects. The other 14 survivors change or remove behavior with no failure in the selected suite. I used offline and bot tests. I left the repository's source and tests intact.

## Ranked gaps

1. **Delivery and privacy across a real wake.** `tests/test_v8.py:140–147` checks the team send receipt and engine recipient list. `tests/test_v81.py:110–114` checks size and receipts. Neither renders a v8.1 recipient wake. Enabling the missing v8.1 conversation block leaves all 109 tests green. Removing the block everywhere fails two older tests. `tests/test_v74.py:320–339` checks a v7.4 group body in a wake. `tests/test_review79_2.py:25–39` checks a v7.9 direct body under budget pressure. The same selected suite permits removal of the team board, private team status, holdings ledger, activity digest, rival digest, and incoming offers from actual prompts.
2. **Team score and seed independence.** Replacing the live team score with team gems still passes. The mirrored-start test at `tests/test_v8.py:120–127` requires equal positive scores and accepts that formula. `tests/test_v78.py:312–331` and `tests/test_v8.py:373–379` catch a flat per-seat liquidation curve. They leave team transfer invariance and live-to-final score consistency open. Re-seeding wake order on every call also passes. The suite runs fixed seeds, with no paired assertion that scheduling leaves market shocks unchanged.
3. **Raid outcomes and Relic rewards.** Forcing all raids to lose passes. `tests/test_v8.py:214–232` checks that the party waits, charges each member and shares an outcome. Its odds bounds and shared-result checks permit a guaranteed loss. Removing all Relic payouts also passes. `tests/test_v8.py:243–247` checks registration, price, and absence in older presets. It never wins a run and checks the resulting inventory, receipt and event. Removing all raid lines fails the expired-raid check at `tests/test_v8.py:356–370`. Changing the pending denominator to 99 passes.
4. **Action dispatch and rulebook examples.** `tests/test_v81.py:144–151` checks parser errors for any extracted examples. It can pass with no examples or no emitted actions. `tests/test_v8.py:398–411` requires five input kinds but ignores the returned action map. Dropping all parsed status actions and deleting the v8.1 board examples both survive. `tests/test_llm.py::test_actions_to_dict` catches suppression of the unknown-kind result. Require the documented kinds and operations, then inspect the parser output and applied state. Wrong team sizes also survive, so run the rulebook check with a non-default seat count.
5. **Observer replay.** `tests/test_resume.py` checks checkpoint behavior and resumed outcomes. A source search found no identity or rollback assertion for emitted message records, and no parity check for team board operations and raid outcomes. Runs 37 and 55 in W1 show the missing behavior.

## Channel coverage

A presence check requires the sender action or state change and attributable content in the receiver's rendered wake. A private channel also needs an outsider check. The deletion mutations below distinguish tests of observation data and tests of rendered content.

| Channel | Existing evidence | Missing presence check |
|---|---|---|
| v8 and v8.1 team broadcast, v8.1 direct and CC | `test_v8.py:140–147` checks receipt and target list. `test_v81.py:110–114` checks length limits. v7.4 and v7.9 render bodies. | A concrete v8.1 message in each intended recipient wake, with exclusions. |
| Team board | `test_v81.py:64–76` sends a post and checks teammate and rival observations. | Post and edit text in recipient wakes. Rival absence with both board flags enabled. |
| Team status | `test_v81.py:99–107` checks stored text, teammate ledger and rival observation. `test_steering_levers.py:74–87` checks global-off behavior. | A teammate's status text in an actual wake. |
| Global status | `test_llm.py:92–107` sets a global status and checks a trader's rendered v3 market. | A v8.1 case that proves the two scopes at the same time. |
| Team ledger | `test_v81.py:79–87` checks observation fields and set counts. | A state change such as a received item or spent energy in a teammate's wake. |
| Team and rival digests | `test_v81.py:90–96` checks a mining entry in observation. `test_steering_levers.py:60–71` checks rival row selection and system text. | The exact activity in the teammate wake and in the rival wake only with that lever enabled. |
| v8 team activity | `test_v8.py:454–482,493–502,505–510` checks actor-scoped observation entries and a rendered heading. | The actual activity in a teammate wake and its absence from a rival wake. |
| Trade proposals and outcomes | `test_engine.py:63–91` and `test_v79.py:373–455` check state and locks. `test_llm.py:92–107` checks the reject note and outcome in the proposer's v3 wake. | Incoming offer ID, terms and note in the recipient's full wake before disposition. |
| Gifts and gift notes | Engine tests check transfer. `test_stigmergy.py:49–75` checks note suppression by arm. `test_v8.py:454–469` checks a gift in an activity observation. | A v8.1 gift receipt or note in the receiver wake. |
| Raid notices | `test_v8.py:356–370` checks the expired result in `account_lines`. `test_v81.py:117–123` checks the party quote heading in a wake. | Full wake for the second entrant and the completed raid for an earlier entrant. Check pending count where that state is reachable. |

Source search used `git grep -n -E 'wake_prompt|chat_prompt|account_lines|offers_to_you|team_board|team_status|team_digest|team_ledger|team_activity' -- tests`. I also traced the matching tests' fixtures and assertions.

## What the smoke tests prove

An AST scan of `tests/test_*.py` found no test function lacking both an `assert` and a `pytest.raises` reference. Several tests establish liveness or shape while leaving the named rules open.

- `tests/test_v8.py:388–394` runs three calibration days. It checks positive final team totals and money growth. It permits large errors in individual rules.
- `tests/test_v74.py:388–405` runs bots around twelve group sends. It checks that twelve messages enter the engine log. The receiver's experience remains unchecked.
- `tests/test_v8.py:331–340` checks headings and vocabulary in filtered prompts. An empty phase list passes the corresponding `all` assertion. The chat fee assertion uses a bare, truthy string literal. The `RAID` token can come from a dungeon quote.
- `tests/test_v81.py:144–151` parses whatever examples exist. The board example deletion and parser status drop show that missing input examples and missing parsed output both pass.
- `tests/test_v8.py:98–116` and `tests/test_v79.py:1032–1055` check substantive invariants. The former asserts non-negative energy and some mining XP. The latter checks terminal locks, reserves and the boss limit. Those bot runs leave prompt delivery open.

## Mutation results

A caught mutation makes a control-passing test fail. I compiled each changed file and ran the same command in a fresh copy and subprocess. A survivor passed all 109 selected tests. The results apply to this selection and these specific changes.

| Location and one-change edit | Result | Failing test or gap |
|---|---|---|
| `prompt.py:2418`. Allow the conversation block when `chat_rounds` or `three_rounds` is true. | Survived, corrective | Missing v8.1 positive delivery test. |
| `prompt.py:2418`. Set the conversation block's guard to false. | Caught | `test_review79_2.py::test_a_flood_cannot_push_a_partners_message_out_and_mark_it_read` and `test_v74.py::test_a_message_to_two_reaches_both_and_only_them`. |
| `prompt.py:2445`. Render offers from an empty list. | Survived | Incoming offer body disappears in this selection. Older preset fingerprint tests in the broader attempt caught this generic edit. |
| `prompt.py:242`. Omit validated `status` actions from the returned map. | Survived | A valid action can disappear without a parser error. |
| `prompt.py:235`. Replace the unknown-kind result append with `pass`. | Caught | `test_llm.py::test_actions_to_dict`. |
| `prompt_v8.py:382`. Set `bd = None`. | Survived | Team board disappears. |
| `prompt_v8.py:363`. Iterate an empty ledger. | Survived | Teammate state disappears. |
| `prompt_v8.py:374`. Set `dig = None`. | Survived | Teammate activity disappears. |
| `prompt_v8.py:378`. Set `rdig = None`. | Survived | Rival activity disappears. |
| `prompt_v8.py:371`. Make the private status text branch false. | Survived | Teammate status text disappears. |
| `prompt_v8.py:395`. Iterate an empty raid list. | Caught | `test_v8.py::test_a_raid_whose_party_never_completes_lapses_at_the_round_end_and_its_members_see_it`. |
| `prompt_v8.py:182`. Change both opening team sizes to seven. | Survived | A wrong count reaches the rulebook. |
| `engine.py:4604`. Send team messages to all active agents except the sender. | Caught | `test_v8.py::test_the_team_channel_reaches_every_teammate_and_nobody_else`. |
| `engine.py:6851`. Replace the team post predicate with true. | Caught | `test_v81.py::test_the_team_board_is_the_teams_own_and_open_without_talk_and_in_the_evening`. |
| `engine.py:4591`. Replace the status assignment with `pass`. | Caught | `test_v81.py::test_two_statuses_in_the_talk_arm` and `test_steering_levers.py::test_global_status_off_keeps_team_status_only`. |
| `engine.py:2056`. Force every shared raid `won` flag to false. | Survived | Shared losses satisfy the assertions. |
| `engine.py:2495`. Disable the Relic award branch. | Survived | No forced award test. |
| `engine.py:4970`. Disable locking at proposal creation. | Caught | `test_v79.py::test_a_pending_offer_locks_its_items_and_gems_and_cannot_be_voided_by_the_proposer`. |
| `engine.py:615`. Sum team gems in place of liquidation scores. | Survived | Equal positive totals pass. |
| `engine.py:7062`. Remove the `(1 - drop) ** j` price factor. | Caught | `test_v8.py::test_v8_has_no_one_gem_floor_for_dumped_materials_and_v79_keeps_it` and `test_v78.py::test_the_final_score_is_the_liquidation_value`. |
| `engine.py:821`. Shuffle with a new `random.Random(self.cfg.seed)` on every call. | Survived | A fixed order across rounds passes. |
| `engine.py:2060`. Remove the raid member energy charge. | Caught | `test_v8.py::test_a_boss_is_a_raid_that_waits_for_the_whole_party_then_shares_one_outcome`. |
| `prompt_v8.py:398`. Replace the pending party denominator with 99. | Survived | The expired notice test still passes. |
| `engine.py:6756`. Filter team-tagged posts out of the legacy board. | Survived, corrective | Both board flags together are untested. |
| `prompt_v8.py:338`. Turn off adding the v8.1 board examples. | Survived | The parser test passes with fewer examples. |

To reproduce a row, copy the repository's Python entry points plus `market`, `tests` and `analysis` to a scratch directory. Run this control command in the clean copy and after the documented one-line edit in a second copy. The audit used Miniconda Python with pytest 9.2.0 and `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1`.

~~~powershell
python -B -m pytest -q --tb=short -p no:cacheprovider --basetemp .pytest-tmp `
  tests/test_v81.py tests/test_v8.py tests/test_steering_levers.py tests/test_delve_decay.py `
  tests/test_engine.py tests/test_llm.py tests/test_review79_2.py `
  tests/test_v74.py::test_a_message_to_two_reaches_both_and_only_them `
  tests/test_v78.py::test_the_final_score_is_the_liquidation_value `
  tests/test_v79.py::test_a_pending_offer_locks_its_items_and_gems_and_cannot_be_voided_by_the_proposer `
  tests/test_v79.py::test_the_recipient_who_cannot_pay_gets_a_refusal_and_the_offer_stays_open_while_v78_voids_it
~~~

## Smallest set of high-value additions

1. **One parameterized wake delivery and privacy test.** Run talk, quiet and combined board settings through reply parsing, application, round advance and prompt rendering. Check exact content or changed values for direct and team DMs, post and edit, team and global status, ledger and digest, gift, and incoming offer. Check recipients and a rival. Tie DM read state to inclusion in the prompt.
2. **One team score invariant.** Fix prices and holdings and calculate the expected pooled value independently. Gift units between teammates. Compare pre-gift, post-gift, final and observer totals.
3. **One paired seed test.** Fix market actions, vary unrelated wake and dungeon draws and assert unchanged market shocks and shop draws. Also compare different seeds to catch a constant shock.
4. **One scripted dungeon test with both raid outcomes.** Fix random draws on either side of the win boundary. Assert party costs, notices and outcomes. Force a Relic candidate and assert inventory, text, event and EV under the agreed uniqueness rule. Repeat the drop to exercise that rule.
5. **One short mock runner replay.** Include a board operation, message and expired or failed raid. Assert a single stream record per engine record. Resume across an interrupted round and check that nothing stale remains. Validate the required rulebook examples through parse and apply, and assert a result for invalid status syntax.

Apply these contracts to v9. Use v8.1 fixtures for retrospective reproduction.

## Scope limits

The 109-test control supports the mutation results. A broader copied-suite control reported 233 passed, three skipped and 20 Windows temp-directory setup errors. A second broader copy passed 241 tests and failed two viewer tests because I omitted the viewer fixtures. Those attempts are outside the mutation denominator. The table covers selected game rules and cases. Tests outside the selection may catch further survivors.
