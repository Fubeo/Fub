#!/bin/bash
# foto.sh <pr>: le foto che il robot delle baseline ha committato sulla PR,
# da guardare prima di unire. Trova la corsa dal commit del robot, scarica il
# suo artefatto banco-visivo (una volta sola) e fotografa a pezzi i fogli di
# contatto: stampa i PNG da aprire.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; [ -n "$n" ] || { echo "uso: foto.sh <pr>"; exit 2; }
cd "$FUB_REPO" || exit 1
corsa=$(gh api "repos/{owner}/{repo}/pulls/$n/commits?per_page=100" --paginate -q '.[].commit.message | split("\n")[0]' |
  sed -n 's/^test(banco): baseline dal runner (corsa \([0-9]*\)).*/\1/p' | tail -n 1)
[ -n "$corsa" ] || { echo "#$n: nessun commit di foto del robot"; exit 1; }
d=$FUB_LOG/foto-$n-$corsa
if [ ! -d "$d" ]; then
  a=$(gh api "repos/{owner}/{repo}/actions/runs/$corsa/artifacts" \
    -q '.artifacts[] | select((.name | startswith("banco-visivo")) and (.expired | not)) | .name' | head -n 1)
  [ -n "$a" ] || { echo "corsa $corsa: artefatto banco-visivo assente o scaduto"; exit 1; }
  gh run download "$corsa" -n "$a" -D "$d" > /dev/null 2>&1 || { rm -rf "$d"; echo "download fallito"; exit 1; }
fi
fogli=$(find "$d" -name 'foglio-di-contatto*.html' | sort)
[ -n "$fogli" ] || { echo "nessun foglio di contatto in $d"; exit 1; }
for f in $fogli; do
  NODE_PATH=$FUB_REPO/apps/client/node_modules node "$FUB_DIR/foto-foglio.cjs" "$f" "${f%.html}" "${FUB_FOTO_PEZZI:-8}"
done
