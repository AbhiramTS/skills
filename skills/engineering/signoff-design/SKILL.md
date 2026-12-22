---
name: signoff-design
description: "Write the technical design and algorithm document for one build ticket, interviewing the user first, then get the user's explicit approval. Run in a fresh session, after /signoff-to-tickets and before /signoff-plan."
disable-model-invocation: true
argument-hint: "<ticket path or number>"
---

# Ticket Design

Produce the **design document** for one build ticket: the proposed solution, the key design decisions, and the algorithmic approach. The user reviews and approves it before anything is planned or built.

This is the first of two gates. Read the `signoff-flow` skill for the stage model, the `gate.js` commands, and the approval rules. They bind this skill.

## Fresh session only

The ticket file is the handoff. If this conversation already holds the grilling, spec, or ticket creation for this ticket, or any earlier design discussion, **stop** and tell the user to start a new session (a new chat) and run `/signoff-design <ticket>` again. A design written from the leftovers of the session that made the ticket repeats that session's blind spots.

## Process

### 1. Load the ticket

The user passes a ticket path or number (`.signoff/<feature>/issues/NN-slug.md`, or `.scratch/<feature>/issues/NN-slug.md` for an older ticket). If it is ambiguous, ask. Then:

- Run `gate.js status <ticket>`. If the ticket is a decision ticket, stop: the gates do not apply.
- If the stage is `design-approved` or later and nothing is stale, say so and stop. Reopening an approved design is the user's call: only run `gate.js move design-review` if they ask.
- If the stage is `design-review`, or the ticket is stale, you are **revising** an existing design. Read it first.
- Read the ticket in full, its spec (`spec.md` in the feature's `.scratch/` or `.signoff/` folder), any map decisions the ticket links, `GLOSSARY.md`, and the ADRs in the area it touches.

### 2. Gather facts

Dispatch a subagent with a fresh context window to explore the codebase for what the ticket touches: the modules, interfaces, data shapes, and existing patterns it must fit. Facts are your job; decisions are the user's.

### 3. Grill the user

Load the `grilling` skill, and the `codebase-design` skill for the shape of modules and seams. Work the design tree in rounds, each question carrying your recommended answer, and ask the user to settle at least:

- **Scope.** What is in, what is explicitly out.
- **Shape.** Which modules change, what each exposes, where the seams are. Prefer deep modules.
- **Data.** New or changed shapes, invariants, ownership, migration.
- **Decisions.** For each real fork: the options, the choice, the reason, what was rejected.
- **Reuse.** What already exists that the solution should use, in the order: this codebase, the standard library or platform, an installed dependency. New code needs a reason.
- **Algorithm.** Inputs, outputs, the steps, complexity, edge cases, why it is correct.
- **Failure.** What can go wrong, how it shows up, how it recovers.
- **Testing seams.** Where behaviour can be pinned from the outside. These feed the plan.

The session ends when no branch of the tree is left silently assumed.

### 4. The algorithm section

Required when the ticket contains non-trivial logic: a calculation, a state machine, ordering or merge rules, a query with real conditions, concurrency, retries.

If you judge there is none (for example a thin CRUD slice), **do not decide that yourself.** Tell the user why in one line and ask them to confirm. Only after they confirm, write `N/A: <the one-line reason>` in the section.

### 5. Write the document

Write the design beside the ticket: `design/NN-slug.md` in the ticket's feature folder (`.signoff/<feature>/design/NN-slug.md` for a new ticket), with the same `NN-slug` as the ticket. `gate.js status` prints the exact path. Use the template below. Use the project's glossary terms. When revising, edit the file in place.

### 6. Request review and ask for approval

1. Run `gate.js request-review design <ticket>`.
2. Give the user a short summary of the design (not a restatement of the document), point at the file, and list any decision you were least sure of.
3. Ask: **"Approve this design? (yes / changes)."**
4. Only on an explicit yes, run `gate.js approve design <ticket> --by "<name>" --confirmation "<their words>"`. On changes, edit the document and ask again.

### 7. Stop

Do not start the plan or any code. The plan is written by `/signoff-plan`, in a fresh session. Tell the user so, and give the command.

## Document template

```markdown
# Design: <ticket title>

Ticket: <link or path>. Spec: <link or path>.

## Goal and scope

What this change makes true. **In scope:** ... **Out of scope:** ...

## Proposed solution

The approach in a few paragraphs, readable by someone who has not seen the ticket.

## Key design decisions

| Decision | Options considered | Choice | Why |
| --- | --- | --- | --- |

## Reuse and shortcuts

**Reused:** what already exists and is used as is. **New, because:** each new piece and why nothing existing does the job. **Shortcuts:** each deliberate one, as `shortcut: <the limit>, <when to upgrade>`.

## Modules and interfaces

Each module touched: what it exposes, what it hides, where the seam is.

## Data and state

Shapes, invariants, ownership, migration.

## Algorithm

**Inputs / outputs:** ...
**Approach:** numbered steps, or pseudocode where prose is vaguer.
**Complexity:** ...
**Edge cases:** ...
**Why it is correct:** the invariant or argument.
**Rejected alternatives:** ...

(Or: `N/A: <one-line reason>`, once the user has confirmed it.)

## Failure modes and risks

## Testing seams

Where behaviour can be pinned through a public interface. The plan turns these into tests.

## Open questions

Must be empty before approval.
```

No em-dashes in the document.
