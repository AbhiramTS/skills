## What it does

`signoff-implement-spec` builds a whole spec in one run. It reads the tickets as a **task graph**, runs implementer subagents across the ready **frontier** in parallel, and lands the result on one branch. It replaces upstream's `implement-spec`, with one change: only tickets that pass `gate.js check` (design approved, plan approved, nothing changed since) are on the frontier.

Tickets that are not cleared are not dispatched. If none is cleared it stops and tells you which stage each ticket is at; if some are, it works those and lists the rest at the end. Where the host cannot run subagents in the background, it works through the frontier one ticket at a time.

## When to reach for it

You invoke this by typing `/signoff-implement-spec <spec>`, and the agent won't reach for it on its own.

Reach for it once the tickets for a spec are through [signoff-design](./signoff-design.md) and [signoff-plan](./signoff-plan.md).

## Common questions

**Some tickets were skipped. Why?**
They were not cleared by the gates. The summary at the end names each one and the command that moves it forward.

## It's working if

Every ticket it lands was one you approved a design and a plan for.
