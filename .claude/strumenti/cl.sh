#!/bin/bash
# cl.sh <nome> <script> [righe]: fa girare lo script sul cluster con
# `bash -l`, un lavoro alla volta: un secondo lavoro aspetta il primo sullo
# stesso lucchetto (flock) invece di sovrapporsi. Log completo in
# $FUB_LOG/cl-<nome>.log; stampa le ultime [righe] (12), l'esito e la durata.
. "$(dirname "$(readlink -f "$0")")/comune.sh"; serve_cluster
[ -n "$1" ] && [ -f "$2" ] || { echo "uso: cl.sh <nome> <script> [righe]"; exit 2; }
log=$FUB_LOG/cl-$1.log; t0=$(date +%s)
ssh "$FUB_CLUSTER" "flock /tmp/fub-strumenti-cluster.lock bash -l -s" < "$2" > "$log" 2>&1; rc=$?
grep -v 'libEGL\|MESA' "$log" | tail -n "${3:-12}"; echo "rc=$rc $(( $(date +%s) - t0 ))s log=$log"
exit $rc
