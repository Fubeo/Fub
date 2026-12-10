#!/bin/bash
# aspetta.sh <pr>...: da lanciare in background, così l'avviso di fine arriva
# da solo. Finisce quando la CI di una delle PR, vista in corso almeno una
# volta, non ha più controlli in corso; poi stampa pr.sh. Una sola chiamata a
# GitHub ogni 3 minuti; si arrende dopo FUB_ASPETTA_MAX secondi (4 ore).
. "$(dirname "$(readlink -f "$0")")/comune.sh"
[ $# -gt 0 ] || { echo "uso: aspetta.sh <pr>..."; exit 2; }
cd "$FUB_REPO" || exit 1
fine=$(( $(date +%s) + ${FUB_ASPETTA_MAX:-14400} )); visti=" "; giro=0
while [ "$(date +%s)" -lt "$fine" ]; do
  stati=$(gh pr list --limit 50 --json number,statusCheckRollup | jq -r '.[] |
    "\(.number) \([.statusCheckRollup[]? | select((.status // "COMPLETED") != "COMPLETED" or .state == "PENDING")] | length) \(.statusCheckRollup | length)"')
  for n in "$@"; do
    read -r _ att tot < <(grep "^$n " <<<"$stati")
    [ -z "$tot" ] && { echo "#$n non è più aperta"; exec "$FUB_DIR/pr.sh"; }
    if [ "${att:-0}" -gt 0 ]; then visti="$visti$n "
    elif [ "$tot" -gt 0 ] && [[ $visti == *" $n "* ]]; then echo "finita la CI di #$n"; exec "$FUB_DIR/pr.sh"; fi
  done
  giro=$((giro + 1))
  [ "$giro" = 1 ] && [ "$visti" = " " ] && { echo "nessuna CI in corso su queste PR"; exec "$FUB_DIR/pr.sh"; }
  sleep 180
done
echo "ancora in corso dopo $(( ${FUB_ASPETTA_MAX:-14400} / 60 )) minuti"; exec "$FUB_DIR/pr.sh"
