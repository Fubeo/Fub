#!/bin/bash
# prova.sh <ramo> [--relativi | file vitest...]: sul cluster (o qui, nel local
# mode), nella corsia
# leggera (cl.sh --leggero), il ramo già spinto: tsc del client e i Vitest
# indicati (o tutti). Con --relativi i
# Vitest sono quelli legati ai file del client che il ramo cambia rispetto a
# main (`vitest related`); oltre 80 file, solo tsc. Stampa esito, file rossi,
# i primi errori, e avvisa se un file chiesto non è stato eseguito (un filtro
# che non trova niente passa «verde» senza provare nulla).
# Con PROVA_STATO=1 scrive anche l'esito in $FUB_STATO/prove/, dove lo legge
# il custode: invia.sh la lancia così, in background, a ogni invio che tocca
# il client, e un rosso arriva prima della CI.
. "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
r=$1; shift; [ -n "$r" ] || { echo "uso: prova.sh <ramo> [--relativi | file vitest...]"; exit 2; }
git -C "$FUB_REPO" fetch -q origin main "+refs/heads/$r:refs/remotes/origin/$r" || { echo "$r: ramo non spinto"; exit 1; }
innesta
sha=$(git -C "$FUB_REPO" rev-parse "origin/$r")
modo=file
if [ "${1:-}" = --relativi ]; then
  modo=relativi
  base=$(git -C "$FUB_REPO" merge-base origin/main "origin/$r")
  mapfile -t rel < <(git -C "$FUB_REPO" diff --name-only --diff-filter=d "$base" "origin/$r" -- apps/client/src apps/client/bench |
    grep -E '\.(ts|tsx|mts|js|mjs)$' | sed 's#^apps/client/##')
  set -- "${rel[@]}"
  [ $# -gt 80 ] && { modo=troppi; set --; }
fi
nome=prova-${r//\//_}-$(date +%H%M%S)
s=$FUB_LOG/$nome.sh
{
  echo 'cd "$FUB_CLONE" || exit 1'
  # Il resoconto di Vitest sempre quello di serie: chiamato da un agente
  # (CLAUDECODE nell'ambiente, che nel local mode passa) Vitest 5 sceglie da
  # sé un resoconto ridotto senza i nomi dei file, e il controllo dei file
  # eseguiti più sotto li darebbe per saltati.
  # I processi di Vitest: 8 sul cluster, meno dove la memoria è poca
  # (FUB_VITEST_WORKERS, nella conf del local mode).
  printf 'SHA=%q\nMODO=%q\nWORKERS=%q\nFILE=(' "$sha" "$modo" "${FUB_VITEST_WORKERS:-8}"; printf '%q ' "$@"; printf ')\n'
  command cat <<'REMOTO'
git fetch -q --depth 1 origin "$SHA" && git checkout -qf --detach FETCH_HEAD || exit 1
git log --oneline -1 | cut -c1-70
cd apps/client || exit 1; export TMPDIR=${TMPDIR:-/tmp}/prova-t; mkdir -p "$TMPDIR"; L=$TMPDIR
npx tsc -p . --noEmit > $L/prova-tsc.log 2>&1; tsc=$?; echo "tsc=$tsc"; grep -m8 'error TS' $L/prova-tsc.log
vt=0
if [ "$MODO" = troppi ]; then echo "vitest: più di 80 file cambiati, solo tsc (la CI prova il resto)"
elif [ "$MODO" = relativi ] && [ ${#FILE[@]} -eq 0 ]; then echo "vitest: nessun file del client cambiato"
else
  if [ "$MODO" = relativi ]; then npx vitest related --run --passWithNoTests --reporter=default --maxWorkers="$WORKERS" "${FILE[@]}" > $L/prova-vt.log 2>&1
  else npx vitest run --reporter=default --maxWorkers="$WORKERS" "${FILE[@]}" > $L/prova-vt.log 2>&1; fi
  vt=$?; echo "vitest=$vt"
  sed 's/\x1b\[[0-9;]*m//g' $L/prova-vt.log > $L/prova-vt.txt
  grep -E 'Test Files|Tests ' $L/prova-vt.txt
  grep -E '^ *FAIL ' $L/prova-vt.txt | sed 's/ >.*//' | sort | uniq -c | head -n 12
  grep -m6 -E 'Error:' $L/prova-vt.txt
  if [ "$MODO" = file ]; then
    for f in "${FILE[@]}"; do grep -qF -- "${f#./}" $L/prova-vt.txt || echo "ATTENZIONE: $f non è stato eseguito"; done
  fi
fi
[ "$tsc" = 0 ] && [ "$vt" = 0 ]
REMOTO
} > "$s"
out=$("$FUB_DIR/cl.sh" --leggero "$nome" "$s" 30); rc=$?
echo "$out"
if [ "${PROVA_STATO:-}" = 1 ]; then
  mkdir -p "$FUB_STATO/prove"; f=$FUB_STATO/prove/${r//\//_}
  { if [ $rc = 0 ]; then echo "$sha verde $r"; else echo "$sha rossa $r"; fi; tail -n 20 <<<"$out"; } > "$f.tmp" && mv -f "$f.tmp" "$f"
fi
exit $rc
