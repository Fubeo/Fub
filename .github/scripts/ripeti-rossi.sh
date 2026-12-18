#!/usr/bin/env bash
# ripeti-rossi.sh <lista> <cartella> [giri]: rifà più volte i rossi a caso
# della CI e dice quante volte ricadono. Una prova per riga della lista, nel
# formato del lettore dei registri (`telemetria.py prove-rosse`):
#
#   foto <scena>-<luce>.png     la scena del banco visivo in quella luce
#   a11y <scena>                la scena del banco di accessibilità
#   movimento <scena>           la scena del banco del movimento
#   vitest <file> [<test>]      il file di test intero
#   banco large <elementi> ...  il banco dei disegni grandi, come lo fa la CI
#
# Gira da `apps/client` con le dipendenze e il browser già installati. Un giro
# è rosso quando il lettore trova nel suo registro la stessa prova: stesso
# nome, stesso giudizio; un giro caduto per altro conta a parte.
#
# Lo usano la notte del cluster (`.claude/strumenti/notte.sh`, con
# `PREFISSO="taskset -c 0-3"` e un carico sugli stessi core) e il workflow
# `rossi-a-caso.yml` sul runner di GitHub, dove i rossi nascono.
#
# Ambiente: LETTORE (il percorso di telemetria.py, d'obbligo), PREFISSO (un
# comando davanti a ogni giro), FINE (secondi epoch oltre cui non si comincia
# un giro nuovo). Scrive in <cartella>/instabili.tsv una riga per prova:
# prova, giri fatti, rossi, altri rossi, secondi, esito; e i registri dei giri
# rossi (dei verdi solo il primo) in <cartella>/instabili/.
set -u
lista=${1:?lista} out=${2:?cartella} giri_chiesti=${3:-20}
: "${LETTORE:?il percorso di telemetria.py}"
read -r -a prefisso <<< "${PREFISSO:-}"
fine=${FINE:-0}
mkdir -p "$out/instabili"
: > "$out/instabili.tsv"
n=0
while IFS= read -r prova <&3; do
  [ -n "$prova" ] || continue
  n=$((n + 1))
  read -r tipo resto <<< "$prova"
  giri=$giri_chiesti limite=900 cmd=()
  case $tipo in
    # foto <scena>-<luce>.png: la scena in quella luce sola.
    foto) f=${resto%.png}; cmd=(node bench/photos.mjs "--only=${f%-*}" "--light=${f##*-}") ;;
    a11y) cmd=(node bench/a11y.mjs "--scene=$resto") ;;
    movimento) cmd=(node bench/motion.mjs "--only=$resto") ;;
    # vitest <file> [<test>]: il file intero, il giudizio guarda il test.
    vitest) cmd=(npx vitest run "${resto%% *}") ;;
    # banco large <elementi> <passo>: il banco intero, come lo fa la CI
    # (`npm run bench:large`). Le soglie valgono solo per la corsa coi tre
    # disegni: con `--elements` il banco misura e non giudica, e il giro non
    # poteva mai ricadere. Niente `--cpu`: sul runner la lentezza è già la
    # sua, e la notte del cluster la fa col PREFISSO e il carico sui core;
    # rallentata tre volte la pagina passa le soglie in ogni giro. Il lettore
    # riconosce il rosso dalla riga del disegno e del passo; un giro dura
    # minuti, ne bastano 5.
    banco) read -r b _ <<< "$resto"
           [ "$b" = large ] && { cmd=(node bench/large.mjs); giri=$(( giri_chiesti < 5 ? giri_chiesti : 5 )) limite=1500; } ;;
  esac
  if [ ${#cmd[@]} -eq 0 ]; then
    printf '%s\t0\t0\t0\t0\tnon si sa rifare\n' "$prova" >> "$out/instabili.tsv"; continue
  fi
  rossi=0 altri=0 fatti=0 t0=$(date +%s)
  for g in $(seq 1 "$giri"); do
    [ "$fine" = 0 ] || [ "$(date +%s)" -lt "$fine" ] || break
    r=$out/instabili/$n-$g.log
    "${prefisso[@]}" timeout "$limite" "${cmd[@]}" > "$r" 2>&1; rc=$?
    fatti=$g
    if python3 -I "$LETTORE" prove-rosse < "$r" | grep -qxF -- "$prova"; then rossi=$((rossi + 1))
    else
      [ "$rc" = 0 ] || altri=$((altri + 1))
      [ "$g" = 1 ] || rm -f "$r"  # dei giri verdi resta il primo
    fi
  done
  if [ "$fatti" = 0 ]; then esito="non rifatto: tempo finito"
  elif [ "$rossi" = "$fatti" ]; then esito="sempre rosso"
  elif [ "$rossi" -gt 0 ]; then esito=riprodotto
  else esito="non riprodotto"; fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$prova" "$fatti" "$rossi" "$altri" "$(( $(date +%s) - t0 ))" "$esito" >> "$out/instabili.tsv"
done 3< "$lista"
