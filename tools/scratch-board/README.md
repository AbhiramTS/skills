# Scratch Board

Kanban view over the `<work folder>/<feature>/issues/NN-*.md` tickets (work folders are `.scratch` and `.signoff`) used by `/wayfinder` and `/signoff-to-tickets`, including the design and plan approval gates every build ticket passes before `/signoff-implement`. Zero dependencies.

```
node scratch-board/server.js [--root PKM/.signoff] [--workspace <dir>] [--folders .scratch,.signoff] [--port 4800]
```

Open http://localhost:4800. The server binds to localhost only and reads from disk on every request.

## Two kinds of ticket

- **Decision tickets** (a `Type:` line, made by `/wayfinder`) use four columns: Open, In progress, Parked, Done.
- **Build tickets** (no `Type:` line, or any ticket in `issues-impl/`, made by `/signoff-to-tickets`) walk the gated pipeline: **Needs design → Design review → Needs plan → Plan review → Ready to implement → In progress → Done**, plus Parked. A legacy `ready-for-agent` label does not clear the gates: it counts as Needs design.

Stage rules live in `gate.js`, an identical copy of the one in the `signoff-flow` skill. Check they match with `scripts/check-gate-sync.sh` in the signoff-skills repo.

## Approving from the board

Dragging a build card into **Needs plan** approves its design (from Needs design or Design review). Dragging into **Ready to implement** approves its plan. The **Approve design** / **Approve plan** button in the drawer does the same. Either way the ticket records a content hash of the document, so:

- Editing an approved design or plan afterwards sends the ticket back to that document's review stage, and shows **Stale approval**. A changed design also invalidates the plan.
- A card cannot be dragged past a gate: In progress needs both approvals, Ready needs an approved design and an existing plan, and build tickets cannot go back to Open.
- A refused move shows the reason in a toast.

## Documents

Each build card shows `D` and `P` chips (grey: draft, amber: in review, green: approved, red outline: stale). The drawer has tabs for **Ticket, Design, Plan, Spec, Map**, rendered inline, and **Open in editor** opens whichever document is showing. Documents live beside the ticket: `.scratch/<effort>/design/NN-slug.md` and `.scratch/<effort>/plan/NN-slug.md`.

## Schema it reads

- `Type:` research | prototype | grilling | task (falls back to the filename slug); `AFK`/`HITL` shown, defaulting by type.
- `Status:` (or `**Status:**`) maps to columns: `ready-for-agent`, `ready-for-human`, `needs-triage`, `needs-info`, none → **Open** (decision tickets; build tickets use the gate stages above); `claimed`, `in progress`, `partial` → **In progress**; `parked` → **Parked**; `resolved`, `closed`, `completed`, `wontfix` (or an `## Answer` section) → **Done**.
- `Blocked by:` ticket numbers. An unstarted ticket with an unresolved blocker is **Blocked**. The frontier (**Ready**) is an open decision ticket, or a build ticket in Ready to implement, with no unresolved blockers.
- `- [ ]` acceptance criteria drive the card progress bar.

## Moving tickets

Drag a card, or use the status control in the detail drawer. For decision tickets only the `Status:` line is rewritten: Open → existing triage label (else `ready-for-agent`, or `ready-for-human` for HITL), In progress → `claimed`, Parked → `parked`, Done → `resolved`. Wayfinder's resolution steps (answer, map's Decisions-so-far) are still done by the skill.

Hover a card to trace its dependency trail: blockers outlined blue, dependents amber, everything else dimmed.

## VS Code extension

The same folder is a VS Code extension (`package.json`, `extension.js`). It runs the server in-process on a random localhost port and shows the board in an editor tab.

- Install: `code --install-extension scratch-board-0.4.0.vsix` (build it with `npm run package`), or press F5 with this folder open to try it in a dev host.
- Open: status bar item **Scratch Board**, or the command palette: **Scratch Board: Open**.
- Projects: each open workspace folder is searched recursively for work folders named in `scratchBoard.folderNames` (default `.scratch` and `.signoff`), so `<project>/.scratch`, `docs/<project>/.signoff` and `apps/web/v2/.signoff` all appear in the switcher at the top of the rail. A project is the folder that holds the work folders: when `.scratch` and `.signoff` sit side by side they are one project, and a feature that exists in both is one feature (its Spec and Map tabs and its blocking links work across the two). The project is named after that folder, or by its path from the workspace folder if two share a name. The search goes 6 levels deep by default (`scratchBoard.maxScanDepth`) and skips hidden folders, symlinks, `node_modules` and common build folders. Pick another folder with **Choose folder…** (or **Scratch Board: Choose Project Folder…**): a project folder, a folder of projects, or a work folder, saved to `scratchBoard.extraRoots`. The last project is remembered per workspace.
- Standalone: `node server.js [--workspace <dir>] [--root <work folder>] [--folders .scratch,.signoff] [--port 4800]` works in a browser; with no arguments it scans the parent folder recursively.
- URL hash: `#p=<project>&e=<effort>&t=<ticket>`. `/` focuses search; the Done column collapses to the 10 most recent.
