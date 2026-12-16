#!/bin/bash
# area.sh <testo della riga> <ramo>: segna nell'issue delle aree che l'area ha
# il suo ramo («⏳ `<ramo>`» in fondo alla riga). Il controllo di fine turno
# non lascia chiudere finché resta un'area aperta senza segno (fuori dalla
# pausa); unisci.sh spunta da sé la riga segnata col ramo della PR.
# area.sh senza argomenti elenca le aree aperte senza ramo.
# area.sh --aggiungi "<testo>" [ramo] (fub area aggiungi): un'area nuova,
# «- [ ] <testo>», in fondo all'issue, col segno del ramo se c'è; rifiuta un
# testo che c'è già in una riga aperta.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
issue=${ISSUE:-${FUB_ISSUE_AREE:-}}
[ -n "$issue" ] || { echo "manca FUB_ISSUE_AREE"; exit 2; }
cd "$FUB_REPO" || exit 1
f=$FUB_LOG/issue-$issue.md; gh issue view "$issue" --json body -q .body > "$f" || exit 1
if [ $# -eq 0 ]; then grep -n '^- \[ \]' "$f" | grep -v '⏳' | cut -c1-140; exit 0; fi
if [ "$1" = --aggiungi ]; then
  [ $# -ge 2 ] && [ $# -le 3 ] || { echo "uso: area.sh --aggiungi \"<testo>\" [ramo]"; exit 2; }
  python3 - "$f" "$2" "${3:-}" <<'PY' && gh api -X PATCH "repos/{owner}/{repo}/issues/$issue" -F body=@"$f" -q .number > /dev/null
import sys
p, t, b = sys.argv[1:]
t = ' '.join(t.split())
s = open(p).read().rstrip('\n').split('\n')
if not t or any(l.startswith('- [ ]') and t in l for l in s):
    print("area già nell'elenco, o testo vuoto: niente di nuovo"); sys.exit(1)
riga = f"- [ ] {t}" + (f" ⏳ `{b}`" if b else "")
s.append(riga)
open(p, 'w').write('\n'.join(s) + '\n'); print('aggiunta:', riga[:120])
PY
  exit $?
fi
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
