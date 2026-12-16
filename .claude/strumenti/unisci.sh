#!/bin/bash
# unisci.sh <pr> [testo della riga nell'issue delle aree]: unisce la PR solo se
# è pronta (non bozza, senza conflitti, nessun controllo rosso o in corso) e
# solo sul commit controllato: un push arrivato nel frattempo ferma l'unione
# (--match-head-commit). Se la PR ha foto committate dal robot delle baseline
# serve FOTO_VISTE=1, dopo averle guardate con foto.sh; anche se il banco
# visivo segnala foto sotto la soglia. Poi spunta la riga dell'issue delle
# aree (ISSUE=<n> per un'altra issue): quella data, o senza testo quella
# segnata col ramo da area.sh («⏳ `<ramo>`»); poi toglie worktree e
# ramo locale. Il diff si legge prima, con leggi.sh.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; [ -n "$n" ] || { echo "uso: unisci.sh <pr> [riga dell'issue]"; exit 2; }
cd "$FUB_REPO" || exit 1
read -r stato bozza unibile sha ramo < <(gh pr view "$n" --json state,isDraft,mergeable,headRefOid,headRefName \
  -q '"\(.state) \(.isDraft) \(.mergeable) \(.headRefOid) \(.headRefName)"')
[ "$stato" = OPEN ] || { echo "#$n non è aperta ($stato)"; exit 1; }
[ "$bozza" = true ] && { echo "bozza: non unisco"; exit 1; }
[ "$unibile" = CONFLICTING ] && { echo "conflitto con main: prima allinea.sh $ramo"; exit 1; }
cattivi=$(gh pr checks "$n" 2>/dev/null | awk -F'\t' '$2 != "pass" && $2 != "skipping" {print $1 " (" $2 ")"}')
[ -n "$cattivi" ] && { echo "non verde:"; echo "$cattivi"; exit 1; }
foto=$(gh api "repos/{owner}/{repo}/pulls/$n/commits?per_page=100" --paginate -q '.[].commit.message | split("\n")[0]' |
  grep -c '^test(banco): baseline dal runner')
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
gh pr merge "$n" --merge --delete-branch --match-head-commit "$sha" > "$FUB_LOG/unisci-$n.log" 2>&1
[ "$(gh pr view "$n" --json state -q .state)" = MERGED ] || { echo "unione fallita:"; tail -n 3 "$FUB_LOG/unisci-$n.log"; exit 1; }
echo "unita #$n ($ramo, ${sha:0:9})"
issue=${ISSUE:-${FUB_ISSUE_AREE:-}}
riga=${2:-}
[ -z "$riga" ] && [ -n "$issue" ] && gh issue view "$issue" --json body -q .body | grep -qF -- "⏳ \`$ramo\`" && riga="⏳ \`$ramo\`"
if [ -n "$riga" ] && [ -n "$issue" ]; then
  f=$FUB_LOG/issue-$issue.md; gh issue view "$issue" --json body -q .body > "$f"
  python3 - "$f" "$riga" <<'PY' && gh api -X PATCH "repos/{owner}/{repo}/issues/$issue" -F body=@"$f" -q .number > /dev/null
import sys
p, t = sys.argv[1:]
s = open(p).read().split('\n')
hit = [i for i, l in enumerate(s) if l.startswith('- [ ]') and t in l]
# Il segno del ramo (area.sh) può stare su più aree chiuse dalla stessa PR.
if not hit or (len(hit) > 1 and not t.startswith('⏳')):
    print(f"riga dell'issue: {len(hit)} corrispondenze, niente spunta"); sys.exit(1)
for i in hit:
    s[i] = s[i].replace('- [ ]', '- [x]', 1)
    print('spuntata:', s[i][:80])
open(p, 'w').write('\n'.join(s))
PY
fi
wt=$(worktree_di "$ramo")
[ -n "$wt" ] && { rm -f "$wt/apps/client/node_modules"; git worktree remove "$wt" 2>&1 | tail -n 1; }
git branch -D "$ramo" > /dev/null 2>&1 && echo "tolti worktree e ramo locale"
exit 0
