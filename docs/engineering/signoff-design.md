## What it does

`signoff-design` writes the **design document** for one build ticket: the proposed solution, the key design decisions, and the algorithm. It interviews you first, in rounds, using the same [grilling](https://aihero.dev/skills-grilling) loop as the rest of the skills, and it will not call the document done until you approve it.

It runs in a **fresh session**, never the one that created the ticket, so the design stands on what was written down rather than on the leftovers of an earlier conversation. Approval is yours alone: the agent asks a direct question, records your own words and a hash of the document, and nothing downstream will run on an unapproved design.

## When to reach for it

You invoke this by typing `/signoff-design <ticket>`, and the agent won't reach for it on its own.

Reach for it when a build ticket from [signoff-to-tickets](./signoff-to-tickets.md) is at `needs-design`, or when you have edited an approved design and want it re-reviewed. When the design is approved, the next step is [signoff-plan](./signoff-plan.md).

## The algorithm section

Any ticket with real logic gets an algorithm section: inputs, outputs, steps, complexity, edge cases, and why it is correct. When the agent thinks there is none, it does not decide that alone. It tells you why in one line and asks you to confirm before writing `N/A` and the reason.

## Common questions

**Why a fresh session?**
The session that made the ticket has already agreed with itself. A new session reads the ticket and spec cold, which is what the implementer will do too, so gaps show up while they are cheap.

**What happens if I edit the design after approving it?**
The ticket falls back to `design-review`, and any approved plan is invalidated, because the plan records which design it was written against. See [signoff-flow](./signoff-flow.md).

## It's working if

Every design you approve names the options that were rejected and why, and `/signoff-implement` has never started on a ticket you had not signed off.
