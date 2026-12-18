#!/bin/bash
# cl.sh [--leggero|--lungo] [--max <minuti>] <nome> <script> [righe]: fa
# girare lo script sul cluster con `bash -l`, in una di tre corsie, ognuna un
# lavoro alla volta (flock):
# - pesante (di serie): build dell'app, cargo, Playwright larghi, la prova
#   nell'app vera, il confronto col simulatore, il .deb. Lavora in
#   FUB_CLUSTER_CLONE; lo stesso lucchetto lo prende aggiorna-pc.sh.
# - leggera (--leggero): tsc, pochi file di Vitest, una mappa di conformità.
#   Lavora in FUB_CLUSTER_CLONE_LEGGERO, coi suoi node_modules (copia a link
#   fisici di quelli condivisi, rifatta quando cambiano), la sua TMPDIR e la
#   porta del banco 1451. Mai cargo (il target è della corsia pesante): lo
#   script che lo chiama, o che nomina il clone pesante, è rifiutato. Aspetta
#   le misure dei tempi (scenari e giro dell'app vera, lucchetto «misura»),
#   così un Vitest non le sporca; uno script che prende da sé quel lucchetto
#   si bloccherebbe su sé stesso, ed è rifiutato: va nella pesante.
# - lunga (--lungo): i lavori lunghi per natura (una bisezione, una sonda di
#   ore), accanto alle altre due invece che davanti. Lavora in
#   FUB_CLUSTER_CLONE_LUNGO, coi suoi node_modules come la leggera, il suo
#   target di cargo (FUB_CLUSTER_TARGET_LUNGO, così non riscrive i binari di
#   un lavoro della pesante), la sua TMPDIR e la porta 1461, a priorità bassa
#   (nice, ionice) perché pesi poco sulle misure dei tempi. Lo script che
#   nomina gli altri cloni o il target della pesante è rifiutato.
# Ogni lavoro ha un tempo massimo, contato da quando prende la sua corsia:
# 20 minuti nella leggera, 60 nella pesante, 240 nella lunga, o --max. Oltre,
# il lavoro si ferma con tutti i suoi processi (rc 124): un lavoro appeso non
# tiene ferma la corsia per ore (il 2026-12-16 una sonda di 142 min nella
# leggera ha tenuto ferma anche la pesante, che aspettava le misure).
# Lo script trova la sua cartella in $FUB_CLONE, la corsia in $FUB_CORSIA e,
# nella pesante e nella lunga, il target di cargo in $FUB_TARGET. Log completo
# in $FUB_LOG/cl-<nome>.log; stampa le ultime [righe] (12), l'esito, il tempo
# in fila e quello di lavoro; ogni lavoro lascia una riga di telemetria
# (telemetria.sh).
. "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
uso() { echo "uso: cl.sh [--leggero|--lungo] [--max <minuti>] <nome> <script> [righe]"; exit 2; }
corsia=pesante; max=
while :; do
  case "${1:-}" in
    --leggero) corsia=leggera; shift ;;
    --lungo) corsia=lunga; shift ;;
    --max) [[ "${2:-}" =~ ^[1-9][0-9]*$ ]] || uso; max=$2; shift 2 ;;
    *) break ;;
  esac
done
[ -n "${1:-}" ] && [ -f "${2:-}" ] || uso
if [ $corsia = leggera ] && [ -z "${FUB_CLUSTER_CLONE_LEGGERO:-}" ]; then
  echo "nessuna corsia leggera in $FUB_CONF (FUB_CLUSTER_CLONE_LEGGERO): il lavoro va nella pesante"; corsia=pesante
fi
if [ $corsia = lunga ] && [ -z "${FUB_CLUSTER_CLONE_LUNGO:-}" ]; then
  echo "nessuna corsia lunga in $FUB_CONF (FUB_CLUSTER_CLONE_LUNGO): il lavoro va nella pesante, col tempo della lunga"
  corsia=pesante; max=${max:-240}
fi
case $corsia in
  leggera) max=${max:-20} ;;
  pesante) max=${max:-60} ;;
  lunga) max=${max:-240} ;;
esac
if [ $corsia = leggera ]; then
  if grep -qE '(^|[;&|( ])cargo |Fub-release' "$2"; then
    echo "corsia leggera: lo script chiama cargo o il clone pesante; usa \$FUB_CLONE, o la corsia pesante"; exit 2
  fi
  # La corsia tiene il lucchetto «misura» in lettura per tutto il lavoro: uno
  # script che lo chiede da sé in scrittura (l'app vera, una misura dei tempi)
  # aspetta sé stesso per sempre, e con lui tutte e due le corsie (2026-12-16:
  # 2 ore 20 di cluster fermo).
  if grep -q 'misura\.lock' "$2"; then
    echo "corsia leggera: lo script prende il lucchetto delle misure, che la corsia tiene già; usa la corsia pesante"; exit 2
  fi
  lucchetto="/tmp/fub-strumenti-leggero.lock flock -s /tmp/fub-strumenti-misura.lock"; clone=$FUB_CLUSTER_CLONE_LEGGERO
elif [ $corsia = lunga ]; then
  # Un lavoro della lunga gira accanto a quelli delle altre: nei loro cloni
  # cambierebbe il ramo sotto i loro piedi, e nel target della pesante
  # riscriverebbe i binari che un .deb o l'app vera stanno usando.
  if grep -qE 'Fub-release|Fub-leggero|fub-cluster/target([^-[:alnum:]]|$)' "$2"; then
    echo "corsia lunga: lo script nomina un altro clone o il target della pesante; usa \$FUB_CLONE e \$FUB_TARGET"; exit 2
  fi
  lucchetto="/tmp/fub-strumenti-lungo.lock nice -n 10 ionice -c 2 -n 7"; clone=$FUB_CLUSTER_CLONE_LUNGO
else
  lucchetto=/tmp/fub-strumenti-cluster.lock; clone=$FUB_CLUSTER_CLONE
fi
log=$FUB_LOG/cl-$1.log; t0=$(date +%s)
{
  # Il segno del lucchetto preso: separa l'attesa in fila dal lavoro.
  echo 'echo "@@fub-preso $(date +%s)"'
  printf 'export FUB_CLONE=%s FUB_CORSIA=%s\n' "$clone" "$corsia"
  if [ $corsia != pesante ]; then
    printf 'NM_CONDIVISI=%s\n' "${FUB_CLUSTER_NODE_MODULES:-~/fub-cluster/Fub/apps/client/node_modules}"
    if [ $corsia = leggera ]; then
      echo 'export TMPDIR=/tmp/fub-leggero FUB_BENCH_PORT=1451'
    else
      echo 'export TMPDIR=/tmp/fub-lungo FUB_BENCH_PORT=1461'
    fi
    command cat <<'CLONE'
mkdir -p "$TMPDIR"
# Un Vite lasciato vivo da un lavoro di prima tiene la porta del banco e fa
# cadere tutti i lavori dopo. Il lucchetto della corsia è preso: nessun lavoro
# di questa corsia la usa adesso, quindi chi la tiene è un avanzo e si chiude
# (prima con garbo, poi per forza).
avanzi=$(ss -Hltnp "sport = :$FUB_BENCH_PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u)
for pid in $avanzi; do
  echo "corsia $FUB_CORSIA: chiuso un avanzo sulla porta $FUB_BENCH_PORT ($(ps -o comm= -p "$pid" 2>/dev/null), pid $pid)"
  kill "$pid" 2>/dev/null
done
if [ -n "$avanzi" ]; then
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    ss -Hltn "sport = :$FUB_BENCH_PORT" 2>/dev/null | grep -q . || break; sleep 0.3
  done
  for pid in $avanzi; do kill -9 "$pid" 2>/dev/null; done
fi
[ -d "$FUB_CLONE/.git" ] || { echo "manca il clone della corsia $FUB_CORSIA, $FUB_CLONE (README degli strumenti, «The cluster lanes»)"; exit 2; }
nm=$FUB_CLONE/apps/client/node_modules
if [ -L "$nm" ] || ! cmp -s "$NM_CONDIVISI/.package-lock.json" "$nm/.package-lock.json"; then
  rm -rf "$nm.nuovo" && cp -al "$NM_CONDIVISI" "$nm.nuovo" && rm -rf "$nm.nuovo/.vite" "$nm.nuovo/.cache" &&
    rm -rf "$nm" && mv "$nm.nuovo" "$nm" && echo "corsia $FUB_CORSIA: node_modules rifatti dai condivisi"
fi
CLONE
  fi
  if [ $corsia != leggera ]; then
    if [ $corsia = lunga ]; then
      target=${FUB_CLUSTER_TARGET_LUNGO:-\$HOME/fub-cluster/target-lungo}
    else
      target=${FUB_CLUSTER_TARGET:-\$HOME/fub-cluster/target}
    fi
    # Il target della corsia vale anche dopo l'ambiente del cluster che lo
    # script scrive da sé (FUB_CLUSTER_ENV): là CARGO_TARGET_DIR è quello
    # della pesante.
    printf 'export FUB_TARGET=%s; FUB_DISCO_MIN_GB=%s\n' "$target" "${FUB_CLUSTER_DISCO_MIN_GB:-80}"
    [ $corsia = lunga ] && echo 'export CARGO_TARGET_DIR=$FUB_TARGET'
    command cat <<'TARGET'
# Il disco: la cartella delle compilazioni cresce con ogni ramo provato
# (384 GB su 883 il 2026-12-16, disco pieno e tre lavori caduti). Sotto la
# soglia se ne svuota la parte di debug, che la compilazione dopo rifà; il
# lucchetto della corsia è preso, nessun cargo della corsia gira.
liberi=$(df -BG --output=avail "$HOME" | tail -1 | tr -dc 0-9)
if [ "${liberi:-0}" -lt "$FUB_DISCO_MIN_GB" ] && [ -d "$FUB_TARGET/debug" ]; then
  rm -rf "$FUB_TARGET/debug" "$FUB_TARGET/tmp"
  echo "disco: ${liberi} GB liberi, sotto ${FUB_DISCO_MIN_GB}: svuotata la cartella delle compilazioni di debug, ora $(df -BG --output=avail "$HOME" | tail -1 | tr -dc 0-9) GB"
fi
TARGET
  fi
  command cat "$2"
} | ssh "$FUB_CLUSTER" "flock $lucchetto timeout -k 60 ${max}m bash -l -s" > "$log" 2>&1; rc=$?
t1=$(date +%s)
preso=$(grep -m1 -a '^@@fub-preso [0-9]*$' "$log" | cut -d' ' -f2)
attesa=$(( ${preso:-$t0} - t0 )); [ "$attesa" -lt 0 ] && attesa=0
lavoro=$(( t1 - t0 - attesa ))
grep -av 'libEGL\|MESA\|^@@fub-preso' "$log" | tail -n "${3:-12}"
# 124: fermato dal tempo massimo; 137: ucciso perché non si fermava (o la
# memoria finita: allora il tempo non c'entra).
if [ $rc = 124 ] || { [ $rc = 137 ] && [ "$lavoro" -ge $(( max * 60 )) ]; }; then
  consiglio="--lungo o --max"; [ $corsia = lunga ] && consiglio="--max"
  echo "fermato: oltre ${max} minuti, il tempo massimo del lavoro nella corsia $corsia; se è lungo per natura, $consiglio"
fi
echo "rc=$rc $(( t1 - t0 ))s (in fila ${attesa}s, lavoro ${lavoro}s, corsia $corsia) log=$log"
"$FUB_DIR/telemetria.sh" registra cluster nome="$1" corsia="$corsia" rc="$rc" attesa="$attesa" lavoro="$lavoro" max="$max" > /dev/null 2>&1
exit $rc
