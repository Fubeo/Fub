#!/bin/bash
# rilancia.sh <pr | main> [--dopo]: rilancia una volta sola i job rossi di una
# corsa finita: quelli della PR, o con `main` dell'ultima corsa della CI su
# main. Rosso vale anche un job annullato o scaduto (`cancelled`, `timed_out`):
# GitHub segna `cancelled` anche quello che supera il suo `timeout-minutes`.
# Per un test che cade a caso, noto e con la sua issue: una corsa già
# rilanciata non si rilancia ancora (il rosso va capito con rossi.sh).
# Con --dopo una corsa ancora in giro si aspetta (gh run watch, un controllo
# al minuto) e si rilancia quando finisce, se ha ancora job rossi: va lanciato
# in background, e l'avviso di fine dice com'è andata.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=${1:-}; [ -n "$n" ] || { echo "uso: rilancia.sh <pr | main> [--dopo]"; exit 2; }
dopo=0; [ "${2:-}" = --dopo ] && dopo=1
cd "$FUB_REPO" || exit 1
rossi_di() { gh api "repos/{owner}/{repo}/actions/runs/$1/jobs?per_page=100" -q '[.jobs[] | select(.conclusion | IN("failure", "cancelled", "timed_out"))] | length'; }
if [ "$n" = main ]; then
  # `corsa_main` salta le corse annullate, di solito sostituite in coda senza
  # un solo job. Se la più recente fra le annullate dopo di lei ha job partiti,
  # è una corsa vera fermata a metà, e si rilancia quella.
  corse=$(corsa_main); corse=${corse%% *}
  for c in $(gh run list --workflow ci.yml --branch main --limit 30 --json databaseId,conclusion \
      -q '.[] | select(.conclusion == "cancelled") | .databaseId' 2>/dev/null); do
    [ "$c" -gt "${corse:-0}" ] || break
    if [ "$(rossi_di "$c")" -gt 0 ] 2>/dev/null; then corse=$c; break; fi
  done
else
  # Le corse con un job rosso o ancora in giro: una in giro può finire rossa.
  corse=$(gh pr checks "$n" 2>/dev/null | awk -F'\t' '$2 == "fail" || $2 == "cancel" || $2 == "pending" {print $4}' | sed -n 's#.*/runs/\([0-9]*\)/job.*#\1#p' | sort -u)
fi
[ -n "$corse" ] || { echo "$n: nessun job rosso"; exit 0; }
for c in $corse; do
  read -r tentativo stato < <(gh api "repos/{owner}/{repo}/actions/runs/$c" -q '"\(.run_attempt) \(.status)"')
  if [ "$stato" != completed ] && [ $dopo = 1 ]; then
    gh run watch "$c" -i 60 > /dev/null 2>&1
    read -r tentativo stato < <(gh api "repos/{owner}/{repo}/actions/runs/$c" -q '"\(.run_attempt) \(.status)"')
  fi
  rossi=$(rossi_di "$c")
  if [ "$stato" != completed ] && [ "${rossi:-0}" = 0 ]; then echo "corsa $c in giro, nessun job rosso finora"
  elif [ "$stato" != completed ]; then echo "corsa $c in giro con $rossi job rossi: rilancia.sh $n --dopo, in background"
  elif [ "${rossi:-0}" = 0 ]; then echo "corsa $c: nessun job rosso"
  elif [ "$n" = main ] && corsa_main_dopo; then echo "corsa $c: non rilanciata, su main una corsa più nuova gira o aspetta e rifà gli stessi job"
  elif [ "$tentativo" -ge 2 ]; then echo "corsa $c già rilanciata: il rosso va capito (rossi.sh $n), non rilanciato"
  else gh run rerun "$c" --failed > /dev/null 2>&1 && echo "corsa $c: rilanciati $rossi job rossi" || echo "corsa $c: rilancio rifiutato"; fi
done
