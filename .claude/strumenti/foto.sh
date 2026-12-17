#!/bin/bash
# foto.sh <pr> [ultima | <corsa>]: le foto che il robot delle baseline ha
# committato sulla PR, da guardare prima di unire; con «ultima», o senza
# commit del robot, quelle dell'ultima corsa della PR (un banco visivo
# rosso). Scarica gli artefatti banco-visivo della corsa, il più recente per
# luce (una volta sola), e fotografa a pezzi le scene diverse dalla baseline:
# stampa i PNG da aprire.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; [ -n "$n" ] || { echo "uso: foto.sh <pr> [ultima | <corsa>]"; exit 2; }
cd "$FUB_REPO" || exit 1
case ${2:-} in
  "") corsa=$(gh api "repos/{owner}/{repo}/pulls/$n/commits?per_page=100" --paginate -q '.[].commit.message | split("\n")[0]' |
  sed -n 's/^test(banco): baseline dal runner (corsa \([0-9]*\)).*/\1/p' | tail -n 1) ;;
  ultima) corsa="" ;;
  *) corsa=$2 ;;
esac
if [ -z "$corsa" ]; then
  # Senza foto del robot: l'artefatto dell'ultima corsa della PR, per
  # guardare un banco visivo rosso prima che il robot scriva le baseline.
  ramo=$(gh pr view "$n" --json headRefName -q .headRefName)
  corsa=$(gh run list --workflow ci.yml --branch "$ramo" --limit 1 --json databaseId -q '.[0].databaseId')
  [ -n "$corsa" ] || { echo "#$n: né foto del robot né corse della CI"; exit 1; }
  echo "(nessun commit di foto del robot: l'ultima corsa della PR, $corsa)"
fi
d=$FUB_LOG/foto-$n-$corsa
if [ ! -d "$d" ]; then
  # Uno per luce (`banco-visivo-<sha>-<luce>`), o uno solo nelle corse di
  # prima; di un nome rifatto, il più recente.
  nomi=$(gh api "repos/{owner}/{repo}/actions/runs/$corsa/artifacts?per_page=100" \
    -q '[.artifacts[] | select((.name | startswith("banco-visivo")) and (.expired | not))] | group_by(.name) | .[] | max_by(.created_at) | .name')
  [ -n "$nomi" ] || { echo "corsa $corsa: artefatto banco-visivo assente o scaduto"; exit 1; }
  args=(); for a in $nomi; do args+=(-n "$a"); done
  gh run download "$corsa" "${args[@]}" -D "$d" > /dev/null 2>&1 || { rm -rf "$d"; echo "download fallito"; exit 1; }
fi
fogli=$(find "$d" -name 'foglio-di-contatto*.html' | sort)
[ -n "$fogli" ] || { echo "nessun foglio di contatto in $d"; exit 1; }
for f in $fogli; do
  NODE_PATH=$FUB_REPO/apps/client/node_modules node "$FUB_DIR/foto-foglio.cjs" "$f" "${f%.html}" "${FUB_FOTO_PEZZI:-8}"
done
