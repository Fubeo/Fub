#!/bin/bash
# approva.sh <pr | ramo in coda> [--foto] [riga dell'issue delle aree]: segna
# come letto il commit in testa, dopo leggi.sh (e foto.sh, con --foto, se il
# robot ha committato foto). Il custode unisce la PR da solo quando la CI è
# tutta verde, anche dopo unioni pulite di main; un commit di altro tipo toglie
# il segno e la PR va riletta. Per un ramo in coda il segno passa alla PR
# quando il custode la apre. approva.sh <pr> --via toglie il segno; senza
# argomenti elenca i segni. Chiede anche la seconda lettura di Gemini del
# diff di adesso (rilettura.sh): se manca la fa partire e non approva.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
A=$FUB_STATO/approvate; mkdir -p "$A"
if [ $# -eq 0 ]; then
  for f in "$A"/*; do [ -f "$f" ] && echo "#${f##*/} letta a $(head -c 9 "$f")"; done; exit 0
fi
x=$1; shift
cd "$FUB_REPO" || exit 1
if [ "${1:-}" = --via ]; then rm -f "$A/$x"; echo "#$x: segno tolto"; exit 0; fi
foto=0; [ "${1:-}" = --foto ] && { foto=1; shift; }
riga=${1:-}
# La seconda lettura di Gemini (rilettura.sh) del diff di adesso, coi suoi
# rilievi verificati nel codice: la chiedono sia una PR sia un ramo in coda,
# che il custode unisce senza ripassare da qui. Se manca la fa partire.
# SENZA_RILETTURA=1 la salta (agy fuori uso: si dice nel rapporto).
riletto() { # <ramo> <come chiamarlo>
  { [ "${FUB_RILETTURA:-1}" = 0 ] || [ "${SENZA_RILETTURA:-}" = 1 ]; } && return 0
  case $("$FUB_DIR/rilettura.sh" --stato "$1") in
    fatta*) return 0 ;;
    "in corso") echo "$2: la seconda lettura è in corso, l'esito arriva nella casella" ;;
    *) "$FUB_DIR/rilettura.sh" "$1"; echo "$2: approva dopo aver verificato i rilievi della seconda lettura" ;;
  esac
  return 1
}
if [[ $x =~ ^[0-9]+$ ]]; then
  read -r stato ramo < <(gh pr view "$x" --json state,headRefName -q '"\(.state) \(.headRefName)"')
  [ "$stato" = OPEN ] || { echo "#$x non è aperta ($stato)"; exit 1; }
  # Il commit dal git, non da GitHub, che dopo una spinta tarda a vederlo.
  git fetch -q origin main "+refs/heads/$ramo:refs/remotes/origin/$ramo" || exit 1
  sha=$(git rev-parse "origin/$ramo")
  nf=$(git log --format=%s "$sha" ^origin/main | grep -c "$FOTO_ROBOT")
  if [ "$nf" -gt 0 ] && [ $foto = 0 ]; then
    echo "#$x ha $nf commit di foto del robot: guardale (foto.sh $x), poi approva.sh $x --foto"; exit 1
  fi
  riletto "$ramo" "#$x" || exit 1
  printf '%s %s\n%s\n' "$sha" "$foto" "$riga" > "$A/$x"
  echo "#$x letta a ${sha:0:9}: il custode la unisce quando la CI è tutta verde"
else
  c=$FUB_STATO/coda/${x//\//_}.conf
  [ -f "$c" ] || { echo "$x non è né una PR né un ramo in coda (coda.sh)"; exit 1; }
  sha=$(git ls-remote origin "refs/heads/$x" | cut -f1)
  [ -n "$sha" ] || { echo "$x non è su origin"; exit 1; }
  riletto "$x" "$x" || exit 1
  sed -i '/^LETTO=/d; /^RIGA=/d' "$c"
  printf 'LETTO=%q\nRIGA=%q\n' "$sha" "$riga" >> "$c"
  echo "$x letto a ${sha:0:9}: il custode apre la PR quando c'è posto e la unisce quando è verde"
fi
