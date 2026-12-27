## What it does

`signoff-plan` writes **plan.md** for one build ticket whose design is already approved: the ordered code changes, the files to touch, and the unit tests to write first. It interviews you about sequencing and tests, then asks for your explicit approval before any code is written.

The plan follows the design. It adds order and tests, and it never reopens a decision; if planning exposes a flaw in the design, the work goes back to [signoff-design](./signoff-design.md). Like the design, it runs in a **fresh session** and works from the approved document, not from memory.

## When to reach for it

You invoke this by typing `/signoff-plan <ticket>`, and the agent won't reach for it on its own.

Reach for it when a build ticket is at `design-approved`. When the plan is approved, the ticket is cleared for [signoff-implement](./signoff-implement.md).

## Common questions

**Can it plan against a design I have not approved?**
No. It checks the gate first and stops, telling you to run `/signoff-design`.

**What does the plan's `design-hash` do?**
`gate.js` stamps it with the hash of the approved design when the plan goes to review. If the design later changes, the hashes no longer match and the ticket drops back to review.

## It's working if

Each acceptance criterion on the ticket maps to a step and a test in the plan, and `/signoff-implement` rarely has to stop and ask because the plan was wrong.
