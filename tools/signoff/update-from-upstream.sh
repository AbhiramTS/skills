#!/usr/bin/env bash
# Merge upstream (mattpocock/skills) into this fork, then re-apply the signoff rewiring.
# Usage, from inside your fork:  tools/signoff/update-from-upstream.sh [branch]      (default branch: main)
#
# Why not a plain `git merge upstream/main`? After rewiring, the fork edits upstream files (and deletes three
# skills), so upstream's later changes to those files can conflict. This script resolves every conflicting hunk
# in upstream's favour, keeps the three skills deleted, and re-runs the rewiring, which re-applies our edits.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
branch="${1:-main}"
tools="tools/signoff"

git remote get-url upstream >/dev/null 2>&1 || { echo "No 'upstream' remote. Add it: git remote add upstream https://github.com/mattpocock/skills.git" >&2; exit 2; }
if ! git diff --quiet || ! git diff --cached --quiet; then echo "Commit or stash your changes first." >&2; exit 2; fi
[ -f "$tools/rewire-fork.mjs" ] || { echo "$tools/rewire-fork.mjs not found. Run it from the fork the package was added to." >&2; exit 2; }

git fetch upstream
merge_ok=1
git merge --no-edit -X theirs "upstream/$branch" || merge_ok=0

manual=0
while IFS= read -r line; do
  code="${line:0:2}"; path="${line:3}"
  case "$code" in
    DU|UD) git rm -q -f -- "$path" ;;                         # deleted on one side: keep it deleted
    *) echo "Needs manual resolution: $path ($code)" >&2; manual=1 ;;
  esac
done < <(git status --porcelain=v1 | grep -E '^(DD|AU|UD|UA|DU|AA|UU) ' || true)
if [ "$manual" = 1 ]; then echo "Resolve those files, then run: node $tools/rewire-fork.mjs . && git add -A && git commit" >&2; exit 1; fi
if [ "$merge_ok" = 0 ] && [ ! -f .git/MERGE_HEAD ]; then echo "The merge failed for a reason other than conflicts; see the output above." >&2; exit 1; fi

node "$tools/rewire-fork.mjs" .
git add -A
if [ -f .git/MERGE_HEAD ]; then
  git commit -q --no-edit -m "Merge upstream/$branch and re-apply signoff rewiring"
  echo "Merged upstream/$branch and re-applied the rewiring."
elif ! git diff --cached --quiet; then
  git commit -q -m "Re-apply signoff rewiring after merging upstream/$branch"
  echo "Merged upstream/$branch (clean) and re-applied the rewiring."
else
  echo "Already up to date."
fi
