#!/bin/bash
# approva.sh <pr | ramo in coda> [--foto] [riga dell'issue delle aree]: segna
# come letto il commit in testa, dopo leggi.sh (e foto.sh, con --foto, se il
# robot ha committato foto). Il custode unisce la PR da solo quando la CI è
# tutta verde, anche dopo unioni pulite di main; un commit di altro tipo toglie
# il segno e la PR va riletta. Per un ramo in coda il segno passa alla PR
# quando il custode la apre. approva.sh <pr> --via toglie il segno; senza
# argomenti elenca i segni. Chiede anche la seconda lettura di Gemini del
# diff di adesso (rilettura.sh) e, se il ramo tocca il client o l'app, la
# prova nell'app Debian vera (app-vera.sh) e il confronto col simulatore
# (simulatore.sh): se manca la fa partire e non approva.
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
  # La seconda lettura di Gemini (rilettura.sh): fatta sul diff di adesso,
  # e i suoi rilievi verificati nel codice. SENZA_RILETTURA=1 la salta (agy
  # fuori uso: si dice nel rapporto).
  if [ "${FUB_RILETTURA:-1}" != 0 ] && [ "${SENZA_RILETTURA:-}" != 1 ]; then
    r=$("$FUB_DIR/rilettura.sh" --stato "$ramo")
    case $r in
      fatta*) ;;
      "in corso") echo "#$x: la seconda lettura è in corso, l'esito arriva nella casella"; exit 1 ;;
      *) "$FUB_DIR/rilettura.sh" "$ramo"; echo "#$x: approva dopo aver verificato i rilievi della seconda lettura"; exit 1 ;;
    esac
  fi
  # La prova nell'app Debian vera (app-vera.sh), per i rami che toccano il
  # client o l'app: fatta sul diff di adesso, e i suoi cambi guardati.
  # SENZA_APP_VERA=1 la salta (cluster spento: si dice nel rapporto).
  if [ "${FUB_APP_VERA:-1}" != 0 ] && [ "${SENZA_APP_VERA:-}" != 1 ] && [ -n "${FUB_CLUSTER:-}" ]; then
    r=$("$FUB_DIR/app-vera.sh" --stato "$ramo")
    case $r in
      fatta*|"non serve") ;;
      "in corso") echo "#$x: la prova nell'app vera è in corso, l'esito arriva nella casella"; exit 1 ;;
      *) "$FUB_DIR/app-vera.sh" "$ramo"; echo "#$x: approva dopo aver guardato la prova nell'app vera"; exit 1 ;;
    esac
  fi
  # Il confronto col simulatore (simulatore.sh), se configurato e se il ramo
  # tocca il client. SENZA_SIMULATORE=1 lo salta (detto nel rapporto).
  if [ "${FUB_SIMULATORE:-1}" != 0 ] && [ "${SENZA_SIMULATORE:-}" != 1 ] && [ -n "${FUB_CLUSTER:-}" ]; then
    r=$("$FUB_DIR/simulatore.sh" --stato "$ramo")
    case $r in
      fatta*|"non serve") ;;
      "in corso") echo "#$x: il confronto col simulatore è in corso, l'esito arriva nella casella"; exit 1 ;;
      *) "$FUB_DIR/simulatore.sh" "$ramo"; echo "#$x: approva dopo aver guardato il confronto col simulatore"; exit 1 ;;
    esac
  fi
  printf '%s %s\n%s\n' "$sha" "$foto" "$riga" > "$A/$x"
  echo "#$x letta a ${sha:0:9}: il custode la unisce quando la CI è tutta verde"
else
  c=$FUB_STATO/coda/${x//\//_}.conf
  [ -f "$c" ] || { echo "$x non è né una PR né un ramo in coda (coda.sh)"; exit 1; }
  sha=$(git ls-remote origin "refs/heads/$x" | cut -f1)
  [ -n "$sha" ] || { echo "$x non è su origin"; exit 1; }
  sed -i '/^LETTO=/d; /^RIGA=/d' "$c"
  printf 'LETTO=%q\nRIGA=%q\n' "$sha" "$riga" >> "$c"
  echo "$x letto a ${sha:0:9}: il custode apre la PR quando c'è posto e la unisce quando è verde"
fi
