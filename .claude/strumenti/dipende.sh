#!/bin/bash
# dipende.sh <pr> <da-pr>...: la PR aspetta l'unione di altre (un rosso che
# un'altra PR corregge). Finché quelle sono aperte il custode non avvisa dei
# suoi rossi né dei conflitti; quando sono tutte unite allinea il suo ramo con
# main (allinea.sh) e la CI riparte da sola. In una catena (la PR porta il
# ramo di quella che aspetta) il custode le porta i commit di quella sotto
# solo quando è tutta verde, e lega da solo le catene non segnate.
# dipende.sh <pr> --via toglie i legami, e il custode non li rimette; senza
# argomenti elenca i legami.
# dipende.sh <pr> --manutentore "<cosa>": la PR è ferma su una scelta che
# tocca al manutentore (licenze, dipendenze, un tetto da alzare);
# dipende.sh <pr> --deciso quando ha scelto. È un segno per pr.sh e due righe
# in eventi.log: la telemetria ne ricava il tempo fermo su una sua scelta.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
D=$FUB_STATO/dipende; M=$FUB_STATO/manutentore; mkdir -p "$D" "$M"
uso() { echo 'uso: dipende.sh <pr> <da-pr>... | <pr> --via | <pr> --manutentore "<cosa>" | <pr> --deciso'; exit 2; }
if [ $# -eq 0 ]; then
  for f in "$D"/*; do [ -f "$f" ] && echo "#${f##*/} aspetta: $(sed 's/^/#/' "$f" | tr '\n' ' ')"; done
  for f in "$M"/*; do [ -f "$f" ] && echo "#${f##*/} aspetta il manutentore: $(head -n 1 "$f")"; done
  exit 0
fi
n=$1; shift
[[ $n =~ ^[0-9]+$ ]] && [ $# -gt 0 ] || uso
case $1 in
  --via)
    mkdir -p "$FUB_STATO/slegate"
    [ -f "$D/$n" ] && cat "$D/$n" >> "$FUB_STATO/slegate/$n"
    rm -f "$D/$n"; evento "dipende #$n --via"; echo "#$n: legame tolto"; exit 0 ;;
  --manutentore)
    cosa=$(tr '\n' ' ' <<<"${2:-}" | sed 's/ *$//'); [ -n "$cosa" ] || uso
    [ -f "$M/$n" ] || evento "chiesto al manutentore #$n: $cosa"
    printf '%s\n' "$cosa" > "$M/$n"; echo "#$n aspetta il manutentore: $cosa"; exit 0 ;;
  --deciso)
    [ -f "$M/$n" ] || { echo "#$n non aspettava il manutentore"; exit 1; }
    rm -f "$M/$n"; evento "deciso dal manutentore #$n"; echo "#$n: il manutentore ha scelto"; exit 0 ;;
esac
for d in "$@"; do [[ $d =~ ^[0-9]+$ ]] || { echo "non è un numero di PR: $d"; exit 2; }; done
printf '%s\n' "$@" | sort -un > "$D/$n"
a=$(sed 's/^/#/' "$D/$n" | tr '\n' ' ' | sed 's/ *$//')
evento "dipende #$n aspetta $a"
echo "#$n aspetta $a"
