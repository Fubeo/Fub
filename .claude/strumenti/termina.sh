#!/bin/bash
# termina.sh <pr> [riga di docs/TODO.md]: chiude un compito. Unisce con unisci.sh
# (che rifiuta tutto ciò che non è pronto), poi stampa le PR aperte e il disco
# libero, che servono al resoconto.
qui=$(dirname "$(readlink -f "$0")")
"$qui/unisci.sh" "$@" || exit 1
echo "--- PR aperte"; "$qui/pr.sh"
echo "--- disco: $(df -h / | awk 'NR == 2 {print $4 " liberi"}')"
