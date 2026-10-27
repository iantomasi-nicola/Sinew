#!/usr/bin/env bash
# Lists every task claim (docs/claims/*.md) found on ANY branch, remote or local, so two AIs
# working on different branches can see each other. Read-only. Usage: scripts/claims.sh [--fetch]
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
if [ "${1:-}" = "--fetch" ]; then git fetch --all --prune --quiet; fi

printf '%-28s %-12s %-34s %-12s %s\n' TASK STATUS BRANCH UPDATED OWNER
git for-each-ref --format='%(refname)' refs/remotes refs/heads | grep -v '/HEAD$' | while read -r ref; do
  git ls-tree -r --name-only "$ref" -- docs/claims 2>/dev/null | { grep -E '^docs/claims/[^/]+\.md$' || true; } | { grep -v 'README.md' || true; } | while read -r file; do
    body=$(git show "$ref:$file")
    field() { printf '%s\n' "$body" | sed -n "s/^$1: *//p" | head -1; }
    printf '%-28s %-12s %-34s %-12s %s\n' "$(basename "$file" .md)" "$(field status)" "$(field branch)" "$(field updated)" "$(field owner)"
  done
done | sort -u
exit 0
