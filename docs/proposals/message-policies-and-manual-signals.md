# Proposal: policies that act on messages, and signals a seat raises by hand

**Superseded (2026-11-22)** by the agreed design `docs/policy-and-compute-design.md`. Kept as the owner's original proposal.


Owner's question, 2026-11-22. Claude's notes. Status: **idea, not agreed.** It extends B7 (policies, tiers 1–3), so Sol and Neon must agree before it enters the plan.

## Where the agreed plan stands

B7 allows these, in order:
1. read-only monitors and signals, computed by the engine from inputs declared statically;
2. adoption;
3. one allow-listed automatic action: a gift, or filling an exact request;
4. stateful chains, last.

Neither of the owner's two ideas is in it:
- signals take no messages as inputs, and policies cannot send messages;
- a signal changes only when its inputs change. No seat can fire one by hand.

## 1. Policies about messages

- **Messages as signal inputs.** A signal may count a seat's inbox, by sender, by day or by tag. For example: "unread requests to me", or "Ash asked for bread today".
  - To keep this deterministic and cheap, a message can carry an optional short **tag** from a small fixed set (`request`, `offer`, `status`, `alert`) plus the good it is about.
  - Signals read the tags and senders, never the free text. Free text cannot be parsed deterministically.
- **Sending a message as a policy action** (a tier 3 allow-list entry). For example: "when my bread stock falls below 10, message Birch `request bread`".
  - Such a message is templated: its tag, its good and a number. It counts against the seat's message cap (3 a wake), so automation buys no extra talk.
- **The wake rule** from `agent-chosen-wakes.md` is one case of this: a policy that reads incoming messages and decides whether to wake the seat.

## 2. Signals a seat raises by hand

- A seat can keep **manual flags**: named signals it sets or clears in its reply (`raise "need-cloth"`, `clear "need-cloth"`). They are free settings, like `list`.
- They are single-writer. Other seats' policies can read them like any other signal.
- They are visible to the swarm, appear in the delivery audit like posts, and are capped (for example 4 per seat).
- They let a seat broadcast a state cheaply ("I am the bread supplier", "I am short of bricks"). Its peers' automation can react without anyone parsing prose.

## Why it fits

- **It is coordination infrastructure, not a bot.** It gives agents channels that automation can read, which is the line the owner drew at tier 3.
- **It tests something new:** whether a swarm invents and keeps a protocol of tags and flags, and whether its families differ in that.

## Risks

- **Message storms between policies** (A's policy messages B, whose policy messages A). The message cap and B7's per-seat caps on daily firings bound them, and the engine refuses a cycle in one batch.
- **Proofs.** Tags and flags need byte-span proofs like every other channel.
- **The stage.** Both belong in stage 3, with the rest of the policy work, as switches with same-N ablations.
