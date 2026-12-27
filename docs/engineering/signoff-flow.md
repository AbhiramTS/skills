## What it does

`signoff-flow` holds the rules the design and plan approvals run on: the stage model a build ticket moves through, the `gate.js` script that is the only thing allowed to write an approval, and the rule that approval is always the human's. A ticket may not be implemented until its design and then its plan are approved, and editing either afterwards sends it back to review.

The agent never approves on its own. It asks a direct question, and records your name, the time, your own words, and a hash of the document as it stood.

## When to reach for it

It is model-invoked: [signoff-design](./signoff-design.md), [signoff-plan](./signoff-plan.md), [signoff-implement](./signoff-implement.md) and [signoff-implement-spec](./signoff-implement-spec.md) pull it in when they need a stage, a review, an approval, or a check. Read it directly when you want to know why a ticket is stuck.

## Prerequisites

The local-markdown tracker. Decision tickets from [wayfinder](https://aihero.dev/skills-wayfinder) are exempt.

## Common questions

**What does a stale approval mean?**
An approved document changed after you approved it. The ticket drops to that document's review stage, and `gate.js check` fails until you approve again.

**Does a `ready-for-agent` label clear the gates?**
No. On a build ticket it counts as `needs-design`.

## It's working if

`gate.js check` is the only thing standing between a ticket and `/signoff-implement`, and it has never passed for a document you have not read.
