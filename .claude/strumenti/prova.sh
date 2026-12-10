#!/bin/bash
# prova.sh <ramo> [file vitest...]: sul cluster, il ramo già spinto: tsc del
# client e i Vitest indicati (o tutti). Stampa esito, file rossi, i primi
# errori, e avvisa se un file chiesto non è stato eseguito (un filtro che non
# trova niente passa «verde» senza provare nulla).
. "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
r=$1; shift; [ -n "$r" ] || { echo "uso: prova.sh <ramo> [file vitest...]"; exit 2; }
s=$FUB_LOG/prova-${r//\//_}.sh
{
  printf 'cd %s || exit 1\n' "$FUB_CLUSTER_CLONE"
  printf 'RAMO=%q\nFILE=(' "$r"; printf '%q ' "$@"; printf ')\n'
  command cat <<'REMOTO'
git fetch -q --depth 1 origin "$RAMO" && git checkout -qf --detach FETCH_HEAD || exit 1
git log --oneline -1 | cut -c1-70
cd apps/client || exit 1; export TMPDIR=/tmp/prova-t; mkdir -p "$TMPDIR"
npx tsc -p . --noEmit > /tmp/prova-tsc.log 2>&1; echo "tsc=$?"; grep -m8 'error TS' /tmp/prova-tsc.log
npx vitest run --maxWorkers=8 "${FILE[@]}" > /tmp/prova-vt.log 2>&1; echo "vitest=$?"
sed 's/\x1b\[[0-9;]*m//g' /tmp/prova-vt.log > /tmp/prova-vt.txt
grep -E 'Test Files|Tests ' /tmp/prova-vt.txt
grep -E '^ *FAIL ' /tmp/prova-vt.txt | sed 's/ >.*//' | sort | uniq -c | head -n 12
grep -m6 -E 'Error:' /tmp/prova-vt.txt
for f in "${FILE[@]}"; do grep -qF -- "${f#./}" /tmp/prova-vt.txt || echo "ATTENZIONE: $f non è stato eseguito"; done
REMOTO
} > "$s"
exec "$FUB_DIR/cl.sh" "prova-${r//\//_}" "$s" 30
