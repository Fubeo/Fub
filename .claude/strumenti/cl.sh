#!/bin/bash
# cl.sh [--leggero|--lungo] [--max <minuti>] [--con <file o cartella>]...
#       <nome> <script> [righe] [-- <argomenti dello script>]
# fa girare lo script sul cluster, in una di tre corsie, ognuna un lavoro alla
# volta (flock). Nel local mode (`fub modo local`) il «cluster» è questa
# macchina: stessi cloni e corsie, coi valori di $FUB_CONF_LOCAL.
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
# Lo script è bash (con `bash -l`) o, dall'estensione, node (.mjs .cjs .js) o
# python3 (.py). Sul cluster non lascia niente: ogni lavoro ha una cartella sua
# e nascosta in FUB_CLUSTER_USA_E_GETTA ($FUB_LAVORO), dove arrivano lo script
# node o python e i file di --con, e che si cancella alla fine, anche se il
# lavoro fallisce o supera il tempo. Dentro, bench, src e node_modules portano
# a quelli del clone, così una sonda importa «./bench/scene.mjs» o «playwright»
# senza stare nel clone. Ciò che lo script scrive in $FUB_LAVORO/esiti torna
# qui, in $FUB_LOG/cl-<nome>.esiti.
# Lo script trova la sua cartella in $FUB_CLONE, la corsia in $FUB_CORSIA e,
# nella pesante e nella lunga, il target di cargo in $FUB_TARGET. Log completo
# in $FUB_LOG/cl-<nome>.log; stampa le ultime [righe] (12), l'esito, il tempo
# in fila e quello di lavoro; ogni lavoro lascia una riga di telemetria
# (telemetria.sh).
# Tetti (FUB_LIMITI_PESANTE, FUB_LIMITI_LEGGERA, FUB_LIMITI_LUNGA: proprietà
# di systemd, es. «MemoryHigh=6G MemoryMax=8G CPUWeight=40»): il lavoro gira
# in un suo scope utente con quei limiti, così un lavoro che sfora la memoria
# ferma solo sé stesso, non la sessione o il custode (il 2026-12-19 la memoria
# finita su questa macchina ha chiuso processi a caso). Alla fine lo scope si
# ferma con tutto ciò che il lavoro ha lasciato vivo (un Vite, un Xvfb), e il
# picco di memoria va nella riga di telemetria. FUB_CLUSTER_PRELUDIO: righe
# di shell in testa a ogni lavoro (il PATH della macchina, nel local mode);
# FUB_CLUSTER_TMP: dove stanno le TMPDIR delle corsie (di serie /tmp, che
# qui è memoria).
. "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
uso() { echo "uso: cl.sh [--leggero|--lungo] [--max <minuti>] [--con <file o cartella>]... <nome> <script> [righe] [-- <argomenti>]"; exit 2; }
corsia=pesante; max=; con=()
while :; do
  case "${1:-}" in
    --leggero) corsia=leggera; shift ;;
    --lungo) corsia=lunga; shift ;;
    --max) [[ "${2:-}" =~ ^[1-9][0-9]*$ ]] || uso; max=$2; shift 2 ;;
    --con) [ -e "${2:-}" ] || { echo "--con: «${2:-}» non c'è"; exit 2; }; con+=("$2"); shift 2 ;;
    *) break ;;
  esac
done
[ -n "${1:-}" ] && [ -f "${2:-}" ] || uso
# Uno script vuoto finirebbe verde in 0 secondi, e passerebbe per una prova.
grep -q '[^[:space:]]' "$2" || { echo "lo script $2 è vuoto: non proverebbe niente, non lo lancio"; exit 2; }
nome=$1; script=$2; shift 2
righe=12; if [ $# -gt 0 ] && [ "$1" != -- ]; then righe=$1; shift; fi
[[ "$righe" =~ ^[0-9]+$ ]] || uso
if [ $# -gt 0 ]; then [ "$1" = -- ] || uso; shift; fi
argomenti=; [ $# -gt 0 ] && argomenti=$(printf ' %q' "$@")
case $script in
  *.mjs | *.cjs | *.js) con=("$script" "${con[@]}"); lancio="node ./$(printf %q "$(basename "$script")")$argomenti" ;;
  *.py) con=("$script" "${con[@]}"); lancio="python3 ./$(printf %q "$(basename "$script")")$argomenti" ;;
  *) lancio= ;;
esac
doppi=$(for f in "${con[@]}"; do basename "$f"; done | sort | uniq -d)
[ -z "$doppi" ] || { echo "--con: due file con lo stesso nome ($doppi)"; exit 2; }
for f in "${con[@]}"; do
  case $(basename "$f") in bench | src | node_modules | esiti) echo "--con: il nome «$(basename "$f")» è della cartella del lavoro"; exit 2 ;; esac
done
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
  if grep -qE '(^|[;&|( ])cargo |Fub-release' "$script"; then
    echo "corsia leggera: lo script chiama cargo o il clone pesante; usa \$FUB_CLONE, o la corsia pesante"; exit 2
  fi
  # La corsia tiene il lucchetto «misura» in lettura per tutto il lavoro: uno
  # script che lo chiede da sé in scrittura (l'app vera, una misura dei tempi)
  # aspetta sé stesso per sempre, e con lui tutte e due le corsie (2026-12-16:
  # 2 ore 20 di cluster fermo).
  if grep -q 'misura\.lock' "$script"; then
    echo "corsia leggera: lo script prende il lucchetto delle misure, che la corsia tiene già; usa la corsia pesante"; exit 2
  fi
  lucchetto="/tmp/fub-strumenti-leggero.lock flock -s /tmp/fub-strumenti-misura.lock"; clone=$FUB_CLUSTER_CLONE_LEGGERO
elif [ $corsia = lunga ]; then
  # Un lavoro della lunga gira accanto a quelli delle altre: nei loro cloni
  # cambierebbe il ramo sotto i loro piedi, e nel target della pesante
  # riscriverebbe i binari che un .deb o l'app vera stanno usando.
  if grep -qE 'Fub-release|Fub-leggero|fub-cluster/target([^-[:alnum:]]|$)' "$script"; then
    echo "corsia lunga: lo script nomina un altro clone o il target della pesante; usa \$FUB_CLONE e \$FUB_TARGET"; exit 2
  fi
  lucchetto="/tmp/fub-strumenti-lungo.lock nice -n 10 ionice -c 2 -n 7"; clone=$FUB_CLUSTER_CLONE_LUNGO
else
  lucchetto=/tmp/fub-strumenti-cluster.lock; clone=$FUB_CLUSTER_CLONE
fi
case $corsia in
  leggera) limiti=${FUB_LIMITI_LEGGERA:-} ;;
  pesante) limiti=${FUB_LIMITI_PESANTE:-} ;;
  lunga) limiti=${FUB_LIMITI_LUNGA:-} ;;
esac
unita=fub-corsia-$corsia-$(date +%s)-$$
# Il lavoro dentro i tetti: la stessa riga di prima, poi il picco di memoria
# del suo gruppo e i processi chiusi per la memoria, letti dallo scope stesso.
# shellcheck disable=SC2016 # si espande dove gira il lavoro
corpo='timeout -k 60 "$1"m bash -l -s; rc=$?; c=/sys/fs/cgroup$(sed -n "s/^0:://p" /proc/self/cgroup); echo "@@fub-memoria $(cat "$c/memory.peak" 2>/dev/null || echo -) $(sed -n "s/^oom_kill //p" "$c/memory.events" 2>/dev/null || echo -)"; exit $rc'
if [ -n "$limiti" ]; then
  props=; for x in $limiti; do props+=" -p $(printf %q "$x")"; done
  esegui="export XDG_RUNTIME_DIR=\${XDG_RUNTIME_DIR:-/run/user/\$(id -u)}
if systemd-run --user --scope -q --collect true > /dev/null 2>&1; then
  flock $lucchetto systemd-run --user --scope -q --collect --unit=$unita$props -- bash -c $(printf %q "$corpo") fub-corsia $max; rc=\$?
  systemctl --user stop $unita.scope > /dev/null 2>&1
else
  echo '@@fub-senza-tetti'; flock $lucchetto timeout -k 60 ${max}m bash -l -s; rc=\$?
fi"
else
  esegui="flock $lucchetto timeout -k 60 ${max}m bash -l -s; rc=\$?"
fi
log=$FUB_LOG/cl-$nome.log; esiti=$FUB_LOG/cl-$nome.esiti; t0=$(date +%s)
lavoro_dir="${FUB_CLUSTER_USA_E_GETTA:-\$HOME/fub-cluster/.usa-e-getta}/${nome//[^A-Za-z0-9_-]/_}-$t0-$$"
{
  # Il segno del lucchetto preso: separa l'attesa in fila dal lavoro.
  echo 'echo "@@fub-preso $(date +%s)"'
  command cat <<'CARICO'
# Le condizioni della macchina, per la telemetria: il carico e quanti core usano
# i programmi che non sono di Fub. Solo quanto pesano, mai quali sono.
fub_altri=$(LC_ALL=C top -b -n2 -d0.4 2>/dev/null < /dev/null | awk '/^top /{n++} n==2 && $1 ~ /^[0-9]+$/ && $9 >= 5 {print $1, $9}' |
  while read -r p c; do
    case "$(command cat "/proc/$p/cgroup" 2>/dev/null) $(readlink "/proc/$p/cwd" "/proc/$p/exe" 2>/dev/null)" in *session-*|*[Ff]ub*) ;; *) echo "$c" ;; esac
  done | awk '{s += $1} END {printf "%.1f", s / 100}')
echo "@@fub-carico $(cut -d' ' -f1 /proc/loadavg) $fub_altri"; unset fub_altri
CARICO
  printf '%s\n' "${FUB_CLUSTER_PRELUDIO:-}"
  printf 'export FUB_CLONE=%s FUB_CORSIA=%s FUB_LAVORO=%s\n' "$clone" "$corsia" "$lavoro_dir"
  # La TMPDIR della corsia pesante solo dove le corsie la hanno fuori da /tmp.
  [ $corsia = pesante ] && [ -n "${FUB_CLUSTER_TMP:-}" ] && printf 'export TMPDIR=%s/fub-pesante; mkdir -p "$TMPDIR"\n' "$FUB_CLUSTER_TMP"
  if [ $corsia != pesante ]; then
    printf 'NM_CONDIVISI=%s\n' "${FUB_CLUSTER_NODE_MODULES:-~/fub-cluster/Fub/apps/client/node_modules}"
    if [ $corsia = leggera ]; then
      echo "export TMPDIR=${FUB_CLUSTER_TMP:-/tmp}/fub-leggero FUB_BENCH_PORT=1451"
    else
      echo "export TMPDIR=${FUB_CLUSTER_TMP:-/tmp}/fub-lungo FUB_BENCH_PORT=1461"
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
  command cat <<'LAVORO'
mkdir -p -m 700 "$FUB_LAVORO/esiti" || exit 2
for x in bench src node_modules; do ln -s "$FUB_CLONE/apps/client/$x" "$FUB_LAVORO/$x"; done
LAVORO
  if [ ${#con[@]} -gt 0 ]; then
    echo "base64 -d <<'@@fub-file' | tar -xz -C \"\$FUB_LAVORO\" || exit 2"
    for f in "${con[@]}"; do printf -- '-C\0%s\0%s\0' "$(dirname "$(realpath -s "$f")")" "$(basename "$f")"; done |
      xargs -0 tar -cz | base64
    echo '@@fub-file'
  fi
  if [ -n "$lancio" ]; then
    # shellcheck disable=SC2016 # si espande sul cluster
    printf 'cd "$FUB_LAVORO" && %s < /dev/null\n' "$lancio"
  else
    [ -n "$argomenti" ] && echo "set --$argomenti"
    command cat "$script"
  fi
} | sul_cluster "d=$lavoro_dir
trap 'rm -rf \"\$d\"' HUP INT TERM PIPE
$esegui
if [ -n \"\$(ls -A \"\$d/esiti\" 2>/dev/null)\" ]; then echo; echo @@fub-esiti; else rm -rf \"\$d\"; fi
exit \$rc" > "$log" 2>&1; rc=$?
# Gli esiti tornano qui, poi la cartella del lavoro se ne va. Se il ritorno
# cade, resta sul cluster e la toglie la pulizia della macchina.
rm -rf "$esiti"
if grep -qax '@@fub-esiti' "$log"; then
  mkdir -p "$esiti"
  if (set -o pipefail; sul_cluster "tar -cz -C $lavoro_dir/esiti ." | tar -xz -C "$esiti"); then
    sul_cluster "rm -rf $lavoro_dir"
  else
    echo "esiti non copiati: restano sul cluster in $lavoro_dir/esiti"; [ $rc = 0 ] && rc=1
  fi
fi
t1=$(date +%s)
preso=$(grep -m1 -a '^@@fub-preso [0-9]*$' "$log" | cut -d' ' -f2)
attesa=$(( ${preso:-$t0} - t0 )); [ "$attesa" -lt 0 ] && attesa=0
lavoro=$(( t1 - t0 - attesa ))
read -r picco oom < <(grep -m1 -a '^@@fub-memoria ' "$log" | cut -d' ' -f2-)
[[ "${oom:-}" =~ ^[0-9]+$ ]] || oom=
read -r carico altri < <(grep -m1 -a '^@@fub-carico ' "$log" | cut -d' ' -f2-)
# Il ramo provato, se lo script, il nome o gli argomenti lo dicono: lega il
# tempo in fila al suo lavoro.
ramo=$({ command cat "$script"; echo " $nome$argomenti"; } | grep -aoFf <(git -C "$FUB_REPO" for-each-ref --format='%(refname:short)' refs/heads | grep /) |
  sort | uniq -c | sort -rn | awk 'NR == 1 {print $2}')
[[ "${picco:-}" =~ ^[0-9]+$ ]] && mb=$(( picco / 1048576 )) || mb=
grep -av 'libEGL\|MESA\|^@@fub-' "$log" | tail -n "$righe"
# 124: fermato dal tempo massimo; 137: ucciso perché non si fermava (o la
# memoria finita: allora il tempo non c'entra).
if [[ "${oom:-}" =~ ^[1-9] ]]; then
  echo "memoria: $oom processi chiusi perché il lavoro ha superato il tetto della corsia $corsia ($limiti); restringi il lavoro (meno processi in parallelo) o alza il tetto in $FUB_CONF_LOCAL"
elif grep -qax '@@fub-senza-tetti' "$log"; then
  echo "tetti della corsia non applicati: systemd --user non risponde (nessuna sessione utente?): il lavoro è girato senza limiti di memoria"
fi
if [ $rc = 124 ] || { [ $rc = 137 ] && [ "$lavoro" -ge $(( max * 60 )) ]; }; then
  consiglio="--lungo o --max"; [ $corsia = lunga ] && consiglio="--max"
  echo "fermato: oltre ${max} minuti, il tempo massimo del lavoro nella corsia $corsia; se è lungo per natura, $consiglio"
fi
[ -n "$(ls -A "$esiti" 2>/dev/null)" ] && echo "esiti: $esiti ($(find "$esiti" -type f | wc -l) file)"
echo "rc=$rc $(( t1 - t0 ))s (in fila ${attesa}s, lavoro ${lavoro}s, corsia $corsia${mb:+, memoria al più ${mb} MB}) log=$log"
"$FUB_DIR/telemetria.sh" registra cluster nome="$nome" corsia="$corsia" rc="$rc" attesa="$attesa" lavoro="$lavoro" max="$max" \
  modo="$FUB_MODO" sessione="${CLAUDE_CODE_SESSION_ID:-nessuna}" ${ramo:+ramo="$ramo"} ${carico:+carico="$carico"} ${altri:+altri="$altri"} ${mb:+memoria="$mb"} ${oom:+oom="$oom"} > /dev/null 2>&1
exit $rc
