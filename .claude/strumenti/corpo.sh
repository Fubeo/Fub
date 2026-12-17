#!/bin/bash
# corpo.sh (`fub corpo <pr> <file>`): il corpo di una PR diventa il file, al
# posto di `gh pr edit`, che qui fallisce, e di una chiamata `gh api` scritta a
# mano. Come invia.sh e coda.sh toglie le righe con una firma o un trailer di
# agente. Stampa una riga.
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/comune.sh"
[ $# -eq 2 ] && [[ $1 =~ ^[0-9]+$ ]] && [ -f "$2" ] ||
  { echo "uso: fub corpo <pr> <file del corpo>" >&2; exit 2; }
pulito=$(mktemp); trap 'rm -f "$pulito"' EXIT
grep -viE 'generated with|co-authored|claude-session|claude\.ai/code' "$2" > "$pulito" || true
[ -s "$pulito" ] || { echo "fub corpo: $2 è vuoto" >&2; exit 2; }
cd "$FUB_REPO"
gh api -X PATCH "repos/{owner}/{repo}/pulls/$1" -F "body=@$pulito" \
  -q '"corpo della #\(.number) aggiornato: \(.body | length) caratteri"'
