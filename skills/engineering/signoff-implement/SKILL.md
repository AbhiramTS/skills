---
name: signoff-implement
description: "Implement a piece of work based on a spec or set of tickets. Refuses a build ticket until its design and plan are approved."
disable-model-invocation: true
argument-hint: "<ticket or spec>"
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it (and its spec, if any) from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

## Gate check

A build ticket may only be implemented once its design and its plan are approved. Before any other work, run `gate.js check <ticket>` from the `signoff-flow` skill (see that skill).

- If it fails, print its `next` message to the user and **stop**. Do not start a design or plan yourself, do not approve anything, and do not work around the failure. The user runs `/signoff-design` or `/signoff-plan` in a fresh session.
- If it passes, run `gate.js claim <ticket>`, then read the approved design and `plan.md` (the ticket's `design/` and `plan/` files). The plan is the source of truth for what to build and in what order.
- A decision ticket (one with a `Type:` line) is exempt.
- If you were given only a spec, with no ticket, there is nothing to gate: work as before.

If the plan turns out to be wrong or incomplete while building, stop and tell the user. Do not quietly deviate: editing the plan sends the ticket back to review, and that is for the user to decide.

## Build

Load the `tdd` skill where possible, at the seams the plan names. Its unit-test list is the starting set of red tests.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Once done, commit your work to the current branch.

Then load the `code-review` skill to review the work. Commit any fixes on top.

Finally, run `gate.js resolve <ticket>` for a gated ticket.
