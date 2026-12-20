#!/bin/bash
# corpo.sh (`fub corpo <pr> <file> ["<titolo>"]`): il corpo di una PR diventa
# il file, e il titolo quello dato, al posto di `gh pr edit`, che qui fallisce,
# e di una chiamata `gh api` scritta a mano. Come invia.sh e coda.sh toglie le
# righe con una firma o un trailer di agente. Stampa una riga.
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/comune.sh"
{ [ $# -eq 2 ] || { [ $# -eq 3 ] && [ -n "$3" ]; }; } && [[ $1 =~ ^[0-9]+$ ]] && [ -f "$2" ] ||
  { echo "uso: fub corpo <pr> <file del corpo> [\"<titolo>\"]" >&2; exit 2; }
titolo=(); [ $# -eq 2 ] || titolo=(-f "title=$3")
pulito=$(mktemp); trap 'rm -f "$pulito"' EXIT
grep -viE 'generated with|co-authored|claude-session|claude\.ai/code' "$2" > "$pulito" || true
[ -s "$pulito" ] || { echo "fub corpo: $2 è vuoto" >&2; exit 2; }
cd "$FUB_REPO"
gh api -X PATCH "repos/{owner}/{repo}/pulls/$1" -F "body=@$pulito" "${titolo[@]}" \
  -q '"corpo della #\(.number) aggiornato: \(.body | length) caratteri"'
