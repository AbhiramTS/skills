## What it does

`signoff-implement` builds one piece of work, driving [tdd](https://aihero.dev/skills-tdd) at the seams the plan names and closing out with [code-review](https://aihero.dev/skills-code-review). It replaces upstream's `implement`, with a gate check up front: it refuses a build ticket unless the design and the plan are both approved and neither has changed since.

When the ticket is cleared it claims it, then builds from the approved design and `plan.md`. If the plan turns out to be wrong, it stops and tells you rather than quietly deviating, because editing the plan sends the ticket back to review.

## When to reach for it

You invoke this by typing `/signoff-implement <ticket>`, and the agent won't reach for it on its own.

Reach for it on a ticket at `plan-approved`. If it refuses, it prints which stage the ticket is at and the command that moves it on. Given only a spec, with no ticket, there is nothing to gate and it works as upstream's `implement` does.

## Common questions

**It refused my ticket. What now?**
Read the message it printed: it names the missing approval, or the document that changed after approval. Run [signoff-design](./signoff-design.md) or [signoff-plan](./signoff-plan.md) as it says.

## It's working if

The code it writes matches the plan you approved, and when it cannot, it stops and says so.
