#!/bin/bash
# simulatore.sh [--stato] <ramo>: il confronto col simulatore (il prototipo
# approvato dal manutentore), area per area, sul cluster e in background. Il
# banco Vite del ramo e quello del suo punto di partenza su main passano dallo
# stesso confronto (lo script di FUB_SIM_CMP: voci, icone, stili calcolati e
# misure di ogni area contro il simulatore, in tutte e due le luci); contano
# solo le righe che cambiano fra i due: «+» una differenza dal simulatore che
# il ramo aggiunge, «-» una che toglie. L'esito va nella casella.
# Il simulatore e lo script di confronto stanno fuori dal repository (sono del
# manutentore): FUB_SIM, FUB_SIM_CMP e, per altre aree, FUB_SIM_AREE in
# ~/.config/fub-strumenti.conf. Senza, lo strumento dice «non configurato».
# Solo per i rami che toccano il client (apps/client/src, index.html).
# --stato: «fatta <esito>», «in corso», «da fare» o «non serve».
# FUB_SIMULATORE=0 lo spegne.
. "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
R=$FUB_STATO/simulatore; mkdir -p "$R"
stato=0; [ "${1:-}" = --stato ] && { stato=1; shift; }
b=$1; [ -n "$b" ] || { echo "uso: simulatore.sh [--stato] <ramo>"; exit 2; }
k=${b//\//_}
if [ -z "${FUB_SIM:-}" ] || [ ! -f "$FUB_SIM" ] || [ -z "${FUB_SIM_CMP:-}" ] || [ ! -f "$FUB_SIM_CMP" ]; then
  [ $stato = 1 ] && echo "non serve" || echo "simulatore non configurato (FUB_SIM, FUB_SIM_CMP)"; exit 0
fi
segno_diff "$b" || exit 1
tocca=$(git -C "$FUB_REPO" diff --name-only "$BASE" "$SHA" -- apps/client/src apps/client/index.html | head -n 1)
if [ $stato = 1 ]; then
  if [ -z "$tocca" ] || [ -z "$SEGNO" ]; then echo "non serve"
  elif [ -f "$R/$k" ] && [ "$(head -n 1 "$R/$k")" = "$SEGNO" ]; then echo "fatta $(sed -n 2p "$R/$k")"
  elif [ -f "$R/$k.corre" ] && kill -0 "$(command cat "$R/$k.corre")" 2>/dev/null; then echo "in corso"
  else echo "da fare"; fi
  exit 0
fi
[ -n "$tocca" ] && [ -n "$SEGNO" ] || { echo "$b: non tocca il client, niente confronto col simulatore"; exit 0; }
[ -f "$R/$k" ] && [ "$(head -n 1 "$R/$k")" = "$SEGNO" ] && { echo "$b: già confrontato col simulatore ($(sed -n 2p "$R/$k"))"; exit 0; }
[ -f "$R/$k.corre" ] && kill -0 "$(command cat "$R/$k.corre")" 2>/dev/null && { echo "$b: confronto col simulatore già in corso"; exit 0; }

d=$FUB_LOG/simulatore-$k; rm -rf "$d"; mkdir -p "$d"
# Il simulatore, lo script e le aree in più vanno nella /tmp del cluster.
scp -q "$FUB_SIM" "$FUB_CLUSTER:/tmp/fub-sim.html" && scp -q "$FUB_SIM_CMP" "$FUB_CLUSTER:/tmp/fub-sim-cmp.mjs" || { echo "$b: copia sul cluster non riuscita"; exit 1; }
aree=
if [ -n "${FUB_SIM_AREE:-}" ] && [ -f "$FUB_SIM_AREE" ]; then scp -q "$FUB_SIM_AREE" "$FUB_CLUSTER:/tmp/fub-sim-aree.json" && aree=/tmp/fub-sim-aree.json; fi
s=$d/remoto.sh
{
  printf '%s\n' "${FUB_CLUSTER_ENV:-}"
  printf 'cd %s || exit 1\nDOPO=%q\nPRIMA=%q\nAREE_FILE=%q\n' "$FUB_CLUSTER_CLONE" "$SHA" "$BASE" "$aree"
  command cat <<'REMOTO'
PORTA=1449
export SIM=/tmp/fub-sim.html APP=http://127.0.0.1:$PORTA
[ -n "$AREE_FILE" ] && export AREE=$AREE_FILE
# Il banco Vite di un commit, le aree confrontate, il banco spento.
confronta() { # <commit> <file d'uscita>
  git fetch -q --depth 1 origin "$1" && git checkout -qf --detach FETCH_HEAD || { echo "CONFRONTO ${1:0:9}: fetch fallito"; return 1; }
  ( cd apps/client || exit 1
    export PWDIR=$PWD
    setsid npx vite --config vite.bench.config.ts --host 127.0.0.1 --port $PORTA --strictPort --clearScreen false > /tmp/fub-sim-vite.log 2>&1 &
    v=$!
    for _ in $(seq 1 120); do curl -sf -o /dev/null "$APP/" && break; sleep 2; done
    curl -sf -o /dev/null "$APP/" || { echo "CONFRONTO ${1:0:9}: il banco Vite non parte"; tail -n 5 /tmp/fub-sim-vite.log; kill -- -$v 2>/dev/null; exit 1; }
    : > "$2"
    for area in $(node /tmp/fub-sim-cmp.mjs --list); do
      for luce in light dark; do
        timeout 300 node /tmp/fub-sim-cmp.mjs --diff "$area" --light "$luce" 2>&1 | grep -v '^== ' | sed "s|^|$area/$luce: |" >> "$2"
      done
    done
    # Il banco spento esce con il segnale: non è l'esito del confronto.
    kill -- -$v 2>/dev/null; wait $v 2>/dev/null
    exit 0
  )
}
confronta "$PRIMA" /tmp/fub-sim-prima.txt || exit 1
confronta "$DOPO" /tmp/fub-sim-dopo.txt || exit 1
sort -u /tmp/fub-sim-prima.txt > /tmp/fub-sim-prima.s; sort -u /tmp/fub-sim-dopo.txt > /tmp/fub-sim-dopo.s
echo "AREE $(node /tmp/fub-sim-cmp.mjs --list | wc -l), righe di differenza col simulatore: prima $(wc -l < /tmp/fub-sim-prima.s), dopo $(wc -l < /tmp/fub-sim-dopo.s)"
comm -13 /tmp/fub-sim-prima.s /tmp/fub-sim-dopo.s | sed 's/^/PIU /'
comm -23 /tmp/fub-sim-prima.s /tmp/fub-sim-dopo.s | sed 's/^/MENO /'
echo FINE
REMOTO
} > "$s"

pr=$(cd "$FUB_REPO" && gh pr list --head "$b" --json number -q '.[0].number' 2>/dev/null)
(
  out=$("$FUB_DIR/cl.sh" "simulatore-$k" "$s" 400); rc=$?
  echo "$out" > "$d/esito.txt"
  if [ $rc != 0 ] || ! grep -q '^FINE' <<<"$out"; then
    { echo "$(date '+%m-%d %H:%M') confronto col simulatore di $b${pr:+ (#$pr)} non riuscito: command cat $d/esito.txt"
      grep -E '^CONFRONTO' <<<"$out" | head -n 4; echo "--"; } >> "$FUB_STATO/casella"
    exit 0
  fi
  piu=$(grep -c '^PIU ' <<<"$out"); meno=$(grep -c '^MENO ' <<<"$out")
  printf '%s\n%s differenze nuove, %s tolte, %s\n' "$SEGNO" "$piu" "$meno" "$d/esito.txt" > "$R/$k"
  if [ "$piu" -gt 0 ]; then
    { echo "$(date '+%m-%d %H:%M') simulatore, $b${pr:+ (#$pr)}: $piu differenze nuove dal simulatore e $meno tolte (tutto in $d/esito.txt)"
      grep '^PIU ' <<<"$out" | cut -c5-200 | head -n 12; echo "--"; } >> "$FUB_STATO/casella"
  else
    echo "$(date '+%m-%d %H:%M') simulatore, $b: nessuna differenza nuova, $meno tolte" >> "$FUB_STATO/eventi.log"
  fi
  rm -f "$R/$k.corre"
) > /dev/null 2>&1 < /dev/null &
echo $! > "$R/$k.corre"
echo "$b: confronto col simulatore partito sul cluster (in background): l'esito arriva nella casella"
