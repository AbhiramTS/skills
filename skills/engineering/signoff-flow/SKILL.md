---
name: signoff-flow
description: The design and plan approval gates every build ticket passes before implementation. Use when a skill needs to read a ticket's gate stage, request a review, record a human approval, or check that a ticket is cleared to implement.
---

# Ticket Gates

A **build ticket** (a tracer-bullet ticket from `/signoff-to-tickets`) may not be implemented until two documents have each been approved by the human, in order:

1. the **design** (technical design plus algorithm), written by `/signoff-design`
2. the **plan** (`plan.md`: ordered code changes, files, unit tests), written by `/signoff-plan`

Decision tickets (the ones `/wayfinder` makes, which carry a `Type:` line) are exempt. They produce decisions, not code.

The gates run on the **local markdown tracker**: plain files under a work folder, `.signoff/<feature>/` for everything this package writes. If the repo's tracker is something else, stop and tell the user these gates need the local-markdown tracker.

## Stages

One `Status:` line on the ticket carries the whole pipeline:

| Status | Meaning | Who moves it |
| --- | --- | --- |
| `needs-design` | No approved design | `/signoff-to-tickets` creates the ticket here |
| `design-review` | Design drafted, waiting for the human | `/signoff-design` |
| `design-approved` | Design approved, no approved plan | the human confirms |
| `plan-review` | Plan drafted, waiting for the human | `/signoff-plan` |
| `plan-approved` | Cleared to implement | the human confirms |
| `claimed`, `resolved`, `parked` | Existing lifecycle | `/signoff-implement` |

A legacy `ready-for-agent` label on a build ticket does **not** clear the gates. It counts as `needs-design`.

## Where the documents live

```
.signoff/<feature>/
  issues/NN-slug.md      the build ticket
  design/NN-slug.md      design and algorithm
  plan/NN-slug.md        plan.md for the ticket
```

The design and plan always sit **beside the ticket**, in the same feature folder. `gate.js status` prints their exact paths, so use those rather than building a path by hand. A ticket may override a path with a `Design:` or `Plan:` header line, relative to the feature folder.

**Two work folders.** Upstream's skills (`wayfinder`, `to-spec`) keep writing to `.scratch/<feature>/`: the map, the spec and the decision tickets. Leave those there. This package's build tickets, designs and plans go in `.signoff/<feature>/`. Rules that follow:

- The spec and the map may be in either folder. Read whichever exists.
- Tickets made before this folder existed stay under `.scratch/<feature>/issues/`. Every gate command takes the ticket's path, so they work unchanged, and their design and plan are written beside them.
- Number a new ticket after the highest `NN` already in that feature's `issues/` folders in **both** work folders, so a `Blocked by` number always means one ticket.
- If the tracker doc (`docs/agents/issue-tracker.md`) names `.scratch/` for tickets, this convention wins for build tickets.

## Local tracker conventions

- **Frontier** for build tickets: `Status` is `plan-approved`, every blocker is `resolved`, and `gate.js check <ticket>` passes. A ticket that is merely open, or labelled `ready-for-agent`, is not on it.
- **Claim** with `gate.js claim <ticket>`, **resolve** with `gate.js resolve <ticket>`. Do not edit those `Status:` values by hand.
- Only `gate.js` writes the `Design-hash`, `Design-approved`, `Plan-hash` and `Plan-approved` lines that record an approval.
- Design and plan files sit beside the ticket, never under `issues/`, with the same `NN-slug` as the ticket.

## Upstream skills this relies on

The `signoff-*` skills sit alongside Matt Pocock's `mattpocock/skills`, and call these upstream skills by name: `grilling`, `codebase-design`, `tdd`, `code-review`, `to-spec`, `wayfinder` and `setup-matt-pocock-skills`. Install them too. Do **not** also use upstream's `to-tickets`, `implement` or `implement-spec`: they ignore the gates.

## Hosts

These skills use the open `SKILL.md` format and run in Claude Code, OpenCode and GitHub Copilot (VS Code and the CLI). A few words mean different things per host:

- **Load a skill:** Claude Code uses the Skill tool, OpenCode uses its `skill` tool, Copilot loads it when relevant or when invoked by name (`/<skill-name>`).
- **User-invoked skills** (`signoff-to-tickets`, `signoff-design`, `signoff-plan`, `signoff-implement`, `signoff-implement-spec`) start only when the user asks. Claude Code and Copilot enforce this with `disable-model-invocation`. OpenCode ignores that field, so there you start them only on the user's explicit request (the `/signoff-*` commands do this) and never load one on your own initiative.
- **Subagent:** the host's sub-task mechanism. If the host has none, do that step yourself in a clean pass, and say so.
- **Fresh session:** a new session or a new chat. The files on disk are the handoff.

## Alongside ponytail

If the lazy-senior-dev rules from `DietrichGebert/ponytail` are active, they govern how much **code** you write. They do not shorten these gates:

- The design and the plan are things the user asked for, so ponytail's own rule applies: never cut what the user asked for. Do not skip interview rounds, the algorithm decision, or the approval question to save effort.
- Use its ladder inside the documents: reuse what exists before proposing anything new, and record that in the design.
- Write deliberate shortcuts as `shortcut: <the limit>, <when to upgrade>`, in the design and in code comments. Ponytail's debt command collects them.

## Finding the script

`scripts/gate.js` is in this skill's folder. If the host does not say where that is, look for `signoff-flow/scripts/gate.js` under `.agents/skills`, `.github/skills`, `.claude/skills` and `.opencode/skills` in the project, then under `~/.agents/skills`, `~/.copilot/skills`, `~/.claude/skills` and `~/.config/opencode/skills`. It needs Node 18 or later.

## The script

All stage changes go through `scripts/gate.js` in this skill's folder. It is the only thing that writes the gate fields, so the hashes stay correct. Run it with Node, from anywhere.

```
node scripts/gate.js status <ticket>                     # stage, stale reasons, next action (JSON)
node scripts/gate.js check <ticket>                      # exit 0 only if cleared to implement
node scripts/gate.js request-review <design|plan> <ticket>
node scripts/gate.js approve <design|plan> <ticket> --by "<name>" --confirmation "<their words>"
node scripts/gate.js move <stage> <ticket>               # rewind a stage, clearing approvals above it
node scripts/gate.js claim <ticket>                      # plan-approved -> claimed (refuses otherwise)
node scripts/gate.js resolve <ticket>
```

## Approval is the human's, never yours

`approve` records a hash of the document as it stands, who approved, when, and the human's own words. It is the one irreversible-feeling step in the pipeline, so:

- Call it only after you have asked the human a direct question ("Approve this design? yes / changes") **and they have answered yes in this session**. A silent pause, "ok", "continue", or approval given for an earlier version of the document does not count.
- Pass their words verbatim as `--confirmation` and their name as `--by`. If you do not have a name, ask.
- If they ask for changes, edit the document and ask again. The question is about the document as it now reads.
- Never approve to unblock yourself, and never approve a document you wrote in the same turn the human has not yet read.

## Drift

The ticket stores a hash of each approved document. Edit an approved document, in any way that changes its content, and the ticket falls back to that document's review stage. A changed design also invalidates the plan, because the plan records which design it was written against. `check` and `status` report this as a stale approval.

When `check` fails, do not work around it. Tell the human the `next` message it printed and stop.
