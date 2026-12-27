## What it does

`signoff-to-tickets` splits a spec into **build tickets**: thin, end-to-end slices, each declaring what blocks it. It replaces upstream's `to-tickets`, with one difference that matters: tickets are created at `Status: needs-design`, not `ready-for-agent`. A build ticket is not agent-grabbable until its design and its plan have each been approved by you.

Tickets are written to `.signoff/<feature>/issues/NN-slug.md`, numbered after any tickets the feature already has in `.scratch/` or `.signoff/`.

## When to reach for it

You invoke this by typing `/signoff-to-tickets`, and the agent won't reach for it on its own.

Reach for it after [to-spec](https://aihero.dev/skills-to-spec) has turned a thread or a cleared [wayfinder](https://aihero.dev/skills-wayfinder) map into a spec. The next step is [signoff-design](./signoff-design.md) on each ticket.

## Common questions

**Why not `ready-for-agent`?**
That label would let an agent start building before you have seen a design. The gates only mean something if nothing can skip them, so a legacy `ready-for-agent` label on a build ticket counts as `needs-design`.

**Does it work with GitHub or Linear?**
No. The gates need plain files with a hash of each approved document, so they run on the local-markdown tracker.

## It's working if

Every ticket it produces can be read, designed and planned on its own, and none of them can reach `/signoff-implement` without you.
