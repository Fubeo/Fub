#!/bin/bash
# leggi.sh <pr> [righe]: il diff da leggere prima di unire. Intestazione con
# stato e numeri, l'elenco dei file (le foto solo contate), poi il diff senza
# foto, file generati e lock, tagliato a [righe] (400).
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; [ -n "$n" ] || { echo "uso: leggi.sh <pr> [righe]"; exit 2; }
cd "$FUB_REPO" || exit 1
gh pr view "$n" --json number,title,headRefName,isDraft,mergeable,additions,deletions,changedFiles \
  -q '"#\(.number) \(.title) [\(.headRefName)] bozza=\(.isDraft) unibile=\(.mergeable) file=\(.changedFiles) +\(.additions) -\(.deletions)"'
f=$(gh pr diff "$n" --name-only); foto=$(grep -c '\.png$' <<<"$f")
grep -v '\.png$' <<<"$f"; [ "$foto" -gt 0 ] && echo "(+ $foto foto: foto.sh $n per guardarle)"
gh pr diff "$n" |
  awk '/^diff --git/ {salta = ($0 ~ /\.png|\.generated\.|skin\.css|bench\/baseline|package-lock\.json|Cargo\.lock/)} !salta' |
  head -n "${2:-400}"
