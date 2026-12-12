#!/bin/bash
# area.sh <testo della riga> <ramo>: segna nell'issue delle aree che l'area ha
# il suo ramo («⏳ `<ramo>`» in fondo alla riga). Il controllo di fine turno
# non lascia chiudere finché resta un'area aperta senza segno (fuori dalla
# pausa); unisci.sh spunta da sé la riga segnata col ramo della PR.
# area.sh senza argomenti elenca le aree aperte senza ramo.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
issue=${ISSUE:-${FUB_ISSUE_AREE:-}}
[ -n "$issue" ] || { echo "manca FUB_ISSUE_AREE"; exit 2; }
cd "$FUB_REPO" || exit 1
f=$FUB_LOG/issue-$issue.md; gh issue view "$issue" --json body -q .body > "$f" || exit 1
if [ $# -eq 0 ]; then grep -n '^- \[ \]' "$f" | grep -v '⏳' | cut -c1-140; exit 0; fi
[ $# -eq 2 ] || { echo "uso: area.sh <testo della riga> <ramo>"; exit 2; }
python3 - "$f" "$1" "$2" <<'PY' && gh api -X PATCH "repos/{owner}/{repo}/issues/$issue" -F body=@"$f" -q .number > /dev/null
import sys
p, t, b = sys.argv[1:]
s = open(p).read().split('\n')
hit = [i for i, l in enumerate(s) if l.startswith('- [ ]') and t in l]
if len(hit) != 1:
    print(f"riga dell'issue: {len(hit)} corrispondenze, niente segno"); sys.exit(1)
mark = f"⏳ `{b}`"
if mark not in s[hit[0]]:
    s[hit[0]] += f" {mark}"
open(p, 'w').write('\n'.join(s)); print('segnata:', s[hit[0]][:120])
PY
