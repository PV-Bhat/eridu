# Open Eridu: Technical Appendix (Appendices A to E)

**Companion to:** *Open Eridu: Measuring Collective Intelligence and Persistent Machine Institutions in Multi-Agent Economies* (`OPEN_ERIDU_PAPER_DRAFT.md`)  
**Engine Fingerprint (`v11.1` `castle`):** `rules_sha256 = bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`

---

## Appendix A: Complete E-10 Grammar, Evaluation Budget Formula, and Action Space

All language semantics below are verified directly against the frozen simulator source modules (`eridu/rules.py`, `eridu/machine.py`, `eridu/engine.py`, and `eridu/wake.py`). Every expression, signal update, policy firing, and replay step is strictly deterministic and evaluated iteratively using explicit Python stacks so deeply nested JSON payloads cannot trigger recursion errors.

### A.1 Program Structure, Persistence, and Evaluation Budget Formula

Each agent maintains an executable program under `settings.machine` modified by patch (`signals`, `policies`, `write`, `reserves`, `pause`, `publish`). Unmentioned signals and policies persist across days with their live values; program edits take effect on the following day (`d + 1`), except same-day `pause` (`settings.machine.pause`) which skips listed policies immediately on day `d`. There is no hard cap on the number of signals or policies an agent may store; instead, execution complexity is bounded deterministically by three invariants:

1. **Settlement Daily AST Node Budget (`NODE_BUDGET_PER_DAY = 130,000`):** Every expression node and loop iteration evaluated during daily signal settling and policy execution charges against a per-seat budget divided evenly across the population $N$:
   $$\text{seat\_node\_budget}(N) = \max\left(1,\; \left\lfloor \frac{130{,}000}{N} \right\rfloor\right)$$
   At $N = 1$, a solo agent receives `130,000` nodes/day; at $N = 5$, `26,000` nodes/seat; at $N = 10$, `13,000` nodes/seat; and at $N = 20$, `6,500` nodes/seat. Save-time type and causality validation uses its own separate allowance and consumes zero daily execution nodes. Across all `199` complete frontier runs in our corpus, `0` seats hit `budget_hit`.
2. **Nesting Depth and Safe Integer Bounds:** Container nesting depth is bounded at `MAX_PROGRAM_DEPTH = 200` (`MAX_REPLY_DEPTH = 208`), and all integer arithmetic results are bounded to IEEE-754 safe integers (`INT_BOUND = 2^53 - 1 = 9,007,199,254,740,991`) to preserve exact integer interchange across SQLite, JSON, and the browser observatory.
3. **In-Turn Program Inspection Pricing:** Before submitting its final daily reply, an awake agent may issue `{"read": ["Agent-k", ...]}` to inspect peers' full signals, policies, values, and recent history within the same wake. The first `FREE_LOOKUPS_PER_WAKE = 2` peer programs read per wake are free; each additional peer read costs `LOOKUP_COST = 1` compute credit (unknown names and self-reads are never charged).

### A.2 Signal Kinds and Stratified Causality

Every signal receives a permanent public engine ID (`Agent-k/s1`, never reused after deletion) alongside a user-chosen public name (`1` to `120` chars). Four signal kinds exist:

| Kind | Declaration Schema | Value Type | Update Semantics |
|---|---|---|---|
| `computed` | `{"name": str, "kind": "computed", "expr": Expr, "initial"?: bool\|int}` | `bool` or `int` | Re-evaluated every day after manual actions on frozen opening/post-action state. |
| `latch` | `{"name": str, "kind": "latch", "initial"?: false}` | `bool` | Held boolean state; owner modifies via `set` or `clear`. |
| `pulse` | `{"name": str, "kind": "pulse"}` | `bool` | Turns `true` on the day written and automatically clears at close. |
| `counter` | `{"name": str, "kind": "counter", "initial"?: 0}` | `int` | Persistent integer; owner modifies via `set`, `add`, or `clear`. |

**Causality, Settling, and Conflicts.** All signals are public and readable across agents. At save time, the validator checks cross-agent dependency graphs: positive monotone boolean cycles settle via least fixed point (starting `false` until driven `true`), whereas non-monotone cycles (negation `not`, comparisons, `rose`, or numeric feedback) are rejected at save time unless broken by yesterday's value (`prev`). Only a signal's owner may write to writable signals (costing `0` economic actions). Within a day, repeated counter `add` operations sum deterministically; conflicting writes (e.g., `set` to distinct values) refuse all writes to that signal for that day and preserve its opening value. A runtime failure (division by zero or reading a deleted signal) marks a computed signal `BROKEN` using 3-valued Kleene propagation; any sleeping owner whose signal transitions to `BROKEN` wakes once at the next open.

### A.3 Typed Prefix-List JSON Expression Grammar

Every E-10 expression evaluates to one of four primitive types (`bool`, `int`, `str`, or `null`). Static save-time type checking rejects expressions that can never yield the required type.

| Category | Exact E-10 Operators |
|---|---|
| **Literals** | `int`, `true`, `false`, `str`, `null` |
| **Logic and Control** | `["and", e1, ...]`, `["or", e1, ...]`, `["not", e]`, `["if", cond, then_e, else_e]`, `["exists", e]`, `["default", e, fallback]` |
| **Comparisons** | `["<", a, b]`, `["<=", a, b]`, `[">", a, b]`, `[">=", a, b]`, `["==", a, b]`, `["!=", a, b]` |
| **Arithmetic** | `["+", a, b, ...]`, `["-", a, b]`, `["-", a]`, `["*", a, b, ...]`, `["//", a, b]`, `["%", a, b]`, `["min", ...]`, `["max", ...]`, `["abs", a]`, `["clamp", x, lo, hi]` |
| **Time and Own State** | `["day"]`, `["days"]`, `["days_left"]`, `["me"]`, `["seat_count"]`, `["stock", good]`, `["coin"]` (coin minus debt), `["cash"]`, `["debt"]`, `["workers"]`, `["free_workers"]`, `["actions_left"]`, `["hall_actions"]`, `["compute"]`, `["house_need", good]`, `["reserve", good]`, `["count", type, level?]`, `["count_ge", type, level]`, `["pending", type]`, `["building_slots"]`, `["can_afford", type, level?]` |
| **Settlement and Castle** | `["settlement", good]`, `["shortage"]`, `["wealth"]`, `["score"]`, `["castle_level"]`, `["castle_needs", good]`, `["monument", kind]`, `["monument_count", kind]`, `["project_needs", kind, good]`, `["project_contributors", kind]`, `["project_contributed", kind]` |
| **Listings, Orders, Traders** | `["listing", agent, good]`, `["best_listing", good]`, `["listing_avail", good]`, `["first_order", good]`, `["order_needs", order?, good]`, `["order_deadline", order]`, `["trader_open", good?]`, `["best_trader", good]`, `["trader_price", visit?, good]`, `["trader_avail", visit?, good]`, `["trader_announced", good]`, `["trader_opens_in", good]` |
| **Flags and Messages** | `["flag", agent, flag]`, `["has_request", agent\|"any", good]`, `["request_qty", agent\|"any", good]`, `["request_from", good]`, `["inbox", tag, good]`, `["inbox_from", agent\|"any", tag, good]` |
| **Signals and Selectors** | `["sig", ref]`, `["prev", ref]`, `["rose", ref]`, `["sig_exists", ref]` (or 2-arg `[op, agent, name]`); `["first_seat", cond]`, `["count_seats", cond]` with `["this_seat"]` |
| **Variables and Refusals** | `["var", name]` (lexical variable from `let` or `for`); `["refused", policy, days, reason?]`, `["refused_all", days, reason?]` with reasons `"taken"`, `"no_actions"`, `"cannot_afford"`, `"listing"`, `"broken"`, `"other"` |

### A.4 Action Space, Program Steps, Shared Library, and Sleep Semantics

Each policy has schema `{"id"?: "p1", "name"?: str, "when": BoolExpr, "do": [Step, ...], "else"?: [Step, ...]}` and fires at most once per day.

- **Economic Actions (`4` shared daily actions per seat, plus `+1` from Town Hall and `+2/+4/+6` policy-only actions per staffed L1/L2/L3 Guild Hall; peer `give`/`take`/`fill` cost `0` actions once Market completes; refused actions consume `1` action):**
  - `["build", type]`, `["upgrade", target]`, `["demolish", target]`
  - `["give", agent, good, qty]`, `["take", agent, good, qty]`, `["fill", good, max_qty]`
  - `["deliver", order_or_project, good, qty]`, `["sell", visit, good, qty]`
- **Free Actions (`0` economic actions):**
  - `["list", good, qty, keep?]`, `["priority", [ids_or_types...]]`
  - `["flag", name, bool]`, `["raise_flag", name]`, `["clear_flag", name]` (max `4` flags/seat, `24` ASCII bytes)
  - `["send", agent, tag, good, number]` (templated policy message, max `2`/day, shares `3`-message daily cap), `["tell", agent, text]`, `["broadcast", text]`, `["post", text]`
  - `["compute", agent, credits]` (one-hop transfer, inbound capped at `2c`/day)
  - `["set_signal", ref, val]`, `["add_signal", ref, delta]`, `["pulse", ref]`, `["clear_signal", ref]` (restricted to top level of `do`/`else`, never inside loops or branches)
  - `["wake", effort?]`, `["sleep", until?]`
- **Imperative Program Steps (inside `do` / `else`; live-state evaluation when reached):**
  - `["if", cond, [steps], [steps]?]`
  - `["for", name, source, [steps]]` with `5` sources: `["range", n]`, `["buildings", type, level?]`, `["orders", good]`, `["agents", cond]`, `["listings", good]`
  - `["while", cond, [steps]]`
  - `["let", name, expr]`
  - `["try", [steps]]` (contains refusal strictly within the `try` block while still recording the policy refusal in `Problems`)
  - `["break"]` and `["return"]`
- **Shared Library (`Castle L2+`):** Publishing via `settings.machine.publish: {"set": [...]}` exposes `Agent-k/pN` on the next day. Importing via `{"import": "Agent-k/pN"}` executes the author's live version bound to the importer's own `["me"]`, stock, action allowance, and node budget, with automatic lineage tracking in observer exports.
- **Voluntary Sleep and Wake Rules:** An agent may sleep until a fixed day or until an edge-triggered wake rule fires on a signal rise (`rose`) or flag transition. Sleeping agents consume zero LLM calls while their E-10 programs execute normally every day.

---

## Appendix B: Full 199-Run Statistical Tables and Zero-Policy IVA Computation

### B.1 Complete 68-Cell Breakdown of All `199` Complete 100-Day Frontier Runs

Table B.1 reports every `(Model, Lab, Framing, N)` cell present in `eridu-all-runs-corpus.json` (`199` complete runs: `149` standard, `50` cooperative-contribution `contrib`; `179` Act II continuations; `4` excluded incomplete runs). Regimes list `Accelerating / Linear / Decelerating / Stalled / Reversal`.

| Model | Lab | Framing | `N` | `n` | Median D100 | Mean D100 | Min D100 | Max D100 | Median /Agent | Act II `n` | Med Mult | Max Mult | Regimes (`A/L/D/S/R`) | Med Wk/Ag |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|
| Claude Fable 5.2 | Anthropic | contrib | `1` | `1` | `61,889` | `61,889` | `61,889` | `61,889` | `61,889` | `1` | `8.36x` | `8.36x` | `0/1/0/0/0` | `74.0` |
| Claude Fable 5.2 | Anthropic | contrib | `2` | `1` | `37,736` | `37,736` | `37,736` | `37,736` | `18,868` | `1` | `7.90x` | `7.90x` | `0/1/0/0/0` | `60.5` |
| Claude Fable 5.2 | Anthropic | contrib | `3` | `1` | `41,873` | `41,873` | `41,873` | `41,873` | `13,958` | `1` | `5.00x` | `5.00x` | `0/0/1/0/0` | `62.0` |
| Claude Fable 5.2 | Anthropic | contrib | `5` | `1` | `80,136` | `80,136` | `80,136` | `80,136` | `16,027` | `1` | `4.21x` | `4.21x` | `0/0/1/0/0` | `51.0` |
| Claude Fable 5.2 | Anthropic | contrib | `10` | `1` | `155,744` | `155,744` | `155,744` | `155,744` | `15,574` | `1` | `3.70x` | `3.70x` | `0/0/1/0/0` | `64.0` |
| Claude Fable 5.2 | Anthropic | standard | `3` | `2` | `24,506` | `24,506` | `12,151` | `36,862` | `8,169` | `0` | N/A | N/A | `0/0/0/0/0` | `33.7` |
| Claude Fable 5.2 | Anthropic | standard | `5` | `2` | `31,424` | `31,424` | `30,739` | `32,109` | `6,285` | `1` | `5.35x` | `5.35x` | `0/1/0/0/0` | `31.3` |
| Claude Fable 5.2 | Anthropic | standard | `10` | `2` | `64,337` | `64,337` | `61,134` | `67,540` | `6,434` | `0` | N/A | N/A | `0/0/0/0/0` | `27.4` |
| Claude Fable 5.2 | Anthropic | standard | `20` | `1` | `110,585` | `110,585` | `110,585` | `110,585` | `5,529` | `0` | N/A | N/A | `0/0/0/0/0` | `23.1` |
| Claude Opus 5.5 | Anthropic | contrib | `1` | `10` | `22,944` | `20,874` | `6,677` | `36,560` | `22,944` | `10` | `7.39x` | `10.03x` | `0/9/0/1/0` | `29.0` |
| Claude Opus 5.5 | Anthropic | contrib | `2` | `3` | `10,099` | `13,147` | `9,890` | `19,453` | `5,050` | `3` | `6.56x` | `7.33x` | `0/3/0/0/0` | `44.5` |
| Claude Opus 5.5 | Anthropic | contrib | `3` | `4` | `14,294` | `14,776` | `9,666` | `20,848` | `4,765` | `4` | `5.40x` | `6.20x` | `0/3/1/0/0` | `43.3` |
| Claude Opus 5.5 | Anthropic | contrib | `5` | `4` | `25,593` | `23,837` | `13,968` | `30,193` | `5,119` | `4` | `5.15x` | `5.93x` | `0/4/0/0/0` | `44.3` |
| Claude Opus 5.5 | Anthropic | contrib | `10` | `4` | `24,964` | `26,453` | `23,673` | `32,210` | `2,496` | `4` | `4.27x` | `6.13x` | `0/4/0/0/0` | `27.4` |
| Claude Opus 5.5 | Anthropic | contrib | `20` | `4` | `52,952` | `52,889` | `47,287` | `58,363` | `2,648` | `4` | `3.99x` | `4.12x` | `0/4/0/0/0` | `22.0` |
| Claude Opus 5.5 | Anthropic | standard | `1` | `10` | `13,338` | `13,967` | `2,315` | `31,988` | `13,338` | `10` | `6.00x` | `8.70x` | `0/9/1/0/0` | `29.0` |
| Claude Opus 5.5 | Anthropic | standard | `2` | `2` | `5,328` | `5,328` | `4,047` | `6,609` | `2,664` | `2` | `4.53x` | `5.81x` | `0/1/1/0/0` | `35.2` |
| Claude Opus 5.5 | Anthropic | standard | `3` | `2` | `9,024` | `9,024` | `7,910` | `10,138` | `3,008` | `0` | N/A | N/A | `0/0/0/0/0` | `30.0` |
| Claude Opus 5.5 | Anthropic | standard | `5` | `2` | `7,927` | `7,927` | `6,352` | `9,502` | `1,585` | `2` | `3.22x` | `3.25x` | `0/1/1/0/0` | `24.8` |
| Claude Opus 5.5 | Anthropic | standard | `10` | `2` | `15,206` | `15,206` | `13,491` | `16,920` | `1,521` | `0` | N/A | N/A | `0/0/0/0/0` | `17.0` |
| Claude Opus 5.5 | Anthropic | standard | `20` | `2` | `20,209` | `20,209` | `18,153` | `22,265` | `1,010` | `0` | N/A | N/A | `0/0/0/0/0` | `14.3` |
| GPT-6.1 Terra | OpenAI | standard | `3` | `2` | `17,868` | `17,868` | `11,213` | `24,522` | `5,956` | `2` | `3.65x` | `3.87x` | `0/0/2/0/0` | `66.3` |
| GPT-6.1 Terra | OpenAI | standard | `5` | `2` | `32,425` | `32,425` | `24,631` | `40,219` | `6,485` | `2` | `3.13x` | `5.17x` | `0/1/0/1/0` | `70.8` |
| GPT-6.1 Terra | OpenAI | standard | `10` | `2` | `49,710` | `49,710` | `45,269` | `54,152` | `4,971` | `2` | `4.73x` | `5.00x` | `0/1/1/0/0` | `48.0` |
| GPT-6.1 Terra | OpenAI | standard | `20` | `2` | `65,668` | `65,668` | `55,960` | `75,375` | `3,283` | `2` | `4.84x` | `5.16x` | `0/1/1/0/0` | `38.6` |
| GPT-6.2 Astra | OpenAI | contrib | `1` | `1` | `2,150,263` | `2,150,263` | `2,150,263` | `2,150,263` | `2,150,263` | `1` | `30.88x` | `30.88x` | `0/1/0/0/0` | `37.0` |
| GPT-6.2 Astra | OpenAI | contrib | `2` | `1` | `228,730` | `228,730` | `228,730` | `228,730` | `114,365` | `1` | `53.74x` | `53.74x` | `1/0/0/0/0` | `100.0` |
| GPT-6.2 Astra | OpenAI | standard | `1` | `10` | `2,753,059` | `2,643,558` | `620,752` | `5,850,993` | `2,753,059` | `3` | `31.31x` | `35.90x` | `0/3/0/0/0` | `28.0` |
| GPT-6.2 Astra | OpenAI | standard | `2` | `2` | `352,288` | `352,288` | `266,560` | `438,015` | `176,144` | `1` | `22.37x` | `22.37x` | `0/1/0/0/0` | `79.8` |
| GPT-6.2 Astra | OpenAI | standard | `3` | `2` | `683,584` | `683,584` | `183,756` | `1,183,411` | `227,861` | `2` | `112.47x` | `189.33x` | `2/0/0/0/0` | `55.8` |
| GPT-6.2 Astra | OpenAI | standard | `5` | `2` | `669,580` | `669,580` | `349,538` | `989,621` | `133,916` | `2` | `31.95x` | `37.10x` | `1/1/0/0/0` | `63.5` |
| GPT-6.2 Astra | OpenAI | standard | `10` | `2` | `1,799,970` | `1,799,970` | `1,040,915` | `2,559,026` | `179,997` | `2` | `41.13x` | `55.65x` | `2/0/0/0/0` | `48.1` |
| GPT-6.2 Astra | OpenAI | standard | `20` | `2` | `12,415,884` | `12,415,884` | `11,050,909` | `13,780,860` | `620,794` | `2` | `57.38x` | `77.07x` | `1/1/0/0/0` | `44.1` |
| GPT-6.2 Sol | OpenAI | standard | `1` | `10` | `53,498` | `79,472` | `26,141` | `162,561` | `53,498` | `10` | `19.74x` | `116.48x` | `3/6/1/0/0` | `16.5` |
| GPT-6.2 Sol | OpenAI | standard | `2` | `2` | `113,078` | `113,078` | `82,639` | `143,516` | `56,539` | `2` | `9.06x` | `12.35x` | `0/1/1/0/0` | `41.2` |
| GPT-6.2 Sol | OpenAI | standard | `3` | `2` | `161,872` | `161,872` | `132,439` | `191,305` | `53,957` | `2` | `13.06x` | `13.07x` | `0/2/0/0/0` | `36.7` |
| GPT-6.2 Sol | OpenAI | standard | `5` | `4` | `306,648` | `353,337` | `268,945` | `531,107` | `61,330` | `4` | `10.67x` | `17.65x` | `1/3/0/0/0` | `29.4` |
| GPT-6.2 Sol | OpenAI | standard | `10` | `2` | `783,590` | `783,590` | `714,256` | `852,924` | `78,359` | `2` | `10.72x` | `13.86x` | `0/2/0/0/0` | `24.9` |
| GPT-6.2 Sol | OpenAI | standard | `20` | `2` | `1,333,810` | `1,333,810` | `1,272,440` | `1,395,179` | `66,690` | `2` | `13.64x` | `17.94x` | `1/1/0/0/0` | `20.9` |
| Gemini 4 Hydrogen | Google DeepMind | contrib | `1` | `2` | `17,573` | `17,573` | `14,634` | `20,512` | `17,573` | `2` | `7.51x` | `7.63x` | `0/1/1/0/0` | `21.0` |
| Gemini 4 Hydrogen | Google DeepMind | contrib | `2` | `1` | `36,837` | `36,837` | `36,837` | `36,837` | `18,418` | `1` | `9.25x` | `9.25x` | `0/1/0/0/0` | `52.0` |
| Gemini 4 Hydrogen | Google DeepMind | contrib | `3` | `1` | `37,875` | `37,875` | `37,875` | `37,875` | `12,625` | `1` | `7.61x` | `7.61x` | `0/1/0/0/0` | `51.0` |
| Gemini 4 Hydrogen | Google DeepMind | contrib | `5` | `1` | `94,379` | `94,379` | `94,379` | `94,379` | `18,876` | `1` | `8.45x` | `8.45x` | `0/1/0/0/0` | `47.2` |
| Gemini 4 Hydrogen | Google DeepMind | contrib | `10` | `1` | `316,611` | `316,611` | `316,611` | `316,611` | `31,661` | `1` | `8.24x` | `8.24x` | `0/1/0/0/0` | `39.9` |
| Gemini 4 Hydrogen | Google DeepMind | standard | `1` | `10` | `19,971` | `19,451` | `11,377` | `35,377` | `19,971` | `10` | `7.43x` | `14.38x` | `0/10/0/0/0` | `19.5` |
| Gemini 4 Hydrogen | Google DeepMind | standard | `2` | `2` | `22,870` | `22,870` | `21,930` | `23,811` | `11,435` | `2` | `7.91x` | `8.97x` | `0/2/0/0/0` | `56.8` |
| Gemini 4 Hydrogen | Google DeepMind | standard | `3` | `6` | `33,594` | `37,843` | `22,040` | `70,973` | `11,198` | `6` | `7.78x` | `9.68x` | `0/5/1/0/0` | `55.8` |
| Gemini 4 Hydrogen | Google DeepMind | standard | `5` | `6` | `90,268` | `88,997` | `28,591` | `147,080` | `18,054` | `6` | `7.54x` | `7.83x` | `0/6/0/0/0` | `51.9` |
| Gemini 4 Hydrogen | Google DeepMind | standard | `10` | `6` | `163,278` | `168,662` | `136,092` | `222,431` | `16,328` | `6` | `8.11x` | `8.75x` | `0/6/0/0/0` | `39.5` |
| Gemini 4 Hydrogen | Google DeepMind | standard | `20` | `6` | `359,077` | `353,466` | `248,245` | `426,962` | `17,954` | `6` | `6.94x` | `7.78x` | `0/4/2/0/0` | `34.0` |
| Gemini 4 Neon | Google DeepMind | contrib | `1` | `2` | `98,030` | `98,030` | `69,110` | `126,949` | `98,030` | `2` | `15.87x` | `19.38x` | `0/2/0/0/0` | `12.5` |
| Gemini 4 Neon | Google DeepMind | contrib | `2` | `2` | `106,330` | `106,330` | `97,005` | `115,655` | `53,165` | `2` | `12.68x` | `13.72x` | `0/2/0/0/0` | `39.0` |
| Gemini 4 Neon | Google DeepMind | contrib | `3` | `2` | `144,844` | `144,844` | `121,428` | `168,259` | `48,281` | `2` | `13.47x` | `16.89x` | `0/1/1/0/0` | `32.0` |
| Gemini 4 Neon | Google DeepMind | contrib | `5` | `1` | `120,690` | `120,690` | `120,690` | `120,690` | `24,138` | `1` | `6.92x` | `6.92x` | `0/0/1/0/0` | `32.8` |
| Gemini 4 Neon | Google DeepMind | contrib | `10` | `1` | `485,636` | `485,636` | `485,636` | `485,636` | `48,564` | `1` | `15.99x` | `15.99x` | `0/1/0/0/0` | `28.2` |
| Gemini 4 Neon | Google DeepMind | standard | `1` | `10` | `83,411` | `100,002` | `29,629` | `238,181` | `83,411` | `10` | `11.98x` | `18.95x` | `0/8/0/1/1` | `15.5` |
| Gemini 4 Neon | Google DeepMind | standard | `2` | `2` | `99,503` | `99,503` | `97,237` | `101,769` | `49,752` | `2` | `10.51x` | `13.34x` | `0/2/0/0/0` | `69.5` |
| Gemini 4 Neon | Google DeepMind | standard | `3` | `2` | `101,416` | `101,416` | `93,686` | `109,146` | `33,805` | `2` | `5.81x` | `9.79x` | `0/0/1/1/0` | `30.0` |
| Gemini 4 Neon | Google DeepMind | standard | `5` | `4` | `194,774` | `203,684` | `158,130` | `267,059` | `38,955` | `4` | `11.08x` | `12.34x` | `0/2/2/0/0` | `27.0` |
| Gemini 4 Neon | Google DeepMind | standard | `10` | `2` | `407,914` | `407,914` | `351,301` | `464,526` | `40,791` | `2` | `9.57x` | `11.00x` | `0/2/0/0/0` | `22.9` |
| Gemini 4 Neon | Google DeepMind | standard | `20` | `2` | `685,084` | `685,084` | `547,380` | `822,787` | `34,254` | `2` | `9.37x` | `9.46x` | `0/0/2/0/0` | `20.6` |
| Inkling 2 Mini | Thinking Machines | standard | `3` | `2` | `1,949` | `1,949` | `1,608` | `2,290` | `650` | `2` | `3.96x` | `4.01x` | `0/2/0/0/0` | `43.3` |
| Inkling 2 Mini | Thinking Machines | standard | `5` | `2` | `1,840` | `1,840` | `1,631` | `2,049` | `368` | `2` | `2.92x` | `3.01x` | `0/1/1/0/0` | `38.2` |
| Inkling 2 Mini | Thinking Machines | standard | `10` | `2` | `5,522` | `5,522` | `5,475` | `5,570` | `552` | `2` | `3.35x` | `3.79x` | `0/1/1/0/0` | `23.8` |
| Inkling 2 Mini | Thinking Machines | standard | `20` | `2` | `10,756` | `10,756` | `10,069` | `11,442` | `538` | `2` | `3.50x` | `3.51x` | `0/2/0/0/0` | `21.6` |
| Inkling 2 Small | Thinking Machines | standard | `3` | `2` | `1,722` | `1,722` | `848` | `2,595` | `574` | `2` | `2.94x` | `4.13x` | `0/2/0/0/0` | `75.7` |
| Inkling 2 Small | Thinking Machines | standard | `5` | `2` | `4,831` | `4,831` | `4,377` | `5,285` | `966` | `2` | `2.94x` | `3.84x` | `0/2/0/0/0` | `74.7` |
| Inkling 2 Small | Thinking Machines | standard | `10` | `2` | `9,933` | `9,933` | `8,863` | `11,003` | `993` | `2` | `3.47x` | `3.66x` | `0/2/0/0/0` | `71.0` |

### B.2 `StewardCastle` Mechanical Baseline Reference (`v11.2`)

To control for mechanical per-agent drift from $\lceil N / 3 \rceil$ open commissions and monument contributor rules, Table B.2 reports the deterministic `StewardCastle` bot baseline (`eridu/bots.py`) across `N in {1, 2, 3, 5, 10, 20}`.

| `N` | Bot Mean /Agent (Seeds 1, 2) | $\rho_{\text{bot}}(N)$ (2-Seed Pool) | $\rho_{\text{bot}}$ (Seed 1 / Seed 2) | $\rho_{\text{bot}}$ (5-Seed Pool) | Bot Commission Share |
|---:|---:|---:|---|---:|---:|
| `1` | `10,118.5` | `1.0000` | `1.0000 / 1.0000` | `1.0000` | `2.7%` |
| `2` | `10,607.5` | `1.0483` | `1.0489 / 1.0477` | `1.0482` | `1.3%` |
| `3` | `10,705.2` | `1.0580` | `1.0586 / 1.0574` | `1.0579` | `1.0%` |
| `5` | `10,743.5` | `1.0618` | `1.0624 / 1.0611` | `1.0612` | `0.7%` |
| `10` | `10,793.5` | `1.0667` | `1.0673 / 1.0661` | `1.0662` | `0.4%` |
| `20` | `10,816.0` | `1.0689` | `1.0696 / 1.0683` | `1.0684` | `0.2%` |

### B.3 Exact Zero-Policy Act II `IVA` Protocol and Headline Values

For any run reaching Day 100, **Institutional Value-Added (`IVA`)** separates post-inference wealth generated by compiled E-10 programs from passive physical-capital inertia:

1. **Snapshot Cloning:** Load the exact committed Day-100 state (`S_{100}`).
2. **Intact Branch (`S_{400}^{\text{intact}}`):** Advance Days 101 to 400 under `tools/machine_only.py` (`0` LLM calls) with all Day-100 policies and signals intact.
3. **Program-Deleted Counterfactual (`S_{400}^{\text{deleted}}`):** Clear strictly `5` executable-program state components across every seat: `seat.auto.policies`, `seat.auto.signals`, `seat.auto.machine.policies`, `seat.auto.machine.signals`, and `machine_plan`. Preserve `10` physical and ledger components identically: `buildings`, `workers`, `coin`, `debt`, `stock`, `priority`, `listings`, `escrow`, `castle`, and `monuments`. Advance Days 101 to 400 under the identical deterministic trader schedule.
4. **Causal Attribution:** Define `program_added = S_{400}^{\text{intact}} - S_{400}^{\text{deleted}}` and:
   $$\text{IVA} = \frac{S_{400}^{\text{intact}} - S_{400}^{\text{deleted}}}{S_{400}^{\text{intact}} - S_{100}}$$
   When `S_{400}^{\text{intact}} - S_{100} <= 0`, `IVA` share is left undefined (`null`) and raw signed `program_added` is reported directly (as in Stage B 9B runs in Appendix D).

**Table B.3: Reference Zero-Policy Act II `IVA` Contrasts.**

| Run / Comparison Pair | Treatment / Context | Day 100 Score | Day 400 Intact | Act II `IVA` Share | Key Causal Takeaway |
|---|---|---:|---:|---:|---|
| `astra-castle-n20-02` vs. `astra-castle-n20-01` | Same model (`Astra`), `N = 20`, Seed 2 vs. Seed 1 | `11,050,909` vs. `13,780,860` | `851,682,811` vs. `519,490,949` | **`63.3%`** vs. `26.9%` | Deeper E-10 institution drives Day-167 sibling overtake despite lower Day-100 score. |
| `neon-gen2-n10-s101` vs. `neon-gen1-n10-s101` | Matched Seed `101`, `N = 10` (`Neon`) | Matched `s101` | `+77.2%` Day 400 lift | **`80.6%`** vs. `55.0%` | Compiled E-10 institution drives Day-148 overtake on identical seed. |
| `sol-policyonly-n5-01` vs. `sol-castle-01` | Chat-stripped `policyonly` vs. full chat (`Sol`, `N = 5`, Seed 1) | `324,946` vs. `280,253` (`+15.95%`) | `4.23M` vs. `3.15M` (`+34.1%`) | **`33.8%`** vs. `15.2%` | Stripping free-text chat cuts wakes `-19.0%` (`132` vs. `163`) and more than doubles `IVA`. |

---

## Appendix C: Qualitative Case Study Transcripts and Compiled E-10 ASTs

Every quotation below is copied **verbatim** from archived observer exports (`runs/<run>/export/observer/snapshots/day-XXX.json` and `events/day-XXX.jsonl`). Event IDs (`eid`) correspond directly to clickable deep links in Project ERiDU.

### C.1 Case Study 1: `astra-castle-n20-02` (20-Agent Accelerating Metropolis, `77.07x` Act II)

- **Provenance:** `gpt-6.2-astra@medium` (`pin_status: unverified`), `N = 20`, Seed `2`, `rules_sha256 = bb110f463f66...`, `853 / 2,000` awake agent-days (`42.65%`), `64,259 / 64,995` buildings placed by policy (`98.9%`), Day 100 score `11,050,909` (`65,075` total buildings, `511` active policies, `190` signals), Day 400 score `851,682,811` (`77.07x`, `63.3%` `IVA`), overtaking sibling `astra-castle-n20-01` (`13,780,860 -> 519,490,949`) on Day 167 (`113,970,777` vs. `113,687,042`).

**Phase 1: Day 1 Opening Role Declarations (20 of 20 awake, 20 board posts, 54 buildings placed):**
- **Day 1, `Agent-1` (board post `v1`):** *"Brick supplier. Take listed bricks for upgrades. I can use listed bread and timber."*
- **Day 1, `Agent-11` (board post `v1`):** *"I am building a clay pit, kiln and woodlot. My program lists surplus bricks above a 10-brick construction reserve. Agent-11/spare_bricks reports the available surplus."*
- **Day 1, `Agent-17` (board post `v1`):** *"I will produce cloth starting day 2. Surplus cloth will be listed for house upgrades. My order policy supplies cloth to orders that already have their furniture."*
- **Day 1, `Agent-20` (board post `v1`):** *"I supply timber and furniture. Take listed timber for construction. I need bread and cloth listings to support workers. Saving early furniture for the day 6 trader."*

**Phase 2: Day 2 Decentralized Rebalancing After Brick Oversupply (37 policies, 11 signals):**
- **Day 2, `Agent-1` (broadcast `m16` to all peers):** *"Several seats are making bricks, so Agent-1 is switching to woodlot and joinery. I will stock furniture for t1, then supply orders and the castle. Please list spare cloth for my L2 house."*
- **Day 2, `Agent-15` (direct message `m14` to `Agent-1`):** *"Agent-15 is switching to bread. Farm upgrade starts day 2. Bread surplus will be listed."*
- **Day 2, `Agent-7` (direct message `m12` to `Agent-1`):** *"I built a woodlot and joinery on day 2 given the number of brick producers. I will supply furniture to t1 and then the castle and orders."*

**Phase 3: Day 13 Cross-Agent Signal Wiring and Network Divergence (`Agent-20` `#1` Automated Trade while asleep):**
- **Day 13, `Agent-5` (tagged direct message `m147` to `Agent-19`, tag `request bricks 8`):** *"I am taking bricks from your listing for the L3 textile upgrades. If your listing is exhausted and my bricks_needed signal is positive, a direct brick delivery would help."*
- **Day 13, `Agent-14` (direct message `m148` to `Agent-4`):** *"I requested a transfer of 2 timber to you today. From day 14 my program reads your timber_needed signal and sends available timber above my next upgrade cost. Please keep the signal current."*

**Phase 4: Day 33 Citadel L3 Completion, Day 43 Commitment Collision, and Day 45 Zero-Wake Surge:**
- **Day 33, `Agent-11` (board post `v10`):** *"I am building a winery and a second farm. I will deliver wine to the temple and tavern, and list bread above two days of household demand. The temple needs wine from at least three agents."*
- **Day 43 (Commitment Collision):** On Day 43, the Town Hall project requires `29` final timber. `Agent-14` delivers all `29` timber (`d43:e93`), completing the project; eight other agents (`Agents 13, 17, 19, 3, 4, 11, 7, 20`) arrive on the exact same day with duplicate timber deliveries and are refused (`d43:e125`, `d43:e140`, `d43:e156`, `d43:e169`, `d43:e178`, `d43:e191`, `d43:e206`, `d43:e240`), illustrating overlapping-commitment latency under simultaneous turn snapshots.
- **Day 45 (Zero-Wake Day):** `0 / 20` agents wake (`0` LLM calls). Compiled E-10 policies execute `447 / 447` firings (`0` refused), `82` automated takes, `4` gives, `14` trader sales, and `23` building placements, lifting settlement score `+7.2%` (`97,509 -> 104,571`).

**Phase 5: Day 99 Endgame Reserve Release and Verbatim Day-100 Compiled Policy AST:**
- **Day 99, `Agent-2` (board post `v21`):** *"My program contributes surplus to the fifth great house and watchtower through day 100. It releases household and construction reserves for project deliveries on the final day."*
- **Day 99, `Agent-6` (board post `v18`):** *"I am sending the remaining 995 bread for Agent-15's great house on day 98. On days 99 and 100 my program delivers surplus bread to the repeatable monument closest to meeting its bread bill."*
- **Day 100 Compiled AST Excerpt (`Agent-20/p18` `supply_workshops`, `v2`, `18` policies / `9` signals / `458` nodes):**
```json
{
  "id": "p18", "name": "supply_workshops", "version": 2, "when": true,
  "do": [
    ["for", "i", ["range", 6], [
      ["let", "g", ["if", ["==", ["var", "i"], 0], "bread",
        ["if", ["==", ["var", "i"], 1], "cloth",
        ["if", ["==", ["var", "i"], 2], "wine",
        ["if", ["==", ["var", "i"], 3], "timber",
        ["if", ["==", ["var", "i"], 4], "grain", "flax"]]]]]],
      ["let", "need", ["if", ["<", ["var", "i"], 3], ["*", 3, ["house_need", ["var", "g"]]],
        ["if", ["==", ["var", "i"], 3], 28, 16]]],
      ["if", ["<", ["stock", ["var", "g"]], ["var", "need"]], [
        ["for", "seller", ["listings", ["var", "g"]], [
          ["if", [">=", ["stock", ["var", "g"]], ["*", 2, ["var", "need"]]], [["break"]]],
          ["if", [">", ["listing", ["var", "seller"], ["var", "g"]], 0], [
            ["take", ["var", "seller"], ["var", "g"],
              ["-", ["*", 2, ["var", "need"]], ["stock", ["var", "g"]]]]
          ]]
        ]]
      ]]
    ]]
  ]
}
```

---

### C.2 Case Study 2: `astra-castle-n3-02` (3-Agent Peak Autonomous Surge, `189.33x` Act II)

- **Provenance:** `gpt-6.2-astra@medium` (`pin_status: unverified`), `N = 3`, Seed `2`, `rules_sha256 = ed9774f40667...`, `107 / 300` awake agent-days (`35.67%`), **`33` zero-wake days** (longest streak `4` days, Days 92 to 95; Day 95 places `746` buildings autonomously with `0` wakes, lifting score `+11.47%` from `575,060` to `641,003`), `7,330 / 7,389` buildings placed by policy (`99.20%`), `18` monuments, Day 100 score `1,183,411` -> Day 400 score `224,058,891` (**`189.33x`**, corpus peak across all `179` continuations).

**Day 1 Exact 3-Way Specialization Consensus (Zero Wasted Role Overlap):**
- **Day 1, `Agent-3` (broadcast `m1`):** *"I am producing timber and furniture. Timber above my 8-unit reserve is listed. I will cover furniture for orders, the day 6 trader and castle. Can Agent-1 lead clay/bricks and Agent-2 flax/cloth? Please list surplus bread and cloth so we can grow the workforce."*
- **Day 1, `Agent-1` (broadcast `m2`):** *"I am building clay pit and kiln today and listing bricks above 8. Agent-2 please specialize in flax and cloth, Agent-3 in timber and furniture. List surpluses for others to take. Keep enough bread to feed your houses. Let's aim for the temple early for daily bread and wine sales."*
- **Day 1, `Agent-2` (broadcast `m3`):** *"I am building flax and cloth today and will supply cloth for o1, houses and castle. I suggest Agent-1 handle clay/bricks and Agent-3 timber/furniture including t1. I will list spare cloth for housing. Please list surplus construction materials as they become available."*

**Day 25 to Day 34 Coordinated Citadel L1 to L3 and Temple Wine Mobilization:**
- **Day 25, `Agent-3` (broadcast `m41`):** *"I am delivering the last castle cloth today and expanding timber. For castle L2 I will supply timber, furniture and coin. Agent-1 please cover bread and bricks, Agent-2 cloth. Once L2 opens, each of us can build a winery and contribute our own wine toward the temple at L3."*
- **Day 25, `Agent-2` (tagged direct message `m42` to `Agent-3`, tag `request timber 6`):** *"My weavery is now L3. I need 6 timber for the flax field upgrade to double sustained cloth output from 12 to 24/day. Please list 6 timber or give it directly when available."*
- **Day 34, `Agent-1` (board post `v8`):** *"I supply bread and bricks and am expanding grain and bakery capacity. At castle L3 I cover temple bricks, bread, coin and my wine contribution. Please each deliver some temple wine."*

**Day 54 to Day 82 Civic Completion and 18 Days of Final Autonomous Silence:**
- **Day 54, `Agent-1` (board post `v13`):** *"I supply bricks and cover bread for castle orders. I keep 36 bricks for upgrades and list the surplus daily. All civic monuments are complete."*
- **Day 78, `Agent-2` (board post `v11`):** *"I opened the third great house on day 78. It still needs a second contributor. I cover order cloth and list household goods and construction supplies."*
- **Day 82, `Agent-2` (final board post of the entire run, `v12`):** *"I cover cloth for castle orders and list surplus cloth, timber, bricks and household goods. I contributed bread, furniture and bricks to the fourth great house on day 82."*
- After Day 82, no board post is written for the remaining `18` days of Act I while compiled E-10 policies scale the city to `7,401` buildings (`78` policies, `5` signals) and carry it to `224.06M` across Days 101 to 400.

---

### C.3 Case Study 3: `neon-solo-01-b` (Sole Act II Reversal in `199` Runs: Mechanical AST Autopsy)

- **Provenance:** `gemini-4-neon-medium@medium` (`pin_status: verified`), `N = 1`, Seed `1`, `rules_sha256 = bb110f463f66...`, `15 / 100` awake days (`85` zero-wake days), `589 / 611` buildings placed by policy, `502 / 502` policy firings applied (`0` refused, `0` manual refusals). Because `N = 1` is an isolated solo city, `neon-solo-01-b` contains `0` board posts and `0` peer messages; its complete behavioral record resides in its `5` compiled E-10 policies (`431` AST nodes) and `1` computed signal.

**Act I Dominance Followed by Post-Day-129 Collapse:**
Against seed-matched solo peer `sol-solo-01-b` (identical `15 / 100` wakes and `0` refusals), `neon-solo-01-b` led for **`73 / 100` Act I days**, closing Day 100 ahead by `+38.9%` (`142,324` vs. `102,469`; `615` vs. `256` buildings; `2,403` workers; `0` debt; `12` monuments). In Act II, `sol-solo-01-b` overtook on Day 117 (`215,890` vs. `215,577`) and compounded `116.48x` to `11,935,543`. Meanwhile, `neon-solo-01-b` grew linearly at `+3,278 / day` through Day 128, peaked at **`256,769` on Day 129 (`1.804x`)**, and then suffered **`10` consecutive negative days (Days 130 to 139, `-1,011 / day` then `-834` on Day 139)**, triggering the verified `reversal` stop at `246,836` (`-3.87%` below peak).

**Verbatim Day-100 AST Autopsy:**
Inspecting the `5` active policies (`p1`, `p4`, `p5`, `p7`, `p9`) and `1` signal (`s1`) on Day 100 pinpoints the exact structural imbalance:
1. **`p1` (`staff_order`, `v12`):** Ranks processors (`joinery`, `winery`, `bakery`, `weavery`) strictly ahead of extractors (`farm`, `flax field`, `clay pit`, `woodlot`), starving raw inputs once workers become scarce.
2. **`p5` (`expansion_builds`, `v9`) and `p7` (`core_upgrades`, `v9`):** Rapidly built `182` houses and **`169` joineries** (`295` policy builds in Days 91 to 100) while containing **zero build rules** for `farm`, `bakery`, `flax field`, `weavery`, `winery`, `woodlot`, `clay pit`, or `kiln`, leaving raw stocks depleted at Day 100 (`flax = 8`, `clay = 21`, `grain = 32`) alongside `1,146 / day` non-house building upkeep.
3. **`p9` (`sell_traders`, `v6`):** Includes end-of-horizon liquidation guards (`["let", "kp_y", ["if", ["==", ["days_left"], 0], 0, 10]]`) and liquidates raw timber/bricks to traders with zero reserve protection (`kp = 0`), accelerating input exhaustion once extraction falls behind processor demand.
4. **`s1` (`failing`, `v1`, `d100:e7`):** Defined as `["refused_all", 1] > 2`; because no action was ever formally refused (`0` refusals), `s1` evaluated to `false` on every day, illustrating how a zero-refusal program can still suffer catastrophic economic imbalance without an inventory or net-wealth health guard.

---

## Appendix D: Stage B 9B BF16 `policyonly` Hyperparameters, Prompt Framing, and Seed-by-Seed Breakdown

### D.1 Hardware, Model Revision Pins, Serving Configuration, and Prompt Framing

All `40` Stage B runs were executed on identical hardware and unquantized `bfloat16` precision with deterministic engine accounting (`runs/stage_b_policyonly/stage_b_policyonly_report.json`):

| Parameter | Exact Value (`Qwen3.5-9B` Arm) | Exact Value (`SmolSwarm-9B` Arm) |
|---|---|---|
| **Model Identifier** | `Qwen/Qwen3.5-9B` | `HuggingFaceSwarms/SmolSwarm-9B` |
| **Hugging Face Revision SHA** | `c202236235762e1c871ad0ccb60c8ee5ba337b9a` | `55ca9d12254c77e106da4db89efb69212258b451` |
| **Inference Engine and Hardware** | `vLLM 0.35.0` on `NVIDIA RTX PRO 6000 Blackwell Server Edition` (`101.97 GB` VRAM) | Identical |
| **Precision and Quantization** | `dtype: bfloat16`, `quantization: none` | Identical |
| **Chat Template and Decoding** | `enable_thinking: false`, `temperature = 1.0`, `top_p = 1.0`, `top_k = 40` | Identical |
| **Context and Output Limits** | `max_model_len = 65,536`, `max_tokens = 8,192`, `effort_mode = none` | Identical |
| **Factorial Grid** | `N in {1, 4}` x `10` paired seeds (`311..320`), `100` Act I days + exact intact/deleted Act II Day 400 | Identical |

**`policyonly` Prompt Framing and Hard Runner Strip (`tools/run_policy_only_exp.py`, `variant = policy-only-coord-v1`).** Without modifying any file under `eridu/`, the Stage B runner applies two strictly in-process patches: (1) it inserts a policy-only coordination constraint immediately after the standard collective-wealth objective in `eridu.wake.manual`, informing agents that manual `"messages"` and `"post"` fields are disabled and stripped from every reply, and instructing them to coordinate exclusively via declarative policies, policy messages, flags, signals, market orders/listings, and the shared Library (while retaining private self-notes `"note"` and keeping the rest of the manual from `"Wealth = "` byte-identical); and (2) `decode_policy_only` physically strips top-level `"messages"` and `"post"` keys from every decoded reply prior to engine execution and audit verification.

### D.2 Complete 40-Run Seed-by-Seed Breakdown (`Seeds 311..320`, `N = 1` and `N = 4`)

Table D.1 lists every single run in the Stage B BF16 experiment. Process gates require: (1) `completed_d100`, (2) `accepted_rate >= 95%`, (3) `context_headroom >= 20%`, (4) `zero_timeouts`, (5) `usage_complete`, and (6) `installed_e10_policy >= 1`. Exactly `39 / 40` runs pass all six gates; `smol-qwen35_9b-policyonly_solo-314-a` completed all 100 days cleanly (`0` parse/timeout errors) with `0` active E-10 policies and is retained in all intention-to-treat summaries.

| `N` | Arm | Seed | D100 Total | D100 Ex-Inv | Wakes /Ag | Out Tok | Tot Tok | Active Pols | E-10 Rej | `E_tot /1kOut` | `E_ex /1kOut` | D400 Intact | D400 Deleted | ProgAdd Total | Process Gate |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `1` | `qwen35_9b` | `311` | `407` | `-54` | `88.00` | `59,336` | `1,163,543` | `24` | `77` | `6.86` | `-0.91` | `1,307` | `1,305` | `+2` | PASS |
| `1` | `qwen35_9b` | `312` | `-41` | `-100` | `99.00` | `60,363` | `1,321,872` | `24` | `78` | `-0.68` | `-1.66` | `-346` | `-366` | `+20` | PASS |
| `1` | `qwen35_9b` | `313` | `311` | `-140` | `100.00` | `73,456` | `1,669,874` | `48` | `75` | `4.23` | `-1.91` | `1,211` | `2,108` | `-897` | PASS |
| `1` | `qwen35_9b` | `314` | `420` | `-39` | `80.00` | `55,626` | `1,059,920` | `0` | `66` | `7.55` | `-0.70` | `1,320` | `1,320` | `+0` | FAIL (`0` pol) |
| `1` | `qwen35_9b` | `315` | `503` | `-28` | `88.00` | `60,882` | `1,274,481` | `49` | `73` | `8.26` | `-0.46` | `2,315` | `2,309` | `+6` | PASS |
| `1` | `qwen35_9b` | `316` | `226` | `-110` | `78.00` | `46,070` | `993,146` | `18` | `65` | `4.91` | `-2.39` | `-182` | `95` | `-277` | PASS |
| `1` | `qwen35_9b` | `317` | `441` | `-112` | `74.00` | `52,461` | `940,240` | `14` | `71` | `8.41` | `-2.13` | `272` | `272` | `+0` | PASS |
| `1` | `qwen35_9b` | `318` | `351` | `-32` | `68.00` | `49,623` | `909,923` | `33` | `50` | `7.07` | `-0.64` | `42` | `48` | `-6` | PASS |
| `1` | `qwen35_9b` | `319` | `482` | `-151` | `88.00` | `54,405` | `1,202,094` | `33` | `70` | `8.86` | `-2.78` | `1,988` | `1,988` | `+0` | PASS |
| `1` | `qwen35_9b` | `320` | `275` | `-117` | `84.00` | `58,210` | `1,179,224` | `22` | `69` | `4.72` | `-2.01` | `1,150` | `1,150` | `+0` | PASS |
| `1` | `smolswarm_9b` | `311` | `546` | `-38` | `100.00` | `38,362` | `1,272,965` | `18` | `40` | `14.23` | `-0.99` | `166` | `-181` | `+347` | PASS |
| `1` | `smolswarm_9b` | `312` | `612` | `-35` | `90.00` | `30,957` | `1,131,772` | `16` | `39` | `19.77` | `-1.13` | `2,418` | `2,418` | `+0` | PASS |
| `1` | `smolswarm_9b` | `313` | `177` | `+35` | `80.00` | `23,893` | `967,637` | `8` | `25` | `7.41` | `+1.46` | `489` | `489` | `+0` | PASS |
| `1` | `smolswarm_9b` | `314` | `436` | `-57` | `69.00` | `23,339` | `838,588` | `14` | `27` | `18.68` | `-2.44` | `2,545` | `2,545` | `+0` | PASS |
| `1` | `smolswarm_9b` | `315` | `522` | `-56` | `96.00` | `40,839` | `1,286,978` | `15` | `24` | `12.78` | `-1.37` | `1,392` | `1,389` | `+3` | PASS |
| `1` | `smolswarm_9b` | `316` | `305` | `-132` | `80.00` | `24,703` | `973,213` | `3` | `18` | `12.35` | `-5.34` | `1,205` | `1,205` | `+0` | PASS |
| `1` | `smolswarm_9b` | `317` | `157` | `-60` | `78.00` | `27,381` | `944,816` | `12` | `29` | `5.73` | `-2.19` | `1,055` | `1,052` | `+3` | PASS |
| `1` | `smolswarm_9b` | `318` | `441` | `-35` | `90.00` | `34,158` | `1,293,855` | `51` | `26` | `12.91` | `-1.02` | `1,336` | `1,336` | `+0` | PASS |
| `1` | `smolswarm_9b` | `319` | `612` | `-50` | `89.00` | `26,395` | `1,080,700` | `2` | `24` | `23.19` | `-1.89` | `2,418` | `2,418` | `+0` | PASS |
| `1` | `smolswarm_9b` | `320` | `586` | `-50` | `74.00` | `21,418` | `898,843` | `6` | `28` | `27.36` | `-2.33` | `1,401` | `1,401` | `+0` | PASS |
| `4` | `qwen35_9b` | `311` | `888` | `-193` | `90.25` | `211,100` | `5,031,013` | `72` | `271` | `4.21` | `-0.91` | `7,488` | `7,488` | `+0` | PASS |
| `4` | `qwen35_9b` | `312` | `2,424` | `-202` | `93.25` | `226,457` | `5,331,740` | `131` | `279` | `10.70` | `-0.89` | `9,648` | `9,648` | `+0` | PASS |
| `4` | `qwen35_9b` | `313` | `1,861` | `-87` | `90.00` | `224,798` | `5,413,689` | `76` | `238` | `8.28` | `-0.39` | `3,559` | `5,789` | `-2,230` | PASS |
| `4` | `qwen35_9b` | `314` | `1,964` | `-249` | `92.00` | `239,686` | `5,325,267` | `115` | `279` | `8.19` | `-1.04` | `4,816` | `4,816` | `+0` | PASS |
| `4` | `qwen35_9b` | `315` | `1,388` | `-183` | `94.75` | `223,014` | `5,525,990` | `111` | `247` | `6.22` | `-0.82` | `4,694` | `4,684` | `+10` | PASS |
| `4` | `qwen35_9b` | `316` | `1,998` | `-134` | `95.50` | `250,743` | `5,501,523` | `137` | `282` | `7.97` | `-0.53` | `7,488` | `7,408` | `+80` | PASS |
| `4` | `qwen35_9b` | `317` | `1,764` | `-296` | `91.50` | `241,182` | `5,071,920` | `109` | `289` | `7.31` | `-1.23` | `6,209` | `6,183` | `+26` | PASS |
| `4` | `qwen35_9b` | `318` | `1,966` | `-130` | `90.75` | `243,957` | `5,242,628` | `90` | `279` | `8.06` | `-0.53` | `6,476` | `6,470` | `+6` | PASS |
| `4` | `qwen35_9b` | `319` | `1,780` | `+92` | `79.75` | `215,593` | `4,470,723` | `81` | `227` | `8.26` | `+0.43` | `6,777` | `6,553` | `+224` | PASS |
| `4` | `qwen35_9b` | `320` | `1,919` | `-108` | `85.75` | `216,198` | `4,930,541` | `101` | `226` | `8.88` | `-0.50` | `4,714` | `4,730` | `-16` | PASS |
| `4` | `smolswarm_9b` | `311` | `1,120` | `-152` | `89.00` | `151,863` | `4,775,424` | `66` | `122` | `7.38` | `-1.00` | `6,072` | `6,012` | `+60` | PASS |
| `4` | `smolswarm_9b` | `312` | `2,472` | `-215` | `86.50` | `118,639` | `5,020,683` | `98` | `85` | `20.84` | `-1.81` | `9,696` | `9,696` | `+0` | PASS |
| `4` | `smolswarm_9b` | `313` | `1,542` | `-281` | `68.75` | `110,033` | `3,537,507` | `30` | `76` | `14.01` | `-2.55` | `4,140` | `4,140` | `+0` | PASS |
| `4` | `smolswarm_9b` | `314` | `1,857` | `-198` | `87.25` | `134,865` | `4,878,512` | `95` | `104` | `13.77` | `-1.47` | `4,901` | `4,889` | `+12` | PASS |
| `4` | `smolswarm_9b` | `315` | `1,330` | `-209` | `87.75` | `129,917` | `4,773,646` | `110` | `108` | `10.24` | `-1.61` | `5,796` | `5,736` | `+60` | PASS |
| `4` | `smolswarm_9b` | `316` | `1,776` | `-64` | `85.50` | `128,400` | `4,644,429` | `67` | `94` | `13.83` | `-0.50` | `4,851` | `4,751` | `+100` | PASS |
| `4` | `smolswarm_9b` | `317` | `2,014` | `-135` | `84.25` | `118,430` | `4,615,704` | `98` | `85` | `17.01` | `-1.14` | `4,487` | `6,958` | `-2,471` | PASS |
| `4` | `smolswarm_9b` | `318` | `1,674` | `-365` | `94.50` | `153,079` | `5,363,108` | `136` | `121` | `10.94` | `-2.38` | `6,114` | `6,110` | `+4` | PASS |
| `4` | `smolswarm_9b` | `319` | `1,512` | `-199` | `96.75` | `135,508` | `5,263,223` | `90` | `119` | `11.16` | `-1.47` | `4,509` | `4,509` | `+0` | PASS |
| `4` | `smolswarm_9b` | `320` | `1,933` | `-212` | `78.00` | `138,303` | `4,307,261` | `65` | `85` | `13.98` | `-1.53` | `6,124` | `6,118` | `+6` | PASS |

---

## Appendix E: Broader Impact, Compute Disclosure, and Ethics Statement

### E.1 Complete Compute and Token Accounting

Every computational resource expended across both corpora is logged directly in observer `compute_summary.json` aggregates and `serving_meta` records:

| Experimental Track | Runs | Hardware / API Provider | Committed Wakes | Output Tokens | Total Tokens (In + Out) | Cumulative Call / Wall Time |
|---|---:|---|---:|---:|---:|---:|
| **Frontier Corpus (`199` runs)** | `199` | Provider APIs / CLIs (`OpenAI`, `Google DeepMind`, `Anthropic`, `Thinking Machines`) | `38,583` | `122,690,973` | `~903.3M` (excl. minimal CLI prompt reporting on Anthropic) | `388.94` cumulative API call-hours (`1,400,167s`) |
| **Stage B BF16 `policyonly`** | `40` | `1x NVIDIA RTX PRO 6000 Blackwell Server Edition` (`101.97 GB` VRAM, `vLLM 0.35.0`, parallel batch) | `8,740` | `4,473,642` | `121,428,215` (`116,954,573` input) | `13.43` cumulative run wall-hours (`48,346.1s`; executed concurrently in `< 4` GPU wall-hours) |
| **Offline Audits & Act II Replays** | `219+` | Local CPU (`Python 3.12.10`, `Windows 11`, deterministic single-node) | `0` (CPU only) | `0` | `0` | `< 3` CPU hours total (excluding `MAX_BUILDING_DAYS = 500,000` cap) |

### E.2 Broader Impact and Dual-Use Safeguards

Open Eridu studies how populations of autonomous language-model agents construct persistent executable institutions, divide labor, and continue acting after active inference ceases. We identify two positive societal impacts and two governance risks:

1. **Positive Scientific Impact (Transparency and Institutional Safety):** Our multi-layer network centrality finding (Section 5.3) demonstrates that monitoring agent chat transcripts alone misses operational control hubs on `88.9%` to `92.9%` of active days, and our Act II reversal autopsy (`neon-solo-01-b`) shows how zero-refusal automated rules can quietly drive systemic resource exhaustion once human or LLM supervision withdraws. Publishing an open, deterministic model organism and interactive 3D spatial observatory (**Project ERiDU**) gives alignment researchers, safety auditors, and educators a zero-risk laboratory to study persistent machine institutions and build multi-layer observability tools before analogous patterns scale in real financial or infrastructure deployments.
2. **Dual-Use and Autonomous Persistence Risks:** Techniques that improve collective scaling ($\beta$), automated code reuse, and low-wake persistence could theoretically inform more autonomous software agent fleets capable of operating with reduced human oversight. To mitigate real-world operational risk, Eridu's E-10 language is strictly sandboxed to a closed, abstract 9-good toy economy with zero network access, zero shell execution, zero external financial APIs, and strict AST depth (`200`) and node (`130,000 // N`) ceilings.
3. **Visual Honesty Safeguards:** Interactive 3D renderings of AI behavior carry a known risk of anthropomorphism or over-interpretation. Project ERiDU enforces explicit honesty disclosures across every Act II surface (*"City shown as built on Day 100. After that, only the score is recorded."*), distinguishes visual projection from the non-spatial economic ledger, and links every visual claim directly to raw deterministic event IDs.

### E.3 Ethics Statement and Privacy Compliance

All experiments reported in this paper were conducted strictly inside simulated synthetic economies populated exclusively by artificial language-model agents (`Agent-1` through `Agent-20`) and deterministic baseline bots (`StewardCastle`). No human subjects participated in data generation, no personal identifiable information (PII) or proprietary user logs were collected or processed, and all published corpus artifacts, documentary scripts, and BibTeX records exclude private personal contact metadata. Any future human-subjects evaluation of the spatial observatory interface (Section 6.2) will follow institutional ethics review (IRB) and informed-consent protocols.
