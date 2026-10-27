#!/usr/bin/env bash
# Fails if any changed file is in .github/restricted-paths.txt.
# Usage: scripts/guard-paths.sh <base-ref> [head-ref]    (diff base...head)
#        scripts/guard-paths.sh --files < list-of-paths  (for tests)
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"

if [ "${1:-}" = "--files" ]; then files=$(cat); else
  base="${1:?base ref required}"; head="${2:-HEAD}"
  files=$(git diff --name-only "$base...$head")
fi

violations=0
while read -r file; do
  [ -z "$file" ] && continue
  while read -r rule; do
    case "$rule" in ''|'#'*) continue ;; esac
    case "$rule" in
      */) [[ "$file" == "$rule"* ]] && { echo "VIETATO: $file (cartella riservata $rule)"; violations=$((violations+1)); break; } ;;
      *)  [[ "$file" == "$rule" ]] && { echo "VIETATO: $file (file riservato)"; violations=$((violations+1)); break; } ;;
    esac
  done < .github/restricted-paths.txt
done <<< "$files"

if [ "$violations" -gt 0 ]; then
  echo "$violations file riservati modificati. Vedi docs/AI_BOUNDARIES.md: serve l'AI principale o l'utente."
  exit 1
fi
echo "Nessun file riservato modificato."
