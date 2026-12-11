#!/bin/bash
# rilancia.sh <pr>: rilancia una volta sola i job rossi di una corsa finita.
# Per un test che cade a caso, noto e con la sua issue: una corsa già
# rilanciata non si rilancia ancora (il rosso va capito con rossi.sh).
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; [ -n "$n" ] || { echo "uso: rilancia.sh <pr>"; exit 2; }
cd "$FUB_REPO" || exit 1
corse=$(gh pr checks "$n" 2>/dev/null | awk -F'\t' '$2 == "fail" {print $4}' | sed -n 's#.*/runs/\([0-9]*\)/job.*#\1#p' | sort -u)
[ -n "$corse" ] || { echo "#$n: nessun job rosso"; exit 0; }
for c in $corse; do
  read -r tentativo stato < <(gh api "repos/{owner}/{repo}/actions/runs/$c" -q '"\(.run_attempt) \(.status)"')
  if [ "$tentativo" -ge 2 ]; then echo "corsa $c già rilanciata: il rosso va capito (rossi.sh $n), non rilanciato"
  elif [ "$stato" != completed ]; then echo "corsa $c ancora in giro: si rilancia quando finisce"
  else gh run rerun "$c" --failed > /dev/null 2>&1 && echo "corsa $c: rilanciati i job rossi" || echo "corsa $c: rilancio rifiutato"; fi
done
