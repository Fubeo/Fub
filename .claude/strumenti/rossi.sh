#!/bin/bash
# rossi.sh <pr | main> [righe]: per ogni job rosso (della PR, o con `main`
# dell'ultima corsa della CI su main, anche annullata o scaduta a metà), prima le annotazioni di GitHub
# (file:riga e messaggio, le più corte), poi le righe d'errore del suo log,
# senza doppioni, al più [righe] (12), e se è un test instabile noto
# (instabili.txt) la sua issue. Va anche a corsa ancora in giro: legge il log
# del singolo job, non quello della corsa.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; max=${2:-12}
[ -n "$n" ] || { echo "uso: rossi.sh <pr | main> [righe]"; exit 2; }
cd "$FUB_REPO" || exit 1
if [ "$n" = main ]; then
  c=$(corsa_main) || { echo "main: la CI non si legge adesso (GitHub non risponde?), riprova"; exit 1; }
  # Una in giro ancora senza rossi non nasconde quelli dell'ultima finita.
  read -r c0 e _ <<<"$c"
  [ "$e" = - ] && [ -z "$(job_caduti "$c0")" ] && f=$(corsa_main finita) && [ -n "$f" ] && c=$f
  [ -n "$c" ] || { echo "main: nessuna corsa da leggere"; exit 0; }
  read -r _ e h _ <<<"$c"
  echo "main: corsa ${c%% *} ${h:0:9} $([ "$e" = - ] && echo "in giro" || echo "$e")" >&2
  j=$(job_caduti "${c%% *}") || { echo "main: i job della corsa ${c%% *} non si leggono adesso, riprova" >&2; exit 1; }
  [ -z "$j" ] || awk -F'\t' '{print $2 ($3 == "failure" ? "" : ": annullato o scaduto dopo " $4 " min") "\t/job/" $1}' <<<"$j"
else
  gh pr checks "$n" 2>/dev/null | awk -F'\t' '$2 == "fail" || $2 == "cancel" {print $1 ($2 == "cancel" ? ": annullato o scaduto" : "") "\t" $4}'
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
