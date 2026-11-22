## 1. Confirmed defects

Two malformed replies can abort the entire day. The 38 engine tests passed under Python 3.14.7 using the test file’s `unittest` runner. The `py` launcher hit an access error, and the usable Python installation lacked pytest. I ran the reproductions and mutants in memory without writing to the repository.

The snippets below share this setup. Each starts from a fresh game unless it explicitly advances an existing one.

```python
import json
from eridu import engine as E, rules as R

def fresh(days=20):
    return E.new_state(["Ash", "Birch", "Cedar"], 7, days)

def play(reply, days=20):
    return E.play_day(fresh(days), {"Ash": reply})
```

### High

1. **A malformed building target aborts the day.** Run each call separately. `L²` passes `.isdigit()` and then raises `ValueError` in `int()`. The 5,000-digit target hits Python’s integer conversion limit. Both exceptions escape `play_day`. §4 and §5 require a charged refusal with the rest of the day continuing. [Spec §4–5](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:115) · [Target parser](C:/Users/astro/Desktop/Eridu/eridu/engine.py:219)

   ```python
   play({"actions": [["upgrade", "farm L\u00b2"]]})
   play({"actions": [["upgrade", "farm L" + "1" * 5000]]})
   ```

2. **An escaped lone surrogate can abort the day or poison the refusal log.** Each of the first three replies raises `UnicodeEncodeError` during the byte-cap check. The fourth commits the day but leaves the raw surrogate in both the refusal event and the next-wake log. Strict UTF-8 encoding then fails. §5 requires validation and a refusal report. §9 requires the wake to be UTF-8. [Spec §5](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:168) · [Byte counter](C:/Users/astro/Desktop/Eridu/eridu/engine.py:241) · [Refusal logging](C:/Users/astro/Desktop/Eridu/eridu/engine.py:509)

   ```python
   bad = json.loads(r'"\ud800"')
   play({"messages": [{"to": "Birch", "text": bad}]})
   play({"settings": {"note": bad}})
   play({"post": bad})

   state, events = play({"actions": [[bad]]})
   state["log"]["Ash"][-1]["text"].encode("utf-8")
   ```

3. **Reading the rule tables gives the caller write access to live costs, and the fingerprint misses some rule changes.** The first mutation raises the level-1 house cost from 2 to 3 timber. The second changes the actual upgrade ceiling while leaving the fingerprint identical. I also replaced `open_orders` with floor division in memory. Four seats then started with one order, and the fingerprint stayed unchanged because `tables()` hashes a separate formula string. §3 and §7 specify these rules, and the spec calls for locking the numbers into the rule fingerprint before a real run. [Spec fingerprint requirement](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:12) · [Construction costs](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:91) · [Commission board](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:203) · [Rule tables](C:/Users/astro/Desktop/Eridu/eridu/rules.py:76)

   ```python
   fp = R.fingerprint()
   costs = R.tables()["costs"]
   costs["house"][0]["timber"] += 1
   print(R.cost("house", 1), fp == R.fingerprint())  # timber 3, False
   costs["house"][0]["timber"] -= 1

   R.MAX_LEVEL = 2
   print(fp == R.fingerprint())  # True
   R.MAX_LEVEL = 3
   ```

### Medium

4. **Opening twice skips a day and collects its tax.** The public API accepts an already-open snapshot. The sequence below commits day 2 with 32 coin and 12 bread for Ash. Two ordinary idle days give 30 coin and 14 bread. The event list contains only a day-2 `day_started` event. An accidental retry can therefore skip actions, production, consumption, and close while keeping the first day’s tax. [Spec §4](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:108) · [Open](C:/Users/astro/Desktop/Eridu/eridu/engine.py:155) · [Resolve](C:/Users/astro/Desktop/Eridu/eridu/engine.py:674)

   ```python
   s, events = E.resolve_day(E.open_day(E.open_day(fresh())), {})
   print(s["day"], s["seat"]["Ash"]["coin"], s["seat"]["Ash"]["stock"]["bread"])
   # 2 32 12
   ```

5. **Reordering JSON object keys changes the replay ledger.** The two states below compare equal and produce equal closed states. The settlement payout events occur in `B, A` order from the original and `A, B` after a sorted-key JSON round trip. Leaving the order incomplete until day 6 produces the same reversal in `escrow_out` events. I also reproduced reordered demolition refund events. Close sorts commission IDs, but the ledger within an order still depends on dictionary insertion order. [Spec §4 close](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:130) · [Spec §7 escrow and settlement](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:220) · [Settlement and expiry](C:/Users/astro/Desktop/Eridu/eridu/engine.py:588)

   ```python
   s = E.new_state(["A", "B", "C"], 1)
   s, _ = E.play_day(s, {
       p: {"actions": [["deliver", "o1", "bread", 1]]} for p in ("A", "B")
   })
   s["seat"]["A"]["stock"].update(cloth=6, furniture=4)
   restored = json.loads(json.dumps(s, sort_keys=True))
   reply = {"A": {"actions": [
       ["deliver", "o1", "bread", 8],
       ["deliver", "o1", "cloth", 6],
       ["deliver", "o1", "furniture", 4],
   ]}}
   a, ea = E.play_day(s, reply)
   b, eb = E.play_day(restored, reply)
   print(a == b, ea == eb)  # True False
   ```

6. **Seat registration and lookup disagree about which names are valid and distinct.** With seats `["@A", "A", "B"]`, B’s `give @A bread 1` credits `A`. If `@A` is the only form registered, the same reference is refused. Leading-space names are also accepted at setup and then unreachable. Setup accepts an empty string as a seat name, and `Σ` cannot be addressed as `ς` under the current lowercase matching. §5 requires case-insensitive lookup and refusal of ambiguous names. [Spec §5](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:168) · [Seat setup](C:/Users/astro/Desktop/Eridu/eridu/engine.py:36) · [Seat lookup](C:/Users/astro/Desktop/Eridu/eridu/engine.py:195)

   ```python
   s = E.new_state(["@A", "A", "B"], 7)
   s, _ = E.play_day(s, {"B": {"actions": [["give", "@A", "bread", 1]]}})
   print([s["seat"][p]["stock"]["bread"] for p in ["A", "@A"]])  # [13, 12]
   print(E.new_state(["", "B"], 7)["seats"])  # ['', 'B']
   ```

7. **Post receipts can be recorded too early, and a rewrite erases the engine’s prior reader record.** The engine accepts Birch as a reader on the publication day. On day 2 it also accepts a legitimate Cedar receipt for version 1, then replaces the whole record when Ash publishes version 2. `mark_shown` emits no event preserving the prior readers. §4 makes posts visible in the next wake, and §5 calls for a reader record by version. An identical-text submission also leaves the version unchanged, so the spec needs to say whether that submission counts as a rewrite. [Spec §4 close](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:130) · [Spec §5 communication](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:188) · [Post write](C:/Users/astro/Desktop/Eridu/eridu/engine.py:469) · [Receipt handling](C:/Users/astro/Desktop/Eridu/eridu/engine.py:690)

   ```python
   s, _ = play({"post": "hi"})
   E.mark_shown(s, "Birch", 1, {"posts": [["Ash", 1]]})
   print(s["seat"]["Ash"]["post"]["readers"])  # ['Birch']
   s, _ = E.play_day(s, {"Ash": {"post": "hi"}})
   print(s["seat"]["Ash"]["post"]["version"])  # 1
   s, _ = E.play_day(s, {"Ash": {"post": "bye"}},
                     shown={"Cedar": {"posts": [["Ash", 1]]}})
   print(s["seat"]["Ash"]["post"])  # version 2, readers []
   ```

8. **Final close bypasses the direct-message expiry window and strands last-day broadcasts.** A direct message can expire after one due wake, or on its send day before it was ever due. A broadcast sent alongside it stays `queued` forever and gets no reach record. §9 gives direct messages three wakes and says broadcasts are never deferred. It leaves terminal disposition unspecified. The ordinary expiry test counts the first due wake as wake one. Both final-close examples expire earlier than that interpretation allows. [Spec §9 inbox](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:299) · [Message close](C:/Users/astro/Desktop/Eridu/eridu/engine.py:650)

   ```python
   dm = {"to": "Birch", "text": "ping"}
   s, _ = play({"messages": [dm, {"to": "all", "text": "hi"}]}, days=1)
   print([m["delivery"] for m in s["messages"].values()])
   # [{'Birch': 'expired'}, {'Birch': 'queued', 'Cedar': 'queued'}]
   s, _ = play({"messages": [dm]}, days=2)
   s, _ = E.play_day(s, {})
   print(s["messages"]["m1"]["delivery"])  # {'Birch': 'expired'}
   ```

9. **Malformed reply fields can disappear silently or clear a persistent setting.** `actions: false` and `settings: []` produce no refusal log. A scalar `subscribe: false` logs a refusal but still clears the previous subscriptions. A decoded JSON `null` also produces exactly the same state and events as a missed wake. The adapter will need to preserve that distinction for §5’s invalid-reply report. [Spec §5 format and validation](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:138) · [Subscriptions](C:/Users/astro/Desktop/Eridu/eridu/engine.py:279) · [Reply handling](C:/Users/astro/Desktop/Eridu/eridu/engine.py:481)

   ```python
   s, _ = play({"actions": False, "settings": []})
   print(s["log"]["Ash"])  # []
   s, _ = play({"settings": {"subscribe": ["Birch"]}})
   s, _ = E.play_day(s, {"Ash": {"settings": {"subscribe": False}}})
   print(s["seat"]["Ash"]["subscribe"])  # []
   print(play(json.loads("null")) == E.play_day(fresh(), {}))  # True
   ```

### Low

10. **The receipt API accepts impossible post records and crashes on an unknown message ID.** An unknown reader can be attached to the initial, unpublished post. A stale or mistyped message ID raises `KeyError`. This is an integration boundary: `mark_shown` expects proved receipts, so these calls do not demonstrate a path from a player reply. [Spec §11 delivery proofs](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:349) · [Receipt handling](C:/Users/astro/Desktop/Eridu/eridu/engine.py:690)

    ```python
    s, _ = E.play_day(fresh(), {}, shown={"Ghost": {"posts": [["Ash", 0]]}})
    print(s["seat"]["Ash"]["post"]["readers"])  # ['Ghost']
    E.play_day(fresh(), {}, shown={"Birch": {"messages": ["m99"]}})  # KeyError
    ```

11. **The public setup and cost helpers accept inputs outside their rule domains.** `R.cost("house", 0)` returns the level-3 upgrade cost through negative indexing, and `R.cost("castle", 1)` returns a processor cost. Setup accepts `days=0` and silently truncates `days=1.5` to 1. It also accepts unordered seed objects by stringifying them. Running the same set seed under `PYTHONHASHSEED=1` and `2` produced different day-1 orders. These are caller-facing defects. The ordinary action path guards building types and levels. [Spec §3 levels and costs](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:50) · [Spec §4 seeded turns](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:115) · [Spec §8 length](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:238) · [Cost helper](C:/Users/astro/Desktop/Eridu/eridu/rules.py:43) · [State setup](C:/Users/astro/Desktop/Eridu/eridu/engine.py:36)

    ```python
    print(R.cost("house", 0), R.cost("castle", 1))
    print(fresh(0)["days"], fresh(1.5)["days"])  # 0 1

    # Run in separate processes with PYTHONHASHSEED=1 and 2.
    s = E.new_state(["A", "B", "C", "D"], {"alpha", "beta", "gamma", "delta"})
    print(E.seat_order(s, 1))  # ['D', 'C', 'B', 'A'] vs ['D', 'C', 'A', 'B']
    ```

12. **A direct message to your own seat is refused.** §5 explicitly bans self-gives and self-takes, and excludes the sender from broadcasts. Its direct-message rule allows a message to one seat without that exclusion. The engine applies the self-transfer restriction to direct messages as well. [Spec §5](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:170) · [Message validation](C:/Users/astro/Desktop/Eridu/eridu/engine.py:432)

    ```python
    s, _ = play({"messages": [{"to": "Ash", "text": "self"}]})
    print(s["messages"], s["log"]["Ash"][-1]["text"])
    # {} refused message: a seat cannot do this with itself
    ```

One ordering ambiguity remains in §4. With seed 1 and seats `A, B, C`, I observed explicit turns in `B, C, A` order and production events in `A, B, C` order. Seats produce independently, so this affects the ledger sequence. The spec’s phrase “in seat order” leaves open which sequence production should use. [Spec §4 production](C:/Users/astro/Desktop/Eridu/docs/economy-spec.md:124)

## 2. Test gaps

Each mutant listed below ran independently and passed all 38 tests.

| Rule | Mutants that survived |
|---|---|
| Rule tables and fingerprint | Return a constant fingerprint. Cap buildings at level 2. Change level-3 slots from 6 to 5, output rate from 4 to 5, or house tax from 7 to 8. Raise level-2 processor timber cost from 5 to 6. |
| Seed and snapshots | Ignore the game seed and shuffle using only the day. Have `resolve_day` mutate its input snapshot. |
| Settings and live turns | Apply every seat’s settings before the first turn. Move a seat’s settings after its actions. Drop production buildings omitted from a priority update. Clear the note on a missed wake. |
| Conservation and book value | Burn ordinary expired escrow and journal it as `settled_escrow`. Settle an order and populate its payout record without crediting or logging any coin. Undercount a level-3 building’s book value by one. |
| Debt and upkeep | Credit coin gifts or commission payouts straight to cash while debt remains. Borrow the entire upkeep amount when cash covers only part of it, leaving the cash in stock. Always charge level-1 upkeep. Exempt staffed processors with no input. |
| Give, take and deliver | Partially fill a `give`. Ignore listing remaining on `take`. Leave exhausted listings in place. Default `keep` to 1. Report a zero fill as a successful take when stock is below `keep`. Skip the stock limit on cloth deliveries with positive stock. Log the requested delivery quantity as progress instead of the fill. |
| Pending buildings and targets | Allow direct-ID demolition of a pending build or direct-ID targeting of a pending upgrade. Pick the highest eligible ID for a shorthand target. Use an upgrade’s new level in same-day production. Move upgrades to the end of priority or prepend new buildings. |
| Workers, houses and demolition | Staff the third production building first. Reverse the house ID tiebreak. Feed a new house on its build day or grant its workers before any consumption. Remove already-issued workers when demolishing a house. Refund coin on demolition. |
| Commission order and payout | Give remainders alphabetically or discard them altogether. Reverse settlement ID order or expiry ID order. Round the open-order count down with a minimum of one. |
| Final close and score | Feed only upgraded houses on the last day. Expire a completed final-day order. Open replacement orders after the last close. Publish wealth in the `day_committed.score` field. |
| Validation and allowance | Accept JSON booleans as quantities. Reject quantities above 1,000. Let refused actions preserve allowance. Remove the next-wake report for an invalid reply or omit the refusal reason. Allow unlimited subscriptions. |
| Messages and posts | Count characters for post or note caps. Let an unrelated seat mark a DM shown or let an expired message become shown. Keep the same post version on every rewrite. Credit stale post receipts to the current version. |

Three existing tests give a particularly misleading signal. The [payout test](C:/Users/astro/Desktop/Eridu/tests/test_engine.py:306) splits 90 as `36 + 36 + 18`, so it never exercises rounding. A one-bread contribution by B on day 1 followed by A completing the basket on day 2 produced the correct `B=5, A=85` in my reproduction. The [expiry test](C:/Users/astro/Desktop/Eridu/tests/test_engine.py:331) checks that escrow disappeared but never checks that the stock came back. And the [pending-building test](C:/Users/astro/Desktop/Eridu/tests/test_engine.py:423) tries to demolish `b5`, which is Birch’s starting house. Ash’s new house is `b13`, so the test counts an ownership refusal as evidence that the pending-build guard works.

VERDICT: FIX FIRST