#!/bin/bash
# area.sh: le aree sono le righe di docs/TODO.md, l'elenco di ciò che resta da
# fare (una riga per operazione); la sezione «In coda» è l'ordine di lavoro.
#
# area.sh                     le righe di «In coda» di main senza un ramo.
# area.sh "<testo>" <ramo>    il ramo fa la riga che contiene il testo: la segna
#                             (stato della macchina, $FUB_STATO/aree/) e la
#                             toglie dal docs/TODO.md del worktree del ramo, così
#                             la PR che finisce il lavoro la porta via; dopo
#                             l'unione unisci.sh controlla che sia uscita da main.
#                             Un ramo può segnare più righe.
# area.sh --aggiungi "<testo>" [sezione]   (fub area aggiungi) lavoro arrivato:
#                             una riga in fondo alla sezione («In coda» se non
#                             la dici; una sezione nuova va in fondo al file) sul
#                             ramo docs/todo: commit, push, PR in coda e
#                             approvata, la unisce il custode. Le righe arrivate
#                             prima che entri vanno nella stessa PR.
# area.sh --conta             quante righe di «In coda» non hanno un ramo (il
#                             controllo di fine turno).
. "$(dirname "$(readlink -f "$0")")/comune.sh"
cd "$FUB_REPO" || exit 1
TODO=docs/TODO.md
A=$FUB_STATO/aree; mkdir -p "$A"
segno() { echo "$A/${1//\//__}"; }
in_coda() { git show "origin/main:$TODO" 2>/dev/null | awk '/^## /{s = ($0 == "## In coda"); next} s && /^- /'; }
libere() { in_coda | grep -vxFf <(cat "$A"/* 2>/dev/null); }

case ${1:-} in
  --conta) libere | grep -c . ; exit 0 ;;
  "") git fetch -q origin main; libere | cut -c1-160; exit 0 ;;
  --aggiungi) ;;
  *)
    [ $# -eq 2 ] || { echo "uso: area.sh \"<testo della riga>\" <ramo>"; exit 2; }
    git fetch -q origin main || exit 1
    riga=$(git show "origin/main:$TODO" | grep '^- ' | grep -F -- "$1")
    n=$(grep -c . <<<"$riga")
    [ "$n" = 1 ] || { echo "docs/TODO.md di main: $n righe con quel testo, niente segno"; exit 1; }
    f=$(segno "$2"); grep -qxF -- "$riga" "$f" 2>/dev/null || echo "$riga" >> "$f"
    echo "segnata col ramo $2: ${riga:0:120}"
    wt=$(worktree_di "$2")
    if [ -n "$wt" ] && [ -f "$wt/$TODO" ]; then
      python3 - "$wt/$TODO" "$riga" "$FUB_DIR" <<'PY'
import sys
p, r, d = sys.argv[1:]
import runpy
u = runpy.run_path(f"{d}/todo-unione.py")
ordina = lambda s: u["ordina"](u["piene"](s))
s = open(p, encoding="utf-8").read().split("\n")
if r in s:
    s.remove(r)
    open(p, "w", encoding="utf-8").write(ordina(s))
    print("tolta dal docs/TODO.md del ramo: va nel suo prossimo commit")
else:
    print("già fuori dal docs/TODO.md del ramo")
PY
    else
      echo "il ramo non ha un worktree qui: togli la riga da docs/TODO.md nella sua PR"
    fi
    exit 0 ;;
esac

# --aggiungi
[ $# -ge 2 ] && [ $# -le 3 ] || { echo "uso: area.sh --aggiungi \"<testo>\" [sezione]"; exit 2; }
t=$(tr -s '[:space:]' ' ' <<<"$2" | sed 's/^ //; s/ $//')
[ -n "$t" ] || { echo "testo vuoto"; exit 2; }
# Un'opzione sbagliata (--help) non è un lavoro da fare.
case $t in -*) echo "il testo comincia con «-»: uso: area.sh --aggiungi \"<testo>\" [sezione]"; exit 2 ;; esac
sez=${3:-In coda}
b=docs/todo
wt=$(worktree_di "$b")
# Il ramo rimasto da un'altra volta, senza PR né coda, porta righe che main ha
# già tolto: una riga nuova sopra quelle le rimetterebbe nell'elenco.
if [ ! -f "$FUB_STATO/coda/${b//\//_}.conf" ]; then
  aperte=$(gh pr list --head "$b" --state open --json number -q length) || { echo "GitHub non risponde: niente aggiunto"; exit 1; }
  if [ "$aperte" = 0 ] && git fetch -q origin main "+refs/heads/$b:refs/remotes/origin/$b" 2> /dev/null &&
    ! git diff --quiet "origin/main...origin/$b"; then
    echo "$b è su GitHub senza PR né coda, con queste righe in più: se servono ancora «fub coda $b», se no «fub pulisci»; poi rifai"
    git --no-pager diff "origin/main...origin/$b" -- "$TODO" | grep '^+- ' | cut -c1-160
    exit 1
  fi
fi
if [ -z "$wt" ]; then
  if git ls-remote --exit-code -q origin "refs/heads/$b" > /dev/null; then "$FUB_DIR/nuovo.sh" --apri "$b" todo > /dev/null
  else FORZA=1 "$FUB_DIR/nuovo.sh" "$b" todo > /dev/null; fi || exit 1
  wt=$(worktree_di "$b")
  [ -n "$wt" ] || { echo "non trovo il worktree di $b"; exit 1; }
fi
python3 - "$wt/$TODO" "$t" "$sez" "$FUB_DIR" <<'PY' || exit 1
import sys
p, t, sez, d = sys.argv[1:]
import runpy
u = runpy.run_path(f"{d}/todo-unione.py")
ordina = lambda s: u["ordina"](u["piene"](s))
s = open(p, encoding="utf-8").read().split("\n")
riga = "- " + t
if any(l.startswith("- ") and t in l for l in s):
    print("riga già nell'elenco: niente di nuovo"); sys.exit(1)
h = "## " + sez
if h in s:
    j = s.index(h) + 1
    while j < len(s) and not s[j].startswith("## "):
        j += 1
    while j > s.index(h) + 1 and not s[j - 1].strip():
        j -= 1
    s.insert(j, riga)
else:
    s += ["", h, "", riga]
open(p, "w", encoding="utf-8").write(ordina(s))
print(f"aggiunta in «{sez}»: {riga[:120]}")
PY
git -C "$wt" add "$TODO" && git -C "$wt" commit -q -m "docs(todo): aggiunge «${t:0:60}»" || exit 1
git -C "$wt" push -q -u origin "$b" 2>&1 | grep -v '^remote:' | head -n 3
n=$(gh pr list --head "$b" --state open --json number -q '.[0].number // empty')
if [ -n "$n" ]; then "$FUB_DIR/approva.sh" "$n" | tail -n 1
elif [ -f "$FUB_STATO/coda/${b//\//_}.conf" ]; then "$FUB_DIR/approva.sh" "$b" | tail -n 1
else
  corpo=$FUB_LOG/corpi/todo-$(date +%Y%m%d-%H%M%S).md; mkdir -p "$FUB_LOG/corpi"
  printf '%s\n\n%s\n' "Righe nuove di \`docs/TODO.md\`: lavoro arrivato, aggiunto con \`fub area aggiungi\`." \
    "Nessun altro file. La riga la toglie la PR che porta a termine il lavoro." > "$corpo"
  "$FUB_DIR/coda.sh" "$b" "docs(todo): lavoro nuovo nell'elenco" "$corpo" | tail -n 1 && "$FUB_DIR/approva.sh" "$b" | tail -n 1
fi
