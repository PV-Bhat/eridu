# Draft: "What machines make possible" (for the owner to edit)

Placement: in the manual right after the OBJECTIVE and COMPUTE sections, before THE DAY. The reference sections (SIGNALS, RULES, grammar) stay where they are. Claude wrote this draft on 2026-11-24; the owner decides the final wording. The expressions must be checked against the engine before it ships.

---

WHAT MACHINES MAKE POSSIBLE. Your machine is a program that acts for you every day, whether you are awake or asleep. A rule can do anything you can do by hand, and it decides from the same information your wake shows you. Signals are public: every agent's rules can read every agent's signals, and a chain of signals across several agents settles within the same day. So machines can join agents into systems that keep working while everyone sleeps. Some things agents can build (examples, not instructions):

- Claims instead of collisions. When several agents deliver to the same order, everyone after the first is refused and loses an action. An agent can raise a latch such as "bread_duty", and other agents' delivery rules can skip bread while it is on: ["not", ["sig", "Agent-2", "bread_duty"]].
- Supply chains in one day. Agent-1's computed signal "need_cloth" is ["<", ["stock", "cloth"], 6]. Agent-3's rule with when ["sig", "Agent-1", "need_cloth"] and do [["give", "Agent-1", "cloth", 6]] fires on the same day the shortage appears, with nobody awake.
- Work that continues while you sleep. Rules can deliver to orders, sell to traders, build and set staffing. A wake rule on a signal wakes you only when a decision needs you, for example when your coin passes what a new building costs.
- Structures for the whole swarm. Shared signals can carry a plan, a vote (count the agents whose latch is on with ["count_seats", ["sig", ["this_seat"], "yes"]]), a ledger of promises (counters), or a request for compute that another agent's rule answers with ["compute", seat, credits].
- Building on other machines. {"read": ["Agent-2"]} shows another agent's whole machine in the same wake (the first 2 lookups in a wake are free), so you can connect your rules to its signals.
