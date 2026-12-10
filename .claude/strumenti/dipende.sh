#!/bin/bash
# dipende.sh <pr> <da-pr>...: la PR aspetta l'unione di altre (un rosso che
# un'altra PR corregge). Finché quelle sono aperte il custode non avvisa dei
# suoi rossi né dei conflitti; quando sono tutte unite allinea il suo ramo con
# main (allinea.sh) e la CI riparte da sola. dipende.sh <pr> --via toglie il
# legame; senza argomenti elenca i legami.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
D=$FUB_STATO/dipende; mkdir -p "$D"
if [ $# -eq 0 ]; then
  for f in "$D"/*; do [ -f "$f" ] && echo "#${f##*/} aspetta: $(sed 's/^/#/' "$f" | tr '\n' ' ')"; done; exit 0
fi
n=$1; shift
[[ $n =~ ^[0-9]+$ ]] && [ $# -gt 0 ] || { echo "uso: dipende.sh <pr> <da-pr>... | <pr> --via"; exit 2; }
if [ "$1" = --via ]; then rm -f "$D/$n"; echo "#$n: legame tolto"; exit 0; fi
for d in "$@"; do [[ $d =~ ^[0-9]+$ ]] || { echo "non è un numero di PR: $d"; exit 2; }; done
printf '%s\n' "$@" | sort -un > "$D/$n"
echo "#$n aspetta $(sed 's/^/#/' "$D/$n" | tr '\n' ' ')"
