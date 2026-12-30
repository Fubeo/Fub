#!/bin/bash
# leggi.sh <pr | ramo> [righe]: il diff da leggere prima di unire, dal git
# locale (va anche oltre i 300 file che GitHub dà). Intestazione con stato,
# numeri e il commit letto, l'elenco dei file (le foto solo contate), poi il
# diff senza foto, file generati e lock, tagliato a [righe] (400). Un ramo
# senza PR (in coda, coda.sh) si legge allo stesso modo: l'intestazione dice
# il titolo della coda e se si unisce a main senza conflitti. Dopo:
# approva.sh <pr | ramo>.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; [ -n "$n" ] || { echo "uso: leggi.sh <pr | ramo> [righe]"; exit 2; }
cd "$FUB_REPO" || exit 1
if [[ $n =~ ^[0-9]+$ ]]; then
  read -r ramo testa < <(gh pr view "$n" --json number,title,headRefName,headRefOid,isDraft,mergeable,additions,deletions,changedFiles \
    -q '"\(.headRefName) #\(.number) \(.title) [\(.headRefName)] bozza=\(.isDraft) unibile=\(.mergeable) file=\(.changedFiles) +\(.additions) -\(.deletions)"')
  [ -n "${ramo:-}" ] || { echo "#$n: nessuna PR"; exit 1; }
else
  ramo=$n
  # Il ramo ha già una PR: la si legge come PR, con lo stato di GitHub.
  pr=$(gh pr list --head "$ramo" --state open --json number -q '.[0].number // empty')
  [ -n "$pr" ] && exec "$0" "$pr" "${2:-400}"
  c=$FUB_STATO/coda/${ramo//\//_}.conf
  titolo=""; [ -f "$c" ] && titolo=$(. "$c"; printf '%s' "$TITOLO")
  testa="$ramo $([ -f "$c" ] && echo "in coda: $titolo" || echo "senza PR e non in coda")"
fi
git fetch -q origin main "+refs/heads/$ramo:refs/remotes/origin/$ramo" || { echo "$ramo non è su origin"; exit 1; }
innesta
sha=$(git rev-parse "origin/$ramo")
base=$(git merge-base origin/main "$sha")
if [[ ! $n =~ ^[0-9]+$ ]]; then
  # Gli stessi numeri della PR: file, righe aggiunte e tolte, e l'unione con
  # main provata senza toccare niente (merge-tree non scrive nel worktree).
  read -r nf piu meno < <(git diff --numstat "$base" "$sha" |
    awk '{ f++; if ($1 != "-") a += $1; if ($2 != "-") d += $2 } END { print f + 0, a + 0, d + 0 }')
  git merge-tree --write-tree origin/main "$sha" > /dev/null 2>&1 && unibile=MERGEABLE || unibile=CONFLICTING
  testa="$testa unibile=$unibile file=$nf +$piu -$meno"
fi
echo "$testa commit=${sha:0:9}"
f=$(git diff --name-only "$base" "$sha"); foto=$(grep -c '\.png$' <<<"$f")
grep -v '\.png$' <<<"$f"
if [ "$foto" -gt 0 ]; then
  [[ $n =~ ^[0-9]+$ ]] && echo "(+ $foto foto: foto.sh $n per guardarle)" || echo "(+ $foto foto: foto.sh <pr> quando la PR c'è)"
fi
d=$(git diff "$base" "$sha" -- . ':!*.png' ':!*.generated.*' ':!**/skin.css' ':!apps/client/bench/baseline' ':!package-lock.json' ':!Cargo.lock')
tot=$(wc -l <<<"$d"); max=${2:-400}
head -n "$max" <<<"$d"
[ "$tot" -le "$max" ] || echo "TAGLIATO: lette $max righe su $tot; il resto con «fub leggi $n $tot»"
