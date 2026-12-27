---
name: signoff-implement-spec
description: "Implement the result of /to-spec and /signoff-to-tickets in code. Only tickets whose design and plan are approved are built."
disable-model-invocation: true
argument-hint: "<spec>"
---

You have been provided a spec. This spec should have tickets associated with it, describing how to implement the spec.

The issue tracker should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

The goal is the entire spec implemented on a single **integration branch**, with every ticket resolved the way the issue tracker closes work.

The tickets are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of tickets which are ready to be grabbed.

**Build tickets are gated.** A ticket is only on the frontier when `gate.js check <ticket>` (from the `signoff-flow` skill) passes: its design and its plan are both approved, and neither has changed since. Never design, plan, or approve on the user's behalf. Tickets that are not cleared are not dispatched.

Delegate all hands-on work, including debugging, to subagents, each started with a fresh context window.

Communication to and from subagents should be sparse. Communicate primarily through **context pointers**: to the spec, tickets, research notes, and previous commits. Don't duplicate information already available via pointers.

**Implementer subagents** should be run in the background where possible for maximum concurrency. If your host cannot run subagents in the background, run them one at a time: the frontier logic is unchanged.

## Steps

1. Read the spec and tickets to understand the task graph. Run `gate.js check` on every build ticket. If none is cleared, stop and report to the user which stage each ticket is at and the command that moves it on (`/signoff-design` or `/signoff-plan`, each in a fresh session). If some are cleared, work those, and list the rest for the user at the end.

2. (optional) Use an **exploration subagent** to conduct any exploration required by the tickets - relevant codebase files or external documentation. Ensure the exploration subagent can save files - it should save its markdown notes in a directory outside the repo, accessible by all future subagents. This lets **implementer subagents** focus on implementation rather than exploration.

3. Create the integration branch. If the issue tracker closes work through PRs, or the user asks for one, open a draft PR after the first merge in step 5 (a branch with no commits ahead of main can't open one), marked as closing the spec and tickets.

4. Use a fresh **implementer subagent** for each ticket, each in its own worktree on its own branch. Each implementer subagent:
   - confirms its worktree is based on the integration branch before starting, and resets onto it if not;
   - runs `gate.js claim <ticket>` first, and stops if it refuses; builds from the ticket's approved design and `plan.md`, which are passed by pointer, and reports back rather than deviating if the plan is wrong;
   - loads the `tdd` skill to build the ticket;
   - merges the integration branch tip into its own branch before reporting done

5. Once an **implementer subagent** completes, merge its work to the integration branch with a **merger subagent**.

6. If this changes the **frontier** of available tickets, kick off more **implementer subagents** to work on the new tickets. This allows for maximum concurrency.

7. Once all tickets are complete, load the `code-review` skill on the integration branch. Fix all issues raised by the code review in a single fresh **implementer subagent**.

8. Run `gate.js resolve <ticket>` for each ticket that landed. If a draft PR exists, rewrite its body (keeping the closing references), comment the code review's reports on it and mark it ready for review. Otherwise, resolve each ticket the way the issue tracker closes work, and report the integration branch.

9. Clean up all **implementer subagent** worktrees.
