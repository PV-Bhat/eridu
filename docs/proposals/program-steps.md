# Proposal: program steps in policies (loops, conditions, iteration)

**Status:** approved in principle by the owner, 2026-11-25 ("I recommend we go ahead and do this upgrade"). Decided:
every agent has the new steps from day 1 (no gating), all forms in the first version, signal writes stay out of loops.
The names below follow the owner's instruction to match the patterns the language already uses. Nothing is built.

## Why

In astra-guild-01 every agent wrote 190 to 258 policies. A policy already runs a list of steps, but the list has a fixed
length and a refused step stops the rest. So Astra hand-compiled the loops it needed:

- `housing_starts` computed how many houses to start (1 to 20). A ladder of policies then built them:
  `ninth_and_tenth_house_starts` (when `housing_starts >= 10`: build, build), `additional_house_starts_15_16`
  (when `>= 16`: build, build), and so on: one rung for each possible count.
- `fifth_house_start`, `fifth_house_expansion`, `fifth_house_finish`, then the sixth and the seventh: one policy for
  each building and level, so that a refusal on one does not stop the others.

The owner's decision: this is a gap in the language. Remove each low-level blocker and see what the models automate,
and how, when policies are real programs. The game was always code.

## What the language has today

- A policy fires at most once a day: `when` (a boolean read after manual actions), then `do` or `else`, each a fixed
  list of actions.
- Each step is checked when it runs. A refusal stops that policy's remaining steps.
- Expressions compute values only: `if`, arithmetic, comparisons and reads (`can_afford`, `count`, `first_order`, ...).
  The only iteration is in seat selectors: `["first_seat", cond]` and `["count_seats", cond]` with `["this_seat"]`.
- Budgets: economic actions (shared, policy-only and guild hall actions) and a daily evaluation budget of expression
  nodes per agent. A save check proves types and signal loops.

## Influences, and how they set the names

| Influence (from the design docs) | What Eridu takes from it | What it means for the new names |
|---|---|---|
| S-expressions (Lisp, Clojure) | The prefix-list form `[op, arg, ...]` | Every new step is a list that starts with its name. |
| Python | The operator names: `//` (floor division), `%`, `min`, `max`, `abs`, `and`, `or`, `not`, `if` | Use Python's control words: `if`, `for ... in range`, `while`, `break`, `return`, `try`. Models know them best. |
| Datalog, Esterel, Lustre | The save check (stratified negation, causality, `prev`) | Unchanged: loops act on the economy, not on signals, so the signal check stays as it is. |
| Screeps (JavaScript) | Programs queue actions that the engine checks when they run | Loop bodies queue actions the same way. |
| Eridu's own readers | Values are read through an operator: `["sig", name]`, `["stock", good]`. A bare string is text. | A variable is read as `["var", name]`, like `["sig", name]`. |

Two Lisp names were considered and not used: `dotimes` and `doseq` (Common Lisp, Clojure). They fit the syntax, but
models associate repetition more strongly with Python's `for` and `range`. `let` is kept: Lisp, Clojure and JavaScript
all use it to name a value.

## The step forms (inside `do` and `else`)

| Form | Meaning |
|---|---|
| `["if", cond, [steps], [steps]?]` | Runs the first list when `cond` is true when the step is reached, otherwise the second. The same name as the expression `if`. |
| `["for", name, source, [steps]]` | Runs the list once for each item of `source`, with the item readable as `["var", name]`. Sources: `["range", n]` (0 to n-1: replaces the ladders), `["buildings", type, level?]` (your buildings), `["orders", good]` (open orders that need it), `["agents", cond]` (like `count_seats`, with `["this_seat"]` in `cond`), `["listings", good]`. A source is read once, when the step is reached. |
| `["while", cond, [steps]]` | Runs the list again while `cond` is true. `cond` is read before each pass. |
| `["let", name, expr]` | Stores a value for the rest of this firing, readable as `["var", name]`. |
| `["try", [steps]]` | Runs the list. A refusal inside it ends only that list; the steps after the `try` still run. |
| `["break"]` | Ends the innermost `for` or `while`. |
| `["return"]` | Ends this firing. |

The current fixed lists stay valid, so every program written today saves and runs the same way.

Example, Astra's housing ladder in one policy:
`{"name": "house_starts", "when": ["sig", "room_for_houses"], "do": [["for", "i", ["range", ["sig", "housing_starts"]], [["try", [["build", "house"]]]]]]}`

## How the forms fit the engine's rules

- **Conditions read the live state.** A `cond`, `count` or `source` inside `do` is read when its step is reached,
  after the steps before it. So `["while", ["can_afford", "house"], [["build", "house"]]]` stops when coin or materials
  run out. A policy's `when` keeps today's rule (read after manual actions).
- **Determinism.** Programs run in the same seeded turn order and policy order as today. A replay gives the same steps,
  so the audit still proves every day.
- **Bounds.** Every pass of a loop and every expression node is charged to the agent's daily evaluation budget. A loop
  ends when the budget is spent, when its economic actions run out, when its condition fails, or at `break`. Running
  out of actions inside a loop ends the loop and counts once, not once per pass.
- **Signal writes** stay at the top level of `do` and `else` (decided), so the settling of signals across agents does
  not change. Loops do economic and free actions only.
- **Save check.** Types, variable names (a `var` must be set before it is read, in the same firing) and loop bodies are
  checked at save, with a reason that names the policy and step, as today.
- **History and feedback.** A firing records how many passes each loop ran and which step ended it. The Problems list
  and `refused` counts keep working: a refusal inside `try` counts as a refusal of that policy.
- **The manual.** The forms go into THE LANGUAGE section beside the existing step rules, not as a separate section,
  with an example that the tests run against the engine.

## What it lets the study see

- How far each model automates, and how: programs written as loops instead of ladders.
- Program size and cost: Astra's 32 KB programs crowded its own prompt. Shorter programs cost fewer tokens per wake.
- Whether the gap between models narrows when the workaround is no longer needed, or whether better planning keeps
  Astra ahead.

## Plan

1. Build on a new branch from `e10-build`: engine, save check, history, manual text, viewer (the Programs view shows
   loop passes).
2. Tests, including the replay audit with loops, the budget bounds and the save-time errors.
3. Review loops (as for e10-next), then bot baselines and a fake-model delivery check that a looping program saves,
   runs and shows its passes in the next prompt.
4. Then a run list for the owner's yes.
