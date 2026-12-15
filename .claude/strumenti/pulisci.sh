#!/bin/bash
# pulisci.sh [--via]: i worktree da togliere dopo le unioni. Candidati solo i
# worktree in .claude/worktrees puliti, col ramo remoto già tolto (la PR unita
# con --delete-branch) e la punta già in main: un worktree appena creato da
# main, senza upstream, non è mai candidato. Senza --via li elenca soltanto;
# con --via li toglie (worktree e ramo locale) e svuota i log vecchi degli
# strumenti. Un ramo col remoto tolto ma non in main (PR chiusa senza unione)
# si elenca e resta: decide chi l'ha creato.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
via=${1:-}
git -C "$FUB_REPO" fetch -q --prune origin
prima=$(df -h / | awk 'NR == 2 {print $4}')
git -C "$FUB_REPO" worktree list --porcelain |
  awk '/^worktree /{w = substr($0, 10)} /^branch /{print w "\t" substr($0, 19)}' | grep '/\.claude/worktrees/' |
  while IFS=$'\t' read -r w b; do
    git -C "$FUB_REPO" for-each-ref --format='%(upstream:track)' "refs/heads/$b" | grep -q gone || continue
    if [ -n "$(git -C "$w" status --porcelain)" ]; then echo "resta  $b: modifiche nel worktree"; continue; fi
    if ! git -C "$w" merge-base --is-ancestor HEAD origin/main; then echo "resta  $b: remoto tolto ma non in main"; continue; fi
    if [ "$via" = --via ]; then
      rm -f "$w/apps/client/node_modules"
      git -C "$FUB_REPO" worktree remove "$w" && git -C "$FUB_REPO" branch -D -q "$b" && echo "tolto  $b"
    else echo "via    $b ($w)"; fi
  done
if [ "$via" = --via ]; then
  find "$FUB_LOG" -maxdepth 1 \( -name 'statici.*' -o -name 'foto-*' \) -mtime +2 -exec rm -rf {} + 2>/dev/null
  git -C "$FUB_REPO" worktree prune
  echo "disco: $prima → $(df -h / | awk 'NR == 2 {print $4}') liberi"
else echo "(solo elenco: pulisci.sh --via per togliere)"; fi
