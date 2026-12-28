#!/bin/bash
# coda.sh <ramo> "<titolo>" <corpo.md> [--anche-in-pausa]: mette in coda la PR
# di un ramo già spinto, da aprire appena le PR aperte scendono sotto
# FUB_MAX_PR. La apre il custode, in ordine d'arrivo; durante una pausa solo
# con --anche-in-pausa. Dal corpo toglie le righe di firma. Per farla unire
# da solo quando è verde: approva.sh <ramo>. coda.sh <ramo> --via la toglie;
# coda.sh <ramo> --primo la passa davanti (una correzione che sblocca altre PR);
# senza argomenti elenca la coda.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
C=$FUB_STATO/coda; mkdir -p "$C"
if [ $# -eq 0 ]; then
  for f in $(ls -tr "$C"/*.conf 2>/dev/null); do
    ( . "$f"; echo "$RAMO · $TITOLO$( [ "${PAUSA:-0}" = 1 ] && echo " · anche in pausa")$( [ -n "${LETTO:-}" ] && echo " · letto")" )
  done; exit 0
fi
ramo=$1; k=$C/${ramo//\//_}
if [ "${2:-}" = --via ]; then rm -f "$k.conf" "$k.md"; echo "$ramo tolto dalla coda"; exit 0; fi
if [ "${2:-}" = --primo ]; then
  [ -f "$k.conf" ] || { echo "$ramo non è in coda"; exit 1; }
  t=$(stat -c %Y "$(ls -tr "$C"/*.conf | head -1)"); touch -d "@$((t - 60))" "$k.conf" "$k.md"
  echo "$ramo primo in coda"; exit 0
fi
titolo=${2:-}; corpo=${3:-}; pausa=0; [ "${4:-}" = --anche-in-pausa ] && pausa=1
[ -n "$titolo" ] && [ -f "$corpo" ] || { echo "uso: coda.sh <ramo> \"<titolo>\" <corpo.md> [--anche-in-pausa]"; exit 2; }
git -C "$FUB_REPO" ls-remote --exit-code origin "refs/heads/$ramo" > /dev/null || { echo "$ramo non è su origin: prima invia.sh"; exit 1; }
# Prima in un file a parte: il corpo passato può essere quello già in coda.
grep -viE 'generated with|co-authored|claude-session|claude\.ai/code' "$corpo" > "$k.md.nuovo"
[ -s "$k.md.nuovo" ] || { rm -f "$k.md.nuovo"; echo "$corpo è vuoto: $ramo non cambia"; exit 1; }
mv "$k.md.nuovo" "$k.md"
printf 'RAMO=%q\nTITOLO=%q\nPAUSA=%q\n' "$ramo" "$titolo" "$pausa" > "$k.conf"
evento "in coda $ramo"
echo "in coda: $ramo (posto $(ls "$C"/*.conf | wc -l)); la PR la apre il custode"
