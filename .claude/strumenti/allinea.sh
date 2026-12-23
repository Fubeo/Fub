#!/bin/bash
# allinea.sh <ramo>...: porta origin/main in ogni ramo, nel suo worktree:
# prima il ramo remoto (le foto che il robot ci ha messo), poi main. Un
# conflitto solo sui derivati del tema o sulle foto di riferimento del banco
# prende la versione di main (i derivati si rigenerano, le foto le rifà il
# robot e l'agente le guarda); un conflitto altrove ferma quel ramo (unione annullata). Se il
# tema è cambiato rigenera e verifica i derivati, poi spinge. Una riga a ramo.
# allinea.sh --da <rev> <ramo>...: porta <rev> al posto di main (la testa
# verde della PR sotto, in una catena: il custode).
# allinea.sh --lascia <ramo>: un conflitto altrove resta nel worktree, da
# risolvere a mano (`git add` dei file risolti); la stessa chiamata, di nuovo,
# chiude l'unione e spinge. Era l'unico caso che chiedeva `git merge` a mano.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
export TMPDIR=$FUB_LOG
git -C "$FUB_REPO" fetch -q origin
# Un ramo costruito su una PR unita in un commit solo prende main dalla base
# giusta, la testa di quella PR, grazie agli innesti (comune.sh).
innesta || { echo "$*: non leggo da GitHub la testa di una PR già unita, riprova"; exit 1; }
da=origin/main
lascia=
if [ "${1:-}" = --lascia ]; then lascia=1; shift; fi
if [ "${1:-}" = --da ]; then
  da=${2:-}; shift 2 || { echo "uso: allinea.sh [--da <rev>] <ramo>..." >&2; exit 2; }
  git -C "$FUB_REPO" rev-parse -q --verify "$da^{commit}" > /dev/null || { echo "--da $da: commit sconosciuto" >&2; exit 2; }
fi
for b in "$@"; do
  w=$(worktree_di "$b")
  [ -n "$w" ] || { echo "$b: nessun worktree, salto"; esito=1; continue; }
  # Un'unione lasciata a metà da `--lascia`: chiusa se non resta niente da
  # risolvere, poi spinta come le altre.
  if git -C "$w" rev-parse -q --verify MERGE_HEAD > /dev/null; then
    resto=$(git -C "$w" diff --name-only --diff-filter=U)
    if [ -n "$resto" ]; then echo "$b: unione a metà, da risolvere: $(tr '\n' ' ' <<<"$resto")"; esito=1; continue; fi
    git -C "$w" commit -q --no-edit
    if out=$(git -C "$w" push -q -u origin HEAD 2>&1); then echo "$b: allineato $(git -C "$w" rev-parse --short HEAD)"
    else echo "$b: unito ma NON spinto: $(grep -v '^remote:' <<<"$out" | tail -n 2 | tr '\n' ' ')"; esito=1; fi
    continue
  fi
  [ -z "$(git -C "$w" status --porcelain --untracked-files=no)" ] || { echo "$b: modifiche non salvate, salto"; esito=1; continue; }
  if git -C "$w" fetch -q origin "$b" 2>/dev/null && ! git -C "$w" merge -q --no-edit "origin/$b" > /dev/null 2>&1; then
    git -C "$w" merge --abort 2>/dev/null; echo "$b: il ramo remoto non si unisce da solo"; esito=1; continue
  fi
  if git -C "$w" merge-base --is-ancestor "$da" HEAD; then echo "$b: già allineato"; continue; fi
  if [ -z "$lascia" ] && m=$(unione_dubbia "$(git -C "$w" rev-parse HEAD)"); then echo "$b: NON unito, $m"; esito=1; continue; fi
  # Un ramo tutto in main solo grazie a un innesto non «avanza» fino a main: su
  # GitHub sarebbe una riscrittura del ramo.
  ff=--ff
  git -C "$w" merge-base --is-ancestor HEAD "$da" && ! GIT_NO_REPLACE_OBJECTS=1 git -C "$w" merge-base --is-ancestor HEAD "$da" && ff=--no-ff
  if ! git -C "$w" merge -q $ff --no-edit "$da" > /dev/null 2>&1; then
    resto=$(git -C "$w" diff --name-only --diff-filter=U |
      grep -vE '(^|/)skin\.css$|theme/author/(sample/|README\.md$|contract\.json$)|src/theme/.*\.generated\.|sheet-(dark|light)\.css$|^apps/client/bench/baseline/[^/]+\.png$')
    if [ -n "$resto" ] && [ -n "$lascia" ]; then
      # I derivati e le foto prendono main anche qui: resta solo il resto.
      u=$(git -C "$w" diff --name-only --diff-filter=U | grep -vxF -f <(printf '%s\n' "$resto"))
      # shellcheck disable=SC2086
      [ -n "$u" ] && git -C "$w" checkout -q --theirs -- $u && git -C "$w" add -- $u
      echo "$b: CONFLITTO lasciato in $w: $(tr '\n' ' ' <<<"$resto")"; esito=1; continue
    fi
    if [ -n "$resto" ]; then git -C "$w" merge --abort; echo "$b: CONFLITTO in $(tr '\n' ' ' <<<"$resto")"; esito=1; continue; fi
    u=$(git -C "$w" diff --name-only --diff-filter=U)
    # shellcheck disable=SC2086
    [ -n "$u" ] && git -C "$w" checkout -q --theirs -- $u && git -C "$w" add -- $u
  fi
  if git -C "$w" diff --name-only HEAD "$da" -- apps/client/src/theme apps/client/theme | grep -q .; then
    [ -e "$w/apps/client/node_modules" ] || ln -s "$FUB_REPO/apps/client/node_modules" "$w/apps/client/node_modules"
    (cd "$w/apps/client" && npm run -s theme:generate > /dev/null 2>&1 && npm run -s theme:verify > /dev/null 2>&1) ||
      { echo "$b: tema non verificato, non spinto"; esito=1; continue; }
    git -C "$w" add -u apps/client/src/theme apps/client/theme
  fi
  if git -C "$w" rev-parse -q --verify MERGE_HEAD > /dev/null; then git -C "$w" commit -q --no-edit
  elif ! git -C "$w" diff --cached --quiet; then git -C "$w" commit -q -m "chore(tema): contratto rigenerato dopo main"; fi
  # `-u origin HEAD`: un ramo mai spinto non ha upstream, e un `push` da solo
  # falliva mentre la riga diceva «allineato» (2026-12-17).
  if out=$(git -C "$w" push -q -u origin HEAD 2>&1); then echo "$b: allineato $(git -C "$w" rev-parse --short HEAD)"
  else echo "$b: unito ma NON spinto: $(grep -v '^remote:' <<<"$out" | tail -n 2 | tr '\n' ' ')"; esito=1; fi
done
exit "${esito:-0}"
