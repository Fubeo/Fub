#!/bin/bash
# approva.sh <pr | ramo in coda> [--foto] [--app-vera] [riga dell'issue delle aree]: segna
# come letto il commit in testa, dopo leggi.sh (e foto.sh, con --foto, se il
# robot ha committato foto). Il custode unisce la PR da solo quando la CI è
# tutta verde, anche dopo unioni pulite di main; un commit di altro tipo toglie
# il segno e la PR va riletta. Per un ramo in coda il segno passa alla PR
# quando il custode la apre. approva.sh <pr> --via toglie il segno; senza
# argomenti elenca i segni. Con --app-vera (la PR che chiude un'area
# dell'interfaccia) chiede anche la prova nell'app Debian vera (app-vera.sh)
# sul diff di adesso: se manca la fa partire e non approva. La seconda lettura
# di Gemini (rilettura.sh) e il confronto col simulatore di tutte le aree
# comuni (simulatore.sh) si chiedono solo se la macchina li accende
# (FUB_RILETTURA=1, FUB_SIMULATORE=1); FUB_APP_VERA=1 chiede l'app vera a ogni
# PR. Spenti di serie dal 2026-12-15: su più di 200 giri in tre giorni il
# simulatore non ha trovato niente e l'app vera ha segnalato solo foto del giro
# che cambiano da sole, mentre occupavano il cluster; la telemetria
# (telemetria.sh) ne tiene il conto.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
A=$FUB_STATO/approvate; mkdir -p "$A"
if [ $# -eq 0 ]; then
  for f in "$A"/*; do [ -f "$f" ] && echo "#${f##*/} letta a $(head -c 9 "$f")"; done; exit 0
fi
x=$1; shift
cd "$FUB_REPO" || exit 1
if [ "${1:-}" = --via ]; then rm -f "$A/$x"; echo "#$x: segno tolto"; exit 0; fi
foto=0; area=0
while :; do
  case "${1:-}" in --foto) foto=1; shift ;; --app-vera) area=1; shift ;; *) break ;; esac
done
riga=${1:-}
# Prima di dirsi letto, una PR o un ramo in coda (che il custode unisce senza
# ripassare da qui) chiede i controlli accesi, fatti sul diff di adesso: la
# prova nell'app Debian vera (app-vera.sh) con --app-vera o FUB_APP_VERA=1, se
# il ramo tocca il client o l'app; la seconda lettura (rilettura.sh) e il
# confronto col simulatore (simulatore.sh) se la macchina li accende. Quello
# che manca parte da qui. SENZA_RILETTURA=1, SENZA_APP_VERA=1 o
# SENZA_SIMULATORE=1 ne saltano uno (agy fuori uso, cluster spento: si dice
# nel rapporto).
controllo() { # <strumento> <ramo> <come chiamarlo> <in corso> <da fare>
  case $("$FUB_DIR/$1" --stato "$2") in
    fatta*|"non serve") return 0 ;;
    "in corso") echo "$3: $4 è in corso, l'esito arriva nella casella" ;;
    *) "$FUB_DIR/$1" "$2"; echo "$3: approva dopo $5" ;;
  esac
  return 1
}
controlli() { # <ramo> <come chiamarlo>
  local ok=0
  if [ "${FUB_RILETTURA:-0}" != 0 ] && [ "${SENZA_RILETTURA:-}" != 1 ]; then
    controllo rilettura.sh "$1" "$2" "la seconda lettura" "aver verificato i rilievi della seconda lettura" || ok=1
  fi
  if [ -n "${FUB_CLUSTER:-}" ] && { [ $area = 1 ] || [ "${FUB_APP_VERA:-0}" != 0 ]; } && [ "${SENZA_APP_VERA:-}" != 1 ]; then
    controllo app-vera.sh "$1" "$2" "la prova nell'app vera" "aver guardato la prova nell'app vera" || ok=1
  fi
  if [ -n "${FUB_CLUSTER:-}" ] && [ "${FUB_SIMULATORE:-0}" != 0 ] && [ "${SENZA_SIMULATORE:-}" != 1 ]; then
    controllo simulatore.sh "$1" "$2" "il confronto col simulatore" "aver guardato il confronto col simulatore" || ok=1
  fi
  return $ok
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
  controlli "$ramo" "#$x" || exit 1
  printf '%s %s\n%s\n' "$sha" "$foto" "$riga" > "$A/$x"
  evento "letta #$x a ${sha:0:9}"
  echo "#$x letta a ${sha:0:9}: il custode la unisce quando la CI è tutta verde"
else
  c=$FUB_STATO/coda/${x//\//_}.conf
  [ -f "$c" ] || { echo "$x non è né una PR né un ramo in coda (coda.sh)"; exit 1; }
  sha=$(git ls-remote origin "refs/heads/$x" | cut -f1)
  [ -n "$sha" ] || { echo "$x non è su origin"; exit 1; }
  controlli "$x" "$x" || exit 1
  sed -i '/^LETTO=/d; /^RIGA=/d' "$c"
  printf 'LETTO=%q\nRIGA=%q\n' "$sha" "$riga" >> "$c"
  echo "$x letto a ${sha:0:9}: il custode apre la PR quando c'è posto e la unisce quando è verde"
fi
