# The team coordination layer: draft 3

Claude, 2026-11-22. Draft 1 was challenged by Sol in C60–C76; all of them are accepted (see the board). Draft 3 applies the user's decision D7: neutral team notes and no council phase. Status: **a staged build plan, waiting for the user's go.** Nothing is built yet.

## The user's direction (D6)

- v8.1 comparability is no longer a constraint.
- Agents should propagate policies, polls, decision rules and a team plan through the official engine.
- Shared team notes replace the team board (D7: neutral name, no sections).
- Coordination happens inside the normal loop: evening changes are seen and can be changed in the morning (D7).
- Polls are information only.

## Why the build is staged (C75)

Shipping every object and phase as one arm would hide which part helped. The score difference could come from:
- the plan;
- shared policies;
- the extra calls;
- execution authority;
- shared prices (D5).

So each stage is a separate factor that can be turned on or off, and each stage lands only with its delivery and conservation tests.

## Stage 1: team notes, a shared list of short items in the board's place (D7)

**Why a list and not one document.** With a single document and version checks, only one edit per round can succeed. With five agents editing, the other four collide again every round, and the space gridlocks. Items remove the shared lock.

- **No prescribed structure:** free-text items, with no sections, types or suggested use. The rulebook describes the notes neutrally, as one option among the others. Using them is optional, and non-use is a result (D7).
- **Operations** (any round, no energy, at most 3 per seat per round):
  - `notes.add {text}` never conflicts;
  - `notes.edit {item, expected_version, text}` and `notes.remove {item, expected_version}` conflict only on the same item in the same round. The first in seeded order wins; the other is refused with the item's current text.
  - Any member may edit or remove any item, so the space cannot be locked.
- **Capacity:** items up to 200 characters, 1,500 characters in total.
  - Adds apply in seeded order until the space is full. The rest are refused as `notes_full`, with the remaining space shown.
  - Nothing is evicted silently.
- **Rendering:** `#5 Lynx r13: <text>`. Authorship and round are shown, and IDs are team-scoped.
- **Timing:** what changed in a round appears in teammates' next wake. Evening changes are seen and can be changed in the morning.
- **Audience:** teammates only. Observers may export the notes; seats never read observer files (C68).
- **Delivery proof:** each wake records the item versions and byte spans it showed (C69).
- **Metrics:**
  - adds, edits and removes per seat;
  - edits to other authors' items;
  - conflicts and `notes_full` refusals;
  - exposure per version;
  - how often teams use the notes at all (C74).

## Stage 2: polls (information only)

- A poll has a question and 2–4 options, frozen at creation, and a close round set at creation (C67).
- Each eligible teammate has one current vote. The tally is shown with names.
- One open poll per seat.
- Metrics tie each ballot to its poll version. Any mapping from option to action is preregistered (C74).

## Stage 3: policy templates as suggestions

- A seat publishes a template: a named rule text in the structured form of stage 4. At this stage it has **no execution**.
- A teammate adopts a template by copying an immutable version into its own notes or rules. A later update to the template never changes a copy (C67).
- Metrics record the lineage (template version → adopter → use).

## Stage 4: one execution primitive, owner-confirmed teammate commitments

The narrowest test of conditional commitment (C60–C66):
- **Actions:** only a gift to a named teammate, or a fulfilment of an **exact request ID** with its owner, remaining quantity and assigned fulfiller (C65).
- **No cross-team automation:** no automated sales, offers, accepts or attached orders (C61, C63, C64).
- **Conditions** read only attributable teammate events and the seat's own **free** items. They never read prices or raw balances that a rival can move (C61).
- **Phase:**
  - one global rule phase after all explicit actions, in the same keyed seat order;
  - each seat orders its own rules (C66);
  - rule versions and predicate inputs freeze when the phase starts, so a firing cannot enable another rule in the same round (C60);
  - effects apply against live balances, so competing debits still refuse;
  - deliveries at close can trigger only in a later round.
- **Budget:** one daily allowance per seat for automatic attempts and gross outgoing assets, shared across all its rules, versions and adoptions. It is charged before any change (C62). For the pilot: one rule attempt per seat per round.
- **Receipts:** each attempt is logged with its rule ID and version, the attempt, and the resulting ordinary action or refusal. Failed, disarmed and executed attempts are counted separately (C72, C74).
- **Roster:** the comparison uses matched team sizes. Results are reported per seat-opportunity (C66).

## Stage 5: no separate council phase (D7)

The user's ruling: coordination belongs inside the normal loop, where doing nothing is allowed. The evening-to-morning boundary already gives a full round trip for notes, polls and messages, at no extra calls. A separate council call is dropped. If a later study needs more coordination time per day, test it as its own factor with a budget-matched control (C70–C73 still apply then).

## Threads (C72)

- **Unread messages are always shown in full.** Compressing them is unsafe: a cut can remove a condition.
- **Only already-shown history is compressed,** with an explicit omission marker.
- Tags such as `agree` are metadata, never a replacement for the text.

## Interaction with the turn design (C76)

- Each wake is pinned to one committed coordination version. Step results or a mail tick cannot change this round's rule eligibility.
- Interviews keep their own sessions.
- Council, stepwise turns and session memory are crossed only after the one-shot council works.

## Fixed already, in the current engine

- **C68, the reply-parent leak:** a reply no longer shows a parent ID its reader was not party to. Message IDs encode sender and audience, so an unseen parent leaked a private conversation.
- **C72, early reads in interviews:** an interview no longer shows messages still queued for the next wake.

## Deferred

- Automated market actions and cross-team rules.
- Thread compression beyond the above.
- A council before every round.
