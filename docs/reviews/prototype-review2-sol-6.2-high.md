All **309 tests passed** on Python 3.12. I reran the original examples and ran additional probes against `01cc4b2`. The repository was left untouched.

## Confirmed defects, ranked

1. **High · A policy can fire again on the same unchanged flag version.** I kept policy `p` and its gift unchanged, but pointed its `when` at Birch’s `ready@1`, then Cedar’s `ready@1`, then back to Birch’s `ready@1`. It gave on all three days. I also made a refused policy fire again by adding a second reference to the same flag in a composite. The guard remembers only the last signature and counts duplicate references as a different signature. Both cases used ordinary replies. [Flag firing guard](C:/Users/astro/Desktop/Eridu/eridu/automation.py:483)

2. **High · The catalog still carries messages without spending talk quota.** I put `18501`, `19532`, and `79` in three legal signal thresholds. Birch’s wake showed all three numbers, which decoded to `HELLO`. Ash sent no messages and made no post. Separately, a templated policy message exposed the raw policy ID `EXTRA_FREE_TEXT` in its header. That message used a quota slot, but the ID was additional free text. [Catalog renderer](C:/Users/astro/Desktop/Eridu/eridu/wake.py:448) · [Policy message provenance](C:/Users/astro/Desktop/Eridu/eridu/engine.py:1002)

3. **High · Audit and export still accept impossible attempts on stopped days.** I stopped a temporary journal on day 2, when Cedar was asleep, and inserted an attempt for Cedar into the aborted try. Audit passed and export published it. The sleeper check runs only through the last committed day. In a separate journal where day 2 eventually committed, I changed an earlier aborted attempt’s receipt to Agy `xhigh` while the seat bought `medium`. Audit and export accepted that too. The effort check only covers the committed try. [Audit replay](C:/Users/astro/Desktop/Eridu/eridu/audit.py:86) · [Aborted-try export](C:/Users/astro/Desktop/Eridu/eridu/observer.py:278)

4. **High · Agy audit verifies the effort label without checking the model suffix.** The stock adapter requested `medium`, `low`, `low` in my offline run. With a deliberately faulty adapter copy, the same runner requested and received `gemini-4-neon-xhigh` on both low-credit wakes while the receipt’s `effort` field said `low`. The pin said `verified` and audit passed. The model-family pin strips the suffix, and the effort check trusts the separate field. [Agy effort copy](C:/Users/astro/Desktop/Eridu/eridu/llm.py:828) · [Model pin](C:/Users/astro/Desktop/Eridu/eridu/runner.py:183) · [Audit effort check](C:/Users/astro/Desktop/Eridu/eridu/audit.py:104)

5. **Medium · The engine API can refund a successful reply and pay the refund twice.** I called `resolve_day` with a valid Ash gift and `failed=["Ash", "Ash"]`. The gift applied and Ash received two 2-credit refunds for a single wake. The normal runner supplies distinct failed seats with no replies. [Engine refund path](C:/Users/astro/Desktop/Eridu/eridu/engine.py:956)

6. **Medium · The export’s compute check is incomplete, and its mutation test survives.** I removed Ash’s `compute_changed` row, duplicated a refund row, and added a credit to Birch’s `received` and closing balance without a matching sender. The standalone conservation check accepted each case. Journal replay still compares regenerated engine events. In a scratch copy I removed only the export’s call to the conservation check, and all **263 tests in the mutant harness** still passed. The harness’s `outflow cap off` mutant also has two matching anchors, so the harness cannot apply it. [Conservation check](C:/Users/astro/Desktop/Eridu/eridu/observer.py:112) · [Mutant definitions](C:/Users/astro/Desktop/Eridu/tools/mutants.py:144)

7. **Medium · Delivery proofs miss hidden metadata and message eligibility.** In an ordinary three-day journal, Cedar’s wake omitted Ash’s cleared flag and the tag on Ash’s private message to Birch. I then deliberately injected the cleared flag version and hidden tag number into Cedar’s wake and reran the journal end to end. Audit still reported zero leaks. Its absence test replaces message text, leaving both fields intact. The item checker also accepted an otherwise valid span after I moved its message’s due date seven days into the future. It did reject my edit of `status bread 7` to `status bread 9`. [Item checks](C:/Users/astro/Desktop/Eridu/eridu/audit.py:193) · [Absence checks](C:/Users/astro/Desktop/Eridu/eridu/audit.py:246)

8. **Lower · Group rollback reports acceptance before refusal.** I replaced the live signal and policy, then submitted a wake rule still naming the old signal. The engine emitted one refusal per submitted key and correctly restored the old group. The next wake’s log nevertheless contained both “signals accepted … they start tomorrow” and “policies accepted … they start tomorrow” alongside the refusals. Flags and the compute plan from the same reply did activate. [Settings group](C:/Users/astro/Desktop/Eridu/eridu/engine.py:358)

9. **Lower · Equivalent adoption references can manufacture versions.** I changed Birch’s adoption from `Ash/s1@1` to `Ash/s01@000001`, keeping the adopted item and local ID identical. Birch’s signal version rose from 1 to 2 because the raw reference is stored as provenance. Repeating the exact alias kept version 2. [Adoption parsing](C:/Users/astro/Desktop/Eridu/eridu/automation.py:193) · [Signal activation](C:/Users/astro/Desktop/Eridu/eridu/automation.py:287)

10. **Lower · Trader reporting loses the premium price.** In the seed-5 flat run at five seats, selling two premium bread correctly paid `12` coin, and the wake showed `6` per unit. The sale event recorded `qty=2, price=5, coin=12`. The announcement also exposed only the base price. [Sale event](C:/Users/astro/Desktop/Eridu/eridu/engine.py:598) · [Trader announcement](C:/Users/astro/Desktop/Eridu/eridu/engine.py:217)

11. **Lower · An accepted configuration can exceed the manual’s byte budget.** With `bank_bonus=10**3999`, the engine accepted the configuration and rendered an **11,704-byte** manual against the stated **7,800-byte** budget. The largest ordinary 50-seat wake I generated, including the manual, was **7,986 tokens**. [Bonus validation](C:/Users/astro/Desktop/Eridu/eridu/automation.py:39) · [Manual rendering](C:/Users/astro/Desktop/Eridu/eridu/wake.py:137)

## Original defects checked

| # | Result on re-review |
|---|---|
| 1 | **Fixed for the reported inputs.** A bot returning `{"effort":[]}` committed through the runner. The malformed operator, composite, policy and wake-rule inputs also completed without crashing. |
| 2 | **Fixed.** The original receipts were **2, 1** and **1**. Another 1,000 seven-seat cases matched the draft’s bank-room formula, including receivers that also sent. |
| 3 | **Runner fixed, audit partial.** Offline Agy requested `medium`, `low`, `low`, and the same backend object resumed with its original configuration. The suffix and aborted-try gaps remain. |
| 4 | **Ledger fixed, export check partial.** The failed-wake ledger now shows the actual closing balance and refund. A full bank reports `credits=0, lost=2`. |
| 5 | **State fixed.** The original orphan case rolled back. A consistent partial update survived, and unrelated settings activated the next day. The contradictory log remains. |
| 6 | **Partial.** Private IDs disappeared from catalog lines and a supplied `adopted` field could not forge provenance. The catalog still carries encoded text. |
| 7 | **Partial.** Sleeper replies were ignored. Audit rejected a sleeper attempt in an aborted try of a day that later committed. The stopped-day case still passed. |
| 8 | **Fixed for the reported fallback.** The tokenizer affects the fingerprint, and a missing tokenizer fails immediately. Two hash seeds produced identical state, event and wake digests over eight days. |
| 9 | **Original examples fixed.** The tag header is covered by the direct-message span, and exported snapshots keep tags, policy provenance and announced traders. The item and absence gaps remain. |
| 10 | **Fixed.** Three full-inbox attempts used all three message slots. Neither the two later manual messages nor the policy message went out. |
| 11 | **Economics fixed.** The original 30 bread paid **165** in both modes. Across 2,160 configurations spanning horizons 1–240, visit spacing and full-quota revenue matched the draft. Four visits at day 19 and continuous flat availability are now explicit rules. |
| 12 | **Partial.** Prose-wrapped sleep and effort decoded, a sleep date beyond the horizon was refused, sleeping recipients missed broadcasts, and routing the whole grant earned zero bonus. Simple flag firing worked until I edited the policy or composite as above. Day 1 also refused `sleep.until=2`, although the manual says “a later day.” |

I found no way through ordinary replies to exceed four committed action slots or convert compute credits directly into score. The probes did reproduce extra policy firings within those slots, extra talk through the catalog, and the compute and audit gaps above.

## Untested rules

- **Live provider behavior.** The effort and identity checks used offline adapters. Provider-side enforcement across effort levels remains unverified.
- **The absolute worst-case prompt.** I stressed reachable 50-seat wakes with long notes, posts, messages, refusals and full automation lists. That establishes the measured cases, with the manual-budget counterexample above.
- **Exhaustive adoption combinations.** I checked stale references, list reordering, same-day source edits, local `when` rebinding, missing `when`, composite refusal, self-target refusal, and subscription requirements at policy levels 1–3. I did not enumerate every signal and action combination.

VERDICT: FIX FIRST