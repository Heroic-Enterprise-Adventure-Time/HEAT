# 0073: No per-hero energy: compositions vary by the heroes there are to pick, not by taking heroes away

- **Status:** Decided
- **Date:** 2026-12-14
- **Settles:** Issue-337: whether each hero has energy that a job costs. The owner raised it on 2026-11-19 and decided against it on 2026-12-14, in the Issue-337 session.

## Decision

**A hero has no energy.** A job costs its heroes nothing that carries from one adventure to the next, and neither does a craft or a caravan. A hero that is alive, at the camp and on no adventure may go on any job, as often as the player likes.

**The goal energy was raised for stands, and is served another way.** The owner's goal was to push a player toward trying different parties, by who was available. Energy reaches that only by making a hero unavailable. What makes a player pick differently is having more to pick from: more unit types, and specialists of different kinds, each with a job it suits. That is the direction decision 0058 set, many unit types and many traits, and the design of which come next is an issue of its own (Issue-534).

**Nothing reserved for it remains.** Decisions 0059 and 0070 each noted that their shape left room for a cost per hero and built nothing toward one. Nothing is owed to that room: no field, no key and no refusal exists for energy.

## Considered and not chosen

- **A pool that refills while others work.** Each hero has energy, a job takes some, and a hero recovers with each adventure its camp settles without it: the agent's recommendation in the issue. It forces rotation without reading a clock, and it is a wall however gentle. With one open adventure per player (decision 0003) and fast-forward (decision 0002), the cheapest way to recover is a throwaway job fast-forwarded, a chore and not a choice, and a camp with few heroes, as a camp at Highcrag is while its heroes come by caravan, has nobody to rotate to. The agent withdrew the recommendation on 2026-12-14 for those reasons.
- **Recovery by wall-clock time.** It reverses decision 0002, and a visitor who plays for fifteen minutes meets a wall, as do the stack test and the sandbox's test users.
- **Tiredness that weakens and never refuses.** A hero that has just been out goes again at a penalty. A penalty in a hero's numbers enters the snapshot and the engine, and every job's check over seeds gains a tired case; a penalty in XP alone is cheap and easy to ignore. Either way it works by making the usual party worse, not by making another party interesting.
- **A cost on the hard jobs alone, restored by a spend,** such as a meal or an inn. It is a price in a second currency and not a reason to change the party. If a job should ever cost something, a job that takes provisions from the warehouse does it with no state per hero.

What already limits repeating a job, with no energy: the warehouse's cap, a death that is for good, the trait a drop needs, the hall's slots, and an item being used up.

## Where it is described

- `docs/architecture/overview.md`, the build order, step 2.
- Nowhere in the design: `docs/design/game.md` describes no energy, and its "Caravans" no longer lists one as open.
