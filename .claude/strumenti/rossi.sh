#!/bin/bash
# rossi.sh <pr | main> [righe]: per ogni job rosso (della PR, o con `main`
# dell'ultima corsa della CI su main), prima le annotazioni di GitHub
# (file:riga e messaggio, le più corte), poi le righe d'errore del suo log,
# senza doppioni, al più [righe] (12), e se è un test instabile noto
# (instabili.txt) la sua issue. Va anche a corsa ancora in giro: legge il log
# del singolo job, non quello della corsa.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; max=${2:-12}
[ -n "$n" ] || { echo "uso: rossi.sh <pr | main> [righe]"; exit 2; }
cd "$FUB_REPO" || exit 1
if [ "$n" = main ]; then
  c=$(corsa_main)
  [ -n "$c" ] || { echo "main: nessuna corsa da leggere"; exit 0; }
  read -r _ e h _ <<<"$c"
  echo "main: corsa ${c%% *} ${h:0:9} $([ "$e" = - ] && echo "in giro" || echo "$e")" >&2
  gh api "repos/{owner}/{repo}/actions/runs/${c%% *}/jobs?per_page=100" -q '.jobs[] | select(.conclusion == "failure") | "\(.name)\t/job/\(.id)"'
else
  gh pr checks "$n" 2>/dev/null | awk -F'\t' '$2 == "fail" {print $1 "\t" $4}'
fi |
while IFS=$'\t' read -r nome url; do
  echo "== $nome"
  case $url in
    */job/*) job=${url##*/job/}; job=${job%%[!0-9]*} ;;
    *) echo "   (non è un job di Actions: $url)"; continue ;;
  esac
  e=$(errori_job "$job" "$max"); echo "$e"
  i=$(instabile "$e") && echo "   (instabile noto, issue #$i)"
done
