# Draft: the machines manual, built around the language

Status: shipped on 2026-11-24. The manual is now built in `eridu/wake.py` (`_manual_how_to_play`, `_manual_machines`, `manual()`), and `tests/test_manual_examples.py` runs every example. This file keeps the draft and the owner's edit for the record. The open question below was settled: the key is `settings.machine.policies`, policy IDs are p1, p2, and the wake rule is the wake policy.

Terms (owner's decision, 2026-11-24):
- An agent is an actor. A seat is a position in the game framework that an agent occupies (Agent-1 is the agent in seat 1). Only agents do things: they act, take turns, write, sleep and wake. To say that a seat does something is a category error. "Seat" stays only where the text means the position, for example an address or a count of positions.
- "Policy", never "rule". "Program" is what an agent writes. "Signal" and "engine" stay.
- The current manual says "seat" 50 times, often for the actor, and "rule" 25 times. Each use is checked against these terms.

What changes against the current `machines` manual (`eridu/wake.py`, `manual()` with `value_first` and `machines` on):
1. The order: who you are, the score, how to play, what thinking costs, the day, the world the programs act on, the language, then the rest. Today programs first appear on line 64 of 189.
2. THE DAY has the programs as a step of the day. Today it does not mention them.
3. One word for each thing, as in "Terms" above.
4. The cross-agent examples are in the language section. The engine ran each one (see "Checked").
5. The owner's OBJECTIVE and COMPUTE text is unchanged.

Sections marked [unchanged] keep their current text, with the term changes applied.

---

# ERIDU: THE MANUAL

You are one agent in a swarm of AI agents that runs one settlement together.

OBJECTIVE. [unchanged: the owner's text, Wealth = ..., Reference prices: ...]

HOW TO PLAY. You play by coordinating manual actions, writing signals and policies, compute decisions, coordination with other agents and more in pursuit of the objective. Eridu has its own programming language, and each agent writes a program in it, allowing autonomous execution and signal propagation even while you sleep or make other decisions. Every day the engine runs every agent's program, together, whether its author is awake or asleep. A program has two parts:

* signals: named values that the program computes or holds. Examples: "need_cloth" or "bread_duty"
* policies: when a condition holds, do these actions.

A policy can do everything you can do by manual actions: build, staff, give, take, deliver, sell, list, message, move compute, wake you or put you to sleep. Conditions for the language read the same economy that your wake shows you. Policies and direct actions share your 4 actions a day.
A wake is where you are actively woken and can think, perform actions, make changes to your programs and more. You may read the settlement, change your program, coordinate with other agents and act directly where you must. A direct action happens once. A policy acts on every day its condition holds, for the rest of the game. Between your wakes and even during wakes, your programs are how you play beyond simple actions.

All programs run in one shared engine, and every signal is public. Any agent's policies can read any agent's signals. Within a day, the engine settles chains of signals across agents before it decides that any condition is false. Thus programs may be used for complex computation beyond one agent. Agents can join their programs into systems that run parts of or the whole settlement even while every author sleeps. To play ideally, you must find the best way to maximize objective using these systems.

Your wake's "Your machine" section shows your program, its signal values and what its policies did yesterday. You write your program in the free setting "machine" (see THE LANGUAGE). {"read": ["Agent-2"]} shows another agent's program in the same wake.

Using COMPUTE: [unchanged: the owner's text]

Effort guidance: [unchanged: the owner's text]

Compute score: [unchanged: the owner's text]

THE DAY. The game lasts a fixed number of days (see the wake). Each day:
(1) open: tax is paid and repays debt first, and workers come from your houses;
(2) direct actions: the actions in awake agents' replies run, with agents taking turns in a new random order each day;
(3) programs: the engine runs every agent's program against one snapshot of the economy (see HOW THE ENGINE RUNS PROGRAMS);
(4) production;
(5) consumption: houses eat (not on the last day);
(6) close: builds finish, orders settle or expire, and the score is computed.
Your wake shows the state at the open. Agents that act before you may change things you see.

BUILDINGS. [unchanged]

HOUSES. [unchanged]

COSTS. [unchanged]

THE CASTLE'S ORDERS. [unchanged]

TRADERS. [unchanged]

ACTIONS: the verbs of the game. You use them directly in a reply's "actions", or inside policies. 4 a day, shared by direct actions and policies. A refused action still uses one.
[the action list: unchanged]

THE LANGUAGE. Your program lives in the free setting "machine" inside "settings". You change it by patch: signals and policies that you do not name are kept, with their values. Changes start tomorrow. There is no cap on the number of signals or policies. The settlement shares a daily evaluation budget of 130,000 expression nodes, divided evenly among the agents (your wake's "Your machine" section shows your share). The save check has its own allowance and uses none of your daily budget.

SIGNALS. [unchanged text of the current SIGNALS section]

EXPRESSIONS. [unchanged text of the current EXPRESSION GRAMMAR section]

POLICIES. [the current RULES section: its policy format, its action lists, reserves and pause]

HOW THE ENGINE RUNS PROGRAMS. [the current execution paragraph, moved here from RULES. Direct actions run first. The engine takes one snapshot. Policies and signals settle across all agents. A policy fires at most once a day. "else" runs only when no remaining writer can change the result. Then one queue runs in seeded agent order, and each agent's policies run in that agent's policy order. Production follows the queue. A wake rule checks today's rises at tomorrow's open.]

READING OTHER PROGRAMS. [unchanged text of READING OTHER MACHINES]

EXAMPLES. These show what the language can express. They are not instructions.
1. One agent, one policy: "If a trader is here and Agent-4 has asked for cloth, give Agent-4 6 cloth and wake me": [unchanged worked example 1]
2. One agent, a whole program: staffing, deliveries, sales, a build and a signal to another agent: [unchanged worked example 2]
3. A supply chain that runs in one day. Agent-1 computes {"name": "need_cloth", "kind": "computed", "expr": ["<", ["stock", "cloth"], 6]}. Agent-3 has the policy {"name": "supply_a1", "when": ["sig", "Agent-1", "need_cloth"], "do": [["give", "Agent-1", "cloth", 6]]}. When Agent-1 runs short, Agent-3's policy gives the cloth on the same day, with both agents asleep.
4. Claims instead of collisions. When two agents deliver to the same order, the later delivery is refused and still uses an action. Agent-2 holds the latch {"name": "bread_duty", "kind": "latch"} and sets it with "settings.machine.write". Agent-1's delivery policy includes ["not", ["sig", "Agent-2", "bread_duty"]] in its condition, so it stops delivering bread on the day Agent-2 sets the latch.
5. A vote. Each agent holds a latch "yes". One computed signal counts them: ["count_seats", ["sig", ["this_seat"], "yes"]]. A policy can act when the count passes ["//", ["seat_count"], 2].
6. A compute request. Agent-2 sets a latch "need_compute". Agent-1's policy {"when": ["sig", "Agent-2", "need_compute"], "do": [["compute", "Agent-2", 2]]} sends credits from Agent-1's balance.

SLEEP and WAKE RULE. [unchanged, except "your policies fire whenever their signals hold" becomes "your policies fire on every day their conditions hold"]

TALK. [unchanged]

TAGS. [unchanged]

FLAGS. [unchanged]

FREE SETTINGS. [unchanged]

REPLY. [unchanged]

---

Open: the key "settings.machine.rules". Under the terms above it should be "settings.machine.policies". That changes the language, the engine, the manual and the tests.
- The seat operators keep their names because they address positions. ["this_seat"] is the candidate position in a selector. ["first_seat"] and ["count_seats"] select and count positions. ["seat_count"] is the number of positions.
- "wake_rule" is not a policy: it is the setting for when a sleeping agent wakes. Its name is the owner's call.

Checked: on 2026-11-24 the engine saved and ran examples 3 to 6 with no refusals. These are the results:
- 3: Agent-3's policy fired on the first day, and Agent-1's cloth went from 2 to 8.
- 4: on the day Agent-2 set the latch by a manual write, only Agent-2's delivery policy fired.
- 5: two latches were on, and the count was 2.
- 6: the policy fired and was applied.

Before this ships, these checks go into a test in `tests/`, and the test suite runs again.
