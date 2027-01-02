#!/bin/bash
# unisci.sh <pr> [testo di una riga di docs/TODO.md]: unisce la PR solo se
# è pronta (non bozza, senza conflitti, nessun controllo rosso o in corso, la
# corsa intera di ci.yml finita verde su quel commit: ci_intera) e
# solo sul commit controllato: un push arrivato nel frattempo ferma l'unione
# (--match-head-commit); SHA_LETTO=<commit>, dato dal custode, ferma anche un
# push arrivato fra la lettura e l'unione. Se la PR ha foto committate dal robot delle baseline
# serve FOTO_VISTE=1, dopo averle guardate con foto.sh; anche se il banco
# visivo segnala foto sotto la soglia. Poi controlla che le righe di
# docs/TODO.md che la PR chiude (quelle segnate col ramo da area.sh, e quella
# data) siano uscite da main con lei, e lo dice se no; segna fatto nel
# PLAN.md del suo piano ogni passo la cui riga `- T<n> · …` la PR ha tolto
# (piano-stato.py); poi toglie worktree e ramo locale, solo se tutti i loro
# commit sono nell'unione. La PR entra in main come un commit solo: titolo
# «<titolo della PR> (#n)», nel corpo i titoli dei suoi commit, il ramo e la
# riga «Testa del ramo: <commit>», da cui gli strumenti sanno che il ramo è in
# main (innesta, comune.sh). Il messaggio è sempre esplicito, perché GitHub non
# ci aggiunga un coautore (i commit di foto del robot); se succede, lo dice.
# Il diff si legge prima, con leggi.sh. Chiamata a mano, alla fine stampa le PR aperte e il disco
# libero, che servono al resoconto (prima lo faceva termina.sh); il custode la
# chiama con FUB_CUSTODE=1 e ne fa a meno.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; [ -n "$n" ] || { echo "uso: unisci.sh <pr> [riga dell'issue]"; exit 2; }
cd "$FUB_REPO" || exit 1
read -r stato bozza unibile sha ramo < <(gh pr view "$n" --json state,isDraft,mergeable,headRefOid,headRefName \
  -q '"\(.state) \(.isDraft) \(.mergeable) \(.headRefOid) \(.headRefName)"')
[ "$stato" = OPEN ] || { echo "#$n non è aperta ($stato)"; exit 1; }
[ "$sha" = "${SHA_LETTO:-$sha}" ] || { echo "un push è arrivato dopo la lettura: letto ${SHA_LETTO:0:9}, adesso ${sha:0:9}"; exit 1; }
[ "$bozza" = true ] && { echo "bozza: non unisco"; exit 1; }
[ "$unibile" = CONFLICTING ] && { echo "conflitto con main: prima allinea.sh $ramo"; exit 1; }
# gh esce diverso da zero anche con un controllo rosso: che non abbia risposto
# lo dice l'uscita vuota.
controlli=$(gh pr checks "$n" 2>/dev/null)
[ -n "$controlli" ] || { echo "non leggo i controlli di #$n: riprova"; exit 1; }
cattivi=$(awk -F'\t' '$2 != "pass" && $2 != "skipping" {print $1 " (" $2 ")"}' <<<"$controlli")
[ -n "$cattivi" ] && { echo "non verde:"; echo "$cattivi"; exit 1; }
intera=$(ci_intera "$n" "$sha") || { echo "non unisco: $intera"; exit 1; }
foto=$(gh api "repos/{owner}/{repo}/pulls/$n/commits?per_page=100" --paginate -q '.[].commit.message | split("\n")[0]') ||
  { echo "non leggo i commit della PR: riprova"; exit 1; }
foto=$(grep -c '^test(banco): baseline dal runner' <<<"$foto")
if [ "$foto" -gt 0 ] && [ "${FOTO_VISTE:-}" != 1 ]; then
  echo "la PR ha $foto commit di foto del robot: guardale (foto.sh $n), poi FOTO_VISTE=1 unisci.sh $n"; exit 1
fi
# Foto uguali ma sotto la soglia e sopra il rumore (un'icona cambiata): il
# banco visivo è verde e le dice in un'annotazione; si guardano come quelle
# del robot (`foto.sh <pr> ultima`, poi `approva.sh <pr> --foto`).
if [ "${FOTO_VISTE:-}" != 1 ]; then
  # Il banco visivo più recente del commit per ogni luce (un job per luce; un
  # rerun, o la corsa notturna di una bozza, ne lasciano più d'uno), e tutte
  # le sue annotazioni.
  # Se GitHub non risponde il controllo non passa: meglio riprovare che unire
  # foto non guardate.
  runs=$(gh api "repos/{owner}/{repo}/commits/$sha/check-runs?per_page=100" --paginate \
    -q '.check_runs[] | select(.name | startswith("banco visivo")) | select(.started_at != null) | "\(.name)\t\(.started_at)\t\(.id)"') ||
    { echo "non leggo il banco visivo di ${sha:0:9}: riprova"; exit 1; }
  for cr in $(printf '%s\n' "$runs" | sort -t$'\t' -k1,1 -k2,2 | awk -F'\t' 'NF == 3 { ultimo[$1] = $3 } END { for (n in ultimo) print ultimo[n] }'); do
    titoli=$(gh api "repos/{owner}/{repo}/check-runs/$cr/annotations?per_page=100" --paginate -q '.[].title') ||
      { echo "non leggo le annotazioni del banco visivo: riprova"; exit 1; }
    if grep -q "sotto soglia" <<<"$titoli"; then
      echo "il banco visivo ha foto sotto la soglia: guardale (foto.sh $n ultima), poi approva.sh $n --foto"; exit 1
    fi
  done
fi
# La testa in questo repo, prima che GitHub tolga il ramo: serve al messaggio,
# all'innesto e a sapere se il ramo locale ha qualcosa in più.
git fetch -q origin main 2>/dev/null || { echo "non leggo main da GitHub: riprova"; exit 1; }
git fetch -q origin "refs/heads/$ramo" 2>/dev/null
git cat-file -e "$sha^{commit}" 2>/dev/null || { echo "non ho il commit ${sha:0:9} di $ramo: riprova"; exit 1; }
innesta || { echo "non leggo da GitHub la testa di una PR già unita: riprova"; exit 1; }
m=$(da_riallineare "$sha") && { echo "non unisco: $ramo $m"; exit 1; }
titolo=$(gh pr view "$n" --json title -q .title)
[ -n "$titolo" ] || { echo "non leggo il titolo della PR: riprova"; exit 1; }
titolo=${titolo% (#"$n")}
suoi=$(git log --no-merges --reverse --format=%s "origin/main..$sha" | grep -viE "$FIRME" | awk '!v[$0]++')
[ "$suoi" = "$titolo" ] && suoi=""
quanti=$(grep -c . <<<"$suoi")
corpo=$(
  if [ "$quanti" -gt 0 ]; then
    head -n 40 <<<"$suoi" | sed 's/^/- /'
    [ "$quanti" -gt 40 ] && echo "- … e altri $((quanti - 40))"
    echo
  fi
  printf 'Ramo: %s\nTesta del ramo: %s\n' "$ramo" "$sha")
# Senza --delete-branch: gh toglierebbe anche il ramo locale, senza guardare se
# ha commit in più. I due rami si tolgono sotto.
gh pr merge "$n" --squash --subject "$titolo (#$n)" --body "$corpo" --match-head-commit "$sha" > "$FUB_LOG/unisci-$n.log" 2>&1
stato=""
for _ in 1 2 3; do stato=$(gh pr view "$n" --json state -q .state 2>/dev/null) && [ -n "$stato" ] && break; sleep 5; done
[ -n "$stato" ] || { echo "GitHub non dice se #$n si è unita: guardala prima di riprovare"; exit 1; }
[ "$stato" = MERGED ] || { echo "unione fallita:"; tail -n 3 "$FUB_LOG/unisci-$n.log"; exit 1; }
echo "unita #$n ($ramo, ${sha:0:9})"
# I passi dei piani che la PR ha chiuso: lo `Stato:` del loro PLAN.md.
unione=$(gh pr view "$n" --json mergeCommit -q .mergeCommit.oid)
if [ -n "$unione" ] && git fetch -q origin main && git cat-file -e "$unione" 2>/dev/null; then
  innesta
  git log -1 --format=%B "$unione" | grep -qiE "$FIRME" &&
    echo "ATTENZIONE: GitHub ha messo un coautore o una firma nel commit ${unione:0:9} di #$n"
  prima=$(mktemp); dopo=$(mktemp)
  if git show "$unione^1:docs/TODO.md" > "$prima" 2>/dev/null && git show "$unione:docs/TODO.md" > "$dopo" 2>/dev/null &&
    ! cmp -s "$prima" "$dopo"; then
    python3 "$FUB_DIR/piano-stato.py" "$FUB_REPO" "$prima" "$dopo" "$n"
  fi
  rm -f "$prima" "$dopo"
fi
segno=$FUB_STATO/aree/${ramo//\//__}
if [ -f "$segno" ] || [ -n "${2:-}" ]; then
  git fetch -q origin main
  { cat "$segno" 2>/dev/null; [ -n "${2:-}" ] && echo "$2"; } | while IFS= read -r r; do
    [ -n "$r" ] || continue
    if git show origin/main:docs/TODO.md 2>/dev/null | grep -qF -- "$r"; then
      echo "riga ancora in docs/TODO.md, toglila nella prossima PR: ${r:0:100}"
    else echo "fuori dall'elenco: ${r:0:100}"; fi
  done
  rm -f "$segno"
fi
# Il ramo su GitHub (di solito l'ha già tolto lui), se è ancora quello unito.
[ "$(git ls-remote origin "refs/heads/$ramo" 2>/dev/null | cut -f1)" = "$sha" ] && git push -q origin --delete "$ramo" 2>/dev/null
# Qui si toglie solo ciò che è tutto in main: con un commit non spinto, o un
# innesto che manca, il ramo resta (pulisci.sh lo riguarda ogni giorno).
wt=$(worktree_di "$ramo")
if ! git rev-parse -q --verify "refs/heads/$ramo" > /dev/null; then :
elif ! git merge-base --is-ancestor "refs/heads/$ramo" origin/main; then
  echo "ATTENZIONE: tengo il ramo locale $ramo${wt:+ e $wt}: ha commit che l'unione non ha, o non so dirlo"
elif [ -n "$wt" ] && git -C "$wt" status --porcelain | grep -qvx '?? apps/client/node_modules'; then
  echo "ATTENZIONE: tengo $wt: ha modifiche non salvate"
else
  if [ -n "$wt" ]; then
    [ -L "$wt/apps/client/node_modules" ] && unlink "$wt/apps/client/node_modules"
    git worktree remove "$wt" 2>&1 | tail -n 1
  fi
  git branch -D "$ramo" > /dev/null 2>&1 && echo "tolti worktree e ramo locale"
fi
if [ "${FUB_CUSTODE:-}" != 1 ]; then
  echo "--- PR aperte"; "$FUB_DIR/pr.sh"
  echo "--- disco: $(df -h / | awk 'NR == 2 {print $4 " liberi"}')"
fi
exit 0
