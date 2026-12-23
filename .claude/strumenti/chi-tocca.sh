#!/bin/bash
# chi-tocca.sh <percorso>...: quali PR aperte e quali rami in coda (coda.sh)
# cambiano già quei file o cartelle, prima di metterci mano: due rami sullo
# stesso paragrafo finiscono in conflitto. Per ogni ramo che li tocca: la PR o
# «in coda», il titolo, e per ogni file le righe cambiate, contate sul file
# com'è nella base con main. I percorsi sono relativi alla radice del
# repo; dal git locale, dopo un solo fetch di tutti i rami.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
[ $# -gt 0 ] || { echo "uso: chi-tocca.sh <percorso>..."; exit 2; }
cd "$FUB_REPO" || exit 1
# ramo <TAB> chi (#pr o «in coda») <TAB> titolo
elenco=$(gh pr list --state open --limit 100 --json number,headRefName,title,isCrossRepository \
  -q '.[] | select(.isCrossRepository | not) | "\(.headRefName)\t#\(.number)\t\(.title)"') || exit 1
for c in "$FUB_STATO"/coda/*.conf; do
  [ -f "$c" ] || continue
  riga=$(. "$c"; printf '%s\tin coda\t%s' "$RAMO" "$TITOLO")
  grep -qF "${riga%%$'\t'*}"$'\t' <<<"$elenco" || elenco+=$'\n'"$riga"
done
elenco=$(grep . <<<"$elenco")
[ -n "$elenco" ] || { echo "nessuna PR aperta e nessun ramo in coda"; exit 0; }
refspec=()
while IFS=$'\t' read -r ramo _ _; do refspec+=("+refs/heads/$ramo:refs/remotes/origin/$ramo"); done <<<"$elenco"
# Un ramo tolto da origin fa cadere il fetch di tutti: allora uno per uno.
if ! git fetch -q origin main "${refspec[@]}" 2>/dev/null; then
  git fetch -q origin main || exit 1
  for r in "${refspec[@]}"; do git fetch -q origin "$r" 2>/dev/null; done
fi
innesta
trovati=0
while IFS=$'\t' read -r ramo chi titolo; do
  git rev-parse -q --verify "origin/$ramo" > /dev/null || continue
  base=$(git merge-base origin/main "origin/$ramo") || continue
  file=$(git diff --name-only "$base" "origin/$ramo" -- "$@")
  [ -n "$file" ] || continue
  trovati=$((trovati + 1))
  echo "$chi $ramo: $titolo"
  while read -r f; do
    # Le righe del file com'è su main: «12», «12-15», «dopo la 12» (solo aggiunte).
    righe=$(git diff -U0 "$base" "origin/$ramo" -- "$f" | awk '/^@@ /{
      split(substr($2, 2), x, ","); a = x[1] + 0; b = (2 in x) ? x[2] + 0 : 1
      out = out (out ? ", " : "") (b == 0 ? "dopo la " a : (b == 1 ? a : a "-" a + b - 1)) }
      END { print out }')
    echo "  $f: righe $righe"
  done <<<"$file"
done <<<"$elenco"
[ "$trovati" -gt 0 ] || echo "nessun ramo in volo tocca: $*"
