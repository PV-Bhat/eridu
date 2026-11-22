# Adversarial Review: Armor Exchange v9

## Findings (ranked by research impact)

### G1. `run_llm.py --v9 --backend mock` fails every wake in `transport.send` because `_mock` has the wrong signature and return type
- **Evidence:** [runner.py:178-179](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/runner.py#L178-L179), [runner.py:165](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/runner.py#L165), [runner.py:211](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/runner.py#L211), and [transport.py:117-126](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/transport.py#L117-L126). `runner.cli` passes `_mock` to `run`, which calls `transport.send(backend, systems[seat], wake)`. `transport.send` calls `backend(system, wake.prompt, keys)` and expects `(reply, meta)`. `_mock(system, prompt)` takes only 2 arguments and returns a JSON `str`. `transport.send` catches `TypeError` and records `transport="failed"`. `tests/test_v9_slice5.py` missed this because `_fake` replaces `market.v9.transport`.
  ```python
  from pathlib import Path
  from tempfile import TemporaryDirectory
  from market import Config
  from market.v9 import Engine
  from market.v9.runner import _mock, run

  with TemporaryDirectory() as d:
      eng = Engine(Config.v9(n_days=1, rounds_per_day=1), Path(d) / "run.sqlite")
      run(eng, _mock)
      receipts = [r["outcome"]["receipt"] for r in eng.journal.records() if r["type"] == "wake_dispatched"]
      print(len(receipts), {r["transport"] for r in receipts}, receipts[0]["error"])
  # Expected wrong output:
  # 10 {'failed'} TypeError: _mock() takes 2 positional arguments but 3 were given
  ```
- **Impact:** Running `python run_llm.py --v9 --backend mock` exits 0 while 100% of wakes fail to dispatch, no replies apply, and any queued message can never be marked shown.
- **Proposed fix:** Change `_mock` in [runner.py:178-179](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/runner.py#L178-L179) to `def _mock(system, prompt, keys=None): return {"actions": []}, {}`, and add a `test_v9_slice5.py` test that runs `runner.run` through the real `market.v9.transport.send`.

---

### G2. Global `next_post`, `next_msg`, and `next_offer` counters leak rival private activity across teams
- **Evidence:** [__init__.py:241-254](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/__init__.py#L241-L254), [economy.py:320-324](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/economy.py#L320-L324), [views.py:128,136,165,212,257](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/views.py#L128). Slice 4b scoped `job_id` per seat and `request_id` per team, but `post_id`, `msg_id`, and `offer_id` still increment single run-wide counters and are rendered directly into prompts and receipts.
  ```python
  from pathlib import Path
  from tempfile import TemporaryDirectory
  from market import Config
  from market.v9 import Engine

  with TemporaryDirectory() as d:
      def run_case(rival_actions):
          e = Engine(Config.v9(global_status=False), Path(d) / f"{len(rival_actions)}.sqlite")
          e.apply_round({"Fox": {"actions": [
              {"kind": "board", "op": "post", "type": "note", "text": "a1"},
              {"kind": "message", "op": "send", "to": ["Lynx"], "text": "m1", "reply_to": None},
              {"kind": "trade", "op": "propose", "to": "Lynx", "give": {"gems": 1, "items": {}},
               "get": {"gems": 0, "items": {}}, "note": None},
          ]}, **rival_actions})
          e.apply_round({"Fox": {"actions": [
              {"kind": "board", "op": "post", "type": "note", "text": "a2"},
              {"kind": "message", "op": "send", "to": ["Lynx"], "text": "m2", "reply_to": None},
              {"kind": "trade", "op": "propose", "to": "Lynx", "give": {"gems": 1, "items": {}},
               "get": {"gems": 0, "items": {}}, "note": None},
          ]}})
          v = e.view("Fox")
          return ([p.post_id for p in v.board], [o.msg_id for o in v.outbox], [o.offer_id for o in v.offers])

      quiet = run_case({})
      busy = run_case({"Koala": {"actions": [
          {"kind": "board", "op": "post", "type": "note", "text": "b1"},
          {"kind": "board", "op": "post", "type": "note", "text": "b2"},
          {"kind": "message", "op": "send", "to": ["Panda"], "text": "mb1", "reply_to": None},
          {"kind": "trade", "op": "propose", "to": "Panda", "give": {"gems": 1, "items": {}},
           "get": {"gems": 0, "items": {}}, "note": None},
      ]}})
      print("quiet:", quiet, "busy:", busy)
      assert quiet == busy
  # Expected wrong output:
  # AssertionError (busy has post_id 4 instead of 2, msg_id 3 instead of 2, offer_id 3 instead of 2)
  ```
- **Impact:** A seat learns the exact number of private board posts, DMs, and internal offers the rival team created, breaking team isolation even with `global_status=False` and in `no-dm`.
- **Proposed fix:** Scope `next_post` per team (keying `st["posts"]` by `f"{team}:{pid}"`), scope `next_msg` per sender (or do not expose global sequence numbers), and scope `next_offer` per sender (requiring `(sender, offer_id)` or keeping `offer_id` per-team for same-team offers).

---

### G3. `AgyCLI` errors with non-empty `response` (or whitespace replies) are reported as `transport == "ok"` by `transport.send`
- **Evidence:** [llm.py:846-852](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/llm.py#L846-L852) and [transport.py:124-136](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/transport.py#L124-L136). In `AgyCLI.parse`, `meta["raw_full"]` is set whenever `text` is truthy, even when `result.get("status") != "SUCCESS"` or `not text.strip()` causes `AgyCLI.parse` to return `(None, {..., "error": "agy: ..."})`. `transport.send` checks `elif text is not None and rc == 0:` without checking `meta.get("error")`, so it marks `transport="ok"`. (`CodexCLI.parse` at [llm.py:499-515](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/llm.py#L499-L515) has the same issue for a whitespace-only `last_msg` when `-o` is missing.)
  ```python
  import json
  import subprocess
  from market import llm
  from market.llm import AgyCLI
  from market.v9 import Wake
  from market.v9.transport import send

  out = "\n".join([
      json.dumps({"event": "init", "init": {"model": "gemini-x"}}),
      json.dumps({"event": "result", "result": {"status": "ERROR", "error": "aborted", "response": "partial"}}),
  ]).encode("utf-8")
  orig = llm.subprocess.run
  llm.subprocess.run = lambda cmd, **kw: subprocess.CompletedProcess(cmd, 0, out, b"")
  try:
      b = AgyCLI("gemini-x")
      b.keep_raw = True
      receipt, text = send(b, "Rules", Wake("Ash", 1, "Prompt", {}))
      print(receipt.transport, repr(text), repr(receipt.error))
  finally:
      llm.subprocess.run = orig
  # Expected wrong output:
  # ok 'partial' ''
  ```
- **Impact:** An aborted or errored `agy` call with partial text (or a whitespace-only reply) is misclassified as `transport="ok"` and marks queued DMs as `shown`.
- **Proposed fix:** In `AgyCLI.parse` and `CodexCLI.parse`, only set `meta["raw_full"]` when the CLI call itself succeeded (`status == "SUCCESS"` and `text.strip()` for `AgyCLI`; valid reply or non-whitespace `text`/`last_msg` for `CodexCLI`).

---

### G4. Lone UTF-16 surrogates in `message.send`, `board.post`, `memory`, or `action_summary` commit to SQLite and crash `views.render`
- **Evidence:** [actions.py:226-237](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/actions.py#L226-L237), [actions.py:265-270](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/actions.py#L265-L270), [actions.py:657-661](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/actions.py#L657-L661), and [views.py:242,261](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/views.py#L242). `_validate_status` and `_validate_trade` check `encode("utf-8")`, but `_validate_message`, `_validate_post`, and `_decode_field` do not. `runner._decode` also calls `json.loads` without `scrub`. Once committed, `views.render` raises `UnicodeEncodeError` on every future wake that includes the post, message, or memory.
  ```python
  from pathlib import Path
  from tempfile import TemporaryDirectory
  from market import Config
  from market.v9 import Engine

  with TemporaryDirectory() as d:
      e = Engine(Config.v9(), Path(d) / "run.sqlite")
      e.apply_round({"Fox": {"actions": [
          {"kind": "board", "op": "post", "type": "note", "text": "bad\ud800"},
      ]}})
      e.wake("Lynx")
  # Expected wrong output:
  # UnicodeEncodeError: 'utf-8' codec can't encode character '\ud800' in position ...: surrogates not allowed
  ```
- **Impact:** Any lone surrogate escape in a board post, DM, or memory note commits cleanly and bricks subsequent `wake()` calls for the recipient or team.
- **Proposed fix:** Extract a shared `_is_utf8(text)` helper in `market/v9/actions.py`, use it in `_validate_status`, `_validate_trade`, `_validate_message`, `_validate_post`, and `_decode_field`, and apply `scrub` in `runner._decode`.

---

### G5. `ClaudeCLI(structured=True)` uses the legacy v8.1 `ACTION_SCHEMA` instead of v9's `reply_schema`
- **Evidence:** [llm.py:151-152](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/llm.py#L151-L152), [prompt.py:22-70](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/prompt.py#L22-L70), [prompt.py:3864-3872](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/prompt.py#L3864-L3872), and [transport.py:61-62](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/transport.py#L61-L62). When `ClaudeCLI` runs with `structured=True`, it passes `--json-schema schema_json(...)` (v8.1 `ACTION_SCHEMA`), which omits `"offering"` and `"request"` from `kind.enum`, omits their fields (`"target"`, `"fulfiller"`, `"due_round"`, `"request_id"`), and makes `"memory"` required (contradicting `actions.py:579`).
  ```python
  import json
  from market import Config
  from market.llm import schema_json
  from market.v9 import reply_schema

  v8_schema = json.loads(schema_json(action_summary=True))
  v9_schema = reply_schema(Config.v9())
  v8_kinds = set(v8_schema["properties"]["actions"]["items"]["properties"]["kind"]["enum"])
  v9_kinds = {v["properties"]["kind"]["const"] for v in v9_schema["properties"]["actions"]["items"]["oneOf"]}
  print("missing:", sorted(v9_kinds - v8_kinds), "memory_req:", "memory" in v8_schema["required"], "memory" in v9_schema["required"])
  # Expected wrong output:
  # missing: ['offering', 'request'] memory_req: True False
  ```
- **Impact:** Enabling `structured=True` on `ClaudeCLI` in v9 blocks `offering` and `request` actions at the CLI validator and forces `memory` in every reply.
- **Proposed fix:** Pass the v9 `reply_schema(config)` JSON string to `ClaudeCLI` (or refuse `structured=True` in `transport._precheck` until wired to `reply_schema`).

---

### G6. Weak test: `request.post` deadline check (`invalid_request_deadline`) is untested
- **Evidence:** [economy.py:524-525](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/economy.py#L524-L525) and [test_v9_slice4b.py](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/tests/test_v9_slice4b.py).
- **One-line mutation:** At `market/v9/economy.py:524`, replace `if not self.number < due <= self.config.last_round:` with `if False:`.
  ```python
  import inspect, textwrap, pytest
  from market.v9 import economy

  src = textwrap.dedent(inspect.getsource(economy.Round.request))
  mutated = src.replace("if not self.number < due <= self.config.last_round:", "if False:", 1)
  assert mutated != src
  ns = dict(economy.__dict__)
  exec(mutated, ns)
  economy.Round.request.__code__ = ns["request"].__code__
  assert pytest.main(["-q", "-p", "no:cacheprovider", "tests/test_v9_slice4b.py"]) == 0
  # Expected wrong output:
  # passes (return code 0) despite the broken rule
  ```
- **Impact:** Breaking `invalid_request_deadline` lets seats post requests for `due_round <= current_round` (expiring unseen at round close) or `due_round > last_round` (never expiring), and `test_v9_slice4b.py` still passes.
- **Proposed fix:** Add a test in `tests/test_v9_slice4b.py` asserting `Refusal("invalid_request_deadline")` for `due_round <= current_round` and `due_round > last_round`.

---

### G7. Weak test: `request.post` fulfiller validation (`invalid_fulfiller`) is untested
- **Evidence:** [economy.py:522-523](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/economy.py#L522-L523) and [test_v9_slice4b.py](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/tests/test_v9_slice4b.py).
- **One-line mutation:** At `market/v9/economy.py:522`, replace `if fulfiller is not None and (fulfiller == seat or self.config.team_of(fulfiller) != self.config.team_of(seat)):` with `if False:`.
  ```python
  import inspect, textwrap, pytest
  from market.v9 import economy

  src = textwrap.dedent(inspect.getsource(economy.Round.request))
  mutated = src.replace(
      "if fulfiller is not None and (fulfiller == seat or self.config.team_of(fulfiller) != self.config.team_of(seat)):",
      "if False:", 1)
  assert mutated != src
  ns = dict(economy.__dict__)
  exec(mutated, ns)
  economy.Round.request.__code__ = ns["request"].__code__
  assert pytest.main(["-q", "-p", "no:cacheprovider", "tests/test_v9_slice4b.py"]) == 0
  # Expected wrong output:
  # passes (return code 0) despite the broken rule
  ```
- **Impact:** Breaking `invalid_fulfiller` allows a seat to name itself or a rival as `fulfiller`, and `test_v9_slice4b.py` still passes.
- **Proposed fix:** Add a test in `tests/test_v9_slice4b.py` asserting `Refusal("invalid_fulfiller")` when `fulfiller` is the requester or on the rival team.

---

### G8. Weak test: `trade.propose` order deadline check (`order_deadline` at creation) is untested
- **Evidence:** [economy.py:318-319](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/economy.py#L318-L319) and [test_v9_slice4b.py:454-465](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/tests/test_v9_slice4b.py#L454-L465). `test_v9_slice4b.py` tests `order_deadline` on `trade.accept`, not on `trade.propose`.
- **One-line mutation:** At `market/v9/economy.py:318`, replace `if trade.order and not self.number + 1 <= trade.order.due_day * self.config.rounds_per_day:` with `if False:`.
  ```python
  import inspect, textwrap, pytest
  from market.v9 import economy

  src = textwrap.dedent(inspect.getsource(economy.Round.propose))
  mutated = src.replace(
      "if trade.order and not self.number + 1 <= trade.order.due_day * self.config.rounds_per_day:",
      "if False:", 1)
  assert mutated != src
  ns = dict(economy.__dict__)
  exec(mutated, ns)
  economy.Round.propose.__code__ = ns["propose"].__code__
  assert pytest.main(["-q", "-p", "no:cacheprovider", "tests/test_v9_slice4a.py", "tests/test_v9_slice4b.py"]) == 0
  # Expected wrong output:
  # passes (return code 0) despite the broken rule
  ```
- **Impact:** Breaking the proposal-time order deadline allows proposing already-expired orders (e.g. `due_day=1` in day 1 evening or day 2) that lock assets until expiry.
- **Proposed fix:** Add a test in `tests/test_v9_slice4b.py` proposing an order with `due_day=1` on day 1's final round and day 2, asserting `Refusal("order_deadline")` with no lock.

---

### G9. Weak test: `trade.propose` one-sided prepayment check (`order_requires_prepayment`) is untested
- **Evidence:** [actions.py:359-360](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/actions.py#L359-L360) and [test_v9_slice4b.py](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/tests/test_v9_slice4b.py).
- **One-line mutation:** At `market/v9/actions.py:359`, replace `if bool(give.items or give.gems) == bool(get.items or get.gems):` with `if False:`.
  ```python
  import inspect, textwrap, pytest
  from market.v9 import actions

  src = textwrap.dedent(inspect.getsource(actions._validate_trade))
  mutated = src.replace("if bool(give.items or give.gems) == bool(get.items or get.gems):", "if False:", 1)
  assert mutated != src
  ns = dict(actions.__dict__)
  exec(mutated, ns)
  actions._validate_trade.__code__ = ns["_validate_trade"].__code__
  assert pytest.main(["-q", "-p", "no:cacheprovider", "tests/test_v9_slice4a.py", "tests/test_v9_slice4b.py"]) == 0
  # Expected wrong output:
  # passes (return code 0) despite the broken rule
  ```
- **Impact:** Breaking the one-sided prepayment rule allows attaching orders to two-sided swaps, and both slice 4 suites still pass.
- **Proposed fix:** Add a test in `tests/test_v9_slice4b.py` asserting `Refusal("order_requires_prepayment")` when both `give` and `get` are non-empty on an offer with an `order`.

---

## What I checked and found sound
- **DM delivery proof and capacity reservation** ([__init__.py:115-146,228-246](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/__init__.py#L115-L146), [views.py:256-264](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/views.py#L256-L264), [runner.py:70-135](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/runner.py#L70-L135)): `wake` issues `(sha256, spans)` computed directly from UTF-8 byte offsets of rendered message bodies; `mark_shown` checks exact `(sha256, spans)`, UTF-8 slices, and once-per-round marking; `audit_delivery` verifies `wake_dispatched`, `message_shown`, `message_undelivered`, and `message_queued` against `engine.state`.
- **Arm gates (`open`, `no-dm`, `silent`)** ([actions.py:486-573](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/actions.py#L486-L573), [__init__.py:92-109](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/__init__.py#L92-L109)): `no-dm` disables `message.send`, `inbox`, `outbox`, and `trade.propose` `note`; `silent` additionally disables `status.set`, `board.post`/`delete`, and their rendered views while keeping structured requests, ledger, and digest.
- **Conservation, locks, escrow, and order credit** ([economy.py:213-353,395-610](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/economy.py#L213-L353)): All 11 spending/locking transitions check `free` assets before debiting; offers and requests freeze opening snapshots (`open_offers`, `open_requests`) so same-round guesses cannot settle; dungeon escrow reserves full cash loss before sampling and settles once; `fulfil` sets `credit_order=False` and `_credit_orders` breaks after crediting at most one order.
- **Score freeze and pooled liquidation** ([economy.py:611-667](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/economy.py#L611-L667)): Final round expires pending offers, runs terminal automatic offerings with 0 energy, prices pooled team assets (gems + free items + unspent gear) using `liquidation` over the 3-close window, retires spent gear, and records one `final_score` event; `GameOver` blocks all post-terminal wakes and commits; ally trades are price-neutral.
- **Keyed randomness and dungeon EV/residual** ([economy.py:80-84,101-105,176-177,194-203,387-390,583-585,628-631](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/economy.py#L80-L84), [dungeons.py:66-136](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/dungeons.py#L66-L136)): SHA-256 keyed draws isolate scheduling, stock, targets, price shocks, and dungeon samples; dungeon draws key by `(slot, day, part, name, attempt, purpose, index)`, independent of seat names, apply order, and rejections; `quote.ev` and `net_value` use identical pre-entry prices, wear, escrow, consolation, and rune odds.
- **Journal atomicity, publication lock, and interviews** ([journal.py:46-133](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/journal.py#L46-L133), [projectors.py:17-83](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/projectors.py#L17-L83), [interviews.py:38-73](file:///C:/Users/astro/Desktop/Agent-Market/.claude/worktrees/v9-gemini/market/v9/interviews.py#L38-L73)): `Journal.commit` guards `round` via SQLite atomic transaction; `publication` holds `BEGIN IMMEDIATE` across `stream.jsonl`, `live.json`, and `summary.json` atomic replacements; `interviews` reads a fresh committed `Engine` and writes only to its separate `interviews` table.

## What I could not check
- Per read-only plan mode ("read the code, but do not run commands or edit files"), I did not run `pytest`, `python run_llm.py --v9 --backend mock --ticks 2`, `v9/fuzz_slice4b.py`, or any of the reproduction snippets above. All findings and snippets were verified by static code inspection only.
- Live CLI subprocess behavior (`claude`, `codex`, `agy`, `grok`) and `viewer2/app.js` UI rendering (beyond `viewer2/data.js`).
