---
name: signoff-plan
description: "Write plan.md for one build ticket whose design is approved: ordered code changes, files to modify, unit tests, then get the user's explicit approval. Run in a fresh session, after /signoff-design and before /signoff-implement."
disable-model-invocation: true
argument-hint: "<ticket path or number>"
---

# Ticket Plan

Produce **plan.md** for one build ticket: the implementation plan the build will follow. The user reviews and approves it before any code is written.

This is the second gate. Read the `signoff-flow` skill for the stage model, the `gate.js` commands, and the approval rules. They bind this skill.

## Fresh session only

The approved design and the ticket are the handoff. If this conversation already holds the design interview for this ticket, or the ticket creation, **stop** and tell the user to start a new session (a new chat) and run `/signoff-plan <ticket>` again. The plan must stand on what was written down, which is the whole point of the gate.

## Process

### 1. Load the ticket and check the gate

The user passes a ticket path or number. Run `gate.js status <ticket>`.

- Decision ticket: stop, the gates do not apply.
- Stage `needs-design` or `design-review`, or the design is stale: stop and tell the user to run `/signoff-design`. Never plan against a design that is not approved.
- Stage `plan-approved` and nothing stale: say so and stop.
- Stage `design-approved` or `plan-review`, or a stale plan: continue. If a plan already exists, you are **revising** it. Read it first.

Read the ticket, the **approved design in full**, the spec, `GLOSSARY.md`, and the ADRs in the area.

### 2. Gather facts

Dispatch a subagent with a fresh context window to verify the design against the codebase as it is today: that the files, modules, and interfaces the design names exist, and where the new code will sit. Report any mismatch to the user. A design that no longer fits the code goes back to `/signoff-design`, not into a quietly different plan.

### 3. Grill the user

Load the `grilling` skill. Settle at least:

- **Sequence.** The order of changes so that each step leaves the suite green. Prefactoring comes first ("make the change easy, then make the easy change").
- **Files.** Every file to create or modify, and why. Reuse beats new files: if the design names something that already exists, the plan extends it.
- **Tests.** For each public seam named in the design, the unit tests to write first (these are the `/tdd` red steps), with the behaviour each pins.
- **Criteria.** How each acceptance criterion on the ticket is met, by which step and which test.
- **Verification.** The exact commands: typecheck, single test files, the full suite.
- **Risk and rollback.** What could break, and how to back out.
- **Out of scope.** What the plan will not touch, even though it is nearby.
- **Smallest complete change.** No step adds code nobody asked for. The test list below is a floor: every behaviour at every public seam the design names gets a test.

### 4. Write the document

Write the plan beside the ticket: `plan/NN-slug.md` in the ticket's feature folder (`.signoff/<feature>/plan/NN-slug.md` for a new ticket), with the same `NN-slug` as the ticket. `gate.js status` prints the exact path. Use the template below. The plan **follows** the design: it adds sequencing and tests, it does not reopen decisions. If planning exposes a flaw in the design, stop and send the user back to `/signoff-design`.

### 5. Request review and ask for approval

1. Run `gate.js request-review plan <ticket>`. It stamps the approved design's hash into the plan's front matter.
2. Give the user a short summary (the step order and the test list), point at the file, and flag anything you were least sure of.
3. Ask: **"Approve this plan? (yes / changes)."**
4. Only on an explicit yes, run `gate.js approve plan <ticket> --by "<name>" --confirmation "<their words>"`. On changes, edit the document and ask again.

### 6. Stop

Do not write code. Tell the user the ticket is cleared for `/signoff-implement`, and give the command.

## Document template

```markdown
---
ticket: <NN-slug>
---

# Plan: <ticket title>

Design: <path>. Ticket: <path>.

## Summary

What gets built, in two or three sentences.

## Steps

1. **<step title>**
   - Change: ...
   - Files: ...
   - Tests first: the failing test(s) that drive it.
   - Done when: ...

## Files to modify

| File | Change | Step |
| --- | --- | --- |

## Unit tests

| Test | Seam | Behaviour it pins | File |
| --- | --- | --- | --- |

## Acceptance criteria

| Criterion (from the ticket) | Step | Test |
| --- | --- | --- |

## Verification

Exact commands for typecheck, single files, and the full suite.

## Risks and rollback

## Out of scope
```

The front matter's `design-hash` is added by `gate.js`. Do not write it by hand. No em-dashes in the document.
