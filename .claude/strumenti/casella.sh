#!/bin/bash
# casella.sh [--conta]: la casella degli avvisi che il custode non manda col
# risveglio (rossi veri, prove sul cluster rosse, conflitti, PR da leggere,
# foto del robot). Li stampa e li sposta in casella.letta, così il prossimo
# giro mostra solo i nuovi. --conta: solo quanti sono, senza toccarli.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
c="$FUB_STATO/casella"
if [ "${1:-}" = --conta ]; then
  [ -s "$c" ] && grep -cx -- '--' "$c" || echo 0
  exit 0
fi
[ -s "$c" ] || { echo "casella vuota"; exit 0; }
# Spostata prima di leggerla: un avviso che il custode scrive intanto finisce
# nella casella nuova, non si perde.
t="$c.$$"; mv "$c" "$t"
command cat "$t"
command cat "$t" >> "$c.letta"; rm -f "$t"
