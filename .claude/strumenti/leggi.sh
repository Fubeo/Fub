#!/bin/bash
# leggi.sh <pr> [righe]: il diff da leggere prima di unire, dal git locale (va
# anche oltre i 300 file che GitHub dà). Intestazione con stato, numeri e il
# commit letto, l'elenco dei file (le foto solo contate), poi il diff senza
# foto, file generati e lock, tagliato a [righe] (400). Dopo: approva.sh <pr>.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; [ -n "$n" ] || { echo "uso: leggi.sh <pr> [righe]"; exit 2; }
cd "$FUB_REPO" || exit 1
read -r ramo testa < <(gh pr view "$n" --json number,title,headRefName,headRefOid,isDraft,mergeable,additions,deletions,changedFiles \
  -q '"\(.headRefName) #\(.number) \(.title) [\(.headRefName)] bozza=\(.isDraft) unibile=\(.mergeable) file=\(.changedFiles) +\(.additions) -\(.deletions)"')
git fetch -q origin main "+refs/heads/$ramo:refs/remotes/origin/$ramo" || exit 1
sha=$(git rev-parse "origin/$ramo")
echo "$testa commit=${sha:0:9}"
base=$(git merge-base origin/main "$sha")
f=$(git diff --name-only "$base" "$sha"); foto=$(grep -c '\.png$' <<<"$f")
grep -v '\.png$' <<<"$f"; [ "$foto" -gt 0 ] && echo "(+ $foto foto: foto.sh $n per guardarle)"
git diff "$base" "$sha" -- . ':!*.png' ':!*.generated.*' ':!**/skin.css' ':!apps/client/bench/baseline' ':!package-lock.json' ':!Cargo.lock' |
  head -n "${2:-400}"
